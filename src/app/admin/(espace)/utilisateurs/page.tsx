import { ChevronRight, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CustomerStatusChip, TesterChip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDate, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { FormError } from "@/components/kpoda/auth/form-error";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isDomainError } from "@/core/errors";
import { type CustomerHit, type CustomerSearch, listAppUsers, listTesterMembers, searchCustomers, type TesterKind } from "@/core/staff";
import { APP_PLATFORM_LABELS, type AppPlatform } from "@/lib/install";
import { cn } from "@/lib/utils";
import { requestContext } from "@/server/auth/request";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Clients" };

const KIND_LABELS = { phone: "numéro", email: "adresse email", id: "identifiant", reference: "référence", name: "prénom" } as const;

/** Filtres de la liste : « ?filtre=testeurs », « ?filtre=anciens » ou « ?filtre=application ». */
const FILTERS = [
  { value: null, label: "Rechercher" },
  { value: "testeurs", label: "Membres testeurs", kind: "current" },
  { value: "anciens", label: "Anciens membres testeurs", kind: "former" },
  { value: "application", label: "Application installée", app: true },
] as const satisfies ReadonlyArray<{ value: string | null; label: string; kind?: TesterKind; app?: true }>;

/** Recherche d'un client (numéro, email, identifiant, référence de compteur, prénom), ou liste des membres testeurs. */
export default async function Page({ searchParams }: PageProps<"/admin/utilisateurs">) {
  const { staff } = await requireStaff("users.read");
  const params = await searchParams;
  const raw = params.q;
  const query = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  const filter = FILTERS.find((f) => f.value !== null && f.value === params.filtre) ?? FILTERS[0];
  const actor = { id: staff.id, role: staff.role };

  let result: CustomerSearch | null = null;
  let testers: readonly CustomerHit[] | null = null;
  let error: string | null = null;
  try {
    if ("kind" in filter) testers = await listTesterMembers(customerAdminDeps(), actor, { kind: filter.kind }, await requestContext());
    else if ("app" in filter) testers = await listAppUsers(customerAdminDeps(), actor, await requestContext());
    else if (query) result = await searchCustomers(customerAdminDeps(), actor, { query }, await requestContext());
  } catch (e) {
    if (!isDomainError(e)) throw e;
    error = e.userMessage;
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Clients</h1>
        <p className="text-base text-muted-foreground">
          {"app" in filter
            ? "Comptes qui ont ouvert Kpoda au moins une fois depuis l'icône de l'application installée, les plus récents d'abord. Un compte est noté à sa première ouverture depuis l'icône."
            : "kind" in filter
            ? filter.kind === "current"
              ? "Les membres testeurs voient aussi les fournisseurs en essai. Pour en ajouter un : ouvrez sa fiche, puis « Passer en membre testeur »."
              : "Membres testeurs redevenus clients. Leur date d'origine est gardée."
            : "Numéro WhatsApp, adresse email, référence de compteur ou d'abonné, prénom, ou identifiant du compte."}
        </p>
      </header>

      <nav aria-label="Filtres" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const active = f.value === filter.value;
          return (
            <Link
              key={f.label}
              href={f.value ? `/admin/utilisateurs?filtre=${f.value}` : "/admin/utilisateurs"}
              aria-current={active ? "page" : undefined}
              className={cn(buttonVariants({ variant: active ? "default" : "outline", size: "sm" }))}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>

      {"kind" in filter || "app" in filter ? null : (
        <form method="get" role="search" className="flex gap-2">
          <label htmlFor="q" className="sr-only">
            Rechercher un client
          </label>
          <Input id="q" name="q" defaultValue={query} placeholder="ex. 01 97 00 00 81" autoComplete="off" autoFocus className="h-12 min-w-0 flex-1" />
          <button type="submit" className={buttonVariants()}>
            <Search aria-hidden />
            Rechercher
          </button>
        </form>
      )}

      {error ? <FormError message={error} /> : null}

      {testers ? (
        testers.length === 0 ? (
          <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">
            {"app" in filter
              ? "Aucun compte n'a encore ouvert Kpoda depuis l'icône de l'application installée."
              : "kind" in filter && filter.kind === "current"
              ? "Aucun membre testeur pour l'instant. Cherchez la personne, ouvrez sa fiche, puis « Passer en membre testeur »."
              : "Aucun ancien membre testeur."}
          </p>
        ) : (
          <section aria-label={filter.label} className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {"app" in filter
                ? `${testers.length} compte${testers.length > 1 ? "s" : ""} avec l'application installée`
                : testerCount(testers.length, "kind" in filter && filter.kind === "former")}
            </p>
            <CustomerList hits={testers} />
          </section>
        )
      ) : result ? (
        result.hits.length === 0 ? (
          <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">
            Aucun client trouvé. Un numéro se tape tel quel (01 97 00 00 81 ou +229…), une adresse en entier.
          </p>
        ) : (
          <section aria-label="Résultats" className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              {result.hits.length} résultat{result.hits.length > 1 ? "s" : ""} · trouvé par{" "}
              {result.kinds.map((kind) => KIND_LABELS[kind]).join(", ")}
            </p>
            <CustomerList hits={result.hits} />
          </section>
        )
      ) : null}
    </div>
  );
}

/** « 1 membre testeur », « 3 anciens membres testeurs ». */
function testerCount(n: number, former: boolean): string {
  const s = n > 1 ? "s" : "";
  return `${n} ${former ? `ancien${s} ` : ""}membre${s} testeur${s}`;
}

function CustomerList({ hits }: { hits: readonly CustomerHit[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
      {hits.map((hit) => (
        <li key={hit.id}>
          <Link
            href={`/admin/utilisateurs/${hit.id}`}
            className="flex items-center gap-3 p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {hit.displayName ?? "Sans prénom"}
                <CustomerStatusChip status={hit.status} />
                <TesterChip tester={hit.tester} />
              </p>
              <p className="text-sm break-words text-muted-foreground tabular-nums">
                {[hit.maskedPhone, hit.maskedEmail].filter(Boolean).join(" · ") || "Aucun moyen de contact"}
              </p>
              <p className="text-sm text-muted-foreground">
                {hit.servicesCount} service{hit.servicesCount > 1 ? "s" : ""} · inscrit le {formatAdminDateTime(hit.createdAt)}
                {hit.tester && hit.testerSince ? ` · membre testeur depuis le ${formatAdminDate(hit.testerSince)}` : ""}
                {hit.appInstalledAt ? ` · application installée le ${formatAdminDate(hit.appInstalledAt)}${hit.appPlatform ? ` (${APP_PLATFORM_LABELS[hit.appPlatform as AppPlatform] ?? hit.appPlatform})` : ""}` : ""}
                {hit.matchedProviders ? ` · référence ${hit.matchedProviders.join(", ")}` : ""}
              </p>
            </div>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
