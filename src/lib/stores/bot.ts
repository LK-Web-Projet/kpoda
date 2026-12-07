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
      const data = { state: session.state, draft, expiresAt: session.expiresAt, windowEndsAt };
      // Le mode (bot / conseiller) n'est jamais changé ici : c'est l'affaire du back-office.
      await db.botSession.upsert({ where: { phoneHash }, create: { phoneHash, ...data }, update: data });
    },
  };
}
