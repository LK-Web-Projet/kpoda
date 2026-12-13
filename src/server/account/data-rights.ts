/**
 * Droits sur ses données (documentation/donnees-et-ia.md, sections 4 et 6 ; securite.md, section 5.3) :
 * export de ses données et suppression du compte, depuis « Mes données ».
 *
 * Suppression : effacement IMMÉDIAT de ce qui identifie la personne (numéro, email, nom,
 * références, conversations, destinataires, sessions). Les factures restent pour les
 * statistiques, sous forme anonyme : le compteur n'est plus rattaché à personne et sa
 * référence est effacée (sauf s'il est encore suivi par quelqu'un d'autre). Le compte garde
 * une ligne vide (date de suppression) pour la preuve des consentements et le journal d'audit.
 */
import "server-only";
import { recordAudit } from "@/core/security";
import { readableMessage } from "@/core/support";
import { analyticsSubject, sealValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { authDeps } from "@/server/auth/deps";

/** Mot à recopier pour confirmer la suppression du compte. */
export const DELETE_CONFIRMATION = "SUPPRIMER";

/** Toutes les données de la personne, lisibles (JSON). Ne contient aucune donnée d'un tiers. */
export async function exportUserData(userId: string, now: Date) {
  const user = await db.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      displayName: true,
      lastName: true,
      notifyByEmail: true,
      notifyByWhatsapp: true,
      email: true,
      emailVerifiedAt: true,
      phone: true,
      phoneVerifiedAt: true,
      commune: true,
      householdType: true,
      acquisitionSource: true,
      reminderDay: true,
      reminderHour: true,
      timezone: true,
      signupChannel: true,
      createdAt: true,
      onboardedAt: true,
      inboxSeenAt: true,
      pushDetails: true,
    },
  });
  if (!user) throw new Error("Compte introuvable");

  const [follows, contacts, preferences, consents, sessions, tickets] = await Promise.all([
    db.follow.findMany({
      where: { userId },
      select: {
        label: true,
        muted: true,
        notifyNew: true,
        notifyReminders: true,
        createdAt: true,
        role: true,
        source: { select: { label: true } },
        serviceAccount: {
          select: {
            providerCode: true,
            identifiers: true,
            holderName: true,
            lastSyncedAt: true,
            dues: {
              select: {
                title: true,
                amount: true,
                balance: true,
                dueDate: true,
                periodStart: true,
                periodEnd: true,
                status: true,
                settledAt: true,
                settledBy: true,
                firstSeenAt: true,
                events: { select: { type: true, occurredAt: true }, orderBy: { occurredAt: "asc" } },
              },
              orderBy: { firstSeenAt: "asc" },
            },
          },
        },
      },
    }),
    db.contact.findMany({
      where: { userId },
      select: { channel: true, address: true, label: true, status: true, consentAt: true, invitedAt: true, createdAt: true, allServices: true, services: { select: { follow: { select: { label: true, serviceAccount: { select: { providerCode: true } } } } } } },
    }),
    db.notificationPreference.findMany({ where: { userId }, select: { eventType: true, enabled: true } }),
    db.consentRecord.findMany({ where: { userId }, select: { purpose: true, version: true, granted: true, channel: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.session.findMany({ where: { userId, expiresAt: { gt: now } }, select: { method: true, device: true, lastSeenAt: true, createdAt: true, push: { select: { createdAt: true, lastSentAt: true } } } }),
    db.supportTicket.findMany({ where: { userId }, select: { id: true, subject: true, firstMessage: true, status: true, createdAt: true } }),
  ]);

  const exchanges = await db.message.findMany({
    where: { ticketId: { in: tickets.map((t) => t.id) }, author: { in: ["user", "staff"] } },
    select: { ticketId: true, author: true, kind: true, body: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  return {
    format: "kpoda-export-v1",
    exportedAt: now.toISOString(),
    profile: user,
    services: follows.filter((f) => f.role === "owner").map((f) => ({
      label: f.label,
      muted: f.muted,
      notifyNewDue: f.notifyNew,
      notifyReminders: f.notifyReminders,
      followedSince: f.createdAt,
      provider: f.serviceAccount.providerCode,
      identifiers: safeJson(f.serviceAccount.identifiers),
      holderName: f.serviceAccount.holderName,
      lastSyncedAt: f.serviceAccount.lastSyncedAt,
      dues: f.serviceAccount.dues,
    })),
    // Services d'autres personnes : on dit qu'ils sont partagés, sans exporter leurs données (titulaire, factures).
    servicesSharedWithMe: follows
      .filter((f) => f.role !== "owner")
      .map((f) => ({
        label: f.source?.label ?? null,
        provider: f.serviceAccount.providerCode,
        muted: f.muted,
        notifyNewDue: f.notifyNew,
        notifyReminders: f.notifyReminders,
        sharedSince: f.createdAt,
      })),
    contacts: contacts.map(({ services, ...contact }) => ({
      ...contact,
      services: services.map(({ follow }) => ({ label: follow.label, provider: follow.serviceAccount.providerCode })),
    })),
    notificationPreferences: preferences,
    consents,
    // « phoneNotifications » : activées sur cet appareil, depuis quand, dernier envoi (jamais l'adresse technique).
    activeSessions: sessions.map(({ push, ...session }) => ({ ...session, phoneNotifications: push })),
    supportRequests: tickets.map(({ id, ...ticket }) => ({
      ...ticket,
      exchanges: exchanges.filter((m) => m.ticketId === id).map((m) => ({ from: m.author === "user" ? "me" : "kpoda", text: readableMessage(m.kind, m.body).text, createdAt: m.createdAt })),
    })),
  };
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Trace de l'export (journal d'audit + demande traitée). */
export async function recordExport(userId: string, now: Date): Promise<void> {
  await db.dataRequest.create({ data: { userId, type: "export", status: "done", createdAt: now, completedAt: now } });
  await recordAudit(authDeps().audit, { action: "data.export_self", actorType: "user", actorId: userId, targetType: "user", targetId: userId });
}

/** Suppression du compte, immédiate et définitive. Renvoie ce qu'il faut pour l'analytics. */
export async function deleteUserAccount(userId: string, now: Date): Promise<{ services: number; days: number }> {
  const user = await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: { phoneHash: true, createdAt: true } });
  if (!user) return { services: 0, days: 0 };

  const follows = await db.follow.findMany({ where: { userId }, select: { serviceAccountId: true, role: true } });
  const accountIds = follows.map((f) => f.serviceAccountId);
  const emptyIdentifiers = sealValue("identifiers", "{}");

  await db.$transaction(async (tx) => {
    // Les proches qui voyaient ces services les perdent aussitôt (Follow.sourceFollowId, en cascade).
    await tx.follow.deleteMany({ where: { userId } });
    await tx.serviceShare.deleteMany({ where: { OR: [{ ownerId: userId }, { viewerId: userId }] } });
    // Compteurs que plus personne ne suit : anonymisés (référence et titulaire effacés), factures gardées.
    for (const accountId of accountIds) {
      if ((await tx.follow.count({ where: { serviceAccountId: accountId } })) > 0) continue;
      await tx.serviceAccount.update({
        where: { id: accountId },
        data: { status: "PAUSED", identifiers: emptyIdentifiers, holderName: null, referenceKey: `supprime:${accountId}` },
      });
      await tx.paymentLink.deleteMany({ where: { serviceAccountId: accountId } });
    }
    await tx.contact.deleteMany({ where: { userId } });
    await tx.notificationPreference.deleteMany({ where: { userId } });
    // Les appareils abonnés aux notifications partent avec leur connexion (PushDevice, en cascade).
    await tx.session.deleteMany({ where: { userId } });
    await tx.authIdentity.deleteMany({ where: { userId } });
    await tx.authToken.deleteMany({ where: { userId } });
    if (user.phoneHash) {
      await tx.message.deleteMany({ where: { phoneHash: user.phoneHash } });
      await tx.botSession.deleteMany({ where: { phoneHash: user.phoneHash } });
    }
    await tx.message.deleteMany({ where: { userId } });
    // Demandes d'aide : seules restent les données anonymes (sujet choisi, délais, satisfaction).
    await tx.ticketNote.deleteMany({ where: { ticket: { userId } } });
    await tx.supportTicket.updateMany({ where: { userId }, data: { userId: null, firstMessage: null } });
    await tx.eventDelivery.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    // Les statistiques passées ne sont plus rattachables à la personne.
    await tx.analyticsEvent.updateMany({ where: { subjectId: analyticsSubject(userId) }, data: { subjectId: null } });
    await tx.user.update({
      where: { id: userId },
      data: {
        phone: null,
        phoneHash: null,
        phoneVerifiedAt: null,
        email: null,
        emailHash: null,
        emailVerifiedAt: null,
        displayName: null,
        lastName: null,
        commune: null,
        householdType: null,
        acquisitionSource: null,
        referralCode: null,
        inboxSeenAt: null,
        pushDetails: false,
        status: "deleted",
        deletedAt: now,
      },
    });
    await tx.dataRequest.create({ data: { userId, type: "deletion", status: "done", createdAt: now, completedAt: now } });
  });
  await recordAudit(authDeps().audit, { action: "account.delete", actorType: "user", actorId: userId, targetType: "user", targetId: userId });

  return {
    services: follows.filter((f) => f.role === "owner").length,
    days: Math.max(0, Math.floor((now.getTime() - user.createdAt.getTime()) / (24 * 3600_000))),
  };
}
