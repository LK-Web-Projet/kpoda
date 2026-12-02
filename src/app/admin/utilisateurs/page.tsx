import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Utilisateurs" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Utilisateurs" description="Recherche, fiche client." />;
}
