import { ChevronRight, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ThemeSwitcher } from "@/components/kpoda/theme-switcher";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/server/actions/auth";

export const metadata: Metadata = { title: "Paramètres" };

const rows = [
  { href: "/parametres/appareils", label: "Mes appareils", hint: "Où votre compte est connecté", icon: MonitorSmartphone },
  { href: "/parametres/donnees", label: "Mes données", hint: "Consentements, export, suppression", icon: ShieldCheck },
] as const;

/** Jour et heure du rappel, préférences et profil arriveront avec les étapes suivantes. */
export default function Page() {
  return (
    <div className="flex flex-col gap-8 py-2">
      <h1 className="font-heading text-3xl font-bold">Réglages</h1>

      <ThemeSwitcher />

      <section aria-labelledby="compte" className="flex flex-col gap-3">
        <h2 id="compte" className="font-heading text-lg font-bold">
          Compte et sécurité
        </h2>
        <ul className="flex flex-col overflow-hidden rounded-card bg-card ring-1 ring-border">
          {rows.map(({ href, label, hint, icon: Icon }) => (
            <li key={href} className="border-b border-border last:border-b-0">
              <Link
                href={href}
                className="flex min-h-16 items-center gap-3 px-4 py-3 outline-none hover:bg-muted focus-visible:bg-muted"
              >
                <Icon aria-hidden className="size-6 text-muted-foreground" />
                <span className="flex flex-1 flex-col">
                  <span className="text-base font-semibold">{label}</span>
                  <span className="text-sm text-muted-foreground">{hint}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <form action={logoutAction}>
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut aria-hidden />
          Se déconnecter
        </Button>
      </form>
    </div>
  );
}
