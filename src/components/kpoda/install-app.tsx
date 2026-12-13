"use client";

/**
 * « Installer Kpoda » : une invitation discrète sur l'accueil, et une rubrique dans Réglages.
 * Logique et modes : src/lib/install.ts.
 */
import { CircleCheck, Download, EllipsisVertical, Share, SquarePlus } from "lucide-react";
import Image from "next/image";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { INSTALL_CHANGE_EVENT, INSTALL_LATER_KEY, type InstallMode, installMode, isPostponed } from "@/lib/install";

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

function postponed(): boolean {
  try {
    return isPostponed(window.localStorage.getItem(INSTALL_LATER_KEY), Date.now());
  } catch {
    return false;
  }
}

function postpone() {
  try {
    window.localStorage.setItem(INSTALL_LATER_KEY, String(Date.now()));
  } catch {
    // Stockage indisponible : l'invitation reviendra à la prochaine visite.
  }
  window.dispatchEvent(new Event(INSTALL_CHANGE_EVENT));
}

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

function InstallButton() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      disabled={busy}
      onClick={() => {
        setBusy(true);
        install().finally(() => setBusy(false));
      }}
    >
      <Download aria-hidden />
      Installer
    </Button>
  );
}

const Word = ({ icon: Icon, children }: { icon: typeof Share; children: ReactNode }) => (
  <strong className="font-semibold whitespace-nowrap">
    <Icon aria-hidden className="mr-1 inline size-5 align-text-bottom" />
    {children}
  </strong>
);

export function InstallSteps({ mode }: { mode: "ios" | "menu" }) {
  const steps =
    mode === "ios"
      ? [
          <>
            Touchez <Word icon={Share}>Partager</Word>, dans la barre du navigateur.
          </>,
          <>
            Choisissez <Word icon={SquarePlus}>Sur l&apos;écran d&apos;accueil</Word>.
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

const Done = () => (
  <p role="status" className="flex items-start gap-2 text-base font-medium text-ok">
    <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
    C&apos;est installé ! Ouvrez Kpoda depuis son icône, sur votre écran d&apos;accueil.
  </p>
);

/** Accueil : seulement si l'installation est possible tout de suite, et pas repoussée depuis moins de 30 jours. */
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
    <section aria-labelledby="installer-kpoda" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <div className="flex items-start gap-3">
        <Image src="/icones/icone-192.png" alt="" width={48} height={48} className="shrink-0" />
        <div className="flex flex-col gap-0.5">
          <h2 id="installer-kpoda" className="font-heading text-lg font-bold">
            Installer Kpoda
          </h2>
          <p className="text-base text-muted-foreground">Ouvrez vos factures d&apos;un seul geste, comme une application.</p>
        </div>
      </div>
      {mode === "ios" ? <InstallSteps mode="ios" /> : null}
      <div className="flex flex-wrap gap-2">
        {mode === "prompt" ? <InstallButton /> : null}
        <Button variant="outline" onClick={postpone}>
          {mode === "prompt" ? "Plus tard" : "J'ai compris"}
        </Button>
      </div>
    </section>
  );
}

/** Réglages : toujours présent, avec le bouton ou la marche à suivre selon l'appareil. */
export function InstallSettings() {
  const mode = useInstallMode();
  return (
    <section aria-labelledby="application" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <h2 id="application" className="font-heading text-lg font-bold">
        Application Kpoda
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
          <p className="text-base text-muted-foreground">Installez Kpoda sur votre téléphone ou votre ordinateur : rien à télécharger dans un magasin d&apos;applications.</p>
          {mode === "prompt" ? (
            <div>
              <InstallButton />
            </div>
          ) : mode !== null ? (
            <InstallSteps mode={mode} />
          ) : null}
        </>
      )}
    </section>
  );
}
