/**
 * Webhook WhatsApp Cloud API (documentation/idéé.md, section 11.4).
 * À implémenter :
 *  - GET  : vérification de l'abonnement (hub.verify_token)
 *  - POST : vérification de la signature X-Hub-Signature-256, enregistrement
 *           idempotent du message, mise en file "handle-inbound", réponse 200 immédiate.
 */
export function GET() {
  return new Response("Non implémenté", { status: 501 });
}

export function POST() {
  return new Response("Non implémenté", { status: 501 });
}
