/**
 * Désinscription en un clic depuis la messagerie (RFC 8058) : Gmail, Outlook… appellent cette
 * adresse en POST quand le proche clique sur leur bouton « Se désabonner »
 * (en-têtes List-Unsubscribe des emails aux proches, src/channels/email).
 *
 * Seul POST désinscrit : un GET (antivirus qui « visite » les liens) ne change rien.
 * Le jeton est signé (HMAC) : il ne peut désinscrire que l'adresse à laquelle l'email est parti.
 */
import { NotFoundError } from "@/core/errors";
import { unsubscribeContact } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";

export async function POST(_request: Request, { params }: RouteContext<"/api/arret/[token]">) {
  const { token } = await params;
  try {
    await unsubscribeContact(serviceDeps(), { token });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response(null, { status: 404 });
    throw error;
  }
  return new Response(null, { status: 200 });
}
