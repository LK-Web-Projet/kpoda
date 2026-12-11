import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Réglages" };

export default function Page() {
  return <AdminPlaceholder permission="settings.manage" title="Réglages" description="Réglages système, fonctions activables." />;
}
