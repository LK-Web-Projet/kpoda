import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Fiche client" };

export default function Page() {
  return <AdminPlaceholder permission="users.read" title="Fiche client" description="Profil, services, conversation, tickets, audit." />;
}
