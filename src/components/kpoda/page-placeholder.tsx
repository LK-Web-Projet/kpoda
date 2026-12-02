type PagePlaceholderProps = {
  title: string;
  description?: string;
};

/** Page provisoire : la structure existe, le contenu reste à construire. */
export function PagePlaceholder({ title, description }: PagePlaceholderProps) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-4 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-ink-soft">
        Kpoda · à construire
      </p>
      <h1 className="font-heading text-3xl font-bold text-ink">{title}</h1>
      {description ? <p className="text-base text-ink-soft">{description}</p> : null}
    </main>
  );
}
