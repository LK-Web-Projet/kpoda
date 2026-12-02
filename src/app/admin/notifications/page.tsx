import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Notifications" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Notifications" description="Envois, statuts, modèles Meta, coûts." />;
}
