/**
 * Partage de services avec un proche qui a son propre compte Kpoda (étape 9 bis, partie 2).
 *
 * 1. RECONNU : son email ou son numéro VÉRIFIÉ est celui d'un proche à qui la personne a ouvert
 *    l'accès (Contact.appAccess). Il voit seulement un prénom et un nombre de services.
 * 2. ACCORD : rien d'autre n'est montré tant qu'il n'a pas accepté (un numéro peut changer de main).
 * 3. LECTURE SEULE : il suit alors les mêmes services que ceux de ses rappels, avec le rôle « viewer »
 *    (services.ts, requireFollow : tout ce qui modifie est refusé par le serveur).
 * 4. FIN : proche retiré, accès fermé, service retiré du choix, service ou compte supprimé, partage
 *    quitté : les suivis « viewer » disparaissent aussitôt.
 *
 * UNE SEULE fonction crée et retire ces suivis : reconcileViewer. Elle recalcule ce que le proche doit
 * voir à partir des partages acceptés, et n'écrit que la différence ; l'appeler deux fois ne change
 * rien. Un service partagé n'est jamais repartagé : seuls les services À la personne comptent.
 *
 * DANS LES DEUX SENS : accepter ne partage rien en retour. La personne voit qui partage avec elle dans
 * ses proches (listReceivedPeople) et peut partager les siens à son tour (contacts.ts, shareBack) :
 * l'autre doit accepter aussi, et chacun arrête son côté sans couper l'autre.
 */
import { track } from "../analytics";
import { ConflictError, NotFoundError } from "../errors";
import { recordAudit } from "../security";
import { type ContactRecord, contactReceives, DuplicateShareError, type FollowRecord, personKey, type ServiceDeps, type Via } from "./types";

type StoreDeps = Pick<ServiceDeps, "store" | "now">;

/** « Partagé par Awa » ; prénom inconnu : « Partagé par un proche ». */
export const sharedByLabel = (ownerName: string | null) => `Partagé par ${ownerName ?? "un proche"}`;

/** Ce qu'un proche voit AVANT d'avoir accepté : un prénom et un nombre, rien de plus. */
export type ShareOffer = {
  /** Clé du proche chez la personne qui partage. */
  readonly id: string;
  readonly ownerName: string | null;
  readonly services: number;
};

type Offer = ShareOffer & { readonly ownerId: string; readonly rows: readonly ContactRecord[] };

/** Empreintes sous lesquelles cette personne peut être le proche de quelqu'un : adresses vérifiées, et son compte. */
export async function contactHashesOf(deps: ServiceDeps, userId: string): Promise<string[]> {
  const { email, phone } = await deps.store.verifiedAddresses(userId);
  return [
    ...(email ? [deps.crypto.index("contact:email", email)] : []),
    ...(phone ? [deps.crypto.index("contact:whatsapp", phone)] : []),
    deps.crypto.index("contact:account", userId),
  ];
}

/** Partages proposés à cette personne, et pas encore répondus. */
async function findOffers(deps: ServiceDeps, userId: string): Promise<Offer[]> {
  const matching = new Map<string, ContactRecord[]>();
  for (const hash of await contactHashesOf(deps, userId)) {
    for (const row of await deps.store.listContactsByAddress(hash)) {
      // Refusé ou STOP : cette personne ne veut rien recevoir de ce côté, on ne la sollicite pas.
      if (row.userId === userId || !row.appAccess || (row.status !== "PENDING" && row.status !== "ACTIVE")) continue;
      matching.set(personKey(row), [...(matching.get(personKey(row)) ?? []), row]);
    }
  }
  const offers: Offer[] = [];
  for (const [id, rows] of matching) {
    const first = rows[0]!;
    if ((await deps.store.listSharesGiven(first.userId)).some((s) => s.contactId === id)) continue;
    const services = (await deps.store.listFollows(first.userId)).filter((f) => contactReceives(first, f.id)).length;
    if (services === 0) continue;
    offers.push({ id, ownerId: first.userId, ownerName: await deps.store.displayNameOf(first.userId), services, rows });
  }
  return offers;
}

export async function listShareOffers(deps: ServiceDeps, input: { userId: string }): Promise<ShareOffer[]> {
  return (await findOffers(deps, input.userId)).map(({ id, ownerName, services }) => ({ id, ownerName, services }));
}

/** Partages acceptés : de qui cette personne voit les services. */
export async function listReceivedShares(deps: ServiceDeps, input: { userId: string }): Promise<ReadonlyArray<{ readonly id: string; readonly ownerName: string | null }>> {
  return (await deps.store.listSharesReceived(input.userId)).filter((s) => s.status === "accepted").map(({ id, ownerName }) => ({ id, ownerName }));
}

/** Une personne qui partage ses services avec moi, pour la page Proches. */
export type ReceivedPerson = {
  readonly shareId: string;
  readonly ownerId: string;
  readonly ownerName: string | null;
  readonly services: number;
  /** Elle est aussi dans mes proches : clé de sa fiche (ContactView.id). null : je ne partage rien avec elle. */
  readonly contactId: string | null;
};

export async function listReceivedPeople(deps: ServiceDeps, input: { userId: string }): Promise<ReceivedPerson[]> {
  const received = (await deps.store.listSharesReceived(input.userId)).filter((s) => s.status === "accepted");
  if (received.length === 0) return [];
  const mine = await deps.store.listContacts(input.userId);
  const given = await deps.store.listSharesGiven(input.userId);
  const people = new Map<string, ReceivedPerson>();
  for (const share of received) {
    if (people.has(share.ownerId)) continue; // la même personne m'a ajouté deux fois (email, puis numéro)
    const hashes = await contactHashesOf(deps, share.ownerId);
    const row = mine.find((c) => hashes.includes(c.addressHash));
    const theirs = (await deps.store.listContacts(share.ownerId)).find((c) => personKey(c) === share.contactId);
    const services = theirs?.appAccess ? (await deps.store.listFollows(share.ownerId)).filter((f) => contactReceives(theirs, f.id)).length : 0;
    people.set(share.ownerId, {
      shareId: share.id,
      ownerId: share.ownerId,
      ownerName: share.ownerName,
      services,
      contactId: row ? personKey(row) : (given.find((s) => s.viewerId === share.ownerId)?.contactId ?? null),
    });
  }
  return [...people.values()];
}

/** [Accepter] ou [Refuser]. L'adresse vérifiée est recontrôlée ici : un identifiant deviné n'ouvre rien. */
export async function answerShareOffer(
  deps: ServiceDeps,
  input: { userId: string; offerId: string; accept: boolean; via: Via },
): Promise<{ accepted: boolean; ownerName: string | null; services: number; shareId: string }> {
  const offer = (await findOffers(deps, input.userId)).find((o) => o.id === input.offerId);
  if (!offer) throw new NotFoundError(`partage ${input.offerId}`);
  const now = deps.now();
  let shareId: string;
  try {
    const share = await deps.store.createShare(
      { ownerId: offer.ownerId, viewerId: input.userId, contactId: offer.id, status: input.accept ? "accepted" : "declined" },
      now,
    );
    shareId = share.id;
  } catch (error) {
    if (error instanceof DuplicateShareError) throw new ConflictError("Vous avez déjà répondu à ce partage.", `partage ${offer.id}`);
    throw error;
  }
  if (input.accept) {
    // Son adresse est vérifiée et il vient d'accepter : pas besoin de lui envoyer encore l'invitation.
    const pending = offer.rows.filter((r) => r.status === "PENDING").map((r) => r.id);
    if (pending.length > 0) await deps.store.setContactStatus(pending, "ACTIVE", now);
    await reconcileViewer(deps, input.userId);
  }
  await recordAudit(deps.audit, {
    action: input.accept ? "share.accept" : "share.decline",
    actorType: "user",
    actorId: input.userId,
    targetType: "share",
    targetId: shareId,
  });
  await track(
    deps.analytics,
    "share.answered",
    { via: input.via, accepted: input.accept, services: offer.services },
    { source: input.via, userId: input.userId, now },
  );
  return { accepted: input.accept, ownerName: offer.ownerName, services: offer.services, shareId };
}

/** Le proche quitte le partage : il ne voit plus ces services, et n'en reçoit plus les rappels. */
export async function leaveShare(deps: ServiceDeps, input: { userId: string; shareId: string; via: Via }): Promise<void> {
  const share = (await deps.store.listSharesReceived(input.userId)).find((s) => s.id === input.shareId && s.status === "accepted");
  // Partage d'une autre personne, ou déjà terminé : même réponse.
  if (!share) throw new NotFoundError(`partage ${input.shareId}`);
  const now = deps.now();
  await deps.store.setShareStatus(share.id, "left", now);
  await reconcileViewer(deps, input.userId);
  await recordAudit(deps.audit, { action: "share.leave", actorType: "user", actorId: input.userId, targetType: "share", targetId: share.id });
  await track(deps.analytics, "share.left", { via: input.via }, { source: input.via, userId: input.userId, now });
}

// ───────────────────────────── Suivis partagés ─────────────────────────────

/** Recalcule ce que cette personne voit des services des autres (voir l'en-tête). */
export async function reconcileViewer(deps: StoreDeps, viewerId: string): Promise<{ changed: boolean }> {
  const { store } = deps;
  const current = await store.listSharedFollows(viewerId);
  const accepted = (await store.listSharesReceived(viewerId)).filter((s) => s.status === "accepted");
  if (accepted.length === 0 && current.length === 0) return { changed: false };

  // Un compteur déjà suivi par la personne reste à elle : pas de doublon.
  const own = new Set((await store.listFollows(viewerId)).map((f) => f.serviceAccountId));
  const wanted = new Map<string, { shareId: string; sourceFollowId: string; stopped: boolean }>();
  for (const share of accepted) {
    const rows = (await store.listContacts(share.ownerId)).filter((c) => personKey(c) === share.contactId);
    const contact = rows[0];
    if (!contact?.appAccess) continue;
    // STOP ou « Ne plus recevoir » : les services restent visibles, sans rappel.
    const stopped = rows.some((c) => c.status === "STOPPED");
    for (const follow of await store.listFollows(share.ownerId)) {
      if (!contactReceives(contact, follow.id) || own.has(follow.serviceAccountId) || wanted.has(follow.serviceAccountId)) continue;
      wanted.set(follow.serviceAccountId, { shareId: share.id, sourceFollowId: follow.id, stopped });
    }
  }

  const sameOrigin = (f: FollowRecord) => {
    const target = wanted.get(f.serviceAccountId);
    return target !== undefined && target.shareId === f.shared?.shareId && target.sourceFollowId === f.shared.sourceFollowId;
  };
  const remove = current.filter((f) => !sameOrigin(f));
  const kept = new Set(current.filter(sameOrigin).map((f) => f.serviceAccountId));
  const create = [...wanted]
    .filter(([accountId]) => !kept.has(accountId))
    .map(([serviceAccountId, { shareId, sourceFollowId, stopped }]) => ({
      serviceAccountId,
      shareId,
      sourceFollowId,
      muted: stopped || remove.some((f) => f.serviceAccountId === serviceAccountId && f.muted),
    }));
  if (remove.length === 0 && create.length === 0) return { changed: false };
  await store.replaceSharedFollows(viewerId, { remove: remove.map((f) => f.id), create }, deps.now());
  return { changed: true };
}

/** Les services de cette personne ont changé : chaque proche qui a accepté voit la nouvelle liste. */
export async function reconcileViewersOf(deps: StoreDeps, ownerId: string): Promise<void> {
  const viewers = new Set((await deps.store.listSharesGiven(ownerId)).filter((s) => s.status === "accepted").map((s) => s.viewerId));
  for (const viewerId of viewers) await reconcileViewer(deps, viewerId);
}

/** STOP ou « Ne plus recevoir » d'un proche qui a un compte : ses services partagés ne l'alertent plus. */
export async function muteSharedServices(deps: StoreDeps, rows: readonly ContactRecord[]): Promise<void> {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = personKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const share = (await deps.store.listSharesGiven(row.userId)).find((s) => s.contactId === key && s.status === "accepted");
    if (!share) continue;
    for (const follow of await deps.store.listSharedFollows(share.viewerId)) {
      if (follow.shared?.shareId === share.id && !follow.muted) await deps.store.updateFollow(follow.id, { muted: true });
    }
  }
}
