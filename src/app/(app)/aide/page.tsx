import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Aide" };

export default function Page() {
  return <PagePlaceholder title="Aide" description="FAQ illustrée, statut des fournisseurs, nous contacter." />;
}
