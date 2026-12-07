/**
 * Nom du titulaire d'un compteur : masqué par défaut partout (web, bot, diagnostic).
 * Le nom complet ne sort qu'à la demande (bouton « œil », cas d'usage revealHolderName).
 */

/** « TESTEUR KPODA » → « T•••••• K•••• ». */
export function maskName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((word) => {
      const letters = Array.from(word);
      return letters.length <= 1 ? word : `${letters[0]}${"•".repeat(letters.length - 1)}`;
    })
    .join(" ");
}
