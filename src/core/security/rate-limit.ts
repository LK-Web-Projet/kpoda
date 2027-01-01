/**
 * Limitation de débit à fenêtre fixe (documentation/securite.md, section 3.3).
 * Le stockage est injecté : PostgreSQL en production (src/lib/stores/rate-limit.ts),
 * mémoire dans les tests.
 *
 * Les clés ne contiennent jamais de donnée en clair : passer une empreinte
 * (phoneHash, ipHash) ou un identifiant interne.
 */
import { RateLimitedError } from "../errors";

export type RateLimitRule = { readonly limit: number; readonly windowMs: number };

export interface RateLimitStore {
  /** Incrémente atomiquement le compteur de `key` ; ouvre une nouvelle fenêtre si la précédente est finie. */
  hit(key: string, windowMs: number, now: Date): Promise<{ count: number; resetAt: Date }>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Limites de départ, ajustables (documentation/securite.md, tableau 3.3). */
export const RATE_LIMITS = {
  codeRequestPerPhoneHour: { limit: 3, windowMs: HOUR },
  codeRequestPerPhoneDay: { limit: 10, windowMs: DAY },
  codeRequestPerIpHour: { limit: 10, windowMs: HOUR },
  codeRequestPerEmailHour: { limit: 3, windowMs: HOUR },
  codeRequestPerEmailDay: { limit: 10, windowMs: DAY },
  // Saisie des codes : 5 essais par code (AuthToken.attempts), plus ces plafonds contre la force brute
  // répartie sur plusieurs codes. Au-delà des échecs, blocage temporaire (src/core/auth/login-code.ts).
  codeVerifyPerIpHour: { limit: 30, windowMs: HOUR },
  codeFailuresPerTargetHour: { limit: 10, windowMs: HOUR },
  codeFailuresPerIpHour: { limit: 20, windowMs: HOUR },
  // Connexion de l'équipe (back-office) : codes par adresse professionnelle, codes TOTP par membre.
  staffCodeRequestPerEmailHour: { limit: 5, windowMs: HOUR },
  staffMfaFailuresPerStaffHour: { limit: 5, windowMs: HOUR },
  // Back-office : afficher un numéro ou une adresse en entier (au-delà : signe d'abus), vérification forcée.
  staffRevealPerStaffHour: { limit: 30, windowMs: HOUR },
  adminSyncPerAccount: { limit: 3, windowMs: 10 * MINUTE },
  // Essai d'une référence chez un fournisseur : ne doit pas servir à en chercher au hasard.
  providerTestPerStaffHour: { limit: 10, windowMs: HOUR },
  // Service client : réponses envoyées par un membre de l'équipe (chaque réponse est un envoi réel).
  staffReplyPerStaffHour: { limit: 120, windowMs: HOUR },
  // Connexion par WhatsApp (message prérempli) et par Google : démarrages par IP.
  waLoginStartPerIpHour: { limit: 10, windowMs: HOUR },
  googleLoginStartPerIpHour: { limit: 20, windowMs: HOUR },
  // Relier son numéro WhatsApp (inscription, Réglages) : demandes par compte.
  phoneVerifyStartPerUserHour: { limit: 5, windowMs: HOUR },
  // « Ouvrir le site » depuis le bot : liens de connexion par compte.
  siteLinkPerUserHour: { limit: 5, windowMs: HOUR },
  // Ce qui coûte ou exporte : par compte.
  dataExportPerUserDay: { limit: 3, windowMs: DAY },
  supportTicketPerUserDay: { limit: 5, windowMs: DAY },
  supportReplyPerUserHour: { limit: 10, windowMs: HOUR },
  // Email « nouvelle demande » à l'équipe : un par heure au plus, les suivantes sont déjà dans la boîte.
  supportNoticePerHour: { limit: 1, windowMs: HOUR },
  // « M'envoyer mon résumé » (email) : coûte un envoi, et ne doit pas servir à inonder une boîte.
  summaryEmailPerUserDay: { limit: 3, windowMs: DAY },
  // Vérifier une référence montre un nom masqué et des montants : assez pour ajouter 20 services en se trompant,
  // trop peu pour en chercher au hasard.
  referencePreviewPerUserDay: { limit: 30, windowMs: DAY },
  // Invitations de destinataires : un numéro inconnu reçoit un message en notre nom, donc plafond strict.
  contactInvitePerUserDay: { limit: 5, windowMs: DAY },
  paymentLinkPerUserDay: { limit: 20, windowMs: DAY },
  // Modèles WhatsApp (payants, hors fenêtre de 24 h) : plafond par compte, proches compris (anti-fraude, coûts).
  waTemplatePerUserDay: { limit: 20, windowMs: DAY },
  manualRefreshPerAccount: { limit: 1, windowMs: 10 * MINUTE },
  // Actualisation à l'ouverture de l'app : des rechargements répétés n'appellent pas le fournisseur.
  openRefreshPerAccount: { limit: 1, windowMs: 10 * MINUTE },
  // Échéances et rappels du jour préparés à l'ouverture de l'app (cloche), en plus du travail planifié.
  openRemindersPerUser: { limit: 1, windowMs: HOUR },
  // Notifications du téléphone : activer un appareil (chaque activation l'enregistre), et « M'envoyer un essai ».
  pushEnablePerUserHour: { limit: 20, windowMs: HOUR },
  pushTestPerUserHour: { limit: 5, windowMs: HOUR },
  // Partage proposé, ajout comme proche : fermer puis rouvrir l'accès en boucle ne fait pas sonner son téléphone.
  personAlertPerPairDay: { limit: 2, windowMs: DAY },
  botMessagesPerPhoneMinute: { limit: 30, windowMs: MINUTE },
  // Visites de la vitrine (rubrique « Visites ») : au-delà, une même adresse ne gonfle plus les chiffres.
  siteVisitPerIpHour: { limit: 120, windowMs: HOUR },
  serverActionsPerSessionMinute: { limit: 60, windowMs: MINUTE },
  // Alertes à l'équipe (worker) : une par heure et par sujet, pas de rafale.
  adminAlertPerKeyHour: { limit: 1, windowMs: HOUR },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;

export type RateLimitResult = {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAt: Date;
  readonly retryAfterSeconds: number;
};

export async function consume(
  store: RateLimitStore,
  name: RateLimitName,
  subject: string,
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const rule = RATE_LIMITS[name];
  const { count, resetAt } = await store.hit(`${name}:${subject}`, rule.windowMs, now);
  const allowed = count <= rule.limit;
  return {
    allowed,
    remaining: Math.max(0, rule.limit - count),
    resetAt,
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Consomme plusieurs limites d'un coup (ex. 3 par heure ET 10 par jour) et lève
 * RateLimitedError sur la première dépassée.
 */
export async function enforce(
  store: RateLimitStore,
  checks: ReadonlyArray<readonly [RateLimitName, string]>,
  now: Date = new Date(),
): Promise<void> {
  for (const [name, subject] of checks) {
    const result = await consume(store, name, subject, now);
    if (!result.allowed) throw new RateLimitedError(name, result.retryAfterSeconds);
  }
}

/** Stockage en mémoire : tests, et développement sans base de données. */
export function createMemoryRateLimitStore(): RateLimitStore {
  const buckets = new Map<string, { count: number; resetAt: Date }>();
  return {
    async hit(key, windowMs, now) {
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt.getTime() <= now.getTime()) {
        const fresh = { count: 1, resetAt: new Date(now.getTime() + windowMs) };
        buckets.set(key, fresh);
        return { ...fresh };
      }
      bucket.count += 1;
      return { ...bucket };
    },
  };
}
