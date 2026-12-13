import type { Metadata } from "next";
import Link from "next/link";
import { Chip, EVENT_TYPES, labelOf, NOTIFICATION_STATUS, SEND_CHANNELS, statusLabel } from "@/components/kpoda/admin/customer-bits";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { Metric, metricGrid } from "@/components/kpoda/admin/metric";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { formatFcfa } from "@/core/format";
import { TEMPLATE_DEFINITIONS } from "@/core/notifications/templates";
import { getNotificationBoard, type NotificationBoard } from "@/core/ops";
import { resendNotificationAction } from "@/server/actions/admin-ops";
import { opsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Rappels envoyés" };

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

/** Historique des envois : combien, lesquels ont échoué, et pourquoi. Jamais le texte du message. */
export default async function Page({ searchParams }: PageProps<"/admin/notifications">) {
  const { staff } = await requireStaff("notifications.read");
  const params = await searchParams;
  const filters = { statut: one(params.statut), canal: one(params.canal), type: one(params.type) };
  const before = one(params.avant);
  const board = await getNotificationBoard(
    opsDeps(),
    { id: staff.id, role: staff.role },
    { status: filters.statut, channel: filters.canal, eventType: filters.type, before: before ? new Date(before) : null },
  );
  const filtered = Object.values(filters).some(Boolean) || Boolean(before);
  const { email, whatsapp, push, templates } = board;
  const query = (extra: Record<string, string>) =>
    `/admin/notifications?${new URLSearchParams(Object.entries({ ...filters, ...extra }).filter(([, value]) => value !== ""))}`;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Rappels envoyés</h1>
        <p className="text-base text-muted-foreground">Emails, messages WhatsApp et notifications du téléphone partis vers les clients et leurs proches. Chiffres sur 30 jours.</p>
      </header>

      <dl className={metricGrid}>
        <Metric label="Emails envoyés" value={email.sent} />
        <Metric label="WhatsApp envoyés" value={whatsapp.sent} detail={whatsapp.sent > 0 ? `${whatsapp.delivered} délivrés · ${whatsapp.read} lus` : undefined} />
        <Metric label="Notifications du téléphone" value={push.sent} />
        <Metric label="Échecs" value={email.failed + whatsapp.failed + push.failed} />
        <Metric
          label="Modèles WhatsApp payants"
          value={templates.count}
          detail={templates.amount !== null ? `environ ${formatFcfa(templates.amount)}` : templates.count > 0 ? "prix à renseigner dans Réglages" : undefined}
        />
      </dl>

      <form method="get" className="grid gap-3 rounded-card border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Filter id="statut" label="Résultat" value={filters.statut} options={Object.entries(NOTIFICATION_STATUS).map(([value, { label }]) => [value, label])} />
        <Filter id="canal" label="Canal" value={filters.canal} options={Object.entries(SEND_CHANNELS)} />
        <Filter id="type" label="Sujet" value={filters.type} options={Object.entries(EVENT_TYPES)} />
        <div className="flex items-end gap-2">
          <button type="submit" className={buttonVariants({ size: "sm" })}>
            Filtrer
          </button>
          {filtered ? (
            <Link href="/admin/notifications" className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Tout afficher
            </Link>
          ) : null}
        </div>
      </form>

      {board.rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">Aucun rappel pour ces critères.</p>
      ) : (
        <ol className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {board.rows.map((row) => (
            <li key={row.id}>
              <NotificationLine row={row} />
            </li>
          ))}
        </ol>
      )}
      {board.nextBefore ? (
        <Link href={query({ avant: board.nextBefore.toISOString() })} className={buttonVariants({ variant: "secondary", className: "self-start" })}>
          Plus anciens
        </Link>
      ) : null}

      <details className="rounded-card border border-border bg-card px-4 py-3">
        <summary className="cursor-pointer font-heading text-lg font-bold">Modèles WhatsApp à faire valider par Meta</summary>
        <ul className="flex flex-col gap-4 pt-3">
          {Object.entries(TEMPLATE_DEFINITIONS).map(([name, template]) => (
            <li key={name} className="flex flex-col gap-1">
              <p className="font-mono text-sm font-semibold">{name}</p>
              <p className="text-[0.9375rem] whitespace-pre-line">{template.body}</p>
              <p className="text-sm text-muted-foreground">
                Catégorie Utilitaire, français · bouton{template.buttons.length > 1 ? "s" : ""} : {template.buttons.join(", ")}
              </p>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Filter({ id, label, value, options }: { id: string; label: string; value: string; options: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`filtre-${id}`}>{label}</Label>
      <select id={`filtre-${id}`} name={id} defaultValue={value} className={adminSelect}>
        <option value="">Tous</option>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function NotificationLine({ row }: { row: NotificationBoard["rows"][number] }) {
  return (
    <div className="flex flex-col gap-1 p-3 sm:flex-row sm:gap-4">
      <p className="shrink-0 text-sm text-muted-foreground tabular-nums sm:w-32">{formatAdminDateTime(row.createdAt)}</p>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {labelOf(EVENT_TYPES, row.eventType)}
          <Chip tone={NOTIFICATION_STATUS[row.status]?.tone}>{statusLabel(NOTIFICATION_STATUS, row.status)}</Chip>
        </p>
        <p className="text-sm text-muted-foreground">
          {labelOf(SEND_CHANNELS, row.channel)}
          {row.template ? ` (modèle ${row.template})` : ""} ·{" "}
          <Link href={`/admin/utilisateurs/${row.userId}`} prefetch={false} className="font-medium text-foreground underline-offset-4 hover:underline">
            {row.customerName ?? "Sans prénom"}
          </Link>
          {row.toContact ? " (à un proche)" : ""}
          {row.attempts > 1 ? ` · ${row.attempts} essais` : ""}
        </p>
        {row.error ? <p className="text-sm break-words text-late">{row.error}</p> : null}
      </div>
      {row.resendable ? (
        <ActionForm action={resendNotificationAction} hidden={{ id: row.id }} className="sm:max-w-64">
          <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Renvoi…">
            Renvoyer
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}
