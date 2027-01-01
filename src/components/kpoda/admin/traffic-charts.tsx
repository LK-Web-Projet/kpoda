/**
 * Rubrique « Visites » : libellés et graphique des visiteurs. Une seule teinte, une seule échelle ;
 * le détail de chaque barre au survol, et le même contenu en tableau pour les lecteurs d'écran
 * et les écrans tactiles (charte-graphique.md, graphiques).
 */
import { formatAmount } from "@/core/format";
import type { TrafficPoint, TrafficUnit } from "@/core/ops";

const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const REGIONS = new Intl.DisplayNames(["fr"], { type: "region" });

export function periodLabel(start: string, unit: TrafficUnit): string {
  const date = new Date(start);
  if (unit === "month") return MONTH.format(date);
  return unit === "week" ? `Semaine du ${DAY.format(date)}` : DAY.format(date);
}

const SOURCES: Readonly<Record<string, string>> = {
  direct: "Direct",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X (Twitter)",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  telegram: "Telegram",
  google: "Google",
  bing: "Bing",
  moteur: "Autre moteur de recherche",
  site: "Autres sites",
  autres: "Autres",
};

/** Source connue, sinon l'étiquette du lien telle quelle (?utm_source=amie → « amie »). */
export const sourceLabel = (key: string) => SOURCES[key] ?? `Lien « ${key} »`;

const DEVICES: Readonly<Record<string, string>> = { mobile: "Téléphone", tablet: "Tablette", desktop: "Ordinateur", autres: "Autres" };
export const deviceLabel = (key: string) => DEVICES[key] ?? key;

export function countryLabel(key: string): string {
  if (key === "?") return "Inconnu";
  if (key === "autres") return "Autres pays";
  try {
    return REGIONS.of(key) ?? key;
  } catch {
    return key;
  }
}

const PAGES: Readonly<Record<string, string>> = {
  "/": "Présentation (accueil)",
  "/connexion": "Connexion et inscription",
  "/conditions": "Conditions d'utilisation",
  "/confidentialite": "Confidentialité",
};
export const pageLabel = (key: string) => PAGES[key] ?? key;

const plural = (n: number, word: string) => `${formatAmount(n)} ${word}${n > 1 ? "s" : ""}`;

/** Visiteurs par jour (semaine, mois) : une barre chacun, la plus haute donne l'échelle. */
export function TrafficBars({ points, unit }: { points: readonly TrafficPoint[]; unit: TrafficUnit }) {
  const max = Math.max(1, ...points.map((p) => p.visitors));
  const first = points[0];
  const last = points.at(-1);
  return (
    <figure className="flex flex-col gap-2">
      <div aria-hidden className="relative">
        <span className="absolute -top-0.5 left-0 text-xs text-muted-foreground tabular-nums">{formatAmount(max)}</span>
        <div className="flex h-44 items-end gap-[2px] border-b border-border pt-5">
          {points.map((p) => (
            <span key={p.start} className="group relative flex h-full flex-1 items-end">
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-control bg-popover px-2 py-1 text-sm whitespace-nowrap text-popover-foreground shadow-card ring-1 ring-border group-hover:block">
                <span className="font-semibold">{periodLabel(p.start, unit)}</span> : {plural(p.visitors, "visiteur")} · {plural(p.visits, "page")} vue{p.visits > 1 ? "s" : ""}
                {p.signups > 0 ? ` · ${plural(p.signups, "inscription")}` : ""}
              </span>
              <span className="block w-full rounded-t-[4px] bg-primary group-hover:bg-primary/80" style={{ height: p.visitors > 0 ? `${Math.max(2, (100 * p.visitors) / max)}%` : 0 }} />
            </span>
          ))}
        </div>
        {first && last ? (
          <span className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{periodLabel(first.start, unit)}</span>
            {last !== first ? <span>{periodLabel(last.start, unit)}</span> : null}
          </span>
        ) : null}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Voir en tableau</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 pr-3 font-medium">{unit === "day" ? "Jour" : unit === "week" ? "Semaine" : "Mois"}</th>
                <th scope="col" className="py-1 pr-3 text-right font-medium">Visiteurs</th>
                <th scope="col" className="py-1 pr-3 text-right font-medium">Pages vues</th>
                <th scope="col" className="py-1 text-right font-medium">Inscriptions</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.start} className="border-t border-border">
                  <th scope="row" className="py-1 pr-3 font-normal">{periodLabel(p.start, unit)}</th>
                  <td className="py-1 pr-3 text-right">{formatAmount(p.visitors)}</td>
                  <td className="py-1 pr-3 text-right">{formatAmount(p.visits)}</td>
                  <td className="py-1 text-right">{formatAmount(p.signups)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
