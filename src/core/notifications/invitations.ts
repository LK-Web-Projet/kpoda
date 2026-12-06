/**
 * Invitations des destinataires (documentation/idéé.md, section 11.3) : un message avec
 * [Accepter] [Refuser], envoyé une seule fois, de 8 h à 20 h. La réponse est traitée par le bot.
 * Tant que la personne n'a pas accepté, elle ne reçoit aucun rappel.
 */
import { DEFAULT_TIMEZONE } from "../format/date";
import { INVITATION_BUTTONS, invitationMessage } from "./compose";
import { DEFAULT_WINDOW, isInWindow } from "./schedule";
import type { NotificationDeps } from "./types";

const BATCH = 200;
/** Une invitation qui n'a pas pu partir en 7 jours est abandonnée (le destinataire peut être réinvité). */
export const INVITATION_MAX_AGE_MS = 7 * 86_400_000;

export async function sendContactInvitations(
  deps: Pick<NotificationDeps, "store" | "sender" | "services" | "whatsappEnabled">,
): Promise<{ sent: number; failed: number }> {
  const now = deps.services.now();
  // WhatsApp en pause : les invitations attendent (elles restent valables 7 jours).
  if (deps.whatsappEnabled === false) return { sent: 0, failed: 0 };
  if (!isInWindow(now, DEFAULT_WINDOW, DEFAULT_TIMEZONE)) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (const invitation of await deps.store.listInvitationsToSend({ limit: BATCH, createdAfter: new Date(now.getTime() - INVITATION_MAX_AGE_MS) })) {
    try {
      await deps.sender.sendButtons(invitation.address, invitationMessage(invitation.inviterName), INVITATION_BUTTONS(invitation.contactId));
    } catch {
      failed += 1; // réessayée au prochain passage
      continue;
    }
    await deps.store.markInvited(invitation.contactId, now);
    sent += 1;
  }
  return { sent, failed };
}
