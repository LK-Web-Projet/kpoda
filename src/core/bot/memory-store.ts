/** Mémoire des conversations en mémoire vive : implémentation de référence (tests). */
import type { BotSession, BotSessionStore } from "./types";

export type MemoryBotSessionStore = BotSessionStore & {
  readonly sessions: Map<string, BotSession & { windowEndsAt: Date }>;
  /** Le back-office rend la main au bot (ou la reprend) : étape 9. */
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
      sessions.set(phoneHash, { ...session, mode: "bot", windowEndsAt });
    },
    async handOver(phoneHash, until) {
      const s = sessions.get(phoneHash);
      sessions.set(phoneHash, {
        state: "idle",
        draft: {},
        mode: "human",
        expiresAt: until,
        windowEndsAt: s?.windowEndsAt ?? until,
      });
    },
    async openWindow(phoneHash, windowEndsAt) {
      const s = sessions.get(phoneHash);
      if (s) sessions.set(phoneHash, { ...s, windowEndsAt });
    },
    async release(phoneHash) {
      const s = sessions.get(phoneHash);
      if (s?.mode === "human") sessions.set(phoneHash, { ...s, mode: "bot" });
    },
    async windowOpen(phoneHash, now) {
      const s = sessions.get(phoneHash);
      return s !== undefined && s.windowEndsAt.getTime() > now.getTime();
    },
    setMode(phoneHash, mode) {
      const s = sessions.get(phoneHash);
      if (s) sessions.set(phoneHash, { ...s, mode });
    },
  };
}
