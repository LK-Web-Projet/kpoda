import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Détail du service" };

export default function Page() {
  return <PagePlaceholder title="Détail du service" description="État, échéances en cours, historique, statistiques." />;
}
