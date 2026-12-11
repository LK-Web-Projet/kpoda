import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Service client" };

export default function Page() {
  return <AdminPlaceholder permission="support.inbox" title="Service client" description="Boîte de réception, tickets, réponses types." />;
}
