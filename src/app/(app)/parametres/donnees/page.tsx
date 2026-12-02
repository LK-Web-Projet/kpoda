import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Mes données" };

export default function Page() {
  return <PagePlaceholder title="Mes données" description="Consentements, export, suppression du compte." />;
}
