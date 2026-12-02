import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Paiement" };

export default function Page() {
  return <PagePlaceholder title="Paiement" description="Référence à copier, montant, bouton vers le site officiel du fournisseur." />;
}
