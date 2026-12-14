/**
 * Notifications immédiates entre personnes (documentation/pipeline.md, étape 9 quater, partie 4) :
 * un partage proposé ou accepté, un ajout comme proche, une réponse du service client.
 *
 * - Elles partent de l'action elle-même (ServiceDeps.announce), sans attendre le worker ni le réveil.
 * - La cloche montre TOUT (src/core/use-cases/inbox.ts) ; ici, seulement ce qui mérite de déranger. Un refus, un
 *   départ ou un STOP restent dans la cloche : les annoncer en grand mettrait le proche mal à l'aise.
 * - Rien de 20 h à 8 h, sauf une réponse du service client, que la personne attend.
 * - Discret par défaut : aucun prénom sur l'écran verrouillé sans le choix fait dans Réglages.
 * - Retirer puis rajouter quelqu'un en boucle ne fait pas sonner son téléphone : deux par jour entre deux personnes.
 */
import type { PushDelivery, PushMessage } from "../push";
import { consume } from "../security";
import { listShareOffers } from "../use-cases/sharing";
import { type PersonNews, personKey, type ServiceDeps } from "../use-cases/types";
import { DEFAULT_WINDOW, isInWindow } from "./schedule";
import type { NotificationDeps } from "./types";

export type AlertDeps = Required<Pick<NotificationDeps, "push">> & {
  readonly services: ServiceDeps;
  readonly store: Pick<NotificationDeps["store"], "getRecipients">;
};

type Alert = {
  readonly userId: string;
  /** Texte de l'écran verrouillé par défaut, et celui de qui a choisi les détails. */
  readonly discreet: string;
  readonly detailed: string;
  readonly path: string;
  readonly tag: string;
  /** Attendue par la personne : part aussi la nuit. */
  readonly urgent: boolean;
  /** Qui la provoque, pour le plafond ; null : l'équipe (déjà limitée). */
  readonly from: string | null;
};

const plural = (count: number) => (count > 1 ? `${count} services` : "1 service");

/** Comptes Kpoda de ce proche : le sien, ou ceux de son email et de son numéro vérifiés. */
async function accountsOf(services: ServiceDeps, rows: ReadonlyArray<{ channel: string; address: string }>): Promise<string[]> {
  const ids = await Promise.all(
    rows.map(({ channel, address }) => (channel === "account" ? address : services.store.findUserIdByAddress(channel === "email" ? "email" : "whatsapp", address))),
  );
  return [...new Set(ids.filter((id) => id !== null))];
}

async function alertsFor(services: ServiceDeps, news: PersonNews): Promise<Alert[]> {
  const { store } = services;
  if (news.kind === "support_reply") {
    const text = "Le service client vous a répondu.";
    return [{ userId: news.userId, discreet: text, detailed: text, path: "/aide#demandes", tag: `aide-${news.ticketId}`, urgent: true, from: null }];
  }
  const rows = (await store.listContacts(news.ownerId)).filter((c) => personKey(c) === news.personId);
  if (news.kind === "accepted") {
    const label = rows.find((r) => r.label)?.label ?? "Votre proche";
    const what = news.what === "share" ? "votre partage" : "de recevoir vos rappels";
    return [{ userId: news.ownerId, discreet: `Un proche a accepté ${what}.`, detailed: `${label} a accepté ${what}.`, path: "/destinataires", tag: `accord-${news.personId}`, urgent: false, from: news.personId }];
  }

  const alerts: Alert[] = [];
  const ownerName = (await store.displayNameOf(news.ownerId)) ?? "Un proche";
  for (const userId of await accountsOf(services, rows.filter((r) => r.status === "PENDING" || r.status === "ACTIVE"))) {
    if (userId === news.ownerId) continue; // sa propre adresse
    const common = { userId, urgent: false, from: news.ownerId };
    const offer = (await listShareOffers(services, { userId })).find((o) => o.id === news.personId);
    if (offer) {
      const detailed = `${ownerName} veut partager ${plural(offer.services)} avec vous. À vous d'accepter.`;
      alerts.push({ ...common, discreet: "Un proche veut partager ses factures avec vous.", detailed, path: "/accueil", tag: `partage-${offer.id}` });
    } else if (news.added) {
      alerts.push({ ...common, discreet: "Quelqu'un vous a ajouté à ses proches.", detailed: `${ownerName} vous a ajouté à ses proches.`, path: "/notifications", tag: `proche-${news.personId}` });
    }
  }
  return alerts;
}

/** Envoie ce qui doit l'être tout de suite. `sent` : personnes prévenues sur au moins un appareil. */
export async function alertPeople(deps: AlertDeps, news: PersonNews): Promise<{ readonly sent: number; readonly failed: number }> {
  const { services } = deps;
  const now = services.now();
  let sent = 0;
  let failed = 0;
  for (const alert of await alertsFor(services, news)) {
    const [person] = await deps.store.getRecipients([alert.userId]);
    if (!person?.active || person.pushDevices === 0) continue;
    if (!alert.urgent && !isInWindow(now, DEFAULT_WINDOW, person.timezone)) continue;
    if (alert.from !== null && !(await consume(services.rateLimits, "personAlertPerPairDay", `${alert.from}:${alert.userId}`, now)).allowed) continue;
    const message: PushMessage = { title: "Kpoda", body: person.pushDetails ? alert.detailed : alert.discreet, path: alert.path, tag: alert.tag };
    const delivery: PushDelivery = await deps.push(alert.userId, message, now);
    if (delivery.delivered > 0) sent += 1;
    else if (delivery.error !== null) failed += 1;
  }
  return { sent, failed };
}
