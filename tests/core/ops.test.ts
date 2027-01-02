import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryTracker } from "@/core/analytics";
import { ConflictError, ForbiddenError, RateLimitedError, ValidationError } from "@/core/errors";
import {
  attentionItems,
  cancelJob,
  channelSummary,
  customerProviderState,
  DEFAULT_SETTINGS,
  getDashboard,
  getJobBoard,
  getNotificationBoard,
  getProviderPage,
  healthVerdict,
  isProviderTrouble,
  JOB_CATALOG,
  JOB_NAMES,
  type JobQueue,
  listProviders,
  nextRun,
  type NotificationRow,
  type NotificationStat,
  type OpsDeps,
  type OpsStore,
  parseSettings,
  type ProviderRow,
  type QueueRow,
  rearmBreaker,
  resendNotification,
  retryJob,
  runJobNow,
  type RunStat,
  testReference,
  updateProvider,
  setInstallCampaign,
  updateSetting,
} from "@/core/ops";
import type { HttpResult } from "@/core/providers";
import { findProvider } from "@/core/providers/registry";
import { type AuditEntry, createMemoryRateLimitStore } from "@/core/security";
import type { StaffActor } from "@/core/staff";
import { type ServiceDeps, settledNotificationsHeld } from "@/core/use-cases";
import { createMemoryServiceStore } from "@/core/use-cases/memory-store";

// ─── Banc d'essai (données fictives) ───

const NOW = new Date("2026-12-12T10:00:00Z");
const CTX = { ipHash: "ip-test" };
const ADMIN: StaffActor = { id: "staff_admin", role: "ADMIN" };
const SUPPORT: StaffActor = { id: "staff_support", role: "SUPPORT" };
const ANALYST: StaffActor = { id: "staff_analyst", role: "ANALYST" };
const REF = "123456789012AB";
const JOB_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

let now: Date;
let audit: AuditEntry[];
let providers: Map<string, ProviderRow>;
let resets: Map<string, Date>;
let runStats: RunStat[];
let sends: NotificationStat[];
let notifications: NotificationRow[];
let settings: Record<string, unknown>;
let queues: QueueRow[] | null;
let sentJobs: string[];
let queueAccepts: boolean;
let cleared: { accountsSynced: number; accountsCleared: number };
let syncSince: Date | null;
let response: HttpResult;
let deps: OpsDeps;

const notification = (patch: Partial<NotificationRow>): NotificationRow => ({
  id: "notif1",
  userId: "user1",
  customerName: "Awa",
  toContact: false,
  eventType: "due_soon",
  channel: "email",
  template: null,
  status: "failed",
  attempts: 3,
  error: "adresse refusée",
  createdAt: minutesAgo(60),
  sentAt: null,
  ...patch,
});

const queueRow = (patch: Partial<QueueRow> & { name: string }): QueueRow => ({
  waiting: 0,
  active: 0,
  failed: 0,
  last: { state: "completed", startedAt: minutesAgo(1), completedAt: minutesAgo(1), result: {} },
  ...patch,
});

function opsStore(): OpsStore {
  return {
    providers: async () => [...providers.values()],
    async updateProvider(code, patch) {
      providers.set(code, { ...providers.get(code)!, ...patch });
    },
    async setBreakerReset(code, at) {
      resets.set(code, at);
    },
    runStats: async () => runStats,
    lastSuccess: async () => ({ SONEB: minutesAgo(30) }),
    runs: async (_filter, limit) =>
      Array.from({ length: limit }, (_, i) => ({
        id: `run${i}`,
        trigger: "schedule",
        status: "ok",
        startedAt: minutesAgo(i),
        durationMs: 800,
        duesCount: 1,
        openBefore: 1,
        providerVersion: "1",
        error: null,
      })),
    notificationStats: async () => sends,
    notifications: async (_filter, limit) => notifications.slice(0, limit),
    notification: async (id) => notifications.find((n) => n.id === id) ?? null,
    async resetNotificationAttempts(id) {
      notifications = notifications.map((n) => (n.id === id ? { ...n, attempts: 0 } : n));
    },
    dashboard: async () => ({
      users: { total: 12, new7: 2, new30: 5, new30Whatsapp: 1, active1: 1, active7: 4, active30: 9, suspended: 0 },
      openDues: { count: 7, amount: 84_500 },
      settled30: { count: 3, amount: 21_000 },
      payClicks30: 4,
      tickets: { open: 0, oldestWaitingSince: null },
      dataRequests: { pending: 0, oldestAt: null },
      alerts24: [],
    }),
  };
}

function jobQueue(): JobQueue {
  return {
    async overview() {
      if (!queues) return null;
      const last = Math.max(0, ...queues.map((q) => q.last?.completedAt?.getTime() ?? 0));
      return { queues, lastActivityAt: last > 0 ? new Date(last) : null };
    },
    failures: async () => [],
    waiting: async () => [],
    async send(name) {
      if (queueAccepts) sentJobs.push(name);
      return queueAccepts;
    },
    retry: async () => queueAccepts,
    cancel: async () => queueAccepts,
  };
}

beforeEach(() => {
  now = NOW;
  audit = [];
  providers = new Map([
    ["SBEE", { code: "SBEE", label: "SBEE", status: "ACTIVE", sortOrder: 10, accounts: 4 }],
    ["SONEB", { code: "SONEB", label: "SONEB", status: "BETA", sortOrder: 20, accounts: 8 }],
    ["LOYER", { code: "LOYER", label: "Loyer", status: "ACTIVE", sortOrder: 5, accounts: 2 }],
    ["ANCIEN", { code: "ANCIEN", label: "Ancien", status: "DISABLED", sortOrder: 90, accounts: 0 }],
  ]);
  resets = new Map();
  runStats = [
    { providerCode: "SONEB", status: "ok", count: 9, averageMs: 1000, withNote: 0 },
    { providerCode: "SONEB", status: "unavailable", count: 1, averageMs: 11_000, withNote: 1 },
  ];
  sends = [];
  notifications = [];
  settings = {};
  queues = [queueRow({ name: "handle-inbound" }), queueRow({ name: "dispatch-notifications" })];
  sentJobs = [];
  queueAccepts = true;
  cleared = { accountsSynced: 0, accountsCleared: 0 };
  syncSince = null;
  response = {
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      result: [{ piecab: "FE800000000001", refeab: REF, periab: 202610, montab: 6354, soldab: 6354, dtliab: 20261218, nomaab: "TESTEUR KPODA", codrab: "001" }],
    }),
  };
  const services: ServiceDeps = {
    store: {
      ...createMemoryServiceStore(),
      async syncStats(_code, since) {
        syncSince = since;
        return cleared;
      },
    },
    crypto: { index: (domain, value) => `${domain}|${value}`, randomToken: () => "jeton", tokenHash: (token) => `h:${token}` },
    rateLimits: createMemoryRateLimitStore(),
    audit: { append: async (entry) => void audit.push(entry) },
    analytics: createMemoryTracker().tracker,
    providerContext: () => ({ http: async () => response, now: () => now }),
    findProvider,
    now: () => now,
    allowedCallingCodes: ["229"],
    async breakerRule(code) {
      const values = parseSettings(settings);
      return { threshold: values["breaker.threshold"] / 100, minAccounts: values["breaker.min_accounts"], resetAt: resets.get(code) ?? null };
    },
  };
  deps = {
    store: opsStore(),
    queue: jobQueue(),
    settings: {
      values: async () => settings,
      changes: async () => ({}),
      async save(key, value) {
        settings[key] = value;
      },
    },
    services,
    whatsappEnabled: true,
  };
});

// ─── Réglages ───

describe("réglages système", () => {
  const settingsDeps = () => ({ settings: deps.settings, audit: deps.services.audit });

  it("une valeur absente ou illisible vaut la valeur par défaut", () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ "reminders.paused": "oui", "breaker.threshold": 900 })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ "breaker.threshold": 45 })["breaker.threshold"]).toBe(45);
  });

  it("arrêter quelque chose demande un motif ; reprendre, non", async () => {
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "reminders.paused", value: true }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "signups.open", value: false, reason: "ok" }, CTX)).rejects.toThrow(ValidationError);
    expect(settings).toEqual({});

    await updateSetting(settingsDeps(), ADMIN, { key: "reminders.paused", value: true, reason: "Panne de Brevo" }, CTX);
    expect(settings["reminders.paused"]).toBe(true);
    expect(audit.at(-1)).toMatchObject({ action: "setting.update", targetId: "reminders.paused", reason: "Panne de Brevo", metadata: { from: false, to: true } });
    await updateSetting(settingsDeps(), ADMIN, { key: "reminders.paused", value: false }, CTX);
    expect(settings["reminders.paused"]).toBe(false);
  });

  it("refuse une valeur hors limites, un réglage inconnu, un rôle sans droit ; ne journalise pas un non-changement", async () => {
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "breaker.threshold", value: 5 }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "breaker.threshold", value: Number.NaN }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "toString", value: 1 }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateSetting(settingsDeps(), SUPPORT, { key: "site.notice", value: "Bonjour" }, CTX)).rejects.toThrow(ForbiddenError);
    await updateSetting(settingsDeps(), ADMIN, { key: "breaker.threshold", value: 30 }, CTX);
    expect(audit).toEqual([]);
  });

  it("invitation à installer : lancée et arrêtée par le super-administrateur seulement, journalisée ; jamais par updateSetting", async () => {
    const SUPER: StaffActor = { id: "staff_super", role: "SUPER_ADMIN" };
    const deps = () => ({ ...settingsDeps(), now: () => NOW });
    await expect(setInstallCampaign(deps(), ADMIN, { launch: true }, CTX)).rejects.toThrow(ForbiddenError);
    await expect(updateSetting(settingsDeps(), ADMIN, { key: "install.campaign", value: NOW.getTime() }, CTX)).rejects.toThrow(ValidationError);
    expect(settings).toEqual({});

    expect(await setInstallCampaign(deps(), SUPER, { launch: true }, CTX)).toEqual({ launchedAt: NOW.getTime() });
    expect(parseSettings(settings)["install.campaign"]).toBe(NOW.getTime());
    expect(audit.at(-1)).toMatchObject({ action: "setting.update", actorId: "staff_super", targetId: "install.campaign", metadata: { from: 0, to: NOW.getTime() } });

    await setInstallCampaign(deps(), SUPER, { launch: false }, CTX);
    expect(parseSettings(settings)["install.campaign"]).toBe(0);
    const entries = audit.length;
    await setInstallCampaign(deps(), SUPER, { launch: false }, CTX); // déjà arrêtée : rien à noter
    expect(audit).toHaveLength(entries);
  });
});

// ─── Fournisseurs ───

describe("fournisseurs", () => {
  it("santé : une référence refusée n'est pas une panne", () => {
    expect(healthVerdict({})).toBe("unknown");
    expect(healthVerdict({ ok: 6, invalid: 2, unavailable: 2 })).toBe("ok");
    expect(healthVerdict({ ok: 7, unavailable: 2, format_error: 1 })).toBe("degraded");
  });

  it("état montré aux clients : l'arrêt passe avant la pause, qui passe avant la santé", () => {
    expect(customerProviderState({ status: "ACTIVE", syncPaused: false, health: "ok" })).toBe("ok");
    expect(customerProviderState({ status: "ACTIVE", syncPaused: false, health: "degraded" })).toBe("degraded");
    // Pause générale : une bonne santé des 24 dernières heures ne veut plus rien dire.
    expect(customerProviderState({ status: "ACTIVE", syncPaused: true, health: "ok" })).toBe("paused");
    expect(customerProviderState({ status: "DISABLED", syncPaused: true, health: "ok" })).toBe("stopped");
    expect(customerProviderState({ status: "BETA", syncPaused: false, health: "unknown" })).toBe("unknown");
    expect(["ok", "unknown"].map((s) => isProviderTrouble(s as "ok" | "unknown"))).toEqual([false, false]);
    expect(isProviderTrouble("degraded") && isProviderTrouble("paused") && isProviderTrouble("stopped")).toBe(true);
  });

  it("tableau : ordre des clients, chiffres de 24 h, services manuels et retirés à part", async () => {
    const board = await listProviders(deps, SUPPORT);
    expect(board.map((p) => p.code)).toEqual(["LOYER", "SBEE", "SONEB", "ANCIEN"]);
    const soneb = board.find((p) => p.code === "SONEB")!;
    expect(soneb.checks).toMatchObject({ health: "ok", total: 10, succeeded: 9, unavailable: 1, averageMs: 2000 });
    expect(board.find((p) => p.code === "SBEE")!.checks?.health).toBe("unknown");
    expect(board.find((p) => p.code === "LOYER")).toMatchObject({ automatic: false, checks: null, breaker: null });
    expect(board.find((p) => p.code === "ANCIEN")).toMatchObject({ known: false });
    await expect(listProviders(deps, ANALYST)).rejects.toThrow(ForbiddenError);
  });

  it("journal des vérifications : page suivante seulement s'il y en a une", async () => {
    const page = await getProviderPage(deps, SUPPORT, { code: "SONEB" });
    expect(page.runs).toHaveLength(50);
    expect(page.nextBefore).toEqual(page.runs.at(-1)!.startedAt);
    expect((await getProviderPage(deps, SUPPORT, { code: "LOYER" })).runs).toEqual([]);
  });

  it("arrêter demande un motif ; le service client ne peut rien changer", async () => {
    await expect(updateProvider(deps, SUPPORT, { code: "SBEE", status: "BETA", sortOrder: 10 }, CTX)).rejects.toThrow(ForbiddenError);
    await expect(updateProvider(deps, ADMIN, { code: "SBEE", status: "DISABLED", sortOrder: 10 }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateProvider(deps, ADMIN, { code: "SBEE", status: "ACTIVE", sortOrder: Number.NaN }, CTX)).rejects.toThrow(ValidationError);
    await expect(updateProvider(deps, ADMIN, { code: "ANCIEN", status: "ACTIVE", sortOrder: 90 }, CTX)).rejects.toThrow(ValidationError);
    expect(await updateProvider(deps, ADMIN, { code: "SBEE", status: "ACTIVE", sortOrder: 10 }, CTX)).toEqual({ changed: false });
    expect(audit).toEqual([]);
    await updateProvider(deps, ADMIN, { code: "SBEE", status: "DISABLED", sortOrder: 10, reason: "Site en travaux" }, CTX);
    expect(providers.get("SBEE")!.status).toBe("DISABLED");
    expect(audit.at(-1)).toMatchObject({ action: "provider.update", targetId: "SBEE", metadata: { from: "ACTIVE", to: "DISABLED" } });
  });

  it("disjoncteur : suit les réglages, et repart de zéro une fois réarmé", async () => {
    cleared = { accountsSynced: 10, accountsCleared: 4 };
    expect((await settledNotificationsHeld(deps.services, "SONEB")).hold).toBe(true);
    expect(syncSince).toEqual(new Date(NOW.getTime() - 24 * 3600_000));
    settings["breaker.threshold"] = 50;
    expect((await settledNotificationsHeld(deps.services, "SONEB")).hold).toBe(false);
    settings = {};

    await expect(rearmBreaker(deps, ADMIN, { code: "SONEB", reason: "" }, CTX)).rejects.toThrow(ValidationError);
    await expect(rearmBreaker(deps, SUPPORT, { code: "SONEB", reason: "Vérifié sur le site" }, CTX)).rejects.toThrow(ForbiddenError);
    await rearmBreaker(deps, ADMIN, { code: "SONEB", reason: "Vérifié sur le site" }, CTX);
    expect(audit.at(-1)).toMatchObject({ action: "provider.breaker_reset", metadata: { percent: 40 } });
    await settledNotificationsHeld(deps.services, "SONEB");
    expect(syncSince).toEqual(NOW);

    // Réarmé il y a plus de 24 h : la fenêtre normale reprend.
    now = new Date(NOW.getTime() + 48 * 3600_000);
    await settledNotificationsHeld(deps.services, "SONEB");
    expect(syncSince).toEqual(new Date(now.getTime() - 24 * 3600_000));
  });

  it("essai d'une référence : résultat utile, sans nom ni référence dans la réponse ou le journal", async () => {
    const test = () => testReference(deps, ADMIN, { code: "SONEB", values: { reference: REF }, reason: "Plainte d'un client" }, CTX);
    const result = await test();
    expect(result).toMatchObject({ status: "ok", dues: [{ amount: 6354 }] });
    expect(JSON.stringify([result, audit])).not.toContain(REF);
    expect(JSON.stringify([result, audit])).not.toContain("TESTEUR");

    response = { status: 503, contentType: "text/html", body: "" };
    expect((await test()).status).not.toBe("ok");
    await expect(testReference(deps, ADMIN, { code: "SONEB", values: { reference: "12" }, reason: "Plainte d'un client" }, CTX)).rejects.toThrow(ValidationError);
    await expect(testReference(deps, SUPPORT, { code: "SONEB", values: { reference: REF }, reason: "Plainte d'un client" }, CTX)).rejects.toThrow(ForbiddenError);
    for (let i = 0; i < 8; i += 1) await test();
    await expect(test()).rejects.toThrow(RateLimitedError);
  });
});

// ─── Tâches ───

describe("tâches de fond", () => {
  it("prochain passage à l'heure du Bénin", () => {
    expect(nextRun("*/15 * * * *", new Date("2026-12-12T10:00:00Z"))).toEqual(new Date("2026-12-12T10:15:00Z"));
    expect(nextRun("30 7 * * *", new Date("2026-12-12T10:00:00Z"))).toEqual(new Date("2026-12-13T06:30:00Z"));
    expect(nextRun("30 7 * * *", new Date("2026-12-12T06:29:30Z"))).toEqual(new Date("2026-12-12T06:30:00Z"));
    expect(nextRun("5 * * * *", new Date("2026-12-12T10:05:00Z"))).toEqual(new Date("2026-12-12T11:05:00Z"));
    expect(() => nextRun("0 4 * * 1", NOW)).toThrow();
    for (const name of JOB_NAMES) {
      const { cron } = JOB_CATALOG[name];
      if (cron) expect(nextRun(cron, NOW).getTime()).toBeGreaterThan(NOW.getTime());
    }
  });

  it("le worker est « en marche », « arrêté » ou « jamais lancé »", async () => {
    expect((await getJobBoard(deps, ADMIN)).worker.status).toBe("running");
    now = new Date(NOW.getTime() + 10 * 60_000);
    expect((await getJobBoard(deps, ADMIN)).worker.status).toBe("stopped");
    queues = null;
    const never = await getJobBoard(deps, ADMIN);
    expect(never.worker.status).toBe("never");
    expect(never.jobs).toHaveLength(JOB_NAMES.length);
    expect(never.jobs.every((j) => !j.runnable)).toBe(true);
    await expect(getJobBoard(deps, SUPPORT)).rejects.toThrow(ForbiddenError);
  });

  it("lancer : seulement une tâche planifiée, une fois à la fois", async () => {
    expect(await runJobNow(deps, ADMIN, { name: "dispatch-notifications" }, CTX)).toEqual({ worker: "running" });
    expect(sentJobs).toEqual(["dispatch-notifications"]);
    expect(audit.at(-1)).toMatchObject({ action: "job.run", targetId: "dispatch-notifications" });
    await expect(runJobNow(deps, ADMIN, { name: "sync-account" }, CTX)).rejects.toThrow(ValidationError);
    await expect(runJobNow(deps, ADMIN, { name: "autre" }, CTX)).rejects.toThrow(ValidationError);
    await expect(runJobNow(deps, ADMIN, { name: "retention-purge" }, CTX)).rejects.toThrow(ConflictError); // file absente
    queueAccepts = false;
    await expect(runJobNow(deps, ADMIN, { name: "dispatch-notifications" }, CTX)).rejects.toThrow(ConflictError);
  });

  it("relancer, annuler : journalisés seulement si c'est fait", async () => {
    await retryJob(deps, ADMIN, { name: "sync-account", id: JOB_ID }, CTX);
    await cancelJob(deps, ADMIN, { name: "sync-account", id: JOB_ID }, CTX);
    expect(audit.map((a) => a.action)).toEqual(["job.retry", "job.cancel"]);
    await expect(retryJob(deps, ADMIN, { name: "sync-account", id: "x' OR 1=1" }, CTX)).rejects.toThrow(ValidationError);
    queueAccepts = false;
    await expect(cancelJob(deps, ADMIN, { name: "sync-account", id: JOB_ID }, CTX)).rejects.toThrow(ConflictError);
    expect(audit).toHaveLength(2);
  });
});

// ─── Rappels envoyés ───

describe("rappels envoyés", () => {
  it("un message lu compte aussi comme délivré et envoyé", () => {
    const stats: NotificationStat[] = [
      { channel: "whatsapp", status: "sent", template: true, count: 1 },
      { channel: "whatsapp", status: "delivered", template: true, count: 2 },
      { channel: "whatsapp", status: "read", template: false, count: 3 },
      { channel: "whatsapp", status: "failed", template: true, count: 4 },
      { channel: "email", status: "sent", template: false, count: 5 },
    ];
    expect(channelSummary(stats, "whatsapp")).toEqual({ total: 10, sent: 6, delivered: 5, read: 3, failed: 4 });
  });

  it("coût estimé seulement si le prix est renseigné ; un échec n'est pas compté", async () => {
    sends = [
      { channel: "whatsapp", status: "read", template: true, count: 10 },
      { channel: "whatsapp", status: "failed", template: true, count: 5 },
    ];
    expect((await getNotificationBoard(deps, ADMIN, {})).templates).toEqual({ count: 10, amount: null });
    settings["whatsapp.template_price"] = 6;
    expect((await getNotificationBoard(deps, ADMIN, {})).templates).toEqual({ count: 10, amount: 60 });
  });

  it("renvoyer : un échec de moins de 24 h seulement", async () => {
    notifications = [notification({}), notification({ id: "vieux", createdAt: minutesAgo(25 * 60) }), notification({ id: "parti", status: "sent" })];
    expect((await getNotificationBoard(deps, ADMIN, {})).rows.map((r) => r.resendable)).toEqual([true, false, false]);
    await resendNotification(deps, ADMIN, { id: "notif1" }, CTX);
    expect(notifications[0]!.attempts).toBe(0);
    expect(audit.at(-1)).toMatchObject({ action: "notification.resend", targetId: "user1" });
    await expect(resendNotification(deps, ADMIN, { id: "vieux" }, CTX)).rejects.toThrow(ValidationError);
    await expect(resendNotification(deps, ADMIN, { id: "parti" }, CTX)).rejects.toThrow(ValidationError);
    await expect(resendNotification(deps, SUPPORT, { id: "notif1" }, CTX)).rejects.toThrow(ForbiddenError);
  });
});

// ─── Vue d'ensemble ───

describe("vue d'ensemble", () => {
  it("tout va bien : rien à signaler, et tous les rôles y ont accès", async () => {
    expect((await getDashboard(deps, ANALYST)).attention).toEqual([]);
  });

  it("signale le worker arrêté, une panne, un disjoncteur, des envois en échec et les pauses", async () => {
    queues = [queueRow({ name: "sync-account", failed: 2, last: { state: "failed", startedAt: minutesAgo(90), completedAt: minutesAgo(90), result: null } })];
    runStats = [{ providerCode: "SONEB", status: "unavailable", count: 6, averageMs: null, withNote: 6 }];
    cleared = { accountsSynced: 20, accountsCleared: 10 };
    sends = [
      { channel: "email", status: "failed", template: false, count: 3 },
      { channel: "email", status: "sent", template: false, count: 3 },
    ];
    settings = { "reminders.paused": true, "signups.open": false };
    deps = { ...deps, whatsappEnabled: false };
    const { attention } = await getDashboard(deps, ADMIN);
    expect(attention.map((a) => [a.level, a.href])).toEqual([
      ["urgent", "/admin/taches"],
      ["urgent", "/admin/fournisseurs/SBEE"],
      ["urgent", "/admin/fournisseurs/SONEB"],
      ["urgent", "/admin/fournisseurs/SONEB"],
      ["urgent", "/admin/notifications?statut=failed"],
      ["watch", "/admin/taches"],
      ["watch", "/admin/reglages"],
      ["watch", "/admin/reglages"],
      ["info", "/admin/reglages"],
    ]);
  });

  it("une réponse illisible ou des dates manquantes : à regarder, sans crier à la panne", async () => {
    runStats = [
      { providerCode: "SONEB", status: "ok", count: 20, averageMs: 1000, withNote: 2 },
      { providerCode: "SONEB", status: "format_error", count: 1, averageMs: 1000, withNote: 1 },
    ];
    const items = attentionItems({
      now,
      settings: DEFAULT_SETTINGS,
      whatsappEnabled: true,
      jobs: { worker: { status: "running", lastActivityAt: now }, queues: [] },
      providers: await listProviders(deps, ADMIN),
      sends: [],
      tickets: { open: 0, oldestWaitingSince: null },
      dataRequests: { pending: 0, oldestAt: null },
    });
    expect(items.map((i) => [i.level, i.text])).toEqual([
      ["watch", "SONEB – Eau : 1 réponse illisible en 24 h."],
      ["watch", "SONEB – Eau : 2 vérifications avec une date illisible en 24 h (factures gardées)."],
    ]);
  });

  it("un fournisseur arrêté n'est plus signalé ; un client qui attend depuis 4 h, si", async () => {
    runStats = [{ providerCode: "SONEB", status: "unavailable", count: 6, averageMs: null, withNote: 6 }];
    providers.set("SONEB", { ...providers.get("SONEB")!, status: "DISABLED" });
    const board = await listProviders(deps, ADMIN);
    const items = attentionItems({
      now,
      settings: DEFAULT_SETTINGS,
      whatsappEnabled: true,
      jobs: { worker: { status: "running", lastActivityAt: now }, queues: [] },
      providers: board,
      sends: [],
      tickets: { open: 1, oldestWaitingSince: minutesAgo(5 * 60) },
      dataRequests: { pending: 0, oldestAt: null },
    });
    expect(items).toEqual([{ level: "urgent", text: "Un client attend une réponse depuis 5 h.", href: "/admin/support", permission: "support.inbox" }]);
  });
});
