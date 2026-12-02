import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Fournisseurs" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Fournisseurs" description="Catalogue, santé, disjoncteurs, synchronisations." />;
}
