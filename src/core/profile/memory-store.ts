/**
 * Stockage en mémoire du profil : tests, et comportement de référence que le stockage
 * PostgreSQL (src/lib/stores/profile.ts) doit reproduire.
 */
import type { ConsentChoice, ConsentPurpose, ConsentStore } from "../consent";
import {
  DEFAULT_REMINDER_DAY,
  DEFAULT_REMINDER_HOUR,
  type NotificationType,
  type ProfileRecord,
  type ProfileStore,
} from "./index";

export type MemoryProfileStore = ProfileStore & {
  readonly profiles: Map<string, ProfileRecord>;
  readonly preferences: Map<string, Record<string, boolean>>;
  readonly follows: Map<string, number>;
  /** Crée un profil de test (valeurs par défaut du schéma). */
  add(userId: string, patch?: Partial<ProfileRecord>): ProfileRecord;
};

export function createMemoryProfileStore(): MemoryProfileStore {
  const profiles = new Map<string, ProfileRecord>();
  const preferences = new Map<string, Record<string, boolean>>();
  const follows = new Map<string, number>();
  return {
    profiles,
    preferences,
    follows,
    add(userId, patch = {}) {
      const record: ProfileRecord = {
        userId,
        displayName: null,
        lastName: null,
        notifyByEmail: true,
        notifyByWhatsapp: true,
        pushDevices: 0,
        pushDetails: false,
        email: null,
        phone: null,
        phoneVerifiedAt: null,
        commune: null,
        householdType: null,
        acquisitionSource: null,
        reminderDay: DEFAULT_REMINDER_DAY,
        reminderHour: DEFAULT_REMINDER_HOUR,
        timezone: "Africa/Porto-Novo",
        onboardedAt: null,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        role: "user",
        testerSince: null,
        ...patch,
      };
      profiles.set(userId, record);
      return record;
    },
    async getProfile(userId) {
      return profiles.get(userId) ?? null;
    },
    async updateProfile(userId, patch) {
      const current = profiles.get(userId);
      if (current) profiles.set(userId, { ...current, ...patch });
    },
    async getNotificationPreferences(userId) {
      return { ...(preferences.get(userId) ?? {}) };
    },
    async setNotificationPreferences(userId, prefs: Readonly<Record<NotificationType, boolean>>) {
      preferences.set(userId, { ...prefs });
    },
    async countFollows(userId) {
      return follows.get(userId) ?? 0;
    },
  };
}

/** Consentements en mémoire (ajout seul, dernier choix gagnant). */
export function createMemoryConsentStore(): ConsentStore & { readonly records: Array<ConsentChoice & { userId: string; channel: string }> } {
  const records: Array<ConsentChoice & { userId: string; channel: string }> = [];
  return {
    records,
    async latest(userId, purposes: readonly ConsentPurpose[]) {
      return purposes.flatMap((purpose) => {
        const found = records.filter((r) => r.userId === userId && r.purpose === purpose).at(-1);
        return found ? [{ purpose: found.purpose, version: found.version, granted: found.granted }] : [];
      });
    },
    async append(userId, choices, channel) {
      for (const choice of choices) records.push({ ...choice, userId, channel });
    },
  };
}
