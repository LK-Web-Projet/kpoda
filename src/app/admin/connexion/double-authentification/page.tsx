import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { QrCode } from "@/components/kpoda/admin/qr-code";
import { StaffMfaForm } from "@/components/kpoda/admin/staff-login-forms";
import { TotpEnrollment } from "@/components/kpoda/admin/totp-enrollment";
import { Skeleton } from "@/components/ui/skeleton";
import { getStaffMfaChallenge } from "@/core/staff";
import { COOKIES } from "@/server/auth/cookies";
import { staffDeps } from "@/server/staff/deps";

export const metadata: Metadata = { title: "Administration · Double authentification", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <MfaStep />
      </Suspense>
    </div>
  );
}

async function MfaStep() {
  const pending = (await cookies()).get(COOKIES.staffMfa)?.value;
  await io(); // l'expiration se compare à l'heure actuelle : jamais pendant un pré-rendu
  const challenge = await getStaffMfaChallenge(staffDeps(), pending);
  if (!challenge) redirect("/admin/connexion");

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">
          {challenge.enrollment ? "Dernière étape" : "Double authentification"}
        </h1>
        <p className="text-lg text-muted-foreground">
          {challenge.enrollment
            ? `Bienvenue ${challenge.name}. Pour protéger le back-office, votre application d'authentification est obligatoire.`
            : `Bonjour ${challenge.name}. Entrez le code à 6 chiffres affiché dans votre application d'authentification.`}
        </p>
      </header>
      {challenge.enrollment ? (
        <TotpEnrollment
          secret={challenge.enrollment.secret}
          uri={challenge.enrollment.uri}
          qr={<QrCode value={challenge.enrollment.uri} label="QR code à scanner avec votre application d'authentification" />}
        />
      ) : null}
      <StaffMfaForm enrolling={challenge.enrollment !== null} />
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
