import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/components/kpoda/auth/form-error";
import { adminSectionsFor } from "@/components/kpoda/admin/sections";
import { STAFF_ROLE_DESCRIPTIONS, STAFF_ROLE_LABELS } from "@/core/security";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Vue d'ensemble" };

/** Accueil du back-office. Les chiffres du jour arrivent avec la partie « exploitation » de l'étape 9. */
export default async function Page({ searchParams }: PageProps<"/admin">) {
  const { staff } = await requireStaff("dashboard.view");
  const refused = (await searchParams).refus === "1";
  const sections = adminSectionsFor(staff.role).filter((section) => section.href !== "/admin");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Bonjour {staff.name}</h1>
        <p className="text-base text-muted-foreground">
          {STAFF_ROLE_LABELS[staff.role]} · {STAFF_ROLE_DESCRIPTIONS[staff.role]}
        </p>
      </header>
      {refused ? <FormError message="Cette rubrique n'est pas accessible avec votre rôle." /> : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map(({ href, label, icon: Icon, description }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex h-full flex-col gap-2 rounded-card border border-border bg-card p-4 outline-none hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex items-center gap-2 font-heading text-lg font-bold text-foreground">
                <Icon aria-hidden className="size-5 text-primary" />
                {label}
              </span>
              <span className="text-sm text-muted-foreground">{description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
