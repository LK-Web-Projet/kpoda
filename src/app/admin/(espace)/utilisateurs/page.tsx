import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Clients" };

export default function Page() {
  return <AdminPlaceholder permission="users.read" title="Clients" description="Recherche, fiche client." />;
}
