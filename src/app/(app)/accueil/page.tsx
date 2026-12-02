import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Accueil" };

export default function Page() {
  return <PagePlaceholder title="Accueil" description="Total à payer, alertes de retard, une carte par service." />;
}
