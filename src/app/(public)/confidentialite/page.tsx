import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function Page() {
  return <PagePlaceholder title="Politique de confidentialité" description="Données collectées, finalités, durées de conservation, droits." />;
}
