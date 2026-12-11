import type { Metadata } from "next";
import Link from "next/link";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AUDIT_ACTIONS, type AuditAction } from "@/core/security";
import { AUDIT_ACTION_LABELS, type AuditRow, listAudit } from "@/core/staff";
import { cn } from "@/lib/utils";
import { staffDeps } from "@/server/staff/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Journal d'audit" };

const ACTOR_LABELS = { staff: "Équipe", user: "Client", system: "Système" } as const;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/**
 * Journal d'audit : qui, quoi, quand, sur qui, pourquoi (documentation/back-office.md, 3.8).
 * Lecture seule : la base refuse toute modification du journal.
 */
export default async function Page({ searchParams }: PageProps<"/admin/securite">) {
  const { staff } = await requireStaff("audit.read");
  const params = await searchParams;
  const filters = {
    action: one(params.action) ?? "",
    acteur: one(params.acteur) ?? "",
    auteur: one(params.auteur) ?? "",
    cible: one(params.cible) ?? "",
  };
  const before = one(params.avant);
  const page = await listAudit(staffDeps(), staff, {
    action: filters.action || null,
    actorType: filters.acteur || null,
    actorId: filters.auteur || null,
    targetId: filters.cible || null,
    before: before ? new Date(before) : null,
  });

  const query = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, ...extra })) if (value) search.set(key, value);
    const text = search.toString();
    return text ? `/admin/securite?${text}` : "/admin/securite";
  };
  const filtered = Object.values(filters).some(Boolean) || Boolean(before);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Journal d&apos;audit</h1>
        <p className="text-base text-muted-foreground">
          Toutes les actions sensibles, du plus récent au plus ancien. Le journal ne peut être ni modifié ni effacé.
        </p>
      </header>

      <form method="get" className="grid gap-3 rounded-card border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-action">Action</Label>
          <select id="filtre-action" name="action" defaultValue={filters.action} className={adminSelect}>
            <option value="">Toutes</option>
            {(Object.keys(AUDIT_ACTIONS) as AuditAction[]).map((action) => (
              <option key={action} value={action}>
                {AUDIT_ACTION_LABELS[action]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-acteur">Auteur</Label>
          <select id="filtre-acteur" name="acteur" defaultValue={filters.acteur} className={adminSelect}>
            <option value="">Tous</option>
            {Object.entries(ACTOR_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filtre-cible">Identifiant visé</Label>
          <Input id="filtre-cible" name="cible" defaultValue={filters.cible} maxLength={64} className="h-10" autoComplete="off" />
        </div>
        {filters.auteur ? <input type="hidden" name="auteur" value={filters.auteur} /> : null}
        <div className="flex items-end gap-2">
          <button type="submit" className={buttonVariants({ size: "sm" })}>
            Filtrer
          </button>
          {filtered ? (
            <Link href="/admin/securite" className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Tout afficher
            </Link>
          ) : null}
        </div>
      </form>

      {page.rows.length === 0 ? (
        <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">
          Aucune entrée pour ces critères.
        </p>
      ) : (
        <ol className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {page.rows.map((row) => (
            <li key={row.id}>
              <AuditLine row={row} staffNames={page.staffNames} hrefFor={query} />
            </li>
          ))}
        </ol>
      )}

      {page.nextBefore ? (
        <Link href={query({ avant: page.nextBefore.toISOString() })} className={buttonVariants({ variant: "secondary", className: "self-start" })}>
          Entrées plus anciennes
        </Link>
      ) : null}
    </div>
  );
}

function AuditLine({
  row,
  staffNames,
  hrefFor,
}: {
  row: AuditRow;
  staffNames: Readonly<Record<string, string>>;
  hrefFor: (extra: Record<string, string>) => string;
}) {
  const label = row.action in AUDIT_ACTION_LABELS ? AUDIT_ACTION_LABELS[row.action as AuditAction] : row.action;
  const actorType = row.actorType in ACTOR_LABELS ? ACTOR_LABELS[row.actorType as keyof typeof ACTOR_LABELS] : row.actorType;
  const actorName = row.actorId ? (staffNames[row.actorId] ?? row.actorId) : null;
  const targetName = row.targetId ? (row.targetType === "staff" ? (staffNames[row.targetId] ?? row.targetId) : row.targetId) : null;
  const details = row.metadata && typeof row.metadata === "object" ? JSON.stringify(row.metadata) : null;

  return (
    <div className="flex flex-col gap-1 p-3 sm:flex-row sm:gap-4">
      <p className="shrink-0 text-sm text-muted-foreground tabular-nums sm:w-32">{formatAdminDateTime(row.createdAt)}</p>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold">
          <span className={cn(row.action.startsWith("security.") && "text-late")}>{label}</span>
          <span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{row.action}</span>
        </p>
        <p className="text-sm text-muted-foreground">
          {actorType}
          {actorName && row.actorId ? (
            <>
              {" · "}
              <Link href={hrefFor({ auteur: row.actorId, avant: "" })} className="font-medium text-foreground underline-offset-4 hover:underline">
                {actorName}
              </Link>
            </>
          ) : null}
          {targetName && row.targetId ? (
            <>
              {" → "}
              {row.targetType ? `${row.targetType} ` : ""}
              <Link href={hrefFor({ cible: row.targetId, avant: "" })} className="font-mono text-foreground underline-offset-4 hover:underline">
                {targetName}
              </Link>
            </>
          ) : null}
        </p>
        {row.reason ? <p className="text-sm">Motif : « {row.reason} »</p> : null}
        {details ? <p className="truncate font-mono text-xs text-muted-foreground" title={details}>{details}</p> : null}
      </div>
    </div>
  );
}
