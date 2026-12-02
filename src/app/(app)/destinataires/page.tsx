import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Destinataires" };

export default function Page() {
  return <PagePlaceholder title="Destinataires" description="Inviter, suivre le statut, retirer." />;
}
