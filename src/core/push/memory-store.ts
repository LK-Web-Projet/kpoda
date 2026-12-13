/** Appareils abonnés, en mémoire : tests, et comportement de référence de src/lib/stores/push.ts. */
import type { PushDevice, PushStore } from "./index";

export type MemoryPushDevice = PushDevice & { readonly userId: string; readonly sessionId: string; readonly createdAt: Date; lastSentAt: Date | null };

export function createMemoryPushStore(): PushStore & {
  readonly devices: Map<string, MemoryPushDevice>;
  readonly details: Map<string, boolean>;
} {
  const devices = new Map<string, MemoryPushDevice>();
  const details = new Map<string, boolean>();
  let seq = 0;
  const ofUser = (userId: string) => [...devices.values()].filter((d) => d.userId === userId);
  return {
    devices,
    details,
    async save({ keep, ...input }, now) {
      for (const d of [...devices.values()]) if (d.sessionId === input.sessionId || d.endpoint === input.endpoint) devices.delete(d.id);
      const id = `push_${String(++seq).padStart(4, "0")}`;
      devices.set(id, { ...input, id, createdAt: now, lastSentAt: null });
      const newestFirst = ofUser(input.userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      for (const d of newestFirst.slice(keep)) devices.delete(d.id);
    },
    async ofSession(sessionId) {
      return [...devices.values()].find((d) => d.sessionId === sessionId) ?? null;
    },
    async listForUser(userId) {
      return ofUser(userId);
    },
    async removeForSession(sessionId) {
      for (const d of [...devices.values()]) if (d.sessionId === sessionId) devices.delete(d.id);
    },
    async remove(id) {
      devices.delete(id);
    },
    async markSent(ids, now) {
      for (const id of ids) {
        const device = devices.get(id);
        if (device) device.lastSentAt = now;
      }
    },
    async setDetails(userId, value) {
      details.set(userId, value);
    },
  };
}
