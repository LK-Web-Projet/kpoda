import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Tâches" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Tâches" description="Files pg-boss, tâches planifiées." />;
}
