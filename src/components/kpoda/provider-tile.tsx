import Link from "next/link";
import { cn } from "@/lib/utils";
import { CategoryIcon, type ServiceCategory } from "./category-icon";

/**
 * Grande tuile de choix d'un service (inscription, « Ajouter un service »).
 * Deux usages :
 * - lien : <ProviderTile href="/services/ajouter?f=SBEE" … />
 * - choix dans un formulaire, sans JavaScript : <ProviderTile name="provider" value="SBEE" … />
 *   (bouton radio caché ; la tuile cochée est mise en évidence).
 */
type CommonProps = {
  category: ServiceCategory;
  providerCode?: string;
  label: string;
  /** Ex. « Facture d'électricité » */
  description?: string;
  className?: string;
};

type LinkProps = CommonProps & { href: string; name?: never; value?: never; defaultChecked?: never };
type RadioProps = CommonProps & { href?: never; name: string; value: string; defaultChecked?: boolean };

const tile =
  "relative flex min-h-28 flex-col items-start justify-between gap-3 rounded-card bg-card p-4 text-left text-card-foreground shadow-card ring-1 ring-border transition";

export function ProviderTile(props: LinkProps | RadioProps) {
  const { category, providerCode, label, description, className } = props;
  const body = (
    <>
      <CategoryIcon category={category} providerCode={providerCode} />
      <span className="flex flex-col">
        <span className="font-heading text-lg font-bold leading-tight">{label}</span>
        {description ? <span className="text-sm text-muted-foreground">{description}</span> : null}
      </span>
    </>
  );

  if (props.href !== undefined) {
    return (
      <Link
        href={props.href}
        className={cn(tile, "outline-none hover:ring-input focus-visible:ring-3 focus-visible:ring-ring/50", className)}
      >
        {body}
      </Link>
    );
  }

  return (
    <label
      className={cn(
        tile,
        "cursor-pointer hover:ring-input has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        className,
      )}
    >
      <input type="radio" name={props.name} value={props.value} defaultChecked={props.defaultChecked} className="sr-only" />
      {body}
    </label>
  );
}
