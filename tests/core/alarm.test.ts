/**
 * Réveil automatique (étape 9 quater, partie 2) : les tâches du worker sans worker, une seule fois chacune,
 * rattrapées après un passage manqué ou un échec, dans un temps limité.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ALARM_LOCK_MS, ALARM_ORDER, ALARM_SYNC_BUDGET_MS, ALARM_TASK_BUDGET_MS, type AlarmDeps, isTaskDue, runAlarm } from "@/core/automation";
import { createMemoryAlarmStore } from "@/core/automation/alarm-memory-store";
import { JOB_CATALOG, JOB_NAMES, type JobName, type JobQueue, queueSummary, withAlarm } from "@/core/ops";

let now: Date;
let alarm: ReturnType<typeof createMemoryAlarmStore>;
let calls: string[];
let worker: boolean;
let due: Array<{ accountId: string; providerCode: string }>;
let onRun: (name: JobName, data: unknown) => void | Promise<void>;
let deps: AlarmDeps;

beforeEach(() => {
  now = new Date("2026-12-14T06:45:00Z"); // 7 h 45 au Bénin
  alarm = createMemoryAlarmStore();
  calls = [];
  worker = false;
  due = [];
  onRun = () => undefined;
  deps = {
    store: alarm.store,
    now: () => now,
    workerRunning: async () => worker,
    cronOf: (name) => JOB_CATALOG[name].cron,
    async run(name, data, ctx) {
      calls.push(name === "sync-account" ? `sync:${(data as { accountId: string }).accountId}` : name);
      await onRun(name, data);
      if (name === "plan-sync") for (const account of due) await ctx.enqueueSync(account);
      return { processed: 1 };
    },
  };
});
const at = (iso: string) => void (now = new Date(iso));

describe("tâches dues", () => {
  it("toutes les tâches planifiées du worker sont faites par le réveil", () => {
    expect([...ALARM_ORDER].sort()).toEqual(JOB_NAMES.filter((n) => JOB_CATALOG[n].cron !== null).sort());
  });

  it("due si son horaire est passé depuis le dernier succès", () => {
    const success = new Date("2026-12-14T06:45:02Z");
    expect(isTaskDue("*/15 * * * *", null, success)).toBe(true);
    expect(isTaskDue("*/15 * * * *", success, new Date("2026-12-14T06:59:59Z"))).toBe(false);
    expect(isTaskDue("*/15 * * * *", success, new Date("2026-12-14T07:00:01Z"))).toBe(true);
    // 7 h 30 au Bénin = 6 h 30 UTC.
    expect(isTaskDue("30 7 * * *", success, new Date("2026-12-15T06:15:00Z"))).toBe(false);
    expect(isTaskDue("30 7 * * *", success, new Date("2026-12-15T06:30:00Z"))).toBe(true);
  });

  it("premier passage : tout ; le suivant : seulement ce qui est dû ; le lendemain : les rappels du jour", async () => {
    expect(await runAlarm(deps)).toMatchObject({ status: "done", failed: [], postponed: [] });
    expect(calls).toEqual([...ALARM_ORDER]);
    calls.length = 0;
    at("2026-12-14T07:00:01Z");
    await runAlarm(deps);
    expect(calls).toContain("dispatch-notifications");
    expect(calls).not.toContain("daily-reminders");
    expect(calls).not.toContain("retention-purge");
    calls.length = 0;
    at("2026-12-15T09:00:00Z"); // une nuit et un matin sans réveil : rattrapés en une fois
    await runAlarm(deps);
    expect(calls.filter((c) => c === "daily-reminders")).toHaveLength(1);
    expect(calls.indexOf("daily-reminders")).toBeLessThan(calls.indexOf("dispatch-notifications"));
  });

  it("une tâche en échec n'arrête pas les autres, et repart au passage suivant", async () => {
    onRun = (name) => {
      if (name === "daily-reminders") throw new Error("base lente");
    };
    expect(await runAlarm(deps)).toMatchObject({ failed: ["daily-reminders"] });
    expect(calls).toContain("dispatch-notifications");
    expect(alarm.tasks.get("daily-reminders")).toMatchObject({ error: "base lente", succeededAt: null });
    onRun = () => undefined;
    calls.length = 0;
    at("2026-12-14T07:00:00Z");
    await runAlarm(deps);
    expect(calls).toContain("daily-reminders");
    expect(alarm.tasks.get("daily-reminders")).toMatchObject({ error: null });
  });
});

describe("un seul à la fois", () => {
  it("deux passages en même temps : le second ne fait rien", async () => {
    const [a, b] = await Promise.all([runAlarm(deps), runAlarm(deps)]);
    expect([a.status, b.status].sort()).toEqual(["busy", "done"]);
    expect(calls.filter((c) => c === "dispatch-notifications")).toHaveLength(1);
  });

  it("un passage tué en route libère la place, et ne gêne pas le suivant s'il revient", async () => {
    const killedAt = now;
    expect(await alarm.store.acquire(killedAt, new Date(killedAt.getTime() + ALARM_LOCK_MS))).toBe(true);
    expect(await runAlarm(deps)).toEqual({ status: "busy" });
    now = new Date(killedAt.getTime() + ALARM_LOCK_MS + 1);
    expect(await alarm.store.acquire(now, new Date(now.getTime() + ALARM_LOCK_MS))).toBe(true);
    await alarm.store.release(killedAt, now, {});
    expect(await runAlarm(deps)).toEqual({ status: "busy" });
  });

  it("le worker tourne : rien ; il s'arrête : le réveil reprend", async () => {
    worker = true;
    expect(await runAlarm(deps)).toEqual({ status: "worker" });
    expect(calls).toEqual([]);
    worker = false;
    expect(await runAlarm(deps)).toMatchObject({ status: "done" });
  });
});

describe("temps limité", () => {
  it("vérifications : ce qui ne tient pas attend le passage suivant ; une panne n'arrête pas les autres", async () => {
    due = ["a1", "a2", "a3", "a4"].map((accountId) => ({ accountId, providerCode: "SONEB" }));
    onRun = (name, data) => {
      if (name !== "sync-account") return;
      now = new Date(now.getTime() + 13_000);
      if ((data as { accountId: string }).accountId === "a1") throw new Error("panne");
    };
    await runAlarm(deps);
    expect(calls.filter((c) => c.startsWith("sync:"))).toEqual(["sync:a1", "sync:a2", "sync:a3"]);
    expect(ALARM_SYNC_BUDGET_MS).toBeLessThan(4 * 13_000);
    expect(alarm.tasks.get("sync-account")?.result).toEqual({ processed: 3, failed: 1, postponed: 1 });
  });

  it("une tâche très longue : les suivantes restent dues", async () => {
    onRun = (name) => {
      if (name === "dispatch-notifications") now = new Date(now.getTime() + ALARM_TASK_BUDGET_MS);
    };
    const report = await runAlarm(deps);
    expect(report).toMatchObject({ status: "done", postponed: ALARM_ORDER.slice(ALARM_ORDER.indexOf("dispatch-notifications") + 1) });
    onRun = () => undefined;
    calls.length = 0;
    now = new Date(now.getTime() + 15 * 60_000);
    await runAlarm(deps);
    expect(calls).toContain("plan-sync");
  });
});

describe("page « Tâches » sans worker", () => {
  const empty: JobQueue = {
    overview: async () => null,
    failures: async () => [],
    waiting: async () => [],
    send: async () => {
      throw new Error("pas de worker");
    },
    retry: async () => false,
    cancel: async () => false,
  };

  it("montre le réveil et ses tâches ; arrêté après deux passages manqués", async () => {
    const queue = withAlarm(empty, alarm.store, () => now);
    expect((await queueSummary(queue, now)).worker.status).toBe("never");
    onRun = (name) => {
      if (name === "support-sla") throw new Error("panne");
    };
    await runAlarm(deps);
    const summary = await queueSummary(queue, now);
    expect(summary.worker).toMatchObject({ status: "running", by: "alarm" });
    expect(summary.queues.find((q) => q.name === "support-sla")).toMatchObject({ failed: 1, last: { state: "failed", error: "panne" } });
    now = new Date(now.getTime() + 40 * 60_000);
    expect((await queueSummary(queue, now)).worker.status).toBe("never");
  });

  it("« Lancer » : la tâche part au réveil suivant, sans attendre son horaire", async () => {
    const queue = withAlarm(empty, alarm.store, () => now);
    await runAlarm(deps);
    expect(await queue.send("retention-purge")).toBe(true);
    calls.length = 0;
    at("2026-12-14T07:00:00Z");
    await runAlarm(deps);
    expect(calls).toContain("retention-purge");
  });

  it("le worker tourne : c'est sa file qui répond", async () => {
    await runAlarm(deps);
    const live = withAlarm({ ...empty, overview: async () => ({ queues: [], lastActivityAt: now }), send: async () => true }, alarm.store, () => now);
    expect((await queueSummary(live, now)).worker).toEqual({ status: "running", lastActivityAt: now });
    expect(await live.send("retention-purge")).toBe(true);
    expect(alarm.tasks.get("retention-purge")?.succeededAt).not.toBeNull();
  });
});
