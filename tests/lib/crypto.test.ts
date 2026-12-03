import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decrypt, DecryptionError, encrypt, isEncrypted, needsReencryption } from "@/lib/crypto/aead";
import {
  assertNoEncryptedFilter,
  ENCRYPTED_FIELDS,
  EncryptedFieldMisuseError,
  openResult,
  sealArgs,
} from "@/lib/crypto/fields";
import { blindIndex, generateOtp, hashOtp, hashToken, randomToken, safeEqual, verifyOtp } from "@/lib/crypto/hash";
import { parseKeyring, parseSecrets, SecretsConfigError } from "@/lib/crypto/keys";

const key = () => randomBytes(32).toString("base64");

function validEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    ENCRYPTION_KEY_V1: key(),
    BLIND_INDEX_KEY: key(),
    ANALYTICS_PSEUDO_KEY: key(),
    OTP_PEPPER: key(),
    ...overrides,
  };
}

describe("clés", () => {
  it("lit un environnement complet", () => {
    const secrets = parseSecrets(validEnv());
    expect(secrets.keyring.current.version).toBe(1);
    expect(secrets.blindIndexKey).toHaveLength(32);
  });

  it("refuse une clé absente, sans exposer de valeur", () => {
    expect(() => parseSecrets(validEnv({ OTP_PEPPER: undefined }))).toThrow(/OTP_PEPPER est absente/);
  });

  it("refuse une clé qui ne fait pas 32 octets", () => {
    expect(() => parseSecrets(validEnv({ BLIND_INDEX_KEY: randomBytes(16).toString("base64") }))).toThrow(
      SecretsConfigError,
    );
  });

  it("refuse la même clé pour deux usages", () => {
    const shared = key();
    expect(() => parseSecrets(validEnv({ BLIND_INDEX_KEY: shared, OTP_PEPPER: shared }))).toThrow(/identiques/);
  });

  it("chiffre avec la version la plus haute", () => {
    const keyring = parseKeyring({ ENCRYPTION_KEY_V1: key(), ENCRYPTION_KEY_V2: key() });
    expect(keyring.current.version).toBe(2);
    expect(keyring.keys.size).toBe(2);
  });
});

describe("chiffrement AES-256-GCM", () => {
  const keyring = parseKeyring({ ENCRYPTION_KEY_V1: key() });

  it("aller-retour, accents compris", () => {
    const sealed = encrypt("+2290197000081 · Hôtel", keyring, "phone");
    expect(isEncrypted(sealed)).toBe(true);
    expect(sealed.startsWith("enc:v1:")).toBe(true);
    expect(sealed).not.toContain("0197000081");
    expect(decrypt(sealed, keyring, "phone")).toBe("+2290197000081 · Hôtel");
  });

  it("donne un chiffré différent à chaque fois (iv aléatoire)", () => {
    expect(encrypt("même valeur", keyring, "phone")).not.toBe(encrypt("même valeur", keyring, "phone"));
  });

  it("détecte toute altération", () => {
    const sealed = encrypt("secret", keyring, "phone");
    const [, version, payload] = sealed.split(":");
    const bytes = Buffer.from(payload!, "base64url");
    bytes[14] = bytes[14]! ^ 0x01; // un bit du texte chiffré
    const tampered = `enc:${version}:${bytes.toString("base64url")}`;
    expect(() => decrypt(tampered, keyring, "phone")).toThrow(DecryptionError);
  });

  it("refuse un chiffré déplacé vers un autre champ", () => {
    const sealed = encrypt("Jean KOUASSI", keyring, "holderName");
    expect(() => decrypt(sealed, keyring, "phone")).toThrow(DecryptionError);
  });

  it("refuse une autre clé", () => {
    const other = parseKeyring({ ENCRYPTION_KEY_V1: key() });
    expect(() => decrypt(encrypt("x", keyring, "phone"), other, "phone")).toThrow(DecryptionError);
  });

  it("rotation : l'ancienne version reste lisible, la nouvelle sert à chiffrer", () => {
    const v1 = keyring.keys.get(1)!.toString("base64");
    const rotated = parseKeyring({ ENCRYPTION_KEY_V1: v1, ENCRYPTION_KEY_V2: key() });
    const old = encrypt("ancien", keyring, "body");
    expect(decrypt(old, rotated, "body")).toBe("ancien");
    expect(needsReencryption(old, rotated)).toBe(true);
    const fresh = encrypt("nouveau", rotated, "body");
    expect(fresh.startsWith("enc:v2:")).toBe(true);
    expect(needsReencryption(fresh, rotated)).toBe(false);
  });

  it("signale une version de clé absente", () => {
    const v2Only = parseKeyring({ ENCRYPTION_KEY_V2: key() });
    expect(() => decrypt(encrypt("x", keyring, "phone"), v2Only, "phone")).toThrow(/v1 absente/);
  });
});

describe("empreintes, jetons, codes", () => {
  const k = randomBytes(32);

  it("index aveugle : stable, et différent selon le domaine", () => {
    expect(blindIndex("+2290197000081", k, "phone")).toBe(blindIndex("+2290197000081", k, "phone"));
    expect(blindIndex("+2290197000081", k, "phone")).not.toBe(blindIndex("+2290197000081", k, "contact:whatsapp"));
    expect(blindIndex("+2290197000081", k, "phone")).not.toContain("0197000081");
  });

  it("jetons : au moins 128 bits, et seule l'empreinte est stockable", () => {
    expect(() => randomToken(8)).toThrow(RangeError);
    const token = randomToken();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toBe(hashToken(token));
  });

  it("codes : 6 chiffres, vérification liée au contexte", () => {
    const code = generateOtp();
    expect(code).toMatch(/^[0-9]{6}$/);
    const stored = hashOtp(code, k, "email:abc");
    expect(verifyOtp(code, stored, k, "email:abc")).toBe(true);
    expect(verifyOtp(` ${code} `, stored, k, "email:abc")).toBe(true);
    expect(verifyOtp(code, stored, k, "email:autre")).toBe(false);
    expect(verifyOtp(code === "000000" ? "000001" : "000000", stored, k, "email:abc")).toBe(false);
  });

  it("comparaison à temps constant", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("extension Prisma : logique de chiffrement des champs", () => {
  const keyring = parseKeyring({ ENCRYPTION_KEY_V1: key() });
  const enc = (value: string, field: string) => encrypt(value, keyring, field);
  const dec = (value: string, field: string) => decrypt(value, keyring, field);

  it("chiffre les champs sensibles d'une création, sans modifier l'objet reçu", () => {
    const args = { data: { phone: "+2290197000081", phoneHash: "h", displayName: "Jean" } };
    const sealed = sealArgs("User", "create", args, enc) as typeof args;
    expect(args.data.phone).toBe("+2290197000081");
    expect(isEncrypted(sealed.data.phone)).toBe(true);
    expect(sealed.data.displayName).toBe("Jean");
    expect(dec(sealed.data.phone, "phone")).toBe("+2290197000081");
  });

  it("gère createMany, upsert et la forme { set }", () => {
    const many = sealArgs("Contact", "createMany", { data: [{ address: "a" }, { address: "b" }] }, enc) as {
      data: { address: string }[];
    };
    expect(many.data.every((row) => isEncrypted(row.address))).toBe(true);

    const upsert = sealArgs(
      "ServiceAccount",
      "upsert",
      { where: { id: "1" }, create: { identifiers: "{}", holderName: null }, update: { holderName: { set: "X" } } },
      enc,
    ) as { create: { identifiers: string; holderName: null }; update: { holderName: { set: string } } };
    expect(isEncrypted(upsert.create.identifiers)).toBe(true);
    expect(upsert.create.holderName).toBeNull();
    expect(isEncrypted(upsert.update.holderName.set)).toBe(true);
  });

  it("ne rechiffre pas une valeur déjà chiffrée", () => {
    const already = enc("+2290197000081", "phone");
    const sealed = sealArgs("User", "update", { where: { id: "1" }, data: { phone: already } }, enc) as {
      data: { phone: string };
    };
    expect(sealed.data.phone).toBe(already);
  });

  it("refuse un champ sensible en clair dans une écriture imbriquée", () => {
    const args = { data: { phone: "+2290197000081", contacts: { create: { address: "+2290197000081" } } } };
    expect(() => sealArgs("User", "create", args, enc)).toThrow(EncryptedFieldMisuseError);
  });

  it("accepte une écriture imbriquée déjà chiffrée", () => {
    const args = { data: { phone: "x", contacts: { create: { address: enc("+229", "address") } } } };
    expect(() => sealArgs("User", "create", args, enc)).not.toThrow();
  });

  it("refuse un filtre sur un champ chiffré, même imbriqué", () => {
    expect(() => sealArgs("User", "findFirst", { where: { phone: "+229" } }, enc)).toThrow(/phoneHash/);
    expect(() => assertNoEncryptedFilter({ OR: [{ user: { is: { phone: "+229" } } }] })).toThrow(
      EncryptedFieldMisuseError,
    );
    expect(() => sealArgs("User", "findFirst", { where: { phoneHash: "h" } }, enc)).not.toThrow();
  });

  it("laisse passer les modèles sans champ chiffré", () => {
    const args = { where: { code: "SBEE" }, data: { label: "SBEE – Électricité" } };
    expect(sealArgs("Provider", "update", args, enc)).toEqual(args);
  });

  it("déchiffre les résultats à toute profondeur (include)", () => {
    const createdAt = new Date();
    const result = [
      {
        id: "u1",
        phone: enc("+2290197000081", "phone"),
        createdAt,
        contacts: [{ address: enc("+2290197000082", "address"), label: "Moi" }],
      },
    ];
    const opened = openResult(result, dec);
    expect(opened[0]!.phone).toBe("+2290197000081");
    expect(opened[0]!.contacts[0]!.address).toBe("+2290197000082");
    expect(opened[0]!.createdAt).toBe(createdAt);
  });
});

describe("schéma : noms des champs chiffrés", () => {
  // L'extension reconnaît un champ chiffré par son NOM seul (filtres, lectures imbriquées) :
  // ce nom ne doit exister que dans le modèle qui le chiffre (d'où StaffUser.workEmail).
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- chemin fixe du dépôt, sans entrée extérieure
  const schema = readFileSync(fileURLToPath(new URL("../../prisma/schema.prisma", import.meta.url)), "utf8");
  const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name = "", body = ""]) => ({
    name,
    fields: body
      .split(/\r?\n/)
      .map((line) => /^\s+(\w+)\s+\S/.exec(line)?.[1])
      .filter((field): field is string => Boolean(field)),
  }));

  it.each(Object.entries(ENCRYPTED_FIELDS).flatMap(([model, fields]) => fields.map((field) => [model, field])))(
    "%s.%s existe et son nom n'apparaît dans aucun autre modèle",
    (model, field) => {
      const owners = models.filter((m) => m.fields.includes(field)).map((m) => m.name);
      expect(owners).toEqual([model]);
    },
  );
});
