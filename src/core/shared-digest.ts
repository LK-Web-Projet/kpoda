/**
 * « Chez vos proches » : une ligne par personne qui vous partage ses services, sous le total.
 * Règle unique pour le site (carte du total), le bot (« Mes factures ») et l'email du résumé.
 *
 * Le total reste le vôtre : ces lignes ne s'y ajoutent jamais.
 * Ordre : en retard d'abord, puis bientôt, puis à payer, puis à jour ; à égalité, le plus gros montant.
 */
import { DUE_STATUS_EMOJI, type DueDisplayStatus } from "./due-display";
import { formatFcfa } from "./format";
import type { ServiceView } from "./use-cases/services";

export type SharedDigestLine = {
  /** Identifiant du partage (clé stable). */
  readonly key: string;
  /** Prénom de la personne, ou « Un proche ». */
  readonly who: string;
  /** Nombre de factures à payer. */
  readonly openCount: number;
  /** Reste à payer, ou null si aucun montant n'est connu (échéances manuelles sans montant). */
  readonly amount: number | null;
  readonly lateCount: number;
  /** État le plus urgent : « settled » quand tout est réglé. */
  readonly status: DueDisplayStatus;
};

export type SharedDigest = {
  /** Les premières lignes (MAX_SHARED_LINES au plus). */
  readonly lines: readonly SharedDigestLine[];
  /** Personnes en plus, non affichées : « et 2 autres ». */
  readonly more: number;
};

export const MAX_SHARED_LINES = 3;

const URGENCY: Record<DueDisplayStatus, number> = { late: 0, expired: 1, soon: 2, due: 3, unavailable: 4, settled: 5 };

export function sharedDigest(shared: readonly ServiceView[], max = MAX_SHARED_LINES): SharedDigest {
  const groups = new Map<string, ServiceView[]>();
  for (const s of shared) {
    const key = s.shared?.shareId ?? "";
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const lines = [...groups.entries()].map(([key, views]): SharedDigestLine => {
    const open = views.flatMap((v) => v.openDues);
    const known = open.some((d) => d.balance !== null);
    const statuses = open.map((d) => (d.display === "expired" ? "late" : d.display));
    const status = statuses.reduce<DueDisplayStatus>((worst, s) => (URGENCY[s] < URGENCY[worst] ? s : worst), "settled");
    return {
      key,
      who: views[0]?.shared?.ownerName ?? "Un proche",
      openCount: open.length,
      amount: known ? views.reduce((sum, v) => sum + v.amountDue, 0) : null,
      lateCount: statuses.filter((s) => s === "late").length,
      status,
    };
  });
  lines.sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || (b.amount ?? 0) - (a.amount ?? 0) || a.who.localeCompare(b.who, "fr"));
  return { lines: lines.slice(0, max), more: Math.max(0, lines.length - max) };
}

/** « 2 factures » / « 1 facture » / « Tout est réglé ». */
export function sharedCountLabel(line: SharedDigestLine): string {
  if (line.openCount === 0) return "Tout est réglé";
  return line.openCount === 1 ? "1 facture" : `${line.openCount} factures`;
}

/** Mot du badge : « En retard », « 2 en retard », « Bientôt », « À payer », « À jour »… */
export function sharedStatusLabel(line: SharedDigestLine): string {
  if (line.status === "late") return line.lateCount > 1 ? `${line.lateCount} en retard` : "En retard";
  if (line.status === "settled") return "À jour";
  if (line.status === "soon") return "Bientôt";
  if (line.status === "unavailable") return "À vérifier";
  return "À payer";
}

/** « et 1 autre » / « et 2 autres », ou null. */
export function sharedMoreLabel(more: number): string | null {
  if (more <= 0) return null;
  return more === 1 ? "et 1 autre personne" : `et ${more} autres personnes`;
}

/** Version texte (bot « Mes factures », email en texte) : un titre, puis une ligne par proche. */
export function sharedDigestText(digest: SharedDigest): string | null {
  if (digest.lines.length === 0) return null;
  const rows = digest.lines.map((l) => {
    const detail =
      l.openCount === 0
        ? "tout est réglé"
        : `${sharedCountLabel(l)}${l.amount !== null ? ` · ${formatFcfa(l.amount)}` : ""} – ${sharedStatusLabel(l)}`;
    return `${DUE_STATUS_EMOJI[l.status]} ${l.who} : ${detail}`;
  });
  const more = sharedMoreLabel(digest.more);
  return ["👥 *Chez vos proches* (hors de votre total)", ...rows, ...(more ? [`…${more}`] : [])].join("\n");
}
