import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Mes appareils" };

export default function Page() {
  return <PagePlaceholder title="Mes appareils" description="Sessions actives, déconnexion à distance." />;
}
