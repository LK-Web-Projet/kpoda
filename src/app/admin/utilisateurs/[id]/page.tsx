import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Fiche client" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Fiche client" description="Profil, services, conversation, tickets, audit." />;
}
