import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CodeVerifyForm } from "@/components/kpoda/auth/code-verify-form";
import { Skeleton } from "@/components/ui/skeleton";
import { readPendingCode } from "@/server/auth/pending";

export const metadata: Metadata = { title: "Votre code" };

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
  const pending = await readPendingCode();
  if (!pending) redirect("/connexion");
  const byEmail = pending.maskedTarget.includes("@");

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Entrez votre code</h1>
        <p className="text-lg text-muted-foreground">
          {byEmail ? "Nous venons d'envoyer un code à" : "Nous venons d'envoyer un code sur WhatsApp au"}{" "}
          <strong className="text-foreground">{pending.maskedTarget}</strong>. Il est valable 10 minutes.
        </p>
        {byEmail ? (
          <p className="text-sm text-muted-foreground">Rien reçu ? Regardez dans les courriers indésirables (spam).</p>
        ) : null}
      </header>
      <CodeVerifyForm />
      <Link
        href="/connexion"
        className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-5" />
        Recevoir un nouveau code
      </Link>
    </>
  );
}
