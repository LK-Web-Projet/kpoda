/**
 * Envoi des emails (documentation/idéé.md, section 5 : Brevo, derrière une interface).
 * - le code de connexion ;
 * - les rappels (à la personne, et à ses proches : avec « Ne plus recevoir ») ;
 * - les réponses du service client, et les alertes à l'équipe qui les traite ;
 * - les messages sur le compte : données demandées, compte supprimé.
 *
 * - Brevo (API transactionnelle) dès que BREVO_API_KEY est renseignée ;
 * - sinon, en développement seulement : le message est affiché dans le terminal.
 */
import "server-only";
import type { EmailNotificationSender } from "@/core/notifications";
import { getConfig } from "@/lib/config";
import { logger } from "@/lib/logger";
import { summaryReportText } from "@/core/notifications";
import { notificationHtml, notificationPlainText } from "./render";
import { summaryReportHtml } from "./summary";

export interface EmailSender extends EmailNotificationSender {
  /** login : code de connexion ; verify : confirmer une nouvelle adresse (page « Mon profil ») ;
   * staff : connexion de l'équipe au back-office. */
  sendLoginCode(to: string, code: string, purpose?: CodePurpose): Promise<void>;
  /** Réponse du service client ; la suite se passe sur la page Aide (cette adresse n'est pas lue). */
  sendSupportReply(to: string, message: { readonly subject: string; readonly text: string }): Promise<void>;
  /** Message sur le compte lui-même (ses données sont prêtes, compte supprimé). */
  sendAccountNotice(to: string, message: { readonly subject: string; readonly text: string }): Promise<void>;
  /** Alerte à un membre de l'équipe, avec un lien vers le back-office. */
  sendTeamNotice(to: string, message: { readonly subject: string; readonly text: string; readonly url: string }): Promise<void>;
}

/** L'objet de chaque email commence par « Kpoda · » : on reconnaît l'expéditeur d'un coup d'œil. */
const subjectOf = (subject: string) => `Kpoda · ${subject}`;

export type CodePurpose = "login" | "verify" | "staff";

const CODE_WORDING = {
  login: { subject: "Votre code de connexion Kpoda", lead: "Votre code de connexion" },
  verify: { subject: "Confirmez votre adresse email sur Kpoda", lead: "Votre code pour confirmer cette adresse" },
  staff: { subject: "Code de connexion à l'administration", lead: "Votre code de connexion à l'administration Kpoda" },
} as const satisfies Record<CodePurpose, { subject: string; lead: string }>;

function loginCodeText(code: string, purpose: CodePurpose): string {
  return [
    "Bonjour,",
    "",
    `${CODE_WORDING[purpose].lead} : ${code}`,
    "",
    "Il est valable 10 minutes. Ne le donnez à personne : l'équipe Kpoda ne vous le demandera jamais.",
    "Si vous n'avez pas demandé ce code, ignorez simplement ce message.",
    "",
    "Kpoda – développé par lk.corp solution",
  ].join("\n");
}

/** Le code n'est fait que de chiffres : aucune donnée extérieure n'est insérée dans le HTML. */
function loginCodeHtml(code: string, purpose: CodePurpose): string {
  const safeCode = code.replace(/\D/g, "");
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#FBF8F3;font-family:Arial,Helvetica,sans-serif;color:#1C1917">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #E7E5E4">
<p style="font-size:22px;font-weight:800;margin:0 0 20px">Kpoda<span style="color:#4338CA">.</span></p>
<p style="font-size:16px;margin:0 0 12px">${CODE_WORDING[purpose].lead} :</p>
<p style="font-size:34px;font-weight:800;letter-spacing:8px;margin:0 0 16px;color:#312E81">${safeCode}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 8px">Il est valable <strong>10 minutes</strong>. Ne le donnez à personne : l'équipe Kpoda ne vous le demandera jamais.</p>
<p style="font-size:14px;color:#57534E;margin:0">Si vous n'avez pas demandé ce code, ignorez simplement ce message.</p>
</div>
<p style="text-align:center;font-size:12px;color:#57534E;margin-top:16px">Kpoda – développé par lk.corp solution</p>
</body></html>`;
}

const maskAddress = (to: string) => to.replace(/^(.).*@/, "$1•••@");

/**
 * En-têtes de désinscription (RFC 2369 et RFC 8058) : Gmail, Outlook… affichent leur propre
 * bouton « Se désabonner », qui appelle en POST la route /api/arret/<jeton> (un seul clic).
 * Le lien du texte, lui, ouvre une page avec un bouton (les antivirus de messagerie
 * « visitent » les liens : un simple affichage ne doit rien désinscrire).
 */
function unsubscribeHeaders(unsubscribeUrl: string | undefined): Record<string, string> | undefined {
  if (!unsubscribeUrl) return undefined;
  const oneClick = unsubscribeUrl.replace("/arret/", "/api/arret/");
  return { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

const supportReplyText = (text: string, appUrl: string) =>
  `${text}\n\nPour nous répondre, ouvrez la page Aide de Kpoda (cet email n'est pas lu) :\n${appUrl}/aide`;

function brevoSender(apiKey: string, from: { name: string; email: string }, appUrl: string): EmailSender {
  async function send(to: string, mail: { subject: string; text: string; html: string; tag: string; headers?: Record<string, string> }) {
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
        ...(mail.headers ? { headers: mail.headers } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // Le corps de la réponse peut citer l'adresse : on n'en garde que le statut.
      throw new Error(`Brevo : envoi refusé (HTTP ${response.status}).`);
    }
  }

  return {
    sendLoginCode: (to, code, purpose = "login") =>
      send(to, {
        subject: CODE_WORDING[purpose].subject,
        text: loginCodeText(code, purpose),
        html: loginCodeHtml(code, purpose),
        tag: purpose === "login" ? "connexion" : purpose === "staff" ? "equipe" : "verification",
      }),
    sendNotification: (to, message) =>
      send(to, {
        subject: subjectOf(message.subject),
        text: notificationPlainText(message.text),
        html: notificationHtml(message.text, appUrl),
        tag: message.unsubscribeUrl ? "proche" : "rappel",
        headers: unsubscribeHeaders(message.unsubscribeUrl),
      }),
    sendSummaryReport: (to, message) =>
      send(to, {
        subject: subjectOf(message.subject),
        text: notificationPlainText(summaryReportText(message.report)),
        html: summaryReportHtml(message.report, appUrl),
        tag: "resume",
      }),
    sendSupportReply: (to, message) =>
      send(to, {
        subject: subjectOf(`Réponse à votre demande : ${message.subject}`),
        text: notificationPlainText(supportReplyText(message.text, appUrl)),
        html: notificationHtml(supportReplyText(message.text, appUrl), appUrl),
        tag: "support",
      }),
    sendAccountNotice: (to, message) =>
      send(to, {
        subject: subjectOf(message.subject),
        text: notificationPlainText(message.text),
        html: notificationHtml(message.text, appUrl),
        tag: "compte",
      }),
    sendTeamNotice: (to, message) =>
      send(to, {
        subject: subjectOf(message.subject),
        text: notificationPlainText(`${message.text}\n\n${message.url}`),
        html: notificationHtml(`${message.text}\n\n${message.url}`, message.url),
        tag: "equipe",
      }),
  };
}

function devConsoleSender(): EmailSender {
  // Développement uniquement (getEmailSender refuse ce mode en production).
  return {
    async sendLoginCode(to, code, purpose = "login") {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : code affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${CODE_WORDING[purpose].lead} : ${code}\n`);
    },
    async sendNotification(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : rappel affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${notificationPlainText(message.text)}\n`);
    },
    async sendSummaryReport(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : résumé affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${notificationPlainText(summaryReportText(message.report))}\n`);
    },
    async sendSupportReply(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : réponse affichée ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${message.text}\n`);
    },
    async sendAccountNotice(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : message affiché ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${message.text}\n`);
    },
    async sendTeamNotice(to, message) {
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : alerte affichée ici pour le développement", { destinataire: maskAddress(to) });
      console.info(`\n  ✉️  ${subjectOf(message.subject)}\n\n${message.text}\n${message.url}\n`);
    },
  };
}

export function getEmailSender(): EmailSender {
  const config = getConfig();
  if (config.email) return brevoSender(config.email.brevoApiKey, config.email.from, config.appUrl);
  if (config.production) throw new Error("BREVO_API_KEY manquante en production.");
  return devConsoleSender();
}
