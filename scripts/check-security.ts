/**
 * Vérifie les garde-fous de sécurité sur une vraie base (documentation/pipeline.md, étape 1).
 * Usage : pnpm db:check-security
 *
 * Chaque vérification tourne dans une transaction ANNULÉE à la fin : rien n'est laissé en base.
 * À lancer après chaque `db:deploy` sur un nouvel environnement.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { consume } from "../src/core/security";
import { isEncrypted, phoneIndex } from "../src/lib/crypto";
import { db } from "../src/lib/db";
import { prismaAuditStore, prismaRateLimitStore } from "../src/lib/stores/security";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

class Rollback extends Error {}

/** Exécute `fn` dans une transaction toujours annulée. */
async function inRollback(fn: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await db.$transaction(
      async (tx) => {
        await fn(tx);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 60_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

const results: { ok: boolean; label: string; detail?: string }[] = [];

async function check(label: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    results.push({ ok: true, label, detail: detail ?? undefined });
  } catch (error) {
    results.push({ ok: false, label, detail: error instanceof Error ? error.message.split("\n")[0] : String(error) });
  }
}

async function expectRejected(fn: () => Promise<void>, pattern: RegExp): Promise<string> {
  try {
    await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (pattern.test(message)) return "refusé comme prévu";
    throw new Error(`refusé, mais pour une autre raison : ${message.split("\n")[0]}`);
  }
  throw new Error("ACCEPTÉ alors que la base aurait dû refuser");
}

const testPhone = `+22901${randomBytes(4).readUInt32BE() % 100_000_000}`.padEnd(14, "0");

async function main() {
  await check("Chiffrement automatique : le numéro est illisible en base et lisible par l'application", async () => {
    await inRollback(async (tx) => {
      const user = await tx.user.create({ data: { phone: testPhone, phoneHash: phoneIndex(testPhone) } });
      if (user.phone !== testPhone) throw new Error("valeur relue différente");
      const [raw] = await tx.$queryRaw<{ phone: string }[]>`SELECT "phone" FROM "User" WHERE "id" = ${user.id}`;
      if (!raw || !isEncrypted(raw.phone) || raw.phone.includes(testPhone.slice(-6))) {
        throw new Error("le numéro est stocké en clair");
      }
      const found = await tx.user.findUnique({ where: { phoneHash: phoneIndex(testPhone) } });
      if (found?.phone !== testPhone) throw new Error("recherche par empreinte en échec");
    });
    return "chiffré en base, retrouvé par son empreinte";
  });

  await check("Base : un numéro en clair est refusé (contrainte CHECK)", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          await tx.$executeRaw`INSERT INTO "User" ("id", "phone", "phoneHash") VALUES ('check-clair', ${testPhone}, 'check-clair')`;
        }),
      /User_phone_chiffre|check constraint/i,
    ),
  );

  await check("Base : une adresse email en clair est refusée (contrainte CHECK)", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          await tx.$executeRaw`INSERT INTO "User" ("id", "email", "emailHash") VALUES ('check-email', 'clair@example.com', 'check-email')`;
        }),
      /User_email_chiffre|check constraint/i,
    ),
  );

  await check("Base : le destinataire d'un code en clair est refusé (contrainte CHECK)", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          await tx.$executeRaw`INSERT INTO "AuthToken" ("id", "kind", "channel", "target", "codeHash", "expiresAt") VALUES ('check-jeton', 'login_code', 'email', 'clair@example.com', 'x', NOW())`;
        }),
      /AuthToken_target_chiffre|check constraint/i,
    ),
  );

  await check("Base : les réponses en cours d'une conversation du bot en clair sont refusées (contrainte CHECK)", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          await tx.$executeRaw`INSERT INTO "BotSession" ("phoneHash", "state", "draft", "updatedAt", "expiresAt") VALUES ('check-bot', 'add:field', '{"fields":{}}', NOW(), NOW())`;
        }),
      /BotSession_draft_chiffre|check constraint/i,
    ),
  );

  await check("Application : un filtre sur un champ chiffré est refusé", () =>
    expectRejected(async () => {
      await db.user.findFirst({ where: { phone: testPhone } });
    }, /empreinte/),
  );

  await check("Journal d'audit : l'ajout fonctionne", async () => {
    await inRollback(async (tx) => {
      await prismaAuditStore(tx).append({ action: "security.otp_failed", actorType: "system" });
    });
  });

  await check("Journal d'audit : la modification est refusée", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          const entry = await tx.auditLog.create({ data: { action: "security.otp_failed", actorType: "system" } });
          await tx.auditLog.update({ where: { id: entry.id }, data: { action: "falsifié" } });
        }),
      /ajout seul/,
    ),
  );

  await check("Journal d'audit : la suppression est refusée", () =>
    expectRejected(
      () =>
        inRollback(async (tx) => {
          const entry = await tx.auditLog.create({ data: { action: "security.otp_failed", actorType: "system" } });
          await tx.auditLog.delete({ where: { id: entry.id } });
        }),
      /ajout seul/,
    ),
  );

  await check("Limites de débit : compteur atomique en base (3 par heure)", async () => {
    let outcome = "";
    await inRollback(async (tx) => {
      const store = prismaRateLimitStore(tx);
      const subject = `check-${randomBytes(6).toString("hex")}`;
      const allowed: boolean[] = [];
      for (let i = 0; i < 4; i++) allowed.push((await consume(store, "codeRequestPerPhoneHour", subject)).allowed);
      if (allowed.join() !== "true,true,true,false") throw new Error(`séquence inattendue : ${allowed.join()}`);
      outcome = "3 autorisés, le 4e refusé";
    });
    return outcome;
  });

  await check("Base : les tables sont réservées à l'application", async () => {
    const open = await db.$queryRaw<{ tablename: string }[]>`
      SELECT DISTINCT c.relname AS tablename
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      CROSS JOIN pg_roles r
      WHERE c.relkind IN ('r', 'p', 'v', 'm') AND r.rolname IN ('anon', 'authenticated')
        AND has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE')`;
    if (open.length > 0) throw new Error(`${open.length} table(s) ouverte(s) à un autre rôle`);
  });

  await check("Base : le schéma analytics est fermé aux autres rôles", async () => {
    const open = await db.$queryRaw<{ rolname: string }[]>`
      SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND has_schema_privilege(oid, 'analytics', 'USAGE')`;
    if (open.length > 0) throw new Error(`ouvert à ${open.map((r) => r.rolname).join(", ")}`);
  });

  await check("Base : aucune donnée nominative dans les vues analytics", async () => {
    const columns = await db.$queryRaw<{ view: string; column: string }[]>`
      SELECT table_name::text AS "view", column_name::text AS "column" FROM information_schema.columns
      WHERE table_schema = 'analytics'
        AND column_name ~* '(phone|email|address|label|title|identifiers|reference|holder|hash|raw|body|text|comment|user_?id|account_?id|contact_?id|due_?id|^id$|^name$)'`;
    // events.name et event_archive.name : nom de l'événement (src/core/analytics/events.ts).
    const personal = columns.filter((c) => !(c.column === "name" && c.view.startsWith("event")));
    if (personal.length > 0) throw new Error(personal.map((c) => `${c.view}.${c.column}`).join(", "));
  });

  for (const { ok, label, detail } of results) {
    console.log(`${ok ? "✅" : "❌"} ${label}${detail ? ` — ${detail}` : ""}`);
  }
  const failed = results.filter((result) => !result.ok).length;
  console.log(failed ? `\n${failed} vérification(s) en échec.` : "\nTous les garde-fous sont en place.");
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((error) => {
    console.error("[check-security] Échec :", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
