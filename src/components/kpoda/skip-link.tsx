/** Lien « Aller au contenu », visible seulement au clavier (accessibilité). */
export function SkipLink() {
  return (
    <a
      href="#contenu"
      className="sr-only z-50 rounded-control bg-primary px-4 py-3 font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      Aller au contenu
    </a>
  );
}
