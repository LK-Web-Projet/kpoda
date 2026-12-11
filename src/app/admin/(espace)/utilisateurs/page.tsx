import { ChevronRight, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CustomerStatusChip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime } from "@/components/kpoda/admin/format";
import { FormError } from "@/components/kpoda/auth/form-error";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isDomainError } from "@/core/errors";
import { type CustomerSearch, searchCustomers } from "@/core/staff";
import { requestContext } from "@/server/auth/request";
import { customerAdminDeps } from "@/server/staff/customers-deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Clients" };

const KIND_LABELS = { phone: "numéro", email: "adresse email", id: "identifiant", reference: "référence", name: "prénom" } as const;

/** Recherche d'un client (numéro, email, identifiant, référence de compteur, prénom). */
export default async function Page({ searchParams }: PageProps<"/admin/utilisateurs">) {
  const { staff } = await requireStaff("users.read");
  const raw = (await searchParams).q;
  const query = typeof raw === "string" ? raw.trim().slice(0, 120) : "";

  let result: CustomerSearch | null = null;
  let error: string | null = null;
  if (query) {
    try {
      result = await searchCustomers(customerAdminDeps(), { id: staff.id, role: staff.role }, { query }, await requestContext());
    } catch (e) {
      if (!isDomainError(e)) throw e;
      error = e.userMessage;
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Clients</h1>
        <p className="text-base text-muted-foreground">
          Numéro WhatsApp, adresse email, référence de compteur ou d&apos;abonné, prénom, ou identifiant du compte.
        </p>
      </header>

      <form method="get" role="search" className="flex gap-2">
        <label htmlFor="q" className="sr-only">
          Rechercher un client
        </label>
        <Input id="q" name="q" defaultValue={query} placeholder="ex. 01 97 00 00 81" autoComplete="off" autoFocus className="h-12 flex-1" />
        <button type="submit" className={buttonVariants()}>
          <Search aria-hidden />
          Rechercher
        </button>
      </form>

      {error ? <FormError message={error} /> : null}

      {result ? (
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
            <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
              {result.hits.map((hit) => (
                <li key={hit.id}>
                  <Link
                    href={`/admin/utilisateurs/${hit.id}`}
                    className="flex items-center gap-3 p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {hit.displayName ?? "Sans prénom"}
                        <CustomerStatusChip status={hit.status} />
                      </p>
                      <p className="text-sm text-muted-foreground tabular-nums">
                        {[hit.maskedPhone, hit.maskedEmail].filter(Boolean).join(" · ") || "Aucun moyen de contact"}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {hit.servicesCount} service{hit.servicesCount > 1 ? "s" : ""} · inscrit le {formatAdminDateTime(hit.createdAt)}
                        {hit.matchedProviders ? ` · référence ${hit.matchedProviders.join(", ")}` : ""}
                      </p>
                    </div>
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      ) : null}
    </div>
  );
}
