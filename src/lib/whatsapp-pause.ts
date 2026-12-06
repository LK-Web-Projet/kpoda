/**
 * WhatsApp « en pause » (WHATSAPP_ENABLED=false) : en attendant le branchement complet sur
 * l'API de Meta, tout ce qui passe par WhatsApp est fermé proprement et les rappels partent
 * par email. Un seul endroit pour l'état et pour les textes affichés.
 *
 * Remettre WHATSAPP_ENABLED=true (ou retirer la ligne) puis relancer le site et le worker
 * suffit à tout rouvrir.
 */
import "server-only";
import { getConfig } from "@/lib/config";

export const isWhatsAppEnabled = (): boolean => getConfig().whatsapp.enabled;

export const WHATSAPP_PAUSED = {
  login: "La connexion avec WhatsApp est temporairement indisponible. Utilisez votre email ou Google.",
  phone: "Relier un numéro WhatsApp est temporairement indisponible. En attendant, vos rappels arrivent par email.",
  contacts: "Les destinataires sur WhatsApp sont temporairement indisponibles. Vous pourrez en ajouter bientôt.",
} as const;
