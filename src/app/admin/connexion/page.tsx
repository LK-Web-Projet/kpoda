import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StaffEmailForm } from "@/components/kpoda/admin/staff-login-forms";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Administration · Connexion", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Espace de l&apos;équipe</h1>
        <p className="text-lg text-muted-foreground">
          Entrez votre adresse professionnelle : vous recevrez un code, puis votre application de double authentification
          vous sera demandée.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <AlreadyConnected />
        <StaffEmailForm />
      </Suspense>
    </div>
  );
}

async function AlreadyConnected() {
  if (await getCurrentStaff()) redirect("/admin");
  return null;
}
