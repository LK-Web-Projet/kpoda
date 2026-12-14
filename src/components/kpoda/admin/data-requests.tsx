/**
 * Demandes de droits dans le back-office : liste à traiter, et ce qu'on peut faire de chacune.
 */
import Link from "next/link";
import { Chip, labelOf } from "@/components/kpoda/admin/customer-bits";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { ReasonField } from "@/components/kpoda/admin/ops-bits";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Input } from "@/components/ui/input";
import { DATA_REQUEST_TYPES, type DataRequestRow, dataRequestDeadline, DELETE_CONFIRMATION } from "@/core/staff";
import { closeDataRequestAction, deleteAccountByStaffAction, recordDataRequestAction, sendExportAction } from "@/server/actions/admin-data";

const DAY_MS = 86_400_000;

export function DeadlineChip({ createdAt, now }: { createdAt: Date; now: Date }) {
  const days = Math.ceil((dataRequestDeadline(createdAt).getTime() - now.getTime()) / DAY_MS);
  if (days <= 0) return <Chip tone="late">Délai dépassé</Chip>;
  return <Chip tone={days <= 7 ? "soon" : "neutral"}>Encore {days} j</Chip>;
}

/** Demandes à traiter, avec un lien vers la fiche où elles se traitent. */
export function PendingRequests({ requests, now }: { requests: readonly DataRequestRow[]; now: Date }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
      {requests.map((request) => (
        <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
          <span>
            <Link href={`/admin/utilisateurs/${request.userId}#donnees`} prefetch={false} className="font-semibold text-primary underline-offset-4 hover:underline">
              {labelOf(DATA_REQUEST_TYPES, request.type)}
            </Link>
            <span className="block text-sm text-muted-foreground">Enregistrée le {formatAdminDateTime(request.createdAt)}</span>
          </span>
          <DeadlineChip createdAt={request.createdAt} now={now} />
        </li>
      ))}
    </ul>
  );
}

export function RecentRequests({ requests }: { requests: readonly DataRequestRow[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {requests.map((request) => (
        <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[0.9375rem]">
          <span>
            {labelOf(DATA_REQUEST_TYPES, request.type)}{" "}
            <span className="text-sm text-muted-foreground">
              {request.origin === "staff" ? "par l'équipe" : "par la personne, dans l'application"}
              {request.completedAt ? ` · ${formatAdminDateTime(request.completedAt)}` : ""}
            </span>
          </span>
          <Chip tone={request.status === "done" ? "ok" : "neutral"}>{request.status === "done" ? "Faite" : "Refusée"}</Chip>
        </li>
      ))}
    </ul>
  );
}

/** Sur la fiche client : traiter ou refuser une demande. */
export function RequestActions({ request, hasEmail, now }: { request: DataRequestRow; hasEmail: boolean; now: Date }) {
  const hidden = { requestId: request.id };
  return (
    <li className="flex flex-col gap-3 rounded-control border border-border p-3">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{labelOf(DATA_REQUEST_TYPES, request.type)}</span>
        <DeadlineChip createdAt={request.createdAt} now={now} />
      </p>
      {request.type === "export" ? (
        hasEmail ? (
          <ActionForm action={sendExportAction} hidden={hidden}>
            <p className="text-[0.9375rem] text-muted-foreground">Le client reçoit à son adresse un lien valable 3 jours. Vous ne voyez pas le contenu du fichier.</p>
            <ReasonField id={`envoyer-${request.id}`} />
            <SubmitButton size="sm" className="self-start" pendingLabel="Envoi…">
              Envoyer le lien au client
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-[0.9375rem] text-muted-foreground">Ce compte n&apos;a pas d&apos;adresse email vérifiée : le client doit d&apos;abord en ajouter une dans ses réglages.</p>
        )
      ) : null}
      {request.type === "rectification" ? (
        <ActionForm action={closeDataRequestAction} hidden={{ ...hidden, done: "1" }}>
          <p className="text-[0.9375rem] text-muted-foreground">
            Le client corrige lui-même son nom, sa commune, son email et son numéro dans Réglages → Mon profil. Le nom du titulaire vient du fournisseur : c&apos;est lui qui le corrige.
          </p>
          <ReasonField id={`corriger-${request.id}`} label="Ce qui a été corrigé, et comment" />
          <SubmitButton size="sm" className="self-start" pendingLabel="Enregistrement…">
            C&apos;est corrigé
          </SubmitButton>
        </ActionForm>
      ) : null}
      {request.type === "deletion" ? (
        <ActionForm action={deleteAccountByStaffAction} hidden={hidden}>
          <p className="text-[0.9375rem] text-muted-foreground">
            Tout ce qui désigne la personne est effacé tout de suite, pour toujours. Elle en est prévenue par email si elle en a un.
          </p>
          <ReasonField id={`supprimer-${request.id}`} />
          <div className="flex flex-col gap-1">
            <label htmlFor={`confirmer-${request.id}`} className="text-sm font-semibold">
              Pour confirmer, écrivez {DELETE_CONFIRMATION}
            </label>
            <Input id={`confirmer-${request.id}`} name="confirmation" required maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} className="h-10 max-w-xs" />
          </div>
          <SubmitButton size="sm" variant="destructive" className="self-start" pendingLabel="Suppression…">
            Supprimer définitivement ce compte
          </SubmitButton>
        </ActionForm>
      ) : null}
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-primary">Refuser la demande</summary>
        <ActionForm action={closeDataRequestAction} hidden={{ ...hidden, done: "0" }} className="mt-2">
          <ReasonField id={`refuser-${request.id}`} label="Pourquoi" />
          <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Enregistrement…">
            Refuser
          </SubmitButton>
        </ActionForm>
      </details>
    </li>
  );
}

export function RecordRequestForm({ userId }: { userId: string }) {
  return (
    <details>
      <summary className="cursor-pointer text-[0.9375rem] font-semibold text-primary">Enregistrer une demande</summary>
      <ActionForm action={recordDataRequestAction} hidden={{ userId }} className="mt-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="demande-type" className="text-sm font-semibold">
            Ce que la personne demande
          </label>
          <select id="demande-type" name="type" className={adminSelect}>
            {Object.entries(DATA_REQUEST_TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <ReasonField id="demande-motif" label="Comment avez-vous vérifié que c'est bien elle ?" />
        <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Enregistrement…">
          Enregistrer la demande
        </SubmitButton>
      </ActionForm>
    </details>
  );
}
