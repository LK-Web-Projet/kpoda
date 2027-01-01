/**
 * Rubriques du back-office et permission de chacune (documentation/back-office.md, section 3).
 * Module neutre (ni client, ni serveur) : la navigation et la vue d'ensemble le partagent.
 */
import {
  Bell,
  Database,
  Eye,
  Gauge,
  LifeBuoy,
  type LucideIcon,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Timer,
  Users,
} from "lucide-react";
import { can, type Permission, type StaffRole } from "@/core/security/permissions";

export type AdminSection = { href: string; label: string; icon: LucideIcon; permission: Permission; description: string };

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { href: "/admin", label: "Vue d'ensemble", icon: Gauge, permission: "dashboard.view", description: "Les chiffres du jour." },
  { href: "/admin/utilisateurs", label: "Clients", icon: Users, permission: "users.read", description: "Rechercher un client, voir sa fiche." },
  { href: "/admin/support", label: "Support", icon: LifeBuoy, permission: "support.inbox", description: "Demandes d'aide à traiter." },
  { href: "/admin/fournisseurs", label: "Fournisseurs", icon: Plug, permission: "providers.read", description: "SBEE, SONEB, CanalBox : santé et catalogue." },
  { href: "/admin/notifications", label: "Rappels", icon: Bell, permission: "notifications.read", description: "Historique des envois WhatsApp et email." },
  { href: "/admin/taches", label: "Tâches", icon: Timer, permission: "jobs.manage", description: "Files du worker, relances." },
  { href: "/admin/visites", label: "Visites", icon: Eye, permission: "analytics.read", description: "Qui vient sur le site, d'où, et combien s'inscrivent." },
  { href: "/admin/donnees", label: "Données", icon: Database, permission: "analytics.read", description: "Tableaux de bord, consentements, demandes de droits." },
  { href: "/admin/securite", label: "Journal", icon: ScrollText, permission: "audit.read", description: "Journal d'audit : qui a fait quoi, et quand." },
  { href: "/admin/equipe", label: "Équipe", icon: ShieldCheck, permission: "team.manage", description: "Membres, rôles, accès." },
  { href: "/admin/reglages", label: "Réglages", icon: Settings, permission: "settings.manage", description: "Paramètres du système." },
];

export function adminSectionsFor(role: StaffRole): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) => can(role, section.permission));
}
