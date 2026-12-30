/**
 * Stockage PostgreSQL du profil et des préférences (contrat : src/core/profile/index.ts).
 * Comportement de référence : src/core/profile/memory-store.ts, couvert par tests/core/profile.test.ts.
 */
import "server-only";
import { NOTIFICATION_TYPE_KEYS, type ProfileStore } from "@/core/profile";
import type { Db } from "@/lib/db";

const PROFILE_SELECT = {
  id: true,
  displayName: true,
  lastName: true,
  notifyByEmail: true,
  notifyByWhatsapp: true,
  pushDetails: true,
  _count: { select: { pushDevices: true } },
  email: true,
  phone: true,
  phoneVerifiedAt: true,
  commune: true,
  householdType: true,
  acquisitionSource: true,
  reminderDay: true,
  reminderHour: true,
  timezone: true,
  onboardedAt: true,
  createdAt: true,
  role: true,
  testerSince: true,
} as const;

export function prismaProfileStore(db: Pick<Db, "$transaction" | "user" | "notificationPreference" | "follow">): ProfileStore {
  return {
    async getProfile(userId) {
      const row = await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: PROFILE_SELECT });
      if (!row) return null;
      const { id, _count, ...rest } = row;
      return { userId: id, pushDevices: _count.pushDevices, ...rest };
    },
    async updateProfile(userId, patch) {
      await db.user.updateMany({ where: { id: userId, deletedAt: null }, data: patch });
    },
    async getNotificationPreferences(userId) {
      const rows = await db.notificationPreference.findMany({ where: { userId }, select: { eventType: true, enabled: true } });
      return Object.fromEntries(rows.map((r) => [r.eventType, r.enabled]));
    },
    async setNotificationPreferences(userId, prefs) {
      await db.$transaction(
        NOTIFICATION_TYPE_KEYS.map((eventType) =>
          db.notificationPreference.upsert({
            where: { userId_eventType: { userId, eventType } },
            create: { userId, eventType, enabled: prefs[eventType] },
            update: { enabled: prefs[eventType] },
          }),
        ),
      );
    },
    async countFollows(userId) {
      return db.follow.count({ where: { userId, role: "owner" } });
    },
  };
}
