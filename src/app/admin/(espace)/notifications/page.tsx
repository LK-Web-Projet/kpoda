import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Rappels envoyés" };

export default function Page() {
  return <AdminPlaceholder permission="notifications.read" title="Rappels envoyés" description="Envois, statuts, modèles Meta, coûts." />;
}
