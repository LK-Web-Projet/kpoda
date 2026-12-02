import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Réglages" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Réglages" description="Réglages système, fonctions activables." />;
}
