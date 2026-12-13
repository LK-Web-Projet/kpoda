/** État du réveil en mémoire : tests, et comportement de référence de src/lib/stores/alarm.ts. */
import type { AlarmStore, TaskRecord } from "./alarm";

export function createMemoryAlarmStore(tokenHash: string | null = "h:secret") {
  const tasks = new Map<string, TaskRecord>();
  let lockedUntil: Date | null = null;
  let lastPass: Date | null = null;
  const store: AlarmStore = {
    tokenHash: async () => tokenHash,
    async acquire(now, until) {
      if (lockedUntil && lockedUntil > now) return false;
      lockedUntil = until;
      lastPass = now;
      return true;
    },
    async release(startedAt) {
      // Un passage trop long a pu perdre sa place : il ne libère pas celle du suivant.
      if (lastPass?.getTime() === startedAt.getTime()) lockedUntil = null;
    },
    tasks: async () => [...tasks.values()],
    async record(task) {
      const ok = "result" in task;
      tasks.set(task.name, {
        name: task.name,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        succeededAt: ok ? task.startedAt : (tasks.get(task.name)?.succeededAt ?? null),
        result: ok ? task.result : null,
        error: ok ? null : task.error,
      });
    },
    lastPassAt: async () => lastPass,
    async request(name) {
      const task = tasks.get(name);
      if (task) tasks.set(name, { ...task, succeededAt: null });
    },
  };
  return { store, tasks };
}
