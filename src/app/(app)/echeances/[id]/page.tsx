import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Échéance" };

export default function Page() {
  return <PagePlaceholder title="Échéance" description="Montant, période, dates, chronologie des événements." />;
}
