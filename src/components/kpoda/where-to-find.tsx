"use client";

/**
 * « Vous ne savez pas où trouver votre référence ? » : un lien sous le champ, qui ouvre une fenêtre
 * avec la facture d'exemple, la valeur encadrée en rouge, sans quitter le formulaire.
 * Sans JavaScript (ou avant son chargement), le lien mène à la même aide dans la page Aide.
 */
import { CircleHelp, Expand, TriangleAlert } from "lucide-react";
import Image from "next/image";
import { type MouseEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ProviderFieldHelp } from "@/core/providers/contract";

export type WhereToFindHelp = ProviderFieldHelp & {
  /** Texte du lien : « Vous ne savez pas où trouver votre référence ? Voir sur une facture » */
  readonly trigger: string;
  /** Titre de la fenêtre : « Où trouver votre référence SBEE ? » */
  readonly title: string;
  /** Même aide dans la page Aide, pour le lien sans JavaScript : « /aide#reference-sbee ». */
  readonly fallbackHref: string;
};

/** Image et explications, partagées par la fenêtre et la page Aide. */
/** eager : dans la fenêtre, l'image est visible dès l'ouverture ; dans la page Aide (repliée), elle attend. */
export function HelpImage({ image, eager = false }: { image: NonNullable<ProviderFieldHelp["image"]>; eager?: boolean }) {
  return (
    <figure className="flex flex-col gap-2">
      <Image
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        sizes="(min-width: 640px) 480px, 100vw"
        loading={eager ? "eager" : "lazy"}
        className="h-auto w-full rounded-control bg-white ring-1 ring-border"
      />
      <figcaption className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>En bas : la même zone, en plus grand. Facture d&apos;exemple, données fictives.</span>
        <a
          href={image.src}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Expand aria-hidden className="size-4" />
          Agrandir l&apos;image
        </a>
      </figcaption>
    </figure>
  );
}

export function HelpCaution({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2 rounded-control bg-muted px-3 py-2.5 text-base">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-soon" />
      {children}
    </p>
  );
}

export function WhereToFind({ help }: { help: WhereToFindHelp }) {
  const [open, setOpen] = useState(false);

  function openDialog(event: MouseEvent<HTMLAnchorElement>) {
    // Ctrl/Cmd/Maj + clic : laisser le navigateur ouvrir la page Aide dans un nouvel onglet.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  }

  return (
    <>
      <a
        href={help.fallbackHref}
        onClick={openDialog}
        aria-haspopup="dialog"
        className="flex min-h-11 items-center gap-2 rounded-control bg-muted px-3.5 py-2 text-sm font-semibold text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <CircleHelp aria-hidden className="size-5 shrink-0" />
        {help.trigger}
      </a>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 text-base sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl leading-tight font-bold">{help.title}</DialogTitle>
            <DialogDescription className="text-base text-foreground">{help.text}</DialogDescription>
          </DialogHeader>
          {help.image ? <HelpImage image={help.image} eager /> : null}
          {help.caution ? <HelpCaution>{help.caution}</HelpCaution> : null}
          <DialogFooter className="-mx-5 -mb-5 p-4">
            <DialogClose render={<Button className="w-full sm:w-auto" />}>J&apos;ai compris</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
