import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Nom de la marque, en attendant le logo (charte, section 10).
 * Le point final prend la couleur principale : indigo en clair, or en sombre.
 */
export function Wordmark({ href = "/", className }: { href?: string | null; className?: string }) {
  const content = (
    <span className={cn("font-heading text-2xl font-extrabold tracking-tight text-foreground", className)}>
      Kpoda<span className="text-primary">.</span>
    </span>
  );
  if (href === null) return content;
  return (
    <Link href={href} aria-label="Kpoda, accueil" className="inline-flex min-h-11 items-center rounded-control outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {content}
    </Link>
  );
}
