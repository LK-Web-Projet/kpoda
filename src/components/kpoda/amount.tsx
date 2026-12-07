import { formatAmount } from "@/core/format/money";
import { cn } from "@/lib/utils";

/**
 * Montant en FCFA, chiffres tabulaires (charte, section 6).
 *   xl : total à payer (36–40 px, 800)   lg : titre de carte (24 px)
 *   md : montant de carte (18 px, 700)   sm : texte courant (16 px)
 */
const SIZES = {
  xl: { value: "text-4xl sm:text-[2.5rem] font-extrabold", unit: "text-lg font-bold" },
  lg: { value: "text-2xl font-bold", unit: "text-base font-semibold" },
  md: { value: "text-lg font-bold", unit: "text-sm font-semibold" },
  sm: { value: "text-base font-semibold", unit: "text-sm font-medium" },
} as const;

export function Amount({
  value,
  size = "md",
  className,
}: {
  value: number;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const styles = SIZES[size];
  return (
    <span className={cn("inline-flex items-baseline gap-1 font-heading tabular-nums whitespace-nowrap", className)}>
      <span className={styles.value}>{formatAmount(value)}</span>
      <span className={cn(styles.unit, "text-muted-foreground")}>FCFA</span>
    </span>
  );
}
