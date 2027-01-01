/**
 * Droits sur ses données (documentation/donnees-et-ia.md, sections 4 et 6 ; securite.md, section 5.3) :
 * export de ses données et suppression du compte, depuis « Mes données ».
 *
 * Suppression : effacement IMMÉDIAT de ce qui identifie la personne (numéro, email, nom,
 * références, conversations, destinataires, sessions). Les factures restent pour les
 * statistiques, sous forme anonyme : le compteur n'est plus rattaché à personne et sa
 * référence est effacée (sauf s'il est encore suivi par quelqu'un d'autre). Le compte garde
 * une ligne vide (date de suppression) pour la preuve des consentements et le journal d'audit.
 * L'équipe passe par le même code quand la personne ne peut plus le faire (src/core/staff/data-requests.ts).
 */
import "server-only";
import { enforce, recordAudit } from "@/core/security";
import { DELETE_CONFIRMATION } from "@/core/staff";
import { readableMessage } from "@/core/support";
import { analyticsSubject, indexValue } from "@/lib/crypto";
import { db } from "@/lib/db";
import { anonymizeUnfollowedAccounts } from "@/lib/stores/anonymize";
import { authDeps } from "@/server/auth/deps";

export { DELETE_CONFIRMATION };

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
      appInstalledAt: true,
      appOpenedAt: true,
      appPlatform: true,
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
      select: { channel: true, address: true, label: true, status: true, consentAt: true, invitedAt: true, answeredAt: true, createdAt: true, allServices: true, services: { select: { follow: { select: { label: true, serviceAccount: { select: { providerCode: true } } } } } } },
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
      // Partage en retour : le compte d'une autre personne, dont l'adresse n'a jamais été montrée.
      address: contact.channel === "account" ? null : contact.address,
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

/**
 * Le fichier à télécharger : 3 par jour au plus, chaque téléchargement est tracé.
 * `from` : « Mes données », connecté ; ou lien envoyé par l'équipe (sa demande est déjà enregistrée).
 */
export async function exportFile(userId: string, now: Date, from: "settings" | "link"): Promise<Response> {
  const { audit, rateLimits } = authDeps();
  await enforce(rateLimits, [["dataExportPerUserDay", userId]], now);
  const data = await exportUserData(userId, now);
  if (from === "settings") await db.dataRequest.create({ data: { userId, type: "export", status: "done", createdAt: now, completedAt: now } });
  await recordAudit(audit, { action: "data.export_self", actorType: "user", actorId: userId, targetType: "user", targetId: userId, metadata: { from } });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kpoda-mes-donnees-${now.toISOString().slice(0, 10)}.json"`,
      "cache-control": "no-store",
    },
  });
}

/**
 * Suppression du compte, immédiate et définitive. Renvoie ce qu'il faut pour l'analytics.
 * `by` : à la demande de la personne, par un membre de l'équipe (qui le trace lui-même dans l'audit).
 */
export async function deleteUserAccount(userId: string, now: Date, by?: { requestId: string; staffId: string }): Promise<{ services: number; days: number }> {
  const user = await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: { phoneHash: true, createdAt: true } });
  if (!user) return { services: 0, days: 0 };

  const follows = await db.follow.findMany({ where: { userId }, select: { serviceAccountId: true, role: true } });
  const accountIds = follows.map((f) => f.serviceAccountId);

  await db.$transaction(async (tx) => {
    // Les proches qui voyaient ces services les perdent aussitôt (Follow.sourceFollowId, en cascade).
    await tx.follow.deleteMany({ where: { userId } });
    await tx.serviceShare.deleteMany({ where: { OR: [{ ownerId: userId }, { viewerId: userId }] } });
    // Compteurs que plus personne ne suit : montants et dates gardés, plus rien n'y désigne la personne.
    await anonymizeUnfollowedAccounts(tx, accountIds);
    await tx.contact.deleteMany({ where: { userId } });
    // Chez les autres : les partages en retour, qui désignent ce compte.
    await tx.contact.deleteMany({ where: { channel: "account", addressHash: indexValue("contact:account", userId) } });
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
        appInstalledAt: null,
        appOpenedAt: null,
        appPlatform: null,
        pushDetails: false,
        status: "deleted",
        deletedAt: now,
      },
    });
    if (!by) await tx.dataRequest.create({ data: { userId, type: "deletion", status: "done", createdAt: now, completedAt: now } });
    // Plus rien à traiter pour ce compte ; la demande à l'origine de la suppression garde qui l'a faite.
    if (by) await tx.dataRequest.update({ where: { id: by.requestId }, data: { status: "done", handledBy: by.staffId, completedAt: now } });
    await tx.dataRequest.updateMany({ where: { userId, status: "pending" }, data: { status: "done", completedAt: now } });
  });
  if (!by) await recordAudit(authDeps().audit, { action: "account.delete", actorType: "user", actorId: userId, targetType: "user", targetId: userId });

  return {
    services: follows.filter((f) => f.role === "owner").length,
    days: Math.max(0, Math.floor((now.getTime() - user.createdAt.getTime()) / (24 * 3600_000))),
  };
}
