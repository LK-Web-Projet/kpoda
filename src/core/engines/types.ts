/**
 * Types communs aux moteurs de suivi (documentation/idéé.md, section 9).
 *
 * Un moteur est une fonction PURE : (échéances locales, résultat du fournisseur, maintenant)
 * → { créations, mises à jour, événements }. Il ne lit ni n'écrit rien lui-même :
 * le cas d'usage applique le résultat en une seule transaction (ServiceStore.applyChanges).
 */
import type { DueType } from "../providers/contract";

export type DueStatus = "OPEN" | "PARTIAL" | "SETTLED" | "EXPIRED" | "CANCELLED";
export type SettledBy = "api" | "user";
export type DueSource = "api" | "manual";

export type DueEventType =
  | "appeared" // facture lue pour la première fois chez le fournisseur
  | "created" // échéance manuelle générée
  | "partially_paid"
  | "settled"
  | "reopened"
  | "due_soon"
  | "due_today"
  | "overdue"
  | "renewed"
  | "expired";

/** Échéance telle qu'elle est en base. */
export type LocalDue = {
  readonly id: string;
  readonly externalId: string;
  readonly type: DueType;
  readonly source: DueSource;
  readonly status: DueStatus;
  readonly title: string | null;
  readonly amount: number | null;
  readonly balance: number | null;
  readonly dueDate: Date | null;
  readonly periodStart: Date | null;
  readonly settledAt: Date | null;
  readonly settledBy: SettledBy | null;
  readonly firstSeenAt: Date;
  readonly lastSeenAt: Date;
};

export type NewDue = {
  readonly externalId: string;
  readonly type: DueType;
  readonly source: DueSource;
  readonly status: Extract<DueStatus, "OPEN" | "PARTIAL">;
  readonly title: string | null;
  readonly amount: number | null;
  readonly balance: number | null;
  readonly dueDate: Date | null;
  readonly periodStart: Date | null;
  readonly periodEnd: Date | null;
  readonly data: Readonly<Record<string, unknown>> | null;
  readonly raw: unknown;
};

export type DuePatch = {
  status?: DueStatus;
  title?: string | null;
  amount?: number | null;
  balance?: number | null;
  dueDate?: Date | null;
  settledAt?: Date | null;
  settledBy?: SettledBy | null;
  lastSeenAt?: Date;
  raw?: unknown;
};

/** Valeurs simples seulement : elles vont dans DueEvent.before / after (JSON). */
export type EventSnapshot = Readonly<Record<string, string | number | boolean | null>>;

export type EngineEvent = {
  /** Échéance concernée (créée dans le même résultat ou déjà en base). */
  readonly externalId: string;
  readonly type: DueEventType;
  readonly before: EventSnapshot | null;
  readonly after: EventSnapshot | null;
  /** Rappels : un même rappel n'est jamais produit deux fois (DueEvent.dedupeKey unique). */
  readonly dedupeKey?: string;
};

export type EngineResult = {
  readonly creates: readonly NewDue[];
  /** Une seule mise à jour par échéance (les modifications sont fusionnées). */
  readonly updates: ReadonlyArray<{ readonly externalId: string; readonly patch: DuePatch }>;
  readonly events: readonly EngineEvent[];
};

export const EMPTY_RESULT: EngineResult = { creates: [], updates: [], events: [] };

/** Petit assembleur de résultat : fusionne les mises à jour d'une même échéance. */
export function resultBuilder() {
  const creates: NewDue[] = [];
  const updates = new Map<string, DuePatch>();
  const events: EngineEvent[] = [];
  return {
    create(due: NewDue) {
      creates.push(due);
    },
    update(externalId: string, patch: DuePatch) {
      updates.set(externalId, { ...updates.get(externalId), ...patch });
    },
    event(event: EngineEvent) {
      events.push(event);
    },
    build(): EngineResult {
      return { creates, updates: [...updates].map(([externalId, patch]) => ({ externalId, patch })), events };
    },
  };
}

export const isOpen = (status: DueStatus) => status === "OPEN" || status === "PARTIAL";

/** Date d'une valeur pour un instantané d'événement (AAAA-MM-JJ). */
export const isoDay = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : null);
