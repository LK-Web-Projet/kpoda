/**
 * Mise en forme d'un rappel envoyé par email : le MÊME texte que sur WhatsApp
 * (src/core/notifications/compose.ts), traduit en texte simple et en HTML.
 *
 * - `*Maison*` (gras WhatsApp) → « Maison » en texte, <strong> en HTML ;
 * - seuls les liens vers Kpoda (appUrl) deviennent cliquables : un nom de service choisi par
 *   la personne ne peut pas glisser un lien vers un autre site ;
 * - tout le reste est échappé (le nom du service est une saisie libre).
 */

const BOLD = /\*([^*\n]{1,120})\*/g;
// Appliqué au texte déjà échappé : « & » arrête le lien (aucun lien Kpoda n'en contient).
const URL = /https?:\/\/[^\s<>"'&]+/g;

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Texte simple : le gras WhatsApp est retiré. */
export function notificationPlainText(text: string): string {
  return `${text.replace(BOLD, "$1")}\n\n--\nKpoda – développé par lk.corp solution`;
}

/** HTML : paragraphes, gras, liens Kpoda cliquables. */
export function notificationHtml(text: string, appUrl: string): string {
  const base = appUrl.replace(/\/$/, "");
  const paragraphs = text
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      const html = escapeHtml(block)
        .replace(BOLD, "<strong>$1</strong>")
        .replace(URL, (url) =>
          url === base || url.startsWith(`${base}/`)
            ? `<a href="${url}" style="color:#4338CA;font-weight:600;word-break:break-all">${url}</a>`
            : url,
        )
        .replace(/\n/g, "<br>");
      return `<p style="font-size:16px;line-height:1.55;margin:0 0 16px">${html}</p>`;
    })
    .join("\n");
  return `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#FBF8F3;font-family:Arial,Helvetica,sans-serif;color:#1C1917">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;border:1px solid #E7E5E4">
<p style="font-size:22px;font-weight:800;margin:0 0 20px">Kpoda<span style="color:#4338CA">.</span></p>
${paragraphs}
</div>
<p style="text-align:center;font-size:12px;color:#57534E;margin-top:16px">Kpoda – développé par lk.corp solution</p>
</body></html>`;
}
