/**
 * Les tâches du worker : nom, horaire (heure du Bénin) et explication pour l'équipe.
 * Source unique des horaires : src/jobs/handlers/index.ts (ce qu'elles font) les lit ici.
 * Module neutre, sans dépendance au worker : la page « Tâches » l'affiche.
 */
export const JOB_CATALOG = {
  "plan-sync": { cron: "*/15 * * * *", label: "Préparer les vérifications", detail: "Met en file les services à vérifier chez les fournisseurs." },
  "sync-account": { cron: null, label: "Vérifier un service", detail: "Une tâche par service, mise en file par la précédente." },
  "generate-manual-dues": { cron: "0 4 * * *", label: "Créer les échéances manuelles", detail: "Loyer, scolarité, tontine… des 7 prochains jours." },
  "daily-reminders": { cron: "30 7 * * *", label: "Préparer les rappels du jour", detail: "Bientôt à payer, aujourd'hui, en retard." },
  "dispatch-notifications": { cron: "*/15 * * * *", label: "Envoyer les rappels", detail: "À l'heure choisie par chaque personne, entre 8 h et 20 h par défaut." },
  "handle-inbound": { cron: "* * * * *", label: "Reprendre les messages WhatsApp", detail: "Messages reçus mais pas encore traités." },
  "send-invitations": { cron: "*/15 * * * *", label: "Inviter les proches", detail: "Une seule invitation par proche." },
  "retention-purge": { cron: "30 2 * * *", label: "Effacer les données anciennes", detail: "Selon les durées de conservation." },
  "security-watch": { cron: "*/5 * * * *", label: "Surveiller la sécurité", detail: "Pics de codes faux, connexions refusées, signatures invalides." },
  "support-sla": { cron: "*/15 * * * *", label: "Surveiller les demandes d'aide", detail: "Prévient l'équipe après 4 h sans réponse." },
  "provider-health": { cron: "5 * * * *", label: "Surveiller les fournisseurs", detail: "Prévient l'équipe en cas de panne." },
} as const satisfies Record<string, { cron: string | null; label: string; detail: string }>;

export type JobName = keyof typeof JOB_CATALOG;
export const JOB_NAMES = Object.keys(JOB_CATALOG) as JobName[];

export function isJobName(value: unknown): value is JobName {
  return typeof value === "string" && Object.hasOwn(JOB_CATALOG, value);
}

/** Peut être lancée à la main : toutes celles qui ont un horaire (les autres ont besoin d'un service précis). */
export const canRunByHand = (name: JobName) => JOB_CATALOG[name].cron !== null;

const MINUTE_MS = 60_000;
/** Bénin : UTC+1, sans heure d'été. */
const BENIN_OFFSET_MS = 60 * MINUTE_MS;

function matcher(field: string): (value: number) => boolean {
  if (field === "*") return () => true;
  const step = /^\*\/(\d+)$/.exec(field);
  if (step) return (value) => value % Number(step[1]) === 0;
  if (/^\d+$/.test(field)) return (value) => value === Number(field);
  throw new Error(`Horaire non pris en charge : ${field}`);
}

/** Prochain passage d'un horaire « minute heure * * * » (heure du Bénin). */
export function nextRun(cron: string, now: Date): Date {
  const [minute = "*", hour = "*", ...rest] = cron.split(" ");
  if (rest.some((field) => field !== "*")) throw new Error(`Horaire non pris en charge : ${cron}`);
  const isMinute = matcher(minute);
  const isHour = matcher(hour);
  let at = (Math.floor(now.getTime() / MINUTE_MS) + 1) * MINUTE_MS;
  for (let i = 0; i < 24 * 60; i += 1, at += MINUTE_MS) {
    const local = new Date(at + BENIN_OFFSET_MS);
    if (isMinute(local.getUTCMinutes()) && isHour(local.getUTCHours())) break;
  }
  return new Date(at);
}
