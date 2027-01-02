import { ChevronLeft, ChevronRight, LayoutGrid, List, Mail, Phone, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Chip, CustomerStatusChip, TesterChip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDate, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { FormError } from "@/components/kpoda/auth/form-error";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isDomainError } from "@/core/errors";
import { can } from "@/core/security/permissions";
import { CUSTOMER_PAGE_SIZE, type CustomerHit, listAllCustomers, listAppUsers, listTesterMembers, searchCustomers, type TesterKind } from "@/core/staff";
import { APP_PLATFORM_LABELS, type AppPlatform } from "@/lib/install";
import { cn } from "@/lib/utils";
import { requestContext } from "@/server/auth/request";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Clients" };

const KIND_LABELS = { phone: "numéro", email: "adresse email", id: "identifiant", reference: "référence", name: "prénom" } as const;

/** Filtres de la liste : « ?filtre=tous » (super-administrateur), « testeurs », « anciens » ou « application ». */
const FILTERS = [
  { value: null, label: "Rechercher" },
  { value: "tous", label: "Tous les clients", all: true },
  { value: "testeurs", label: "Membres testeurs", kind: "current" },
  { value: "anciens", label: "Anciens membres testeurs", kind: "former" },
  { value: "application", label: "Application installée", app: true },
] as const satisfies ReadonlyArray<{ value: string | null; label: string; kind?: TesterKind; app?: true; all?: true }>;

type Filter = (typeof FILTERS)[number];

/** Affichage des résultats : « ?vue=cartes », liste sinon. */
type View = "liste" | "cartes";

type Where = { readonly filtre: string | null; readonly q?: string; readonly page?: number; readonly vue: View };

function hrefOf(where: Where): string {
  const params = new URLSearchParams();
  if (where.filtre) params.set("filtre", where.filtre);
  if (where.q) params.set("q", where.q);
  if (where.page && where.page > 1) params.set("page", String(where.page));
  if (where.vue === "cartes") params.set("vue", "cartes");
  const query = params.toString();
  return query ? `/admin/utilisateurs?${query}` : "/admin/utilisateurs";
}

type Shown = {
  readonly hits: readonly CustomerHit[];
  readonly summary: string;
  readonly empty: string;
  readonly pager?: { readonly page: number; readonly pages: number };
};

/** Recherche d'un client, liste de tous les clients (super-administrateur), des membres testeurs ou des applications installées. */
export default async function Page({ searchParams }: PageProps<"/admin/utilisateurs">) {
  const { staff } = await requireStaff("users.read");
  const params = await searchParams;
  const raw = params.q;
  const query = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  const filters = FILTERS.filter((f) => !("all" in f) || can(staff.role, "users.list"));
  const filter: Filter = filters.find((f) => f.value !== null && f.value === params.filtre) ?? FILTERS[0];
  const view: View = params.vue === "cartes" ? "cartes" : "liste";
  const requestedPage = typeof params.page === "string" ? Number.parseInt(params.page, 10) : 1;
  const actor = { id: staff.id, role: staff.role };

  let shown: Shown | null = null;
  let error: string | null = null;
  try {
    if ("all" in filter) {
      const all = await listAllCustomers(customerAdminDeps(), actor, { page: requestedPage }, await requestContext());
      const from = (all.page - 1) * CUSTOMER_PAGE_SIZE + 1;
      shown = {
        hits: all.hits,
        summary: all.total === 0 ? "" : `${all.total} client${all.total > 1 ? "s" : ""} · ${from} à ${from + all.hits.length - 1}`,
        empty: "Aucun client inscrit pour l'instant.",
        pager: all.pages > 1 ? { page: all.page, pages: all.pages } : undefined,
      };
    } else if ("kind" in filter) {
      const hits = await listTesterMembers(customerAdminDeps(), actor, { kind: filter.kind }, await requestContext());
      shown = {
        hits,
        summary: testerCount(hits.length, filter.kind === "former"),
        empty:
          filter.kind === "current"
            ? "Aucun membre testeur pour l'instant. Cherchez la personne, ouvrez sa fiche, puis « Passer en membre testeur »."
            : "Aucun ancien membre testeur.",
      };
    } else if ("app" in filter) {
      const hits = await listAppUsers(customerAdminDeps(), actor, await requestContext());
      shown = {
        hits,
        summary: `${hits.length} compte${hits.length > 1 ? "s" : ""} avec l'application installée`,
        empty: "Aucun compte n'a encore ouvert Kpoda depuis l'icône de l'application installée.",
      };
    } else if (query) {
      const result = await searchCustomers(customerAdminDeps(), actor, { query }, await requestContext());
      shown = {
        hits: result.hits,
        summary: `${result.hits.length} résultat${result.hits.length > 1 ? "s" : ""} · trouvé par ${result.kinds.map((kind) => KIND_LABELS[kind]).join(", ")}`,
        empty: "Aucun client trouvé. Un numéro se tape tel quel (01 97 00 00 81 ou +229…), une adresse en entier.",
      };
    }
  } catch (e) {
    if (!isDomainError(e)) throw e;
    error = e.userMessage;
  }

  const here: Where = { filtre: filter.value, q: filter.value === null ? query : undefined, page: shown?.pager?.page, vue: view };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Clients</h1>
        <p className="text-base text-muted-foreground">
          {"all" in filter
            ? "Tous les comptes, les plus récents d'abord. Numéros et adresses restent masqués ; chaque page consultée est notée au journal."
            : "app" in filter
            ? "Comptes qui ont ouvert Kpoda au moins une fois depuis l'icône de l'application installée, les plus récents d'abord. Un compte est noté à sa première ouverture depuis l'icône."
            : "kind" in filter
            ? filter.kind === "current"
              ? "Les membres testeurs voient aussi les fournisseurs en essai. Pour en ajouter un : ouvrez sa fiche, puis « Passer en membre testeur »."
              : "Membres testeurs redevenus clients. Leur date d'origine est gardée."
            : "Numéro WhatsApp, adresse email, référence de compteur ou d'abonné, prénom, ou identifiant du compte."}
        </p>
      </header>

      <nav aria-label="Filtres" className="flex flex-wrap gap-2">
        {filters.map((f) => {
          const active = f.value === filter.value;
          return (
            <Link
              key={f.label}
              href={hrefOf({ filtre: f.value, vue: view })}
              aria-current={active ? "page" : undefined}
              className={cn(buttonVariants({ variant: active ? "default" : "outline", size: "sm" }))}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>

      {filter.value === null ? (
        <form method="get" role="search" className="flex gap-2">
          <label htmlFor="q" className="sr-only">
            Rechercher un client
          </label>
          {view === "cartes" ? <input type="hidden" name="vue" value="cartes" /> : null}
          <Input id="q" name="q" defaultValue={query} placeholder="ex. 01 97 00 00 81" autoComplete="off" autoFocus className="h-12 min-w-0 flex-1" />
          <button type="submit" className={buttonVariants()}>
            <Search aria-hidden />
            Rechercher
          </button>
        </form>
      ) : null}

      {error ? <FormError message={error} /> : null}

      {shown ? (
        shown.hits.length === 0 ? (
          <p className="rounded-card border border-dashed border-border p-6 text-center text-muted-foreground">{shown.empty}</p>
        ) : (
          <section aria-label={filter.value === null ? "Résultats" : filter.label} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">{shown.summary}</p>
              <ViewSwitch here={here} />
            </div>
            {view === "cartes" ? <CustomerCards hits={shown.hits} /> : <CustomerList hits={shown.hits} />}
            {shown.pager ? <Pager here={here} page={shown.pager.page} pages={shown.pager.pages} /> : null}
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

/** « installée le 29 décembre 2026 (Android) ». */
function appLine(hit: CustomerHit): string | null {
  if (!hit.appInstalledAt) return null;
  const platform = hit.appPlatform ? ` (${APP_PLATFORM_LABELS[hit.appPlatform as AppPlatform] ?? hit.appPlatform})` : "";
  return `application installée le ${formatAdminDate(hit.appInstalledAt)}${platform}`;
}

function ViewSwitch({ here }: { here: Where }) {
  const options = [
    { vue: "liste", label: "Liste", Icon: List },
    { vue: "cartes", label: "Cartes", Icon: LayoutGrid },
  ] as const;
  return (
    <div role="group" aria-label="Affichage" className="inline-flex rounded-lg border border-border bg-card p-0.5">
      {options.map(({ vue, label, Icon }) => {
        const active = here.vue === vue;
        return (
          <Link
            key={vue}
            href={hrefOf({ ...here, vue })}
            aria-current={active ? "true" : undefined}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        );
      })}
    </div>
  );
}

function Pager({ here, page, pages }: { here: Where; page: number; pages: number }) {
  const link = cn(buttonVariants({ variant: "outline", size: "sm" }));
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-2">
      {page > 1 ? (
        <Link href={hrefOf({ ...here, page: page - 1 })} className={link}>
          <ChevronLeft aria-hidden />
          Précédente
        </Link>
      ) : (
        <span />
      )}
      <p className="text-sm text-muted-foreground tabular-nums">
        Page {page} sur {pages}
      </p>
      {page < pages ? (
        <Link href={hrefOf({ ...here, page: page + 1 })} className={link}>
          Suivante
          <ChevronRight aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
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
                {appLine(hit) ? ` · ${appLine(hit)}` : ""}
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

function CustomerCards({ hits }: { hits: readonly CustomerHit[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {hits.map((hit) => {
        const name = hit.displayName ?? "Sans prénom";
        const app = appLine(hit);
        return (
          <li key={hit.id} className="min-w-0">
            <Link
              href={`/admin/utilisateurs/${hit.id}`}
              className="flex h-full flex-col gap-3 rounded-card border border-border bg-card p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <div className="flex items-center gap-3">
                <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 font-heading text-lg font-extrabold text-primary">
                  {hit.displayName ? hit.displayName.trim().charAt(0).toUpperCase() : "?"}
                </span>
                <div className="flex min-w-0 flex-col">
                  <p className="truncate font-semibold" title={name}>
                    {name}
                  </p>
                  <p className="text-sm text-muted-foreground">inscrit le {formatAdminDate(hit.createdAt)}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <CustomerStatusChip status={hit.status} />
                <TesterChip tester={hit.tester} />
                {hit.appInstalledAt ? <Chip>Application</Chip> : null}
              </div>
              <ul className="flex flex-col gap-1 text-sm text-muted-foreground tabular-nums">
                {hit.maskedPhone ? (
                  <li className="flex items-center gap-2">
                    <Phone aria-hidden className="size-4 shrink-0" />
                    <span className="sr-only">Numéro : </span>
                    <span className="min-w-0 break-all">{hit.maskedPhone}</span>
                  </li>
                ) : null}
                {hit.maskedEmail ? (
                  <li className="flex items-center gap-2">
                    <Mail aria-hidden className="size-4 shrink-0" />
                    <span className="sr-only">Adresse : </span>
                    <span className="min-w-0 break-all">{hit.maskedEmail}</span>
                  </li>
                ) : null}
                {!hit.maskedPhone && !hit.maskedEmail ? <li>Aucun moyen de contact</li> : null}
              </ul>
              <p className="mt-auto text-sm text-muted-foreground">
                {hit.servicesCount} service{hit.servicesCount > 1 ? "s" : ""}
                {app ? ` · ${app}` : ""}
                {hit.matchedProviders ? ` · référence ${hit.matchedProviders.join(", ")}` : ""}
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
