import type { Metadata } from "next";
import { PagePlaceholder } from "@/components/kpoda/page-placeholder";

export const metadata: Metadata = { title: "Back-office · Vue d'ensemble" };

export default function Page() {
  return <PagePlaceholder title="Back-office · Vue d'ensemble" description="Utilisateurs, rappels, coûts WhatsApp, santé." />;
}
