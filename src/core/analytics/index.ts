/**
 * Enregistrement des événements produit (table AnalyticsEvent, en ajout seul).
 *
 * - L'événement est validé par son schéma (events.ts) : un nom inconnu ou des propriétés
 *   invalides sont une erreur de programmation, levée immédiatement (attrapée par les tests).
 * - La personne est représentée par un PSEUDONYME (HMAC avec une clé propre à l'analytics),
 *   jamais par son identifiant. Si elle s'est opposée à l'amélioration du service
 *   (consentement « analytics » refusé), l'événement est enregistré SANS pseudonyme :
 *   il compte dans les totaux sans être rattaché à elle.
 * - Une panne de stockage ne fait jamais échouer l'action de la personne : elle est signalée
 *   à `onError` et l'action continue.
 */
import { ANALYTICS_EVENTS, type AnalyticsEventName, type AnalyticsProps } from "./events";

export { ANALYTICS_EVENTS, type AnalyticsEventName, type AnalyticsProps } from "./events";

export type AnalyticsSource = "web" | "whatsapp" | "worker" | "admin";

export type AnalyticsRecord = {
  readonly name: AnalyticsEventName;
  readonly occurredAt: Date;
  readonly source: AnalyticsSource;
  readonly subjectId: string | null;
  readonly sessionId: string | null;
  readonly properties: Record<string, unknown>;
};

export interface AnalyticsStore {
  append(record: AnalyticsRecord): Promise<void>;
  /** Retire ce pseudonyme des événements passés : ils ne comptent plus que dans les totaux. */
  detach(subjectId: string): Promise<void>;
}

export type Tracker = {
  readonly store: AnalyticsStore;
  /** Pseudonyme stable de l'utilisateur (HMAC, clé analytics). */
  readonly pseudonymize: (userId: string) => string;
  /** Faux si la personne s'est opposée à l'amélioration du service. */
  readonly allowsAnalytics: (userId: string) => Promise<boolean>;
  readonly onError?: (error: unknown, name: AnalyticsEventName) => void;
};

export type TrackContext = {
  readonly source: AnalyticsSource;
  readonly now: Date;
  readonly userId?: string | null;
  readonly sessionId?: string | null;
};

export async function track<N extends AnalyticsEventName>(
  tracker: Tracker,
  name: N,
  props: AnalyticsProps<N>,
  ctx: TrackContext,
): Promise<void> {
  const schema = ANALYTICS_EVENTS[name];
  const properties = schema.parse(props) as Record<string, unknown>;
  try {
    const subjectId = ctx.userId && (await tracker.allowsAnalytics(ctx.userId)) ? tracker.pseudonymize(ctx.userId) : null;
    await tracker.store.append({
      name,
      occurredAt: ctx.now,
      source: ctx.source,
      subjectId,
      sessionId: ctx.sessionId ?? null,
      properties,
    });
  } catch (error) {
    tracker.onError?.(error, name);
  }
}

/** Opposition à la mesure d'usage : ce qui a déjà été enregistré n'est plus rattaché à la personne non plus. */
export async function forget(tracker: Tracker, userId: string): Promise<void> {
  await tracker.store.detach(tracker.pseudonymize(userId));
}

/** Tracker en mémoire : tests, et développement sans base. */
export function createMemoryTracker(options: { optedOut?: ReadonlySet<string> } = {}) {
  const records: AnalyticsRecord[] = [];
  const tracker: Tracker = {
    store: {
      async append(record) {
        records.push(record);
      },
      async detach(subjectId) {
        records.forEach((r, i) => {
          if (r.subjectId === subjectId) records[i] = { ...r, subjectId: null };
        });
      },
    },
    pseudonymize: (userId) => `pseudo:${userId}`,
    allowsAnalytics: async (userId) => !options.optedOut?.has(userId),
  };
  return { tracker, records };
}
