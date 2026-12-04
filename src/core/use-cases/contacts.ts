/**
 * Destinataires supplémentaires (documentation/idéé.md, section 11.3).
 *
 * Une personne ajoutée ne reçoit RIEN avant d'avoir accepté l'invitation (consentement) :
 * PENDING → ACTIVE (accepté) ou DECLINED (refusé) ; « STOP » à tout moment → STOPPED.
 * Un refus reste enregistré (le destinataire n'est pas réinvitable par la même personne, même
 * après l'avoir retiré de sa liste) ; un STOP vaut pour TOUT le monde : plus aucune invitation
 * vers ce numéro. C'est au destinataire de revenir s'il change d'avis.
 *
 * L'envoi du message d'invitation (modèle WhatsApp) est fait par le worker (étape 7).
 */
import { track } from "../analytics";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { isAllowedPhoneCountry, maskPhone, normalizePhone } from "../format/phone";
import { enforce, recordAudit } from "../security";
import { cleanLabel } from "./services";
import { type ContactRecord, type ContactStatus, DEFAULT_LIMITS, type ServiceDeps, type Via } from "./types";

const CHANNEL = "whatsapp" as const;

export type ContactView = {
  readonly id: string;
  readonly label: string | null;
  readonly phoneMasked: string;
  readonly status: ContactStatus;
};

const view = (c: ContactRecord): ContactView => ({ id: c.id, label: c.label, phoneMasked: maskPhone(c.address), status: c.status });

function phoneOf(deps: ServiceDeps, input: string) {
  const e164 = normalizePhone(input);
  if (!e164 || !isAllowedPhoneCountry(e164, deps.allowedCallingCodes)) {
    throw new ValidationError("Numéro WhatsApp invalide.", "phone");
  }
  return { e164, hash: deps.crypto.index(`contact:${CHANNEL}`, e164) };
}

export async function listContacts(deps: ServiceDeps, input: { userId: string }): Promise<ContactView[]> {
  return (await deps.store.listContacts(input.userId)).map(view);
}

export async function inviteContact(
  deps: ServiceDeps,
  input: { userId: string; phone: string; label?: string | null; via: Via },
): Promise<ContactView> {
  const { e164, hash } = phoneOf(deps, input.phone);
  const label = cleanLabel(input.label);
  const now = deps.now();

  const existing = await deps.store.findContact(input.userId, hash);
  const stoppedAnywhere = (await deps.store.listContactsByAddress(hash)).some((c) => c.status === "STOPPED");
  if (stoppedAnywhere || existing?.status === "DECLINED" || existing?.status === "STOPPED") {
    throw new ConflictError(
      "Cette personne a choisi de ne pas recevoir vos rappels. Elle peut nous écrire si elle change d'avis.",
      "invitation refusée",
    );
  }
  if (existing) throw new ConflictError("Ce numéro est déjà dans vos destinataires.", "destinataire en double");

  const limits = deps.limits ?? DEFAULT_LIMITS;
  if ((await deps.store.listContacts(input.userId)).length >= limits.maxContactsPerUser) {
    throw new ValidationError(`${limits.maxContactsPerUser} destinataires au plus pour le moment.`);
  }
  await enforce(deps.rateLimits, [["contactInvitePerUserDay", input.userId]], now);

  const contact = await deps.store.createContact({ userId: input.userId, address: e164, addressHash: hash, label }, now);
  await recordAudit(deps.audit, {
    action: "contact.add",
    actorType: "user",
    actorId: input.userId,
    targetType: "contact",
    targetId: contact.id,
  });
  await track(deps.analytics, "contact.invited", { via: input.via }, { source: input.via, userId: input.userId, now });
  return view(contact);
}

/**
 * Réponse du destinataire à UNE invitation (boutons du message WhatsApp).
 * Le numéro qui répond doit être celui qui a été invité.
 */
export async function answerContactInvitation(
  deps: ServiceDeps,
  input: { contactId: string; senderPhone: string; accept: boolean },
): Promise<{ status: ContactStatus }> {
  const { hash } = phoneOf(deps, input.senderPhone);
  const contact = await deps.store.getContact(input.contactId);
  if (!contact || contact.addressHash !== hash) throw new NotFoundError(`invitation ${input.contactId}`);
  if (contact.status !== "PENDING") return { status: contact.status };

  const now = deps.now();
  const status: ContactStatus = input.accept ? "ACTIVE" : "DECLINED";
  await deps.store.setContactStatus([contact.id], status, input.accept ? now : null);
  await track(deps.analytics, "contact.answered", { accepted: input.accept }, { source: "whatsapp", now });
  return { status };
}

/** « STOP » envoyé par un destinataire : plus aucun message, de la part de personne. */
export async function stopContact(deps: ServiceDeps, input: { senderPhone: string }): Promise<{ stopped: number }> {
  const { hash } = phoneOf(deps, input.senderPhone);
  const ids = (await deps.store.listContactsByAddress(hash))
    .filter((c) => c.status === "PENDING" || c.status === "ACTIVE")
    .map((c) => c.id);
  if (ids.length === 0) return { stopped: 0 };
  const now = deps.now();
  await deps.store.setContactStatus(ids, "STOPPED", null);
  await track(deps.analytics, "contact.stopped", {}, { source: "whatsapp", now });
  return { stopped: ids.length };
}

export async function removeContact(deps: ServiceDeps, input: { userId: string; contactId: string; via: Via }): Promise<void> {
  const contact = await deps.store.getContact(input.contactId);
  if (!contact || contact.userId !== input.userId) throw new NotFoundError(`destinataire ${input.contactId}`);
  if (contact.status === "DECLINED" || contact.status === "STOPPED") {
    // Garder la trace du refus : sinon, retirer puis réinviter contournerait le choix du destinataire.
    throw new ConflictError(
      "Cette personne a refusé vos rappels : elle reste affichée pour ne pas être sollicitée à nouveau.",
      "suppression d'un refus",
    );
  }
  await deps.store.deleteContact(contact.id);
  await track(deps.analytics, "contact.removed", { status: contact.status }, { source: input.via, userId: input.userId, now: deps.now() });
}
