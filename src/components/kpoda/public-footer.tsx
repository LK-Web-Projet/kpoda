import Link from "next/link";
import { cn } from "@/lib/utils";

/** Pied des pages publiques : éditeur et liens légaux. */
export function PublicFooter({ className, wide = false }: { className?: string; wide?: boolean }) {
  return (
    <footer className={cn("border-t border-border", className)}>
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between",
          wide ? "max-w-6xl sm:px-8" : "max-w-5xl",
        )}
      >
        <p>Kpoda – développé par lk.corp solution</p>
        <nav aria-label="Informations légales">
          <ul className="flex flex-wrap gap-x-5">
            <li>
              <Link href="/conditions" className="inline-flex min-h-11 items-center underline-offset-4 hover:text-foreground hover:underline">
                Conditions d&apos;utilisation
              </Link>
            </li>
            <li>
              <Link href="/confidentialite" className="inline-flex min-h-11 items-center underline-offset-4 hover:text-foreground hover:underline">
                Confidentialité
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
