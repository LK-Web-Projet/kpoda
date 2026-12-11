import type { Metadata } from "next";
import { AdminPlaceholder } from "@/components/kpoda/admin/admin-placeholder";

export const metadata: Metadata = { title: "Back-office · Tâches" };

export default function Page() {
  return <AdminPlaceholder permission="jobs.manage" title="Tâches" description="Files pg-boss, tâches planifiées." />;
}
