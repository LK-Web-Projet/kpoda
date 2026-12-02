import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Bienvenue" };

export default function Page() {
  return <PagePlaceholder title="Bienvenue" description="Parcours d'inscription en 3 étapes." />;
}
