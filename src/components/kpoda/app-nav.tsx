"use client";

/**
 * Navigation de l'espace client (charte, section 7) :
 * - mobile : barre du bas, 4 onglets + bouton central « Ajouter » ;
 * - iPhone : les 4 onglets dans une capsule de verre qui flotte, et « + » dans un rond à part, à droite
 *   (variante CSS `ios:`, globals.css ; l'autre barre est en `display: none`, donc hors du lecteur d'écran) ;
 * - écran large : mêmes entrées dans l'en-tête.
 *
 * L'onglet actif dépend de l'adresse (`usePathname`). Sur une page à paramètre inconnu au build
 * (ex. /echeances/[id]), cette valeur n'existe qu'à la requête : avec cacheComponents, le hook
 * doit être sous <Suspense>. Le repli est la même barre, sans onglet actif : aucun décalage.
 */
import { House, Layers, Plus, Settings, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/utils";

const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

type NavItem = { href: string; label: string; icon: LucideIcon; primary?: boolean };

export const APP_NAV: readonly NavItem[] = [
  { href: "/accueil", label: "Accueil", icon: House },
  { href: "/services", label: "Services", icon: Layers },
  { href: "/services/ajouter", label: "Ajouter", icon: Plus, primary: true },
  { href: "/destinataires", label: "Proches", icon: Users },
  { href: "/parametres", label: "Réglages", icon: Settings },
];

export function isNavActive(pathname: string | null, href: string): boolean {
  if (pathname === null) return false;
  if (href === "/services") return pathname === "/services" || /^\/services\/(?!ajouter(\/|$))/.test(pathname);
  return pathname === href || pathname.startsWith(`${href}/`);
}

type NavProps = { className?: string };
type NavViewProps = NavProps & { pathname: string | null };

function BottomNavView({ className, pathname }: NavViewProps) {
  return (
    <div className={className}>
      <BarNav className="ios:hidden" pathname={pathname} />
      <GlassNav className="hidden ios:block" pathname={pathname} />
    </div>
  );
}

const GLASS_TABS = APP_NAV.filter((item) => !item.primary);
const GLASS_ADD = APP_NAV.filter((item) => item.primary);

/** iPhone : barre en verre, posée au-dessus du trait d'accueil. */
function GlassNav({ className, pathname }: NavViewProps) {
  const current = GLASS_TABS.findIndex(({ href }) => isNavActive(pathname, href));
  return (
    <nav aria-label="Navigation principale" className={cn("pointer-events-none fixed inset-x-0 bottom-0 z-40", className)}>
      {/* Le contenu s'efface un peu sous la barre, au ras de l'écran. */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-14 bg-linear-to-t from-background/85 to-transparent" />
      <div className="relative mx-auto flex max-w-lg items-center gap-2.5 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(0.75rem,calc(env(safe-area-inset-bottom)-0.625rem))] pl-[max(1rem,env(safe-area-inset-left))] *:pointer-events-auto">
        <ul className="glass relative grid min-w-0 flex-1 grid-cols-4 rounded-full p-[5px]">
          {/* Pastille de l'onglet actif : elle glisse d'un onglet à l'autre. */}
          <li
            aria-hidden
            className={cn(
              "absolute inset-y-[5px] left-[5px] w-[calc((100%-10px)/4)] rounded-full bg-(--glass-active-bg) transition-[translate,opacity] duration-400 ease-[cubic-bezier(0.3,1.35,0.5,1)] motion-reduce:transition-none",
              current === -1 && "opacity-0",
            )}
            style={{ translate: `${Math.max(current, 0) * 100}% 0` }}
          />
          {GLASS_TABS.map(({ href, label, icon: Icon }, index) => {
            const active = index === current;
            return (
              <li key={href} className="relative min-w-0">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-14 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-semibold tracking-tight whitespace-nowrap transition-transform active:scale-95",
                    FOCUS,
                    active ? "font-bold text-(--glass-active)" : "text-foreground",
                  )}
                >
                  <Icon aria-hidden className="size-6" strokeWidth={active ? 2.5 : 2} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
        {GLASS_ADD.map(({ href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-label="Ajouter un service"
            aria-current={isNavActive(pathname, href) ? "page" : undefined}
            className={cn("glass-tint grid size-14 shrink-0 place-items-center rounded-full text-primary-foreground transition-transform active:scale-95", FOCUS)}
          >
            <Icon aria-hidden className="size-7" strokeWidth={2.5} />
          </Link>
        ))}
      </div>
    </nav>
  );
}

function BarNav({ className, pathname }: NavViewProps) {
  return (
    <nav
      aria-label="Navigation principale"
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-backdrop-filter:bg-card/85",
        className,
      )}
    >
      <ul className="mx-auto flex max-w-lg items-stretch">
        {APP_NAV.map(({ href, label, icon: Icon, primary }) => {
          const active = isNavActive(pathname, href);
          return (
            <li key={href} className="flex flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                {primary ? (
                  <span className="-mt-7 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background">
                    <Icon aria-hidden className="size-7" strokeWidth={2.5} />
                  </span>
                ) : (
                  <Icon aria-hidden className="size-6" strokeWidth={active ? 2.5 : 2} />
                )}
                <span className={cn(active && "font-bold")}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function TopNavView({ className, pathname }: NavViewProps) {
  return (
    <nav aria-label="Navigation principale" className={className}>
      <ul className="flex items-center gap-1">
        {APP_NAV.map(({ href, label, icon: Icon, primary }) => {
          const active = isNavActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-control px-3 text-[0.9375rem] font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  primary
                    ? "bg-primary text-primary-foreground hover:bg-primary/85"
                    : active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-5" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function BottomNavActive(props: NavProps) {
  return <BottomNavView {...props} pathname={usePathname()} />;
}

function TopNavActive(props: NavProps) {
  return <TopNavView {...props} pathname={usePathname()} />;
}

export function BottomNav(props: NavProps) {
  return (
    <Suspense fallback={<BottomNavView {...props} pathname={null} />}>
      <BottomNavActive {...props} />
    </Suspense>
  );
}

export function TopNav(props: NavProps) {
  return (
    <Suspense fallback={<TopNavView {...props} pathname={null} />}>
      <TopNavActive {...props} />
    </Suspense>
  );
}
