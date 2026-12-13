/**
 * Invitations des proches (documentation/idéé.md, section 11.3), envoyées une seule fois, de 8 h à 20 h :
 * - WhatsApp : un message avec [Accepter] [Refuser] ; la réponse est traitée par le bot. Le proche
 *   n'a jamais écrit à Kpoda : hors fenêtre de 24 h, c'est le modèle « invitation_destinataire ».
 *   Tant que la personne n'a pas accepté, elle ne reçoit aucun rappel.
 * - Email : un premier email qui dit qui l'a ajoutée, avec le lien « Ne plus recevoir ».
 *   Pas de page accepter/refuser (décision du 2026-12-06) : elle reçoit les rappels dès ce premier email.
 */
import { DEFAULT_TIMEZONE } from "../format/date";
import { contactUnsubscribeUrl } from "../use-cases/contacts";
import { contactWelcomeEmail, INVITATION_BUTTONS, invitationMessage } from "./compose";
import { DEFAULT_WINDOW, isInWindow } from "./schedule";
import { invitationTemplate } from "./templates";
import type { ContactChannel } from "../use-cases/types";
import type { NotificationDeps } from "./types";

const BATCH = 200;
/** Une invitation qui n'a pas pu partir en 7 jours est abandonnée (le destinataire peut être réinvité). */
export const INVITATION_MAX_AGE_MS = 7 * 86_400_000;

export async function sendContactInvitations(
  deps: Pick<NotificationDeps, "store" | "sender" | "services" | "whatsappEnabled" | "whatsappWindowOpen" | "emailSender" | "appUrl">,
): Promise<{ sent: number; failed: number }> {
  const now = deps.services.now();
  // WhatsApp en pause : ses invitations attendent (elles restent valables 7 jours). Les emails partent.
  const channels: ContactChannel[] = [];
  if (deps.whatsappEnabled !== false) channels.push("whatsapp");
  if (deps.emailSender) channels.push("email");
  if (channels.length === 0) return { sent: 0, failed: 0 };
  if (!isInWindow(now, DEFAULT_WINDOW, DEFAULT_TIMEZONE)) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  const invitations = await deps.store.listInvitationsToSend({
    limit: BATCH,
    createdAfter: new Date(now.getTime() - INVITATION_MAX_AGE_MS),
    channels,
  });
  for (const invitation of invitations) {
    try {
      if (invitation.channel === "email") {
        const unsubscribeUrl = contactUnsubscribeUrl(deps.appUrl, deps.services.crypto, invitation.contactId);
        const welcome = contactWelcomeEmail({ inviterName: invitation.inviterName, appUrl: deps.appUrl, unsubscribeUrl });
        await deps.emailSender!.sendNotification(invitation.address, { ...welcome, unsubscribeUrl });
      } else {
        const windowOpen = deps.whatsappWindowOpen ? await deps.whatsappWindowOpen(invitation.address, now) : true;
        if (!windowOpen && deps.sender.sendTemplate) {
          await deps.sender.sendTemplate(invitation.address, invitationTemplate({ contactId: invitation.contactId, inviterName: invitation.inviterName }));
        } else {
          await deps.sender.sendButtons(invitation.address, invitationMessage(invitation.inviterName), INVITATION_BUTTONS(invitation.contactId));
        }
      }
    } catch {
      failed += 1; // réessayée au prochain passage
      continue;
    }
    await deps.store.markInvited(invitation.contactId, now, { activate: invitation.channel === "email" });
    sent += 1;
  }
  return { sent, failed };
}
