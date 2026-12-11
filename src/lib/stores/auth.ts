/**
 * Stockage PostgreSQL de l'authentification (contrat : src/core/auth/types.ts).
 * Comportement de référence : src/core/auth/memory-store.ts, couvert par tests/core/auth.test.ts.
 *
 * Les opérations « une seule fois » (consommer un jeton, confirmer une connexion WhatsApp)
 * passent par `updateMany` avec la condition dans le `where` : atomiques côté base, sans course
 * possible entre deux requêtes simultanées.
 */
import "server-only";
import {
  type AccountUser,
  type AuthMethod,
  type AuthStore,
  type AuthTokenRecord,
  DuplicateAccountError,
  type SessionRecord,
  type TokenChannel,
  type TokenKind,
  TOKEN_KINDS,
} from "@/core/auth/types";
import type { ConsentPurpose, ConsentStore } from "@/core/consent";
import type { BlocklistWriter } from "@/core/security";
import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// Liste unique, venue du noyau (TOKEN_KINDS) : une sorte de preuve ajoutée est relue partout.
// Avant, une copie locale oubliait site_link : le lien « Ouvrir le site » du bot était refusé en base.
const TOKEN_CHANNELS: readonly TokenChannel[] = ["email", "whatsapp"];

type TokenRow = {
  id: string;
  kind: string;
  channel: string;
  targetHash: string | null;
  target: string | null;
  codeHash: string;
  browserHash: string | null;
  device: string | null;
  userId: string | null;
  confirmedAt: Date | null;
  attempts: number;
  expiresAt: Date;
  usedAt: Date | null;
};

function toToken(row: TokenRow | null): AuthTokenRecord | null {
  if (!row) return null;
  // Une valeur inattendue (ex. contact_invite) n'est jamais traitée comme une preuve de connexion.
  if (!(TOKEN_KINDS as readonly string[]).includes(row.kind) || !TOKEN_CHANNELS.includes(row.channel as TokenChannel)) {
    return null;
  }
  return { ...row, kind: row.kind as TokenKind, channel: row.channel as TokenChannel };
}

const USER_SELECT = { id: true, status: true, displayName: true, deletedAt: true } as const;
const SESSION_SELECT = {
  id: true,
  userId: true,
  method: true,
  device: true,
  lastSeenAt: true,
  expiresAt: true,
  createdAt: true,
} as const;

type AuthDb = Pick<Db, "$transaction" | "authToken" | "user" | "authIdentity" | "session">;

export function prismaAuthStore(db: AuthDb): AuthStore {
  return {
    // ── Preuves de connexion ──
    async createToken(data) {
      const row = await db.authToken.create({
        data: {
          kind: data.kind,
          channel: data.channel,
          targetHash: data.targetHash ?? null,
          target: data.target ?? null,
          codeHash: data.codeHash,
          browserHash: data.browserHash ?? null,
          device: data.device ?? null,
          userId: data.userId ?? null,
          expiresAt: data.expiresAt,
        },
      });
      const token = toToken(row);
      if (!token) throw new Error("Jeton de connexion invalide après création.");
      return token;
    },
    async findToken(id) {
      return toToken(await db.authToken.findUnique({ where: { id } }));
    },
    async findOpenWaLoginByCode(codeHash, now) {
      return toToken(
        await db.authToken.findFirst({
          where: { kind: "wa_login", codeHash, usedAt: null, targetHash: null, expiresAt: { gt: now } },
        }),
      );
    },
    async findWaLoginByBrowser(browserHash) {
      return toToken(
        await db.authToken.findFirst({ where: { kind: "wa_login", browserHash }, orderBy: { createdAt: "desc" } }),
      );
    },
    async recordFailedAttempt(id) {
      const row = await db.authToken.update({
        where: { id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      return row.attempts;
    },
    async consumeToken(id, now) {
      const { count } = await db.authToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: now } });
      return count === 1;
    },
    async revokeOpenTokens(kind, targetHash, now) {
      await db.authToken.updateMany({ where: { kind, targetHash, usedAt: null }, data: { usedAt: now } });
    },
    async attachWaSender(id, sender, now) {
      const { count } = await db.authToken.updateMany({
        where: { id, kind: "wa_login", usedAt: null, targetHash: null, expiresAt: { gt: now } },
        data: { targetHash: sender.targetHash, target: sender.target },
      });
      return count === 1;
    },
    async confirmWaLogin(id, userId, now) {
      const { count } = await db.authToken.updateMany({
        where: { id, kind: "wa_login", usedAt: null, confirmedAt: null, expiresAt: { gt: now } },
        data: { userId, confirmedAt: now },
      });
      return count === 1;
    },
    async findOpenPhoneVerifyByCode(codeHash, now) {
      return toToken(
        await db.authToken.findFirst({
          where: { kind: "phone_verify", codeHash, usedAt: null, targetHash: null, expiresAt: { gt: now } },
        }),
      );
    },
    async findLatestPhoneVerify(userId) {
      return toToken(
        await db.authToken.findFirst({ where: { kind: "phone_verify", userId }, orderBy: { createdAt: "desc" } }),
      );
    },
    async attachPhoneVerifySender(id, sender, now) {
      const { count } = await db.authToken.updateMany({
        where: { id, kind: "phone_verify", usedAt: null, targetHash: null, expiresAt: { gt: now } },
        data: { targetHash: sender.targetHash, target: sender.target },
      });
      return count === 1;
    },

    // ── Comptes ──
    async findUser(userId) {
      return db.user.findUnique({ where: { id: userId }, select: USER_SELECT });
    },
    async findUserIdByIdentity(method, subjectHash) {
      const row = await db.authIdentity.findUnique({
        where: { method_subjectHash: { method, subjectHash } },
        select: { userId: true },
      });
      return row?.userId ?? null;
    },
    async findUserIdByEmailHash(emailHash) {
      return (await db.user.findUnique({ where: { emailHash }, select: { id: true } }))?.id ?? null;
    },
    async findUserIdByPhoneHash(phoneHash) {
      return (await db.user.findUnique({ where: { phoneHash }, select: { id: true } }))?.id ?? null;
    },
    async createUser(data) {
      try {
        const row = await db.user.create({
          data: {
            signupChannel: data.signupChannel,
            displayName: data.displayName ?? null,
            email: data.email?.value ?? null,
            emailHash: data.email?.hash ?? null,
            emailVerifiedAt: data.email?.verifiedAt ?? null,
            phone: data.phone?.value ?? null,
            phoneHash: data.phone?.hash ?? null,
            phoneVerifiedAt: data.phone?.verifiedAt ?? null,
          },
          select: { id: true },
        });
        return row.id;
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateAccountError("Compte déjà existant");
        throw error;
      }
    },
    async markEmailVerified(userId, now) {
      await db.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } });
    },
    async markPhoneVerified(userId, now) {
      await db.user.updateMany({ where: { id: userId, phoneVerifiedAt: null }, data: { phoneVerifiedAt: now } });
    },
    async setVerifiedPhone(userId, phone, now) {
      try {
        await db.$transaction([
          db.user.update({ where: { id: userId }, data: { phone: phone.value, phoneHash: phone.hash, phoneVerifiedAt: now } }),
          // L'ancien numéro ne permet plus de se connecter à ce compte.
          db.authIdentity.deleteMany({ where: { userId, method: "whatsapp", subjectHash: { not: phone.hash } } }),
        ]);
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateAccountError("Numéro déjà rattaché");
        throw error;
      }
    },
    async setVerifiedEmail(userId, email, now) {
      try {
        await db.$transaction([
          db.user.update({ where: { id: userId }, data: { email: email.value, emailHash: email.hash, emailVerifiedAt: now } }),
          // L'ancienne adresse ne permet plus de se connecter à ce compte (Google, lui, reste).
          db.authIdentity.deleteMany({ where: { userId, method: "email", subjectHash: { not: email.hash } } }),
        ]);
      } catch (error) {
        if (isUniqueViolation(error)) throw new DuplicateAccountError("Adresse déjà rattachée");
        throw error;
      }
    },
    async upsertIdentity(userId, method: AuthMethod, subjectHash, now) {
      const where = { method_subjectHash: { method, subjectHash } };
      const existing = await db.authIdentity.findUnique({ where, select: { userId: true } });
      if (existing) {
        if (existing.userId !== userId) throw new DuplicateAccountError("Identité rattachée à un autre compte");
        await db.authIdentity.update({ where, data: { lastUsedAt: now } });
        return;
      }
      try {
        await db.authIdentity.create({ data: { userId, method, subjectHash, createdAt: now, lastUsedAt: now } });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Créée au même instant par une autre requête : acceptable si c'est le même compte.
        const again = await db.authIdentity.findUnique({ where, select: { userId: true } });
        if (again?.userId !== userId) throw new DuplicateAccountError("Identité rattachée à un autre compte");
      }
    },

    // ── Sessions ──
    async createSession(data) {
      return db.session.create({
        data: {
          tokenHash: data.tokenHash,
          userId: data.userId,
          method: data.method,
          device: data.device,
          ipHash: data.ipHash,
          lastSeenAt: data.now,
          createdAt: data.now,
          expiresAt: data.expiresAt,
        },
        select: SESSION_SELECT,
      });
    },
    async findSessionByTokenHash(tokenHash) {
      const row = await db.session.findUnique({
        where: { tokenHash },
        select: { ...SESSION_SELECT, user: { select: USER_SELECT } },
      });
      if (!row) return null;
      const { user, ...session } = row;
      return { session: session satisfies SessionRecord, user: user satisfies AccountUser };
    },
    async extendSession(id, lastSeenAt, expiresAt) {
      await db.session.updateMany({ where: { id }, data: { lastSeenAt, expiresAt } });
    },
    async deleteSession(id) {
      await db.session.deleteMany({ where: { id } });
    },
    async deleteUserSession(userId, sessionId) {
      const { count } = await db.session.deleteMany({ where: { id: sessionId, userId } });
      return count === 1;
    },
    async listSessions(userId, now) {
      return db.session.findMany({
        where: { userId, expiresAt: { gt: now } },
        select: SESSION_SELECT,
        orderBy: { lastSeenAt: "desc" },
        take: 50,
      });
    },
  };
}

/** Blocage temporaire : la date de fin la plus lointaine l'emporte ; un blocage définitif reste définitif. */
export function prismaBlocklistWriter(db: Pick<Db, "blockedIdentity">): BlocklistWriter {
  return {
    async block(type, valueHash, until, reason) {
      const where = { type_valueHash: { type, valueHash } };
      const existing = await db.blockedIdentity.findUnique({ where, select: { until: true } });
      if (existing && (existing.until === null || existing.until.getTime() >= until.getTime())) return;
      await db.blockedIdentity.upsert({
        where,
        create: { type, valueHash, until, reason },
        update: { until, reason },
      });
    },
  };
}

export function prismaConsentStore(db: Pick<Db, "consentRecord">): ConsentStore {
  return {
    async latest(userId, purposes) {
      const rows = await Promise.all(
        purposes.map((purpose) =>
          db.consentRecord.findFirst({
            where: { userId, purpose },
            orderBy: { createdAt: "desc" },
            select: { purpose: true, version: true, granted: true },
          }),
        ),
      );
      return rows.flatMap((row) => (row ? [{ ...row, purpose: row.purpose as ConsentPurpose }] : []));
    },
    async append(userId, choices, channel) {
      await db.consentRecord.createMany({
        data: choices.map((c) => ({ userId, purpose: c.purpose, version: c.version, granted: c.granted, channel })),
      });
    },
  };
}
