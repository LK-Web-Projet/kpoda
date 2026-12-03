/**
 * Envoi des emails (documentation/idéé.md, section 5 : Brevo, derrière une interface).
 * Seul usage pour l'instant : le code de connexion.
 *
 * - Brevo (API transactionnelle) dès que BREVO_API_KEY est renseignée ;
 * - sinon, en développement seulement : le code est affiché dans le terminal.
 */
import "server-only";
import { getConfig } from "@/lib/config";
import { logger } from "@/lib/logger";

export interface EmailSender {
  sendLoginCode(to: string, code: string): Promise<void>;
}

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

function brevoSender(apiKey: string, from: { name: string; email: string }): EmailSender {
  return {
    async sendLoginCode(to, code) {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: from,
          to: [{ email: to }],
          subject: SUBJECT,
          textContent: loginCodeText(code),
          htmlContent: loginCodeHtml(code),
          tags: ["connexion"],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        // Le corps de la réponse peut citer l'adresse : on n'en garde que le statut.
        throw new Error(`Brevo : envoi refusé (HTTP ${response.status}).`);
      }
    },
  };
}

function devConsoleSender(): EmailSender {
  return {
    async sendLoginCode(to, code) {
      // Développement uniquement (getEmailSender refuse ce mode en production).
      logger.warn("Email non envoyé (BREVO_API_KEY absente) : code affiché ici pour le développement", {
        destinataire: to.replace(/^(.).*@/, "$1•••@"),
      });
      console.info(`\n  ✉️  Code de connexion Kpoda : ${code}\n`);
    },
  };
}

export function getEmailSender(): EmailSender {
  const config = getConfig();
  if (config.email) return brevoSender(config.email.brevoApiKey, config.email.from);
  if (config.production) throw new Error("BREVO_API_KEY manquante en production.");
  return devConsoleSender();
}
