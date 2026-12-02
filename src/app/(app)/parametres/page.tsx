import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Paramètres" };

export default function Page() {
  return <PagePlaceholder title="Paramètres" description="Jour et heure du rappel, préférences, profil." />;
}
