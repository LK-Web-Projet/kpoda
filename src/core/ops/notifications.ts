/**
 * Historique des rappels envoyés (back-office.md, 3.4) : chiffres, filtres, renvoi d'un échec.
 * Le texte des messages n'est pas montré ici (donnée du client) : seulement leur nature et leur sort.
 */
import { NotFoundError, ValidationError } from "../errors";
import { recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { parseSettings } from "./settings";
import type { NotificationFilter, NotificationRow, NotificationStat, OpsDeps } from "./types";

const DAY_MS = 86_400_000;
export const NOTIFICATIONS_PAGE = 50;
/** Au-delà de 24 h, un rappel n'est plus renvoyé : il ne serait plus à jour. */
export const RESEND_WINDOW_MS = DAY_MS;

export type ChannelSummary = { readonly total: number; readonly sent: number; readonly delivered: number; readonly read: number; readonly failed: number };

const SENT = new Set(["sent", "delivered", "read"]);

/** « Lu » compte aussi comme délivré et envoyé : chaque étape contient la suivante. */
export function channelSummary(stats: readonly NotificationStat[], channel: string): ChannelSummary {
  const own = stats.filter((s) => s.channel === channel);
  const sum = (keep: (status: string) => boolean) => own.filter((s) => keep(s.status)).reduce((n, s) => n + s.count, 0);
  return {
    total: sum(() => true),
    sent: sum((s) => SENT.has(s)),
    delivered: sum((s) => s === "delivered" || s === "read"),
    read: sum((s) => s === "read"),
    failed: sum((s) => s === "failed"),
  };
}

/** Modèles payants envoyés, et leur coût si le prix est renseigné dans les réglages. */
export function templateCost(stats: readonly NotificationStat[], price: number): { readonly count: number; readonly amount: number | null } {
  const count = stats.filter((s) => s.template && SENT.has(s.status)).reduce((n, s) => n + s.count, 0);
  return { count, amount: price > 0 ? count * price : null };
}

export type NotificationBoard = {
  readonly email: ChannelSummary;
  readonly whatsapp: ChannelSummary;
  readonly push: ChannelSummary;
  readonly templates: { readonly count: number; readonly amount: number | null };
  readonly rows: ReadonlyArray<NotificationRow & { readonly resendable: boolean }>;
  readonly nextBefore: Date | null;
};

const canResend = (row: Pick<NotificationRow, "status" | "createdAt">, now: Date) =>
  row.status === "failed" && now.getTime() - row.createdAt.getTime() < RESEND_WINDOW_MS;

export async function getNotificationBoard(
  deps: Pick<OpsDeps, "store" | "settings" | "services">,
  actor: StaffActor,
  filter: Partial<NotificationFilter>,
): Promise<NotificationBoard> {
  assertCan(actor, "notifications.read");
  const now = deps.services.now();
  const before = filter.before && !Number.isNaN(filter.before.getTime()) ? filter.before : null;
  const [stats, values, found] = await Promise.all([
    deps.store.notificationStats(new Date(now.getTime() - 30 * DAY_MS)),
    deps.settings.values(),
    deps.store.notifications(
      { status: filter.status || null, channel: filter.channel || null, eventType: filter.eventType || null, before },
      NOTIFICATIONS_PAGE + 1,
    ),
  ]);
  const rows = found.slice(0, NOTIFICATIONS_PAGE);
  return {
    email: channelSummary(stats, "email"),
    whatsapp: channelSummary(stats, "whatsapp"),
    push: channelSummary(stats, "push"),
    templates: templateCost(stats, parseSettings(values)["whatsapp.template_price"]),
    rows: rows.map((row) => ({ ...row, resendable: canResend(row, now) })),
    nextBefore: found.length > NOTIFICATIONS_PAGE ? (rows.at(-1)?.createdAt ?? null) : null,
  };
}

/** Renvoie un rappel en échec : il repart au prochain passage de la tâche d'envoi. */
export async function resendNotification(
  deps: Pick<OpsDeps, "store" | "services">,
  actor: StaffActor,
  input: { id: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<void> {
  assertCan(actor, "notifications.read");
  const row = await deps.store.notification(input.id);
  if (!row) throw new NotFoundError(`notification ${input.id}`);
  if (row.status !== "failed") throw new ValidationError("Ce rappel n'est pas en échec.");
  if (!canResend(row, deps.services.now())) throw new ValidationError("Ce rappel date de plus de 24 h : il ne serait plus à jour.");
  await deps.store.resetNotificationAttempts(row.id);
  await recordAudit(deps.services.audit, {
    action: "notification.resend",
    actorType: "staff",
    actorId: actor.id,
    targetType: "user",
    targetId: row.userId,
    ipHash: context.ipHash,
    metadata: { notification: row.id },
  });
}
