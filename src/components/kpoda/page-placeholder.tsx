type PagePlaceholderProps = {
  title: string;
  description?: string;
};

/**
 * Page provisoire : la structure existe, le contenu reste à construire.
 * Le cadre (<main>, marges, navigation) est fourni par la mise en page du groupe.
 */
export function PagePlaceholder({ title, description }: PagePlaceholderProps) {
  return (
    <div className="flex flex-col gap-3 py-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Kpoda · à construire</p>
      <h1 className="font-heading text-3xl font-bold text-foreground">{title}</h1>
      {description ? <p className="text-base text-muted-foreground">{description}</p> : null}
    </div>
  );
}
