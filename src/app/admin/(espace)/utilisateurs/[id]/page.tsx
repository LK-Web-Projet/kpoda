import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  AUTH_METHODS,
  Chip,
  CONSENT_PURPOSES,
  CONTACT_STATUS,
  CustomerStatusChip,
  EVENT_TYPES,
  TesterChip,
  labelOf,
  NOTIFICATION_STATUS,
  SEND_CHANNELS,
  SHARE_STATUS,
  SYNC_STATUS,
  statusLabel,
  SYNC_TRIGGERS,
  TICKET_STATUS,
} from "@/components/kpoda/admin/customer-bits";
import { RecentRequests, RecordRequestForm, RequestActions } from "@/components/kpoda/admin/data-requests";
import { formatAdminDate, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Input } from "@/components/ui/input";
import { NotFoundError } from "@/core/errors";
import { formatFcfa } from "@/core/format";
import { can } from "@/core/security";
import { readableMessage } from "@/core/support";
import { type CustomerRecord, getCustomerRecord, customerDataRequests, testerOf } from "@/core/staff";
import { cn } from "@/lib/utils";
import {
  forceSyncAction,
  revealContactAction,
  revealReferenceAction,
  revokeSessionsAction,
  setSuspendedAction,
  setTesterAction,
  unblockAction,
} from "@/server/actions/admin-customers";
import { APP_PLATFORM_LABELS, type AppPlatform } from "@/lib/install";
import { requestContext } from "@/server/auth/request";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { dataRequestDeps } from "@/server/staff/data-requests-deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Fiche client" };

/**
 * Fiche client : tout ce qu'il faut pour aider, numéro et adresse masqués par défaut.
 * Chaque ouverture est journalisée (user.view) ; les actions sensibles demandent un motif.
 */
export default async function Page({ params }: PageProps<"/admin/utilisateurs/[id]">) {
  const { staff } = await requireStaff("users.read");
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) notFound();

  let record: CustomerRecord;
  try {
    record = await getCustomerRecord(customerAdminDeps(), { id: staff.id, role: staff.role }, { userId: id }, await requestContext());
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const allowed = {
    reveal: can(staff.role, "users.reveal"),
    assist: can(staff.role, "users.assist"),
    suspend: can(staff.role, "users.suspend"),
    tester: can(staff.role, "users.tester"),
  };
  const tester = testerOf(record);
  const hidden = { userId: record.id };
  const requests =
    can(staff.role, "data.requests") ? await customerDataRequests(dataRequestDeps(), { id: staff.id, role: staff.role }, record.id) : null;
  const deleted = record.status === "deleted";

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/utilisateurs" className="inline-flex items-center gap-1.5 self-start text-[0.9375rem] font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        Recherche
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="flex flex-wrap items-center gap-3 font-heading text-3xl font-extrabold">
          {record.displayName ?? "Sans prénom"}
          <CustomerStatusChip status={record.status} />
          <TesterChip tester={testerOf(record)} />
        </h1>
        <p className="text-sm text-muted-foreground">
          Inscrit le {formatAdminDateTime(record.createdAt)} par {record.signupChannel === "whatsapp" ? "WhatsApp" : "le site"}
          {record.onboardedAt ? "" : " · première configuration non terminée"}
          {record.deletedAt ? ` · supprimé le ${formatAdminDateTime(record.deletedAt)}` : ""} ·{" "}
          <span className="font-mono">{record.id}</span>
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Coordonnées">
          <ContactLine
            label="WhatsApp"
            masked={record.maskedPhone}
            verified={record.phoneVerifiedAt !== null}
            field="phone"
            canReveal={allowed.reveal}
            hidden={hidden}
          />
          <ContactLine
            label="Email"
            masked={record.maskedEmail}
            verified={record.emailVerifiedAt !== null}
            field="email"
            canReveal={allowed.reveal}
            hidden={hidden}
          />
          <Facts
            items={[
              ["Connexion", record.authMethods.map((m) => labelOf(AUTH_METHODS, m)).join(", ") || "—"],
              [
                "Rappels",
                [
                  record.notifyByWhatsapp ? "WhatsApp" : null,
                  record.notifyByEmail ? "email" : null,
                  record.pushDevices > 0 ? `téléphone (${record.pushDevices} appareil${record.pushDevices > 1 ? "s" : ""})` : null,
                ]
                  .filter(Boolean)
                  .join(" + ") || "aucun canal",
              ],
              [
                "Application",
                record.appInstalledAt
                  ? `installée le ${formatAdminDate(record.appInstalledAt)}${record.appPlatform ? ` (${APP_PLATFORM_LABELS[record.appPlatform as AppPlatform] ?? record.appPlatform})` : ""}${record.appOpenedAt ? `, dernière ouverture le ${formatAdminDate(record.appOpenedAt)}` : ""}`
                  : "pas installée (ou jamais ouverte depuis l'icône)",
              ],
              ["Résumé mensuel", `le ${record.reminderDay} à ${record.reminderHour} h`],
              ["Commune", record.commune ?? "—"],
            ]}
          />
        </Section>

        <Section title="Consentements">
          {record.consents.length === 0 ? (
            <Empty>Aucun consentement enregistré.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.consents.map((consent) => (
                <li key={consent.purpose} className="flex flex-wrap items-center justify-between gap-2 text-[0.9375rem]">
                  <span>
                    {labelOf(CONSENT_PURPOSES, consent.purpose)} <span className="text-sm text-muted-foreground">v{consent.version}</span>
                  </span>
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    {formatAdminDateTime(consent.createdAt)}
                    <Chip tone={consent.granted ? "ok" : "neutral"}>{consent.granted ? "Accepté" : "Refusé"}</Chip>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title={`Services suivis (${record.services.length})`}>
        {record.services.length === 0 ? (
          <Empty>Aucun service.</Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {record.services.map((service) => {
              const sync = service.lastSyncStatus ? SYNC_STATUS[service.lastSyncStatus] : null;
              return (
                <li key={service.followId} className="flex flex-col gap-3 rounded-control border border-border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {service.providerLabel}
                        {service.label ? <span className="font-normal text-muted-foreground"> · {service.label}</span> : null}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {service.openDues > 0
                          ? `${service.openDues} à payer · ${formatFcfa(service.openAmount)}`
                          : "Rien à payer"}
                        {service.role === "viewer" ? (
                          <>
                            {" · lecture seule, partagé par "}
                            {service.sharedBy ? (
                              <Link href={`/admin/utilisateurs/${service.sharedBy.id}`} className="font-semibold text-primary underline-offset-4 hover:underline">
                                {service.sharedBy.displayName ?? "un client sans prénom"}
                              </Link>
                            ) : (
                              "un autre client"
                            )}
                          </>
                        ) : null}
                        {service.muted ? " · messages coupés" : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {service.accountStatus !== "ACTIVE" ? <Chip tone="late">{service.accountStatus}</Chip> : null}
                      {service.automatic ? (
                        sync ? <Chip tone={sync.tone}>{sync.label}</Chip> : <Chip>Jamais vérifié</Chip>
                      ) : (
                        <Chip>Saisie manuelle</Chip>
                      )}
                    </div>
                  </div>
                  {service.automatic ? (
                    <p className="text-sm text-muted-foreground">
                      Dernière vérification : {service.lastSyncedAt ? formatAdminDateTime(service.lastSyncedAt) : "—"} · prochaine :{" "}
                      {service.nextSyncAt ? formatAdminDateTime(service.nextSyncAt) : "—"}
                    </p>
                  ) : null}
                  {service.references.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[0.9375rem]">
                        {service.references.map((reference) => (
                          <span key={reference.label}>
                            <span className="text-muted-foreground">{reference.label}</span>{" "}
                            <span className="font-mono font-semibold tabular-nums">{reference.masked}</span>
                          </span>
                        ))}
                      </p>
                      {service.lastSyncStatus === "invalid" ? (
                        <p className="text-sm text-late">
                          {service.providerLabel} ne reconnaît pas cette référence. Affichez-la en entier et comparez-la avec la facture (ou la box) du client : un chiffre en trop, en moins ou inversé suffit.
                        </p>
                      ) : null}
                      {allowed.reveal && !deleted ? (
                        <details>
                          <summary className="cursor-pointer text-sm font-semibold text-primary">Afficher la référence en entier (motif obligatoire)</summary>
                          <ActionForm action={revealReferenceAction} hidden={{ ...hidden, followId: service.followId }} className="mt-2">
                            <div className="flex flex-wrap gap-2">
                              <Input
                                name="reason"
                                required
                                minLength={5}
                                maxLength={500}
                                placeholder="Motif (conservé dans le journal)"
                                aria-label={`Motif : afficher la référence ${service.providerLabel}`}
                                className="h-10 max-w-sm flex-1"
                              />
                              <SubmitButton size="sm" variant="secondary" pendingLabel="…">
                                Afficher
                              </SubmitButton>
                            </div>
                          </ActionForm>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                  {service.runs.length > 0 ? (
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold text-primary">Dernières vérifications</summary>
                      <ul className="mt-2 flex flex-col gap-1 text-sm">
                        {service.runs.map((run, index) => (
                          <li key={index} className="flex flex-wrap gap-x-3 text-muted-foreground">
                            <span className="tabular-nums">{formatAdminDateTime(run.startedAt)}</span>
                            <span className={cn(run.status !== "ok" && "font-semibold text-late")}>{statusLabel(SYNC_STATUS, run.status)}</span>
                            <span>{labelOf(SYNC_TRIGGERS, run.trigger)}</span>
                            {run.durationMs !== null ? <span>{run.durationMs} ms</span> : null}
                            {run.duesCount !== null ? <span>{run.duesCount} ouverte(s)</span> : null}
                            {run.error ? <span className="font-mono text-xs">{run.error}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {allowed.assist && service.automatic && record.status !== "deleted" ? (
                    <ActionForm action={forceSyncAction} hidden={{ ...hidden, followId: service.followId }}>
                      <SubmitButton size="sm" variant="secondary" className="h-auto min-h-8 max-w-full self-start py-1.5 text-left whitespace-normal" pendingLabel="Vérification…">
                        Vérifier maintenant chez {service.providerLabel}
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Destinataires (${record.contacts.length})`}>
          {record.contacts.length === 0 ? (
            <Empty>Aucun proche ajouté.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.contacts.map((contact) => {
                const status = CONTACT_STATUS[contact.status];
                return (
                  <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 text-[0.9375rem]">
                    <span>
                      {contact.label ?? "Sans nom"}{" "}
                      <span className="text-sm text-muted-foreground tabular-nums">
                        {contact.channel === "account" ? (
                          <Link href={`/admin/utilisateurs/${contact.maskedAddress}`} prefetch={false} className="font-semibold text-primary underline-offset-4 hover:underline">
                            partage en retour
                          </Link>
                        ) : (
                          `${contact.channel === "email" ? "email" : "WhatsApp"} · ${contact.maskedAddress}`
                        )}{" "}
                        ·{" "}
                        {contact.allServices ? "tous les services" : `${contact.serviceCount} service${contact.serviceCount > 1 ? "s" : ""} choisi${contact.serviceCount > 1 ? "s" : ""}`}
                        {contact.appAccess || contact.share ? ` · app : ${contact.share ? (SHARE_STATUS[contact.share] ?? contact.share) : "proposé, sans réponse"}` : ""}
                      </span>
                    </span>
                    {status ? <Chip tone={status.tone}>{status.label}</Chip> : <Chip>{contact.status}</Chip>}
                  </li>
                );
              })}
            </ul>
          )}
          {record.sharesReceived.length > 0 ? (
            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3">
              <h3 className="text-sm font-semibold text-muted-foreground">Partages reçus d&apos;autres clients</h3>
              <ul className="flex flex-col gap-1 text-[0.9375rem]">
                {record.sharesReceived.map((share) => (
                  <li key={share.id} className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/admin/utilisateurs/${share.ownerId}`} className="font-semibold text-primary underline-offset-4 hover:underline">
                      {share.ownerName ?? "Client sans prénom"}
                    </Link>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {SHARE_STATUS[share.status] ?? share.status} le {formatAdminDateTime(share.answeredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>

        <Section title="Demandes d'aide">
          {record.tickets.length === 0 ? (
            <Empty>Aucune demande d&apos;aide.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.tickets.map((ticket) => {
                const status = TICKET_STATUS[ticket.status];
                return (
                  <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-2 text-[0.9375rem]">
                    <span>
                      <Link href={`/admin/support/${ticket.id}`} className="font-semibold text-primary underline-offset-4 hover:underline">
                        {ticket.subject ?? "Demande"}
                      </Link>{" "}
                      <span className="text-sm text-muted-foreground">
                        {ticket.channel} · {formatAdminDateTime(ticket.createdAt)}
                      </span>
                    </span>
                    {status ? <Chip tone={status.tone}>{status.label}</Chip> : <Chip>{ticket.status}</Chip>}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <Section title="Rappels envoyés (20 derniers)">
        {record.notifications.length === 0 ? (
          <Empty>Aucun message envoyé.</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {record.notifications.map((notification) => {
              const status = NOTIFICATION_STATUS[notification.status];
              return (
                <li key={notification.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[0.9375rem]">
                  <span>
                    {labelOf(EVENT_TYPES, notification.eventType)}{" "}
                    <span className="text-sm text-muted-foreground">
                      {labelOf(SEND_CHANNELS, notification.channel)} · {formatAdminDateTime(notification.createdAt)}
                    </span>
                    {notification.error ? <span className="block font-mono text-xs text-late">{notification.error}</span> : null}
                  </span>
                  {status ? <Chip tone={status.tone}>{status.label}</Chip> : <Chip>{notification.status}</Chip>}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Conversation">
        {record.messages.length === 0 ? (
          <Empty>Aucun message échangé.</Empty>
        ) : (
          <details>
            <summary className="cursor-pointer text-[0.9375rem] font-semibold text-primary">
              Afficher les {record.messages.length} derniers messages
            </summary>
            <ol className="mt-3 flex flex-col gap-2">
              {record.messages.map((message) => {
                const content = readableMessage(message.kind, message.body);
                return (
                <li key={message.id} className={cn("flex flex-col gap-0.5", message.direction === "out" ? "items-end" : "items-start")}>
                  <p
                    className={cn(
                      "max-w-[85%] rounded-control px-3 py-2 text-[0.9375rem] whitespace-pre-line",
                      message.direction === "out" ? "bg-accent text-accent-foreground" : "bg-muted text-foreground",
                    )}
                  >
                    {content.note ? <em className="text-muted-foreground">{content.text}</em> : content.text}
                  </p>
                  <span className="text-xs text-muted-foreground">
                    {message.author === "user" ? "Client" : message.author === "staff" ? "Équipe" : "Bot"} · {formatAdminDateTime(message.createdAt)}
                    {message.status ? ` · ${statusLabel(NOTIFICATION_STATUS, message.status)}` : ""}
                  </span>
                </li>
                );
              })}
            </ol>
          </details>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Sessions ouvertes (${record.sessions.length})`}>
          {record.sessions.length === 0 ? (
            <Empty>Aucune session ouverte.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.sessions.map((session) => (
                <li key={session.id} className="text-[0.9375rem]">
                  {session.device ?? "Appareil inconnu"}{" "}
                  <span className="text-sm text-muted-foreground">
                    {labelOf(AUTH_METHODS, session.method)} · vu le {formatAdminDateTime(session.lastSeenAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {allowed.assist && record.sessions.length > 0 ? (
            <ReasonForm action={revokeSessionsAction} hidden={hidden} label="Déconnecter partout" pending="Déconnexion…" />
          ) : null}
        </Section>

        <Section title="Blocages">
          {record.blocks.length === 0 ? (
            <Empty>Aucun blocage en cours.</Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.blocks.map((block, index) => (
                <li key={index} className="text-[0.9375rem]">
                  <Chip tone="late">{block.type === "phone" ? "Numéro" : block.type === "email" ? "Adresse" : block.type}</Chip>{" "}
                  {block.reason}{" "}
                  <span className="text-sm text-muted-foreground">
                    {block.until ? `jusqu'au ${formatAdminDateTime(block.until)}` : "sans limite"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {allowed.assist && record.blocks.length > 0 ? (
            <ReasonForm action={unblockAction} hidden={hidden} label="Débloquer" pending="Déblocage…" />
          ) : null}
        </Section>
      </div>

      {requests && (!deleted || requests.recent.length > 0) ? (
        <div id="donnees" className="scroll-mt-20">
          <Section title="Ses droits sur ses données">
            {deleted ? null : (
              <p className="text-[0.9375rem] text-muted-foreground">
                Le client fait tout lui-même dans Réglages → Mes données. Enregistrez une demande ici s&apos;il ne peut plus se connecter ou s&apos;il vous a écrit.
              </p>
            )}
            {requests.pending.length > 0 ? (
              <ul className="flex flex-col gap-3">
                {requests.pending.map((request) => (
                  <RequestActions key={request.id} request={request} hasEmail={record.maskedEmail !== null} now={new Date()} />
                ))}
              </ul>
            ) : null}
            {deleted ? null : <RecordRequestForm userId={record.id} />}
            {requests.recent.length > 0 ? (
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">Déjà traitées</h3>
                <RecentRequests requests={requests.recent} />
              </div>
            ) : null}
          </Section>
        </div>
      ) : null}

      {!deleted && (allowed.tester || tester) ? (
        <Section title="Membre testeur">
          <p className="text-[0.9375rem] text-muted-foreground">
            {tester === "current"
              ? `Membre testeur depuis le ${formatAdminDate(record.testerSince)} : il voit aussi les fournisseurs en essai. Le repasser en client ne change ni son compte, ni ses services, ni ses rappels.`
              : tester === "former"
                ? `Ancien membre testeur (depuis le ${formatAdminDate(record.testerSince)}), redevenu client. Sa date d'origine est gardée s'il revient.`
                : "Un membre testeur essaie Kpoda avant tout le monde : il voit aussi les fournisseurs en essai."}
          </p>
          {allowed.tester ? (
            <ActionForm action={setTesterAction} hidden={{ ...hidden, tester: tester === "current" ? "0" : "1" }}>
              <div className="flex flex-wrap gap-2">
                <Input
                  name="reason"
                  maxLength={500}
                  placeholder="Note facultative (ex. a écrit « Je veux tester »)"
                  aria-label="Note facultative, conservée dans le journal"
                  className="h-10 max-w-sm flex-1"
                />
                <SubmitButton size="sm" variant={tester === "current" ? "secondary" : "default"} pendingLabel="Enregistrement…">
                  {tester === "current" ? "Repasser en client" : "Passer en membre testeur"}
                </SubmitButton>
              </div>
            </ActionForm>
          ) : null}
        </Section>
      ) : null}

      {allowed.suspend && record.status !== "deleted" ? (
        <Section title="Compte">
          <p className="text-[0.9375rem] text-muted-foreground">
            {record.status === "suspended"
              ? "Compte suspendu : aucune connexion, aucun rappel, le bot ne répond plus."
              : "Suspendre ferme les sessions, arrête les rappels et le bot. Réversible."}
          </p>
          <ReasonForm
            action={setSuspendedAction}
            hidden={{ ...hidden, suspended: record.status === "suspended" ? "0" : "1" }}
            label={record.status === "suspended" ? "Réactiver le compte" : "Suspendre le compte"}
            pending="Enregistrement…"
            destructive={record.status !== "suspended"}
          />
        </Section>
      ) : null}
    </div>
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

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[0.9375rem] text-muted-foreground">{children}</p>;
}

function Facts({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[0.9375rem]">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ContactLine({
  label,
  masked,
  verified,
  field,
  canReveal,
  hidden,
}: {
  label: string;
  masked: string | null;
  verified: boolean;
  field: "phone" | "email";
  canReveal: boolean;
  hidden: Record<string, string>;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-border pb-3">
      <p className="flex flex-wrap items-center gap-2 text-[0.9375rem]">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold tabular-nums">{masked ?? "—"}</span>
        {masked ? <Chip tone={verified ? "ok" : "soon"}>{verified ? "Vérifié" : "Non vérifié"}</Chip> : null}
      </p>
      {masked && canReveal ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Afficher en entier (motif obligatoire)</summary>
          <ActionForm action={revealContactAction} hidden={{ ...hidden, field }} className="mt-2">
            <div className="flex flex-wrap gap-2">
              <Input name="reason" required minLength={5} maxLength={500} placeholder="Motif (conservé dans le journal)" className="h-10 max-w-sm flex-1" />
              <SubmitButton size="sm" variant="secondary" pendingLabel="…">
                Afficher
              </SubmitButton>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}

function ReasonForm({
  action,
  hidden,
  label,
  pending,
  destructive = false,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  hidden: Record<string, string>;
  label: string;
  pending: string;
  destructive?: boolean;
}) {
  return (
    <ActionForm action={action} hidden={hidden}>
      <div className="flex flex-wrap gap-2">
        <Input name="reason" required minLength={5} maxLength={500} placeholder="Motif (conservé dans le journal)" aria-label={`Motif : ${label}`} className="h-10 max-w-sm flex-1" />
        <SubmitButton size="sm" variant={destructive ? "destructive" : "secondary"} pendingLabel={pending}>
          {label}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
