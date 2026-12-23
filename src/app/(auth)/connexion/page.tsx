import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CodeRequestForm } from "@/components/kpoda/auth/code-request-form";
import { FormError } from "@/components/kpoda/auth/form-error";
import { GoogleLogo } from "@/components/kpoda/auth/google-logo";
import { Troupe } from "@/components/kpoda/troupe";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getConfig } from "@/lib/config";
import { loginErrorMessage } from "@/lib/login-errors";
import { safeNextPath } from "@/lib/safe-path";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { startWhatsAppAction } from "@/server/actions/auth";
import { getCurrentSession } from "@/server/auth/session";
import { turnstileSiteKey } from "@/server/auth/turnstile";

export const metadata: Metadata = { title: "Connexion" };

/**
 * Écran unique pour s'inscrire et se reconnecter (documentation/idéé.md, section 12.1) :
 * Google, WhatsApp, ou un code reçu par email. Aucun mot de passe.
 */
export default function Page({ searchParams }: PageProps<"/connexion">) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 text-center">
        <Troupe className="mb-2" />
        <h1 className="font-heading text-3xl font-extrabold">Bienvenue</h1>
        <p className="text-lg text-muted-foreground">Suivez toutes vos factures au même endroit.</p>
      </header>

      <Suspense fallback={<LoginSkeleton />}>
        <LoginOptions searchParams={searchParams} />
      </Suspense>

      <p className="text-center text-sm text-muted-foreground">
        En continuant, vous acceptez les{" "}
        <Link href="/conditions" className="font-medium text-foreground underline underline-offset-4">
          conditions d&apos;utilisation
        </Link>{" "}
        et la{" "}
        <Link href="/confidentialite" className="font-medium text-foreground underline underline-offset-4">
          politique de confidentialité
        </Link>
        .
      </p>
    </div>
  );
}

async function LoginOptions({ searchParams }: Pick<PageProps<"/connexion">, "searchParams">) {
  // Déjà connecté : directement à l'accueil.
  if (await getCurrentSession()) redirect("/accueil");

  const params = await searchParams;
  const next = safeNextPath(params.suivant);
  const error = loginErrorMessage(params.erreur);
  const googleEnabled = getConfig().google !== null;

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />

      {googleEnabled ? (
        <a
          href={`/connexion/google?suivant=${encodeURIComponent(next)}`}
          className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}
        >
          <GoogleLogo className="size-5" />
          Continuer avec Google
        </a>
      ) : null}

      {isWhatsAppEnabled() ? (
        <form action={startWhatsAppAction}>
          <input type="hidden" name="suivant" value={next} />
          <Button type="submit" size="lg" className="w-full bg-[#157A3F] text-white hover:bg-[#157A3F]/90">
            <MessageCircle aria-hidden />
            Continuer avec WhatsApp
          </Button>
        </form>
      ) : (
        <p className="flex items-start gap-2 rounded-card bg-muted px-4 py-3 text-base text-muted-foreground">
          <MessageCircle aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            <strong className="font-semibold text-foreground">WhatsApp : bientôt disponible.</strong> En attendant, connectez-vous avec
            votre email : vos rappels arriveront par email.
          </span>
        </p>
      )}

      <div className="flex items-center gap-3 py-1 text-sm text-muted-foreground" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>

      <CodeRequestForm channel="email" next={next} turnstileSiteKey={turnstileSiteKey()} />
    </div>
  );
}

function LoginSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-13 w-full" />
      <Skeleton className="h-13 w-full" />
      <Skeleton className="mt-6 h-12 w-full" />
      <Skeleton className="h-13 w-full" />
    </div>
  );
}
