/**
 * Mémoire des conversations du bot dans PostgreSQL (contrat : src/core/bot/types.ts).
 * Comportement de référence : src/core/bot/memory-store.ts, couvert par tests/core/bot.test.ts.
 * `draft` est chiffré par l'extension Prisma (src/lib/crypto/fields.ts) : une référence peut s'y trouver.
 */
import "server-only";
import type { BotDraft, BotSessionStore, BotState } from "@/core/bot";
import type { Db } from "@/lib/db";

const STATES: ReadonlySet<string> = new Set<BotState>([
  "idle",
  "signup:terms",
  "signup:name",
  "terms",
  "add:provider",
  "add:field",
  "add:confirm",
  "add:label",
  "add:amount",
  "add:date",
  "add:frequency",
  "contact:label",
  "contact:way",
  "contact:address",
  "settings:day",
  "settings:hour",
  "support:message",
  "delete:confirm",
]);

function readDraft(value: string | null): BotDraft {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as BotDraft) : {};
  } catch {
    return {};
  }
}

export function prismaBotSessionStore(db: Pick<Db, "botSession">): BotSessionStore {
  return {
    async get(phoneHash) {
      const row = await db.botSession.findUnique({
        where: { phoneHash },
        select: { state: true, draft: true, mode: true, expiresAt: true },
      });
      if (!row) return null;
      return {
        // Étape inconnue (ancienne version du bot) : on repart du menu.
        state: STATES.has(row.state) ? (row.state as BotState) : "idle",
        draft: readDraft(row.draft),
        mode: row.mode === "human" ? "human" : "bot",
        expiresAt: row.expiresAt,
      };
    },
    async save(phoneHash, session, windowEndsAt) {
      const draft = Object.keys(session.draft).length > 0 ? JSON.stringify(session.draft) : null;
      // Le bot répond : il a la main (une reprise par un conseiller expirée est close ici).
      const data = { mode: "bot", state: session.state, draft, expiresAt: session.expiresAt, windowEndsAt };
      await db.botSession.upsert({ where: { phoneHash }, create: { phoneHash, ...data }, update: data });
    },
    async handOver(phoneHash, until) {
      const data = { mode: "human", state: "idle", draft: null, expiresAt: until };
      await db.botSession.upsert({ where: { phoneHash }, create: { phoneHash, ...data }, update: data });
    },
    async openWindow(phoneHash, windowEndsAt) {
      await db.botSession.updateMany({ where: { phoneHash }, data: { windowEndsAt } });
    },
    async release(phoneHash) {
      await db.botSession.updateMany({ where: { phoneHash, mode: "human" }, data: { mode: "bot" } });
    },
    async windowOpen(phoneHash, now) {
      const row = await db.botSession.findUnique({ where: { phoneHash }, select: { windowEndsAt: true } });
      return row?.windowEndsAt != null && row.windowEndsAt.getTime() > now.getTime();
    },
  };
}
