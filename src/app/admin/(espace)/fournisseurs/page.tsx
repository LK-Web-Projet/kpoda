import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Chip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime } from "@/components/kpoda/admin/format";
import { HealthChip, PROVIDER_STATUS } from "@/components/kpoda/admin/ops-bits";
import { listProviders, type ProviderBoardItem } from "@/core/ops";
import { opsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Fournisseurs" };

/** Catalogue et santé des fournisseurs sur 24 h. */
export default async function Page() {
  const { staff } = await requireStaff("providers.read");
  const providers = await listProviders(opsDeps(), { id: staff.id, role: staff.role });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Fournisseurs</h1>
        <p className="text-base text-muted-foreground">Dans l&apos;ordre où les clients les voient. Chiffres des dernières 24 heures.</p>
      </header>
      <Group title="Vérifiés automatiquement" providers={providers.filter((p) => p.automatic)} />
      <Group title="Suivis à la main" providers={providers.filter((p) => !p.automatic)} />
    </div>
  );
}

function Group({ title, providers }: { title: string; providers: readonly ProviderBoardItem[] }) {
  if (providers.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-heading text-lg font-bold">{title}</h2>
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
        {providers.map((provider) => (
          <li key={provider.code}>
            <Link
              href={`/admin/fournisseurs/${provider.code}`}
              prefetch={false}
              className="flex items-center gap-3 p-4 outline-none hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              {provider.icon ? <span aria-hidden className="w-8 shrink-0 text-center text-2xl">{provider.icon}</span> : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="font-semibold">{provider.label}</p>
                <p className="flex flex-wrap items-center gap-2">
                  <Chip tone={PROVIDER_STATUS[provider.status].tone}>{PROVIDER_STATUS[provider.status].label}</Chip>
                  {provider.checks ? <HealthChip health={provider.checks.health} /> : null}
                  {provider.breaker?.hold ? <Chip tone="late">Messages « réglée » retenus</Chip> : null}
                  {provider.known ? null : <Chip tone="late">Retiré de l&apos;application</Chip>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {provider.accounts} service{provider.accounts > 1 ? "s" : ""} suivi{provider.accounts > 1 ? "s" : ""}
                  {provider.checks && provider.checks.total > 0 ? ` · ${provider.checks.succeeded} vérifications réussies sur ${provider.checks.total}` : ""}
                  {provider.checks?.lastSuccessAt ? ` · dernière réussie : ${formatAdminDateTime(provider.checks.lastSuccessAt)}` : ""}
                </p>
              </div>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
