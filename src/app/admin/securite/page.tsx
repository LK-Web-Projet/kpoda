import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Sécurité" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Sécurité" description="Journal d'audit, équipe, alertes, blocages." />;
}
