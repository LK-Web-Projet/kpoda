"use client";

/**
 * « Installer Kpoda » :
 * - à la fin de l'inscription, une page entière (<InstallWelcome />) ;
 * - après une invitation lancée depuis le back-office, une fenêtre, une fois par appareil (<InstallAnnouncement />) ;
 * - sur l'accueil, un encart en haut (<InstallInvite />) ; dans Réglages, une rubrique (<InstallSettings />).
 * Android et ordinateur (Chrome, Edge) : le bouton « Installer » ouvre la fenêtre du navigateur.
 * iPhone : les étapes, avec des captures d'un vrai iPhone. Logique et modes : src/lib/install.ts.
 */
import { CircleCheck, Download, EllipsisVertical, Images, Share, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  INSTALL_CHANGE_EVENT,
  INSTALL_LATER_KEY,
  INSTALL_SEEN_KEY,
  IOS_GUIDE,
  type InstallMode,
  installMode,
  isIosSafari,
  isPostponed,
  shouldAnnounce,
} from "@/lib/install";

const STANDALONE = "(display-mode: standalone)";

function subscribe(listener: () => void): () => void {
  const media = window.matchMedia(STANDALONE);
  media.addEventListener("change", listener);
  window.addEventListener(INSTALL_CHANGE_EVENT, listener);
  return () => {
    media.removeEventListener("change", listener);
    window.removeEventListener(INSTALL_CHANGE_EVENT, listener);
  };
}

const noopSubscribe = () => () => {};

const currentMode = (): InstallMode =>
  installMode({
    standalone: window.matchMedia(STANDALONE).matches || (navigator as { standalone?: boolean }).standalone === true,
    justInstalled: window.__kpodaInstalled === true,
    canPrompt: Boolean(window.__kpodaInstall),
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
  });

/** null : rendu du serveur, on ne sait pas encore sur quel appareil on est. */
export const useInstallMode = () => useSyncExternalStore<InstallMode | null>(subscribe, currentMode, () => null);

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : l'invitation pourra revenir à la prochaine visite.
  }
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT));
}

const postponed = () => isPostponed(read(INSTALL_LATER_KEY), Date.now());

/** « Plus tard » : l'encart de l'accueil ne revient pas avant 30 jours. */
const postpone = () => write(INSTALL_LATER_KEY, String(Date.now()));

/** Cet appareil a vu l'invitation : elle ne revient qu'au prochain lancement depuis le back-office. */
const markSeen = () => write(INSTALL_SEEN_KEY, String(Date.now()));

/** Ouvre la fenêtre d'installation du navigateur ; une proposition ne peut servir qu'une fois. */
async function install() {
  const proposal = window.__kpodaInstall;
  if (!proposal) return;
  try {
    await proposal.prompt();
    if ((await proposal.userChoice).outcome === "dismissed") postpone();
  } finally {
    window.__kpodaInstall = null;
    window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT));
  }
}

function InstallButton({ size = "default", onStart }: { size?: "default" | "lg"; /** Avant la fenêtre du navigateur. */ onStart?: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size={size}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        onStart?.();
        install().finally(() => setBusy(false));
      }}
    >
      <Download aria-hidden />
      Installer Kpoda
    </Button>
  );
}

const Word = ({ icon: Icon, children }: { icon: typeof Share; children: ReactNode }) => (
  <strong className="font-semibold whitespace-nowrap">
    <Icon aria-hidden className="mr-1 inline size-5 align-text-bottom" />
    {children}
  </strong>
);

/** En bref, pour l'encart de l'accueil ; les captures sont dans <IosGuide />. */
export function InstallSteps({ mode }: { mode: "ios" | "menu" }) {
  const steps =
    mode === "ios"
      ? [
          <>
            En bas, touchez <strong className="font-semibold">≡</strong> (à gauche de l&apos;adresse), puis <Word icon={Share}>Partager</Word>.
          </>,
          <>
            Touchez <strong className="font-semibold">En voir plus</strong>, puis <strong className="font-semibold">Sur l&apos;écran d&apos;accueil</strong>.
          </>,
          <>
            Touchez <strong className="font-semibold">Ajouter</strong>.
          </>,
        ]
      : [
          <>Ouvrez Kpoda dans Chrome.</>,
          <>
            Touchez <Word icon={EllipsisVertical}>le menu</Word>, en haut à droite.
          </>,
          <>
            Choisissez <strong className="font-semibold">Installer l&apos;application</strong> ou <strong className="font-semibold">Ajouter à l&apos;écran d&apos;accueil</strong>.
          </>,
        ];
  return (
    <ol className="flex list-decimal flex-col gap-1.5 pl-6 text-base">
      {steps.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  );
}

/** iPhone : chaque étape avec la capture d'un vrai iPhone, l'endroit à toucher encadré en rouge. */
export function IosGuide() {
  const safari = useSyncExternalStore(noopSubscribe, () => isIosSafari(navigator.userAgent), () => true);
  return (
    <div className="flex flex-col gap-4">
      {safari ? null : (
        <p className="flex items-start gap-2 rounded-control bg-soon-bg px-3 py-2.5 text-base text-soon">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          Ces étapes se font dans Safari. Copiez l&apos;adresse de cette page, collez-la dans Safari, puis suivez-les.
        </p>
      )}
      <ol className="flex flex-col gap-5">
        {IOS_GUIDE.map((step, index) => (
          <li key={index} className="flex flex-col gap-2">
            <p className="flex items-start gap-3 text-base">
              <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                {index + 1}
              </span>
              <span className="pt-0.5">
                <span className="sr-only">Étape {index + 1} : </span>
                {step.text}
                {step.strong ? (
                  <>
                    {" "}
                    <strong className="font-semibold">{step.strong}</strong>
                  </>
                ) : null}
                {step.after ?? ""}
              </span>
            </p>
            {index === 0 ? (
              <p className="pl-10 text-sm text-muted-foreground">
                iPhone plus ancien : le bouton <Word icon={Share}>Partager</Word> est directement en bas de l&apos;écran. Touchez-le, puis choisissez « Sur l&apos;écran d&apos;accueil ».
              </p>
            ) : null}
            {step.image ? (
              <Image
                src={step.image.src}
                alt={step.image.alt}
                width={step.image.width}
                height={step.image.height}
                sizes="(min-width: 640px) 420px, 90vw"
                className="ml-10 h-auto w-[calc(100%-2.5rem)] max-w-sm rounded-control ring-1 ring-border"
              />
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

const Done = () => (
  <p role="status" className="flex items-start gap-2 text-base font-medium text-ok">
    <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
    C&apos;est installé ! Ouvrez Kpoda depuis son icône, sur votre écran d&apos;accueil.
  </p>
);

const Benefit = () => (
  <>
    Kpoda s&apos;ouvre d&apos;un seul geste depuis l&apos;écran d&apos;accueil, comme une application. Rien à télécharger dans un magasin
    d&apos;applications.
  </>
);

/** iPhone, encart de l'accueil : « Voir en images » ouvre le guide complet dans une fenêtre. */
function IosGuideButton() {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Images aria-hidden />
        Voir en images
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent initialFocus={title} showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 text-base sm:max-w-lg">
          <DialogHeader>
            <DialogTitle ref={title} tabIndex={-1} className="font-heading text-xl leading-tight font-bold outline-none">
              Installer Kpoda sur votre iPhone
            </DialogTitle>
            <DialogDescription className="text-base text-muted-foreground">Six gestes, une seule fois.</DialogDescription>
          </DialogHeader>
          <IosGuide />
          <DialogFooter className="-mx-5 -mb-5 p-4">
            <DialogClose render={<Button className="w-full sm:w-auto" />}>J&apos;ai compris</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Accueil, en haut : seulement si l'installation est possible tout de suite, et pas repoussée depuis moins de 30 jours. */
export function InstallInvite() {
  const mode = useInstallMode();
  const later = useSyncExternalStore(subscribe, postponed, () => true);
  if (mode === "done") {
    return (
      <div className="rounded-card bg-card p-4 ring-1 ring-border">
        <Done />
      </div>
    );
  }
  if (later || (mode !== "prompt" && mode !== "ios")) return null;
  return (
    <section aria-labelledby="installer-kpoda" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-2 ring-primary/40">
      <div className="flex items-start gap-3">
        <Image src="/icones/icone-192.png" alt="" width={48} height={48} className="shrink-0" />
        <div className="flex flex-col gap-0.5">
          <h2 id="installer-kpoda" className="font-heading text-lg font-bold">
            Installez Kpoda sur votre téléphone
          </h2>
          <p className="text-base text-muted-foreground">Ouvrez vos factures d&apos;un seul geste, comme une application.</p>
        </div>
      </div>
      {mode === "ios" ? <InstallSteps mode="ios" /> : null}
      <div className="flex flex-wrap gap-2">
        {mode === "prompt" ? <InstallButton /> : <IosGuideButton />}
        <Button variant="outline" onClick={postpone}>
          Plus tard
        </Button>
      </div>
    </section>
  );
}

const NEVER_SHOWN = String(Number.MAX_SAFE_INTEGER);

/**
 * Invitation lancée depuis le back-office : une fenêtre, à la première ouverture qui suit le lancement,
 * sur chaque appareil où Kpoda n'est pas installée. « Plus tard » la ferme pour de bon (jusqu'au prochain lancement).
 */
export function InstallAnnouncement({ launchedAt }: { launchedAt: number }) {
  const mode = useInstallMode();
  const seen = useSyncExternalStore(subscribe, () => read(INSTALL_SEEN_KEY), () => NEVER_SHOWN);
  // À l'ouverture, la fenêtre commence en haut (le titre), pas sur le bouton du bas.
  const title = useRef<HTMLHeadingElement>(null);

  // Installée (par le bouton, ou ouverte depuis son icône) : plus besoin de l'inviter sur cet appareil.
  useEffect(() => {
    if ((mode === "done" || mode === "installed") && shouldAnnounce(launchedAt, seen)) markSeen();
  }, [mode, launchedAt, seen]);

  const open = (mode === "prompt" || mode === "ios") && shouldAnnounce(launchedAt, seen);
  const close = () => {
    markSeen();
    postpone();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent initialFocus={title} showCloseButton={false} className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 text-base sm:max-w-lg">
        <DialogHeader className="items-start">
          <Image src="/icones/icone-192.png" alt="" width={56} height={56} />
          <DialogTitle ref={title} tabIndex={-1} className="font-heading text-xl leading-tight font-bold outline-none">
            Installez Kpoda sur votre téléphone
          </DialogTitle>
          <DialogDescription className="text-base text-muted-foreground">
            <Benefit />
          </DialogDescription>
        </DialogHeader>
        {mode === "ios" ? <IosGuide /> : null}
        <DialogFooter className="-mx-5 -mb-5 flex-col-reverse gap-2 p-4 sm:flex-row">
          <Button variant="outline" onClick={close} className="w-full sm:w-auto">
            {mode === "ios" ? "Plus tard" : "Non merci, continuer"}
          </Button>
          {mode === "prompt" ? <InstallButton onStart={markSeen} /> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Fin de l'inscription : l'installation selon l'appareil, puis l'accueil. */
export function InstallWelcome({ next }: { next: string }) {
  const mode = useInstallMode();

  // Vue ici : la fenêtre d'une invitation déjà lancée ne la reproposera pas à la première ouverture.
  useEffect(() => markSeen(), []);

  const finished = mode === "installed" || mode === "done";
  return (
    <div className="flex flex-col gap-5">
      {mode === null ? null : finished ? (
        <div className="rounded-card bg-card p-4 ring-1 ring-border">
          {mode === "installed" ? (
            <p className="flex items-center gap-2 text-base font-medium text-ok">
              <CircleCheck aria-hidden className="size-5" />
              Kpoda est déjà installée sur cet appareil.
            </p>
          ) : (
            <Done />
          )}
        </div>
      ) : mode === "prompt" ? (
        <div className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
          <p className="text-base">Un seul bouton : votre téléphone ou votre ordinateur s&apos;occupe du reste.</p>
          <InstallButton size="lg" />
        </div>
      ) : mode === "ios" ? (
        <div className="rounded-card bg-card p-4 ring-1 ring-border">
          <IosGuide />
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
          <InstallSteps mode="menu" />
        </div>
      )}
      <Link href={next} className={buttonVariants({ size: "lg", variant: finished ? "default" : "outline" })}>
        {finished ? "Continuer" : "Plus tard, aller à l'accueil"}
      </Link>
    </div>
  );
}

/** Réglages : toujours présent, avec le bouton ou la marche à suivre selon l'appareil. */
export function InstallSettings() {
  const mode = useInstallMode();
  return (
    <section aria-labelledby="application" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <h2 id="application" className="font-heading text-lg font-bold">
        Sur cet appareil
      </h2>
      {mode === "installed" ? (
        <p className="flex items-center gap-2 text-base">
          <CircleCheck aria-hidden className="size-5 text-ok" />
          Installée sur cet appareil.
        </p>
      ) : mode === "done" ? (
        <Done />
      ) : (
        <>
          <p className="text-base text-muted-foreground">
            <Benefit />
          </p>
          {mode === "prompt" ? (
            <div>
              <InstallButton />
            </div>
          ) : mode === "ios" ? (
            <IosGuide />
          ) : mode !== null ? (
            <InstallSteps mode={mode} />
          ) : null}
        </>
      )}
    </section>
  );
}
