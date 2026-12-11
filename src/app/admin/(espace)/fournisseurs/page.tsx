import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Fournisseurs" };

export default function Page() {
  return <AdminPlaceholder permission="providers.read" title="Fournisseurs" description="Catalogue, santé, disjoncteurs, synchronisations." />;
}
