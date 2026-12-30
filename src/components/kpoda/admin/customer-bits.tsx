/**
 * Petits éléments de la fiche client du back-office : pastilles, libellés lisibles.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-muted text-foreground",
  ok: "bg-ok-bg text-ok",
  soon: "bg-soon-bg text-soon",
  late: "bg-late-bg text-late",
  brand: "bg-primary/10 text-primary",
} as const;

export type ChipTone = keyof typeof TONES;

export function Chip({ tone = "neutral", children }: { tone?: ChipTone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap", TONES[tone])}>{children}</span>;
}

export function CustomerStatusChip({ status }: { status: "active" | "suspended" | "deleted" }) {
  if (status === "suspended") return <Chip tone="late">Suspendu</Chip>;
  if (status === "deleted") return <Chip tone="neutral">Supprimé</Chip>;
  return <Chip tone="ok">Actif</Chip>;
}

/** Membre testeur aujourd'hui, ou ancien membre testeur redevenu client ; rien sinon. */
export function TesterChip({ tester }: { tester: "current" | "former" | null }) {
  if (tester === "current") return <Chip tone="brand">Membre testeur</Chip>;
  if (tester === "former") return <Chip>Ancien membre testeur</Chip>;
  return null;
}

/** Résultat d'une vérification chez le fournisseur. */
export const SYNC_STATUS: Record<string, { label: string; tone: ChipTone }> = {
  ok: { label: "OK", tone: "ok" },
  unavailable: { label: "Fournisseur indisponible", tone: "soon" },
  format_error: { label: "Réponse inattendue", tone: "late" },
  invalid: { label: "Référence refusée", tone: "late" },
};

export const SYNC_TRIGGERS: Record<string, string> = {
  schedule: "planifiée",
  user_web: "bouton (site)",
  user_whatsapp: "bouton (WhatsApp)",
  open_web: "ouverture (site)",
  open_whatsapp: "ouverture (WhatsApp)",
  admin: "équipe",
  add: "ajout",
};

export const NOTIFICATION_STATUS: Record<string, { label: string; tone: ChipTone }> = {
  queued: { label: "En attente", tone: "neutral" },
  sent: { label: "Envoyé", tone: "neutral" },
  delivered: { label: "Délivré", tone: "ok" },
  read: { label: "Lu", tone: "ok" },
  failed: { label: "Échec", tone: "late" },
};

/** Réponse d'un proche au partage de services dans son compte. */
export const SHARE_STATUS: Readonly<Partial<Record<string, string>>> = { accepted: "accepté", declined: "refusé", left: "quitté" };

export const CONTACT_STATUS: Record<string, { label: string; tone: ChipTone }> = {
  PENDING: { label: "Invitation en attente", tone: "soon" },
  ACTIVE: { label: "Actif", tone: "ok" },
  DECLINED: { label: "A refusé", tone: "neutral" },
  STOPPED: { label: "STOP", tone: "late" },
};

export const TICKET_STATUS: Record<string, { label: string; tone: ChipTone }> = {
  open: { label: "À traiter", tone: "soon" },
  pending_user: { label: "En attente du client", tone: "neutral" },
  resolved: { label: "Terminée", tone: "ok" },
};

export const TICKET_PRIORITY: Record<"high" | "normal" | "low", { label: string; tone: ChipTone }> = {
  high: { label: "Urgente", tone: "late" },
  normal: { label: "Normale", tone: "neutral" },
  low: { label: "Peu urgente", tone: "neutral" },
};

/** Par où une demande d'aide est arrivée. */
/** Moyens d'envoi d'un rappel. */
export const SEND_CHANNELS = { email: "Email", whatsapp: "WhatsApp", push: "Téléphone" } as const;

export const TICKET_CHANNELS: Record<string, string> = { web: "site", whatsapp: "WhatsApp", email: "email" };

export const EVENT_TYPES: Record<string, string> = {
  monthly_summary: "Résumé du mois",
  new_due: "Nouvelle facture",
  settled: "Facture réglée",
  due_soon: "Rappel avant la date",
  overdue: "En retard",
  expiring: "Fin d'abonnement",
  on_demand_summary: "Résumé à la demande",
  contact_invite: "Invitation d'un proche",
};

export const CONSENT_PURPOSES: Record<string, string> = {
  terms: "Conditions d'utilisation",
  privacy: "Confidentialité",
  analytics: "Mesure d'usage",
  model_training: "Entraînement de l'IA",
  marketing: "Nouveautés et offres",
};

export const AUTH_METHODS: Record<string, string> = { google: "Google", email: "Code par email", whatsapp: "WhatsApp" };

/** Libellé d'un statut à pastille, ou la valeur brute si inconnue. */
export function statusLabel(map: Record<string, { label: string }>, key: string): string {
  return map[key]?.label ?? key;
}

export function labelOf(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return "—";
  return map[key] ?? key;
}
