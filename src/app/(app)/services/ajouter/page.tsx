import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Ajouter un service" };

export default function Page() {
  return <PagePlaceholder title="Ajouter un service" description="Choix du fournisseur, champs générés par le fournisseur, vérification." />;
}
