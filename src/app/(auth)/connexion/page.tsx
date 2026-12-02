import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Connexion" };

export default function Page() {
  return <PagePlaceholder title="Connexion" description="Numéro WhatsApp, vérification par message au bot (repli : code)." />;
}
