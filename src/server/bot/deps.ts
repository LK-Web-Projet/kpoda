/**
 * Assemblage du bot (src/core/bot) avec PostgreSQL, les comptes, les consentements et le site.
 */
import "server-only";
import { accountForVerifiedPhone, createSiteLink } from "@/core/auth";
import type { BotDeps } from "@/core/bot";
import { acceptSignupConsents, hasAcceptedCurrentTerms } from "@/core/consent";
import { track } from "@/core/analytics";
import { updateProfile } from "@/core/profile";
import { providers } from "@/core/providers/registry";
import { SUPPORT_CATEGORIES } from "@/core/support";
import { getConfig } from "@/lib/config";
import { phoneIndex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { prismaBotSessionStore } from "@/lib/stores/bot";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { deleteUserAccount } from "@/server/account/data-rights";
import { authDeps } from "@/server/auth/deps";
import { profileDeps, serviceDeps } from "@/server/services/deps";
import { noticeCustomerWaiting, supportDeps } from "@/server/support/deps";

const byOrder = [...providers].sort((a, b) => a.defaultSortOrder - b.defaultSortOrder);

let cached: BotDeps | undefined;

export function botDeps(): BotDeps {
  cached ??= {
    services: serviceDeps(),
    profile: profileDeps(),
    account: {
      async openSupportTicket(userId, message) {
        const now = new Date();
        await supportDeps().store.create({ userId, channel: "whatsapp", category: "other", subject: SUPPORT_CATEGORIES.other, firstMessage: message, now });
        await noticeCustomerWaiting(now);
      },
      async deleteAccount(userId) {
        const now = new Date();
        const stats = await deleteUserAccount(userId, now);
        // Sans pseudonyme : le compte n'existe plus (comme sur le site).
        await track(serviceDeps().analytics, "account.deleted", stats, { source: "whatsapp", now });
      },
    },
    whatsappEnabled: isWhatsAppEnabled(),
    sessions: prismaBotSessionStore(db),
    users: {
      async findByPhone(phone) {
        const user = await db.user.findUnique({
          where: { phoneHash: phoneIndex(phone) },
          select: { id: true, displayName: true, status: true, deletedAt: true, phoneVerifiedAt: true },
        });
        // Un numéro n'est enregistré qu'une fois prouvé ; on le vérifie quand même.
        if (!user || !user.phoneVerifiedAt) return null;
        return { id: user.id, displayName: user.displayName, active: user.status === "active" && user.deletedAt === null };
      },
      createFromWhatsApp: (phone) => accountForVerifiedPhone(authDeps(), phone, "whatsapp"),
      hasAcceptedTerms: (userId) => hasAcceptedCurrentTerms(authDeps().consents, userId),
      acceptTerms: (userId) =>
        acceptSignupConsents({ consents: authDeps().consents, audit: authDeps().audit }, { userId, modelTraining: false, channel: "whatsapp" }),
      setDisplayName: (userId, name) => updateProfile(profileDeps(), { userId, displayName: name, via: "whatsapp" }),
    },
    providers: () => byOrder,
    siteLink: async (userId) => {
      const { token } = await createSiteLink(authDeps(), { userId });
      return `${getConfig().appUrl}/connexion/lien/${token}`;
    },
    appUrl: getConfig().appUrl,
    now: () => new Date(),
  };
  return cached;
}
