import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Service client" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Service client" description="Boîte de réception, tickets, réponses types." />;
}
