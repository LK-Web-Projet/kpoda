/**
 * Lien qui ouvre WhatsApp avec un message prérempli vers le numéro de Kpoda.
 * En développement (pas de numéro configuré), le simulateur /simulateur-whatsapp le remplace.
 */
import "server-only";
import { getConfig } from "@/lib/config";

export function whatsAppLink(message: string): { href: string; simulated: boolean } {
  const config = getConfig();
  const number = config.whatsapp.businessNumber;
  const simulated = !config.whatsapp.cloudApi || !number;
  const text = encodeURIComponent(message);
  return { href: simulated ? `/simulateur-whatsapp?texte=${text}` : `https://wa.me/${number}?text=${text}`, simulated };
}
