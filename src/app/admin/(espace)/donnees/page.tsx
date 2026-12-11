import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Données" };

export default function Page() {
  return <AdminPlaceholder permission="analytics.read" title="Données" description="Tableaux de bord pseudonymisés, consentements, demandes de droits, jeux de données." />;
}
