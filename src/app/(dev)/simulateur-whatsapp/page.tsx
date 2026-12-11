import { Bot, Send, User } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Wordmark } from "@/components/kpoda/wordmark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { devOutbox } from "@/channels/whatsapp/client";
import { formatTime } from "@/core/format/date";
import { simulateInboundAction } from "@/server/actions/dev-whatsapp";

/**
 * Simulateur WhatsApp — DÉVELOPPEMENT UNIQUEMENT (404 en production).
 * Remplace le téléphone tant que le numéro de test Meta n'est pas branché :
 * on « envoie » un message au bot et on voit ses réponses, boutons compris.
 */
export const metadata: Metadata = { title: "Simulateur WhatsApp", robots: { index: false, follow: false } };

const DEFAULT_PHONE = "+2290197000081";

export default function Page({ searchParams }: PageProps<"/simulateur-whatsapp">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main id="contenu" className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-2">
        <Wordmark />
        <h1 className="font-heading text-2xl font-bold">Simulateur WhatsApp</h1>
        <p className="text-sm text-muted-foreground">
          Développement uniquement. Les messages passent par le même traitement que le webhook ; rien n&apos;est envoyé.
        </p>
      </header>
      <Suspense fallback={null}>
        <Conversation searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Conversation({ searchParams }: Pick<PageProps<"/simulateur-whatsapp">, "searchParams">) {
  await connection();
  const params = await searchParams;
  const phone = typeof params.numero === "string" ? params.numero : DEFAULT_PHONE;
  const text = typeof params.texte === "string" ? params.texte.slice(0, 1000) : "";
  const replies = devOutbox()
    .filter((m) => m.to === phone)
    .slice(-10);

  return (
    <>
      {params.erreur === "numero" ? <p role="alert" className="font-medium text-late">Numéro invalide.</p> : null}

      <form action={simulateInboundAction} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
        <div className="flex flex-col gap-2">
          <Label htmlFor="phone">Votre numéro (expéditeur)</Label>
          <Input id="phone" name="phone" defaultValue={phone} inputMode="tel" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="text">Message</Label>
          <Input id="text" name="text" defaultValue={text} placeholder="Bonjour Kpoda !" />
        </div>
        <Button type="submit">
          <Send aria-hidden />
          Envoyer au bot
        </Button>
      </form>

      <section aria-label="Réponses du bot" className="flex flex-col gap-3">
        {replies.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <User aria-hidden className="size-4" /> Aucune réponse pour ce numéro pour l&apos;instant.
          </p>
        ) : null}
        {replies.map((reply, index) => (
          <article key={`${reply.at.getTime()}-${index}`} className="flex flex-col gap-3 rounded-card bg-muted p-4">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Bot aria-hidden className="size-4" /> Kpoda · {formatTime(reply.at)}
            </p>
            <p className="whitespace-pre-line text-base">{reply.body}</p>
            {reply.buttons.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {reply.buttons.map((button) => (
                  <form key={button.id} action={simulateInboundAction}>
                    <input type="hidden" name="phone" value={phone} />
                    <input type="hidden" name="button" value={button.id} />
                    <Button type="submit" variant="outline" size="sm">
                      {button.title}
                    </Button>
                  </form>
                ))}
              </div>
            ) : null}
            {reply.list ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-muted-foreground">☰ {reply.list.button}</p>
                {reply.list.rows.map((row) => (
                  <form key={row.id} action={simulateInboundAction}>
                    <input type="hidden" name="phone" value={phone} />
                    <input type="hidden" name="button" value={row.id} />
                    <Button type="submit" variant="outline" className="h-auto w-full flex-col items-start gap-0.5 py-2 text-left">
                      <span>{row.title}</span>
                      {row.description ? <span className="text-xs font-normal text-muted-foreground">{row.description}</span> : null}
                    </Button>
                  </form>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </section>
    </>
  );
}
