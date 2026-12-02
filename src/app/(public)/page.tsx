import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: { absolute: "Kpoda" } };

export default function Page() {
  return <PagePlaceholder title="Kpoda" description="Page d'accueil publique : présentation et inscription." />;
}
