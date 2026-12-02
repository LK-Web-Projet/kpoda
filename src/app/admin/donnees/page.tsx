import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Données" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Données" description="Tableaux de bord, consentements, jeux de données." />;
}
