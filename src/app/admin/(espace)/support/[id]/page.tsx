import { ArrowLeft, RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  Chip,
  EVENT_TYPES,
  labelOf,
  NOTIFICATION_STATUS,
  SYNC_STATUS,
  statusLabel,
  TICKET_CHANNELS,
  TICKET_PRIORITY,
  TICKET_STATUS,
} from "@/components/kpoda/admin/customer-bits";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { ReplyComposer } from "@/components/kpoda/admin/reply-composer";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { NotFoundError } from "@/core/errors";
import { formatFcfa } from "@/core/format";
import { type CustomerRecord, getCustomerRecord } from "@/core/staff";
import {
  categoryLabel,
  type ConversationMessage,
  getTicket,
  type ReplyRoute,
  SUPPORT_REPLY_MAX,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  type TicketView,
} from "@/core/support";
import { cn } from "@/lib/utils";
import { addNoteAction, reopenTicketAction, resolveTicketAction, updateTicketAction } from "@/server/actions/admin-support";
import { requestContext } from "@/server/auth/request";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { requireStaff } from "@/server/staff/session";
import { supportDeps } from "@/server/support/deps";

export const metadata: Metadata = { title: "Back-office · Demande d'aide" };

const ROUTE_LABELS: Record<ReplyRoute, string> = {
  whatsapp: "Partira sur WhatsApp, tout de suite.",
  whatsapp_template: "Le client n'a pas écrit depuis 24 h : il recevra un message WhatsApp avec le bouton « Voir la réponse ».",
  email: "Partira par email ; le client la verra aussi sur sa page Aide.",
  site: "Ni email ni numéro vérifié : le client la lira sur sa page Aide.",
};

/**
 * Une demande : la conversation et la réponse d'un côté, ce qu'il faut savoir du client de l'autre.
 * Chaque ouverture est journalisée (ticket.view, et user.view pour le contexte du client).
 */
export default async function Page({ params }: PageProps<"/admin/support/[id]">) {
  const { staff } = await requireStaff("support.inbox");
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) notFound();

  const actor = { id: staff.id, role: staff.role };
  const context = await requestContext();
  let view: TicketView;
  try {
    view = await getTicket(supportDeps(), actor, { ticketId: id }, context);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { ticket } = view;
  const customer = ticket.userId ? await getCustomerRecord(customerAdminDeps(), actor, { userId: ticket.userId }, context) : null;
  const status = TICKET_STATUS[ticket.status]!;
  const hidden = { ticketId: ticket.id };
  // La conversation WhatsApp commence souvent bien avant la demande : repliée, pour garder la réponse à portée.
  const earlier = view.messages.filter((m) => m.createdAt < ticket.createdAt);
  const exchanges = view.messages.filter((m) => m.createdAt >= ticket.createdAt);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/admin/support" className="inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          Boîte de réception
        </Link>
        <Link href={`/admin/support/${ticket.id}`} prefetch={false} className={buttonVariants({ variant: "secondary", size: "sm" })}>
          <RefreshCw aria-hidden />
          Actualiser
        </Link>
      </div>

      <header className="flex flex-col gap-2">
        <h1 className="flex flex-wrap items-center gap-3 font-heading text-2xl font-extrabold sm:text-3xl">
          {ticket.customerName ?? (ticket.userId ? "Sans prénom" : "Compte supprimé")}
          <Chip tone={status.tone}>{status.label}</Chip>
          {ticket.priority !== "normal" ? <Chip tone={TICKET_PRIORITY[ticket.priority].tone}>{TICKET_PRIORITY[ticket.priority].label}</Chip> : null}
        </h1>
        <p className="text-sm text-muted-foreground">
          {categoryLabel(ticket.category)} · par {TICKET_CHANNELS[ticket.channel] ?? ticket.channel} · reçue le {formatAdminDateTime(ticket.createdAt)}
          {ticket.resolvedAt ? ` · terminée le ${formatAdminDateTime(ticket.resolvedAt)}` : ""}
          {ticket.csat !== null ? ` · client ${ticket.csat >= 4 ? "satisfait 👍" : "pas satisfait 👎"}` : ""}
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Conversation">
            {ticket.firstMessage ? (
              <blockquote className="rounded-control border-l-4 border-primary bg-muted/50 px-4 py-3">
                <p className="text-sm font-semibold text-muted-foreground">Question du client</p>
                <p className="text-base break-words whitespace-pre-line">{ticket.firstMessage}</p>
              </blockquote>
            ) : (
              <p className="text-[0.9375rem] text-muted-foreground">Le contenu de la question a été effacé.</p>
            )}
            {earlier.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-[0.9375rem] font-semibold text-primary">Échanges avant la demande ({earlier.length})</summary>
                <Bubbles messages={earlier} className="mt-3" />
              </details>
            ) : null}
            {exchanges.length > 0 ? <Bubbles messages={exchanges} /> : null}
          </Section>

          <Section title="Répondre">
            {view.route ? (
              <ReplyComposer ticketId={ticket.id} canned={view.canned} routeLabel={ROUTE_LABELS[view.route]} />
            ) : (
              <p className="text-[0.9375rem] text-muted-foreground">Ce compte a été supprimé : il n&apos;y a plus personne à qui répondre.</p>
            )}
            <div className="border-t border-border pt-3">
              {ticket.status === "resolved" ? (
                <ActionForm action={reopenTicketAction} hidden={hidden}>
                  <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="…">
                    Rouvrir la demande
                  </SubmitButton>
                </ActionForm>
              ) : (
                <ActionForm action={resolveTicketAction} hidden={hidden}>
                  <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="…">
                    Marquer comme terminée
                  </SubmitButton>
                </ActionForm>
              )}
            </div>
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Classement">
            <ActionForm action={updateTicketAction} hidden={hidden}>
              <Select id="assigneeId" label="Attribuée à" defaultValue={ticket.assigneeId ?? ""}>
                <option value="">Personne</option>
                {view.assignees.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                    {member.id === staff.id ? " (moi)" : ""}
                  </option>
                ))}
              </Select>
              <Select id="category" label="Sujet" defaultValue={ticket.category ?? "other"}>
                {Object.entries(TICKET_CATEGORIES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
              <Select id="priority" label="Priorité" defaultValue={ticket.priority}>
                {TICKET_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {TICKET_PRIORITY[value].label}
                  </option>
                ))}
              </Select>
              <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="…">
                Enregistrer
              </SubmitButton>
            </ActionForm>
          </Section>

          <Section title="Notes internes">
            <p className="text-sm text-muted-foreground">Visibles par l&apos;équipe seulement, jamais par le client.</p>
            {view.notes.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {view.notes.map((note) => (
                  <li key={note.id} className="rounded-control bg-soon-bg px-3 py-2 text-[0.9375rem]">
                    <p className="break-words whitespace-pre-line">{note.text}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {note.staffName ?? "Équipe"} · {formatAdminDateTime(note.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
            <ActionForm action={addNoteAction} hidden={hidden}>
              <textarea
                name="text"
                required
                minLength={2}
                maxLength={SUPPORT_REPLY_MAX}
                rows={2}
                aria-label="Nouvelle note"
                placeholder="Ajouter une note…"
                className="w-full rounded-control border border-input bg-card px-3 py-2 text-[0.9375rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="…">
                Ajouter la note
              </SubmitButton>
            </ActionForm>
          </Section>

          {customer ? <CustomerContext customer={customer} /> : null}
        </div>
      </div>
    </div>
  );
}

function Bubbles({ messages, className }: { messages: readonly ConversationMessage[]; className?: string }) {
  return (
    <ol className={cn("flex flex-col gap-2", className)}>
      {messages.map((message) => (
        <Bubble key={message.id} message={message} />
      ))}
    </ol>
  );
}

function Bubble({ message }: { message: ConversationMessage }) {
  const out = message.direction === "out";
  const author = message.author === "user" ? "Client" : message.author === "staff" ? (message.staffName ?? "Équipe") : "Bot";
  return (
    <li className={cn("flex flex-col gap-0.5", out ? "items-end" : "items-start")}>
      <p
        className={cn(
          "max-w-[85%] rounded-control px-3 py-2 text-[0.9375rem] break-words whitespace-pre-line",
          message.author === "staff" ? "bg-accent text-accent-foreground" : out ? "border border-border bg-card text-muted-foreground" : "bg-muted text-foreground",
        )}
      >
        {message.note ? <em className="text-muted-foreground">{message.text}</em> : message.text}
      </p>
      <span className={cn("text-xs text-muted-foreground", message.status === "failed" && "font-semibold text-late")}>
        {author} · {formatAdminDateTime(message.createdAt)}
        {message.status ? ` · ${statusLabel(NOTIFICATION_STATUS, message.status)}` : ""}
      </span>
    </li>
  );
}

/** L'essentiel du client : la plupart des problèmes se comprennent sans lui poser de question. */
function CustomerContext({ customer }: { customer: CustomerRecord }) {
  return (
    <Section title="Le client">
      <p className="text-[0.9375rem] text-muted-foreground tabular-nums">
        {[customer.maskedPhone, customer.maskedEmail].filter(Boolean).join(" · ") || "Aucun moyen de contact"}
      </p>
      {customer.status !== "active" ? <Chip tone="late">{customer.status === "suspended" ? "Compte suspendu" : "Compte supprimé"}</Chip> : null}
      {customer.services.length === 0 ? (
        <p className="text-[0.9375rem] text-muted-foreground">Aucun service suivi.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {customer.services.map((service) => (
            <li key={service.followId} className="rounded-control border border-border p-3 text-[0.9375rem]">
              <p className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  {service.providerLabel}
                  {service.label ? <span className="font-normal text-muted-foreground"> · {service.label}</span> : null}
                </span>
                {service.automatic && service.lastSyncStatus ? (
                  <Chip tone={SYNC_STATUS[service.lastSyncStatus]?.tone}>{statusLabel(SYNC_STATUS, service.lastSyncStatus)}</Chip>
                ) : null}
              </p>
              <p className="text-sm text-muted-foreground">
                {service.openDues > 0 ? `${service.openDues} à payer · ${formatFcfa(service.openAmount)}` : "Rien à payer"}
                {service.automatic ? ` · vérifié ${service.lastSyncedAt ? `le ${formatAdminDateTime(service.lastSyncedAt)}` : "jamais"}` : " · saisie manuelle"}
              </p>
            </li>
          ))}
        </ul>
      )}
      {customer.notifications.length > 0 ? (
        <div>
          <p className="text-sm font-semibold">Derniers rappels</p>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {customer.notifications.slice(0, 4).map((notification) => (
              <li key={notification.id}>
                {labelOf(EVENT_TYPES, notification.eventType)} · {statusLabel(NOTIFICATION_STATUS, notification.status)} · {formatAdminDateTime(notification.createdAt)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Link href={`/admin/utilisateurs/${customer.id}`} className="self-start text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
        Fiche complète et dépannage
      </Link>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
      <h2 className="font-heading text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Select({ id, label, defaultValue, children }: { id: string; label: string; defaultValue: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {/* key : après l'enregistrement, la liste reprend la valeur gardée en base. */}
      <select key={defaultValue} id={id} name={id} defaultValue={defaultValue} className={adminSelect}>
        {children}
      </select>
    </div>
  );
}
