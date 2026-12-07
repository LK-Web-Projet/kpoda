/** Mémoire des conversations en mémoire vive : implémentation de référence (tests). */
import type { BotSession, BotSessionStore } from "./types";

export type MemoryBotSessionStore = BotSessionStore & {
  readonly sessions: Map<string, BotSession & { windowEndsAt: Date }>;
  /** Conversation reprise par un conseiller (étape 9). */
  setMode(phoneHash: string, mode: BotSession["mode"]): void;
};

export function createMemoryBotSessionStore(): MemoryBotSessionStore {
  const sessions = new Map<string, BotSession & { windowEndsAt: Date }>();
  return {
    sessions,
    async get(phoneHash) {
      const s = sessions.get(phoneHash);
      return s ? { state: s.state, draft: s.draft, mode: s.mode, expiresAt: s.expiresAt } : null;
    },
    async save(phoneHash, session, windowEndsAt) {
      sessions.set(phoneHash, { ...session, mode: sessions.get(phoneHash)?.mode ?? "bot", windowEndsAt });
    },
    setMode(phoneHash, mode) {
      const s = sessions.get(phoneHash);
      if (s) sessions.set(phoneHash, { ...s, mode });
    },
  };
}
