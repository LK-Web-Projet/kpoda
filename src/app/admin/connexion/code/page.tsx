import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StaffCodeForm } from "@/components/kpoda/admin/staff-login-forms";
import { Skeleton } from "@/components/ui/skeleton";
import { readStaffCodeCookie } from "@/server/staff/pending";

export const metadata: Metadata = { title: "Administration · Code", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <CodeStep />
      </Suspense>
    </div>
  );
}

async function CodeStep() {
  const pending = await readStaffCodeCookie();
  if (!pending) redirect("/admin/connexion");
  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Entrez le code reçu</h1>
        <p className="text-lg text-muted-foreground">
          Si cette adresse appartient à l&apos;équipe, un code vient d&apos;être envoyé à{" "}
          <strong className="text-foreground">{pending.maskedTarget}</strong>. Il est valable 10 minutes.
        </p>
      </header>
      <StaffCodeForm />
      <Link
        href="/admin/connexion"
        className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-5" />
        Recommencer
      </Link>
    </>
  );
}
