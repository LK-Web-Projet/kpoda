import { CircleCheck, Clock, Hourglass, OctagonX, Receipt, TriangleAlert, type LucideIcon } from "lucide-react";
import { DUE_STATUS_LABELS, type DueDisplayStatus } from "@/core/due-display";
import { cn } from "@/lib/utils";

/**
 * Badge d'état : TOUJOURS couleur + icône + mot (charte, section 1 « Jamais la couleur seule »).
 * Le mot peut être précisé (« Dans 3 jours », « En retard de 2 jours ») mais jamais retiré.
 */
const STYLES: Record<DueDisplayStatus, { icon: LucideIcon; className: string }> = {
  settled: { icon: CircleCheck, className: "bg-ok-bg text-ok" },
  due: { icon: Receipt, className: "bg-brand-50 text-brand-800" },
  soon: { icon: Clock, className: "bg-soon-bg text-soon" },
  late: { icon: TriangleAlert, className: "bg-late-bg text-late" },
  expired: { icon: OctagonX, className: "bg-late-bg text-late" },
  unavailable: { icon: Hourglass, className: "bg-muted text-muted-foreground" },
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: DueDisplayStatus;
  /** Précision facultative ; par défaut le mot de l'état (« Réglée », « En retard »…). */
  label?: string;
  className?: string;
}) {
  const { icon: Icon, className: colors } = STYLES[status];
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold leading-none whitespace-nowrap",
        colors,
        className,
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.25} />
      {label ?? DUE_STATUS_LABELS[status]}
    </span>
  );
}
