/**
 * Envoi des emails (documentation/idéé.md, section 5 : Brevo, derrière une interface).
 * - le code de connexion ;
 * - les rappels, quand la personne n'est pas joignable sur WhatsApp (ou que WhatsApp est en pause).
 *
 * - Brevo (API transactionnelle) dès que BREVO_API_KEY est renseignée ;
 * - sinon, en développement seulement : le message est affiché dans le terminal.
 */
import "server-only";
import type { EmailNotificationSender } from "@/core/notifications";
import { getConfig } from "@/lib/config";
import { logger } from "@/lib/logger";
import { notificationHtml, notificationPlainText } from "./render";

export interface EmailSender extends EmailNotificationSender {
  sendLoginCode(to: string, code: string): Promise<void>;
}

/** L'objet de chaque email commence par « Kpoda · » : on reconnaît l'expéditeur d'un coup d'œil. */
const subjectOf = (subject: string) => `Kpoda · ${subject}`;

const SUBJECT = "Votre code de connexion Kpoda";

function loginCodeText(code: string): string {
  return [
    "Bonjour,",
    "",
    `Votre code de connexion Kpoda : ${code}`,
    "",
    "Il est valable 10 minutes. Ne le donnez à personne : l'équipe Kpoda ne vous le demandera jamais.",
    "Si vous n'avez pas demandé ce code, ignorez simplement ce message.",
    "",
    "Kpoda – développé par lk.corp solution",
  ].join("\n");
}

/** Le code n'est fait que de chiffres : aucune donnée extérieure n'est insérée dans le HTML. */
function loginCodeHtml(code: string): string {
  const safeCode = code.replace(/\D/g, "");
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#FBF8F3;font-family:Arial,Helvetica,sans-serif;color:#1C1917">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #E7E5E4">
<p style="font-size:22px;font-weight:800;margin:0 0 20px">Kpoda<span style="color:#4338CA">.</span></p>
<p style="font-size:16px;margin:0 0 12px">Votre code de connexion :</p>
<p style="font-size:34px;font-weight:800;letter-spacing:8px;margin:0 0 16px;color:#312E81">${safeCode}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 8px">Il est valable <strong>10 minutes</strong>. Ne le donnez à personne : l'équipe Kpoda ne vous le demandera jamais.</p>
<p style="font-size:14px;color:#57534E;margin:0">Si vous n'avez pas demandé ce code, ignorez simplement ce message.</p>
</div>
<p style="text-align:center;font-size:12px;color:#57534E;margin-top:16px">Kpoda – développé par lk.corp solution</p>
</body></html>`;
}

const maskAddress = (to: string) => to.replace(/^(.).*@/, "$1•••@");

function brevoSender(apiKey: string, from: { name: string; email: string }, appUrl: string): EmailSender {
  async function send(to: string, mail: { subject: string; text: string; html: string; tag: string }) {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: from,
        to: [{ email: to }],
        subject: mail.subject,
        textContent: mail.text,
        htmlContent: mail.html,
        tags: [mail.tag],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // Le corps de la réponse peut citer l'adresse : on n'en garde que le statut.
      throw new Error(`Brevo : envoi refusé (HTTP ${response.status}).`);
    }
  }

  return {
    sendLoginCode: (to, code) => send(to, { subject: SUBJECT, text: loginCodeText(code), html: loginCodeHtml(code), tag: "connexion" }),
    sendNotification: (to, message) =>
      send(to, {
        subject: subjectOf(message.subject),
        text: notificationPlainText(message.text),
        html: notificationHtml(message.text, appUrl),
        tag: "rappel",
      }),
  };
}

function devConsoleSender(): EmailSender {
  // Développement uniquement (getEmailSender refuse ce mode en production).
  return {
    async sendLoginCode(to, code) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : code affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  Code de connexion Kpoda : ${code}\n`);
    },
    async sendNotification(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : rappel affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${notificationPlainText(message.text)}\n`);
    },
  };
}

export function getEmailSender(): EmailSender {
  const config = getConfig();
  if (config.email) return brevoSender(config.email.brevoApiKey, config.email.from, config.appUrl);
  if (config.production) throw new Error("BREVO_API_KEY manquante en production.");
  return devConsoleSender();
}
