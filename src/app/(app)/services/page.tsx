import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Mes services" };

export default function Page() {
  return <PagePlaceholder title="Mes services" description="Liste des services suivis." />;
}
