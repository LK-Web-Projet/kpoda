import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { AdminNav } from "@/components/kpoda/admin/admin-nav";
import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { STAFF_ROLE_LABELS } from "@/core/security";
import { logoutStaffAction } from "@/server/actions/staff";
import { requireStaff } from "@/server/staff/session";

/**
 * Back-office : en-tête (membre connecté, déconnexion) + rubriques permises au rôle.
 * Rien n'est rendu sans session de l'équipe valide ; chaque page revérifie sa permission.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <SkipLink />
      <Suspense fallback={<AdminSkeleton />}>
        <StaffShell>{children}</StaffShell>
      </Suspense>
    </>
  );
}

async function StaffShell({ children }: { children: ReactNode }) {
  const { staff } = await requireStaff();
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 md:h-16">
          <div className="flex items-center gap-2">
            <Wordmark href="/admin" />
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-sm font-semibold text-accent-foreground">Admin</span>
          </div>
          <div className="flex items-center gap-3">
            <p className="hidden text-right text-sm leading-tight sm:block">
              <span className="block font-semibold text-foreground">{staff.name}</span>
              <span className="text-muted-foreground">{STAFF_ROLE_LABELS[staff.role]}</span>
            </p>
            <form action={logoutStaffAction}>
              <Button type="submit" variant="ghost" size="sm">
                <LogOut aria-hidden />
                Déconnexion
              </Button>
            </form>
          </div>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 pt-3 pb-10 md:flex-row md:gap-8 md:pt-6">
        <AdminNav role={staff.role} className="-mx-4 border-b border-border px-4 pb-3 md:sticky md:top-22 md:mx-0 md:w-52 md:shrink-0 md:self-start md:border-0 md:p-0" />
        <main id="contenu" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </>
  );
}

function AdminSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-10 w-1/3" />
      <Skeleton className="h-40 w-full rounded-card" />
      <Skeleton className="h-40 w-full rounded-card" />
    </div>
  );
}
