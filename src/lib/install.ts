/**
 * Installation de Kpoda comme une application (PWA) : logique sans React.
 *
 * - Chrome et Edge (Android, ordinateur) annoncent « installable » par l'événement
 *   `beforeinstallprompt` ; on le garde pour l'ouvrir quand la personne touche « Installer ».
 * - iPhone et iPad n'ont pas cet événement : on explique le geste (Partager → Sur l'écran d'accueil).
 * - Ailleurs : on explique le menu du navigateur.
 */

/** Fond de l'icône et de l'écran d'ouverture (indigo nuit, design/icone/icone-app.svg). */
export const APP_ICON_COLOR = "#312E81";

export type InstallMode =
  /** Ouverte depuis son icône : rien à proposer. */
  | "installed"
  /** Vient d'être installée depuis cette page. */
  | "done"
  /** Le navigateur peut ouvrir sa fenêtre d'installation. */
  | "prompt"
  | "ios"
  /** À faire à la main, dans le menu du navigateur. */
  | "menu";

export function installMode(input: { standalone: boolean; justInstalled: boolean; canPrompt: boolean; userAgent: string; touchPoints: number }): InstallMode {
  if (input.standalone) return "installed";
  if (input.justInstalled) return "done";
  if (input.canPrompt) return "prompt";
  // Un iPad récent se présente comme un Mac, mais avec un écran tactile.
  const apple = /iPhone|iPad|iPod/.test(input.userAgent) || (/Macintosh/.test(input.userAgent) && input.touchPoints > 1);
  return apple ? "ios" : "menu";
}

export const INSTALL_LATER_KEY = "kpoda-installer-plus-tard";
const LATER_MS = 30 * 24 * 60 * 60 * 1000;

/** « Plus tard » : l'invitation de l'accueil ne revient pas avant 30 jours. */
export function isPostponed(stored: string | null, now: number): boolean {
  const at = Number(stored);
  return stored !== null && Number.isFinite(at) && now >= at && now - at < LATER_MS;
}

// ─── Invitation à installer (lancée depuis le back-office, et à la fin de l'inscription) ───

/** Dernière fois que cet appareil a vu l'invitation (millisecondes). */
export const INSTALL_SEEN_KEY = "kpoda-installer-vu";

/** Une invitation lancée après le dernier passage de cet appareil : on la montre, une fois. */
export function shouldAnnounce(launchedAt: number, seen: string | null): boolean {
  if (!Number.isFinite(launchedAt) || launchedAt <= 0) return false;
  const at = Number(seen);
  return seen === null || !Number.isFinite(at) || at < launchedAt;
}

/**
 * iPhone : seul Safari sait mettre Kpoda sur l'écran d'accueil à coup sûr. Chrome, Firefox, et les
 * navigateurs intégrés (Facebook, Instagram…) se reconnaissent à leur nom dans l'agent utilisateur.
 */
export function isIosSafari(userAgent: string): boolean {
  return !/CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|Line\/|GSA\/|Snapchat/.test(userAgent);
}

export type GuideStep = {
  readonly text: string;
  /** Mot à repérer à l'écran, en gras. */
  readonly strong?: string;
  readonly after?: string;
  /** Capture d'un vrai iPhone (public/aide/installer), l'endroit à toucher encadré en rouge. */
  readonly image?: { readonly src: string; readonly width: number; readonly height: number; readonly alt: string };
};

/** iPhone, Safari (iOS 26) : du menu de la barre du bas à l'icône sur l'écran d'accueil. */
export const IOS_GUIDE: readonly GuideStep[] = [
  {
    text: "En bas de l'écran, touchez le bouton",
    strong: "≡",
    after: ", à gauche de l'adresse.",
    image: { src: "/aide/installer/iphone-1-menu.webp", width: 709, height: 190, alt: "Barre du bas de Safari : le bouton à trois traits, à gauche de l'adresse, est encadré en rouge." },
  },
  {
    text: "Touchez",
    strong: "Partager",
    after: ".",
    image: { src: "/aide/installer/iphone-2-partager.webp", width: 720, height: 452, alt: "Menu de Safari : la ligne « Partager » est encadrée en rouge." },
  },
  {
    text: "Touchez",
    strong: "En voir plus",
    after: ".",
    image: { src: "/aide/installer/iphone-3-voir-plus.webp", width: 720, height: 775, alt: "Fenêtre de partage : le bouton « En voir plus » est encadré en rouge." },
  },
  {
    text: "Choisissez",
    strong: "Sur l'écran d'accueil",
    after: ".",
    image: { src: "/aide/installer/iphone-4-ecran-accueil.webp", width: 720, height: 511, alt: "Liste des actions : la ligne « Sur l'écran d'accueil » est encadrée en rouge." },
  },
  { text: "Touchez", strong: "Ajouter", after: ", en haut à droite." },
  {
    text: "C'est fait : ouvrez Kpoda depuis son icône.",
    image: { src: "/aide/installer/iphone-5-icone.webp", width: 532, height: 304, alt: "Écran d'accueil de l'iPhone : l'icône Kpoda est encadrée en rouge." },
  },
];

export interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __kpodaInstall?: InstallPromptEvent | null;
    __kpodaInstalled?: boolean;
  }
}

/** Prévient l'écran que l'état a changé (l'événement du navigateur ne peut servir qu'une fois). */
export const INSTALL_CHANGE_EVENT = "kpoda-install";

/**
 * Exécuté pendant la lecture du HTML : sur un téléphone lent, l'événement peut arriver avant React.
 * Constante du code, sans donnée extérieure.
 */
export const INSTALL_SCRIPT = `(function(w){var n=function(){w.dispatchEvent(new Event("${INSTALL_CHANGE_EVENT}"))};w.addEventListener("beforeinstallprompt",function(e){e.preventDefault();w.__kpodaInstall=e;n()});w.addEventListener("appinstalled",function(){w.__kpodaInstall=null;w.__kpodaInstalled=true;n()})})(window)`;

// ─── Application installée (fiche client, rubrique « Visites ») ───

export type AppPlatform = "android" | "ios" | "desktop";

export const APP_PLATFORM_LABELS: Readonly<Record<AppPlatform, string>> = { android: "Android", ios: "iPhone ou iPad", desktop: "Ordinateur" };

/** Appareil, d'après le navigateur (lu par le serveur : la page ne peut pas le choisir). */
export function appPlatformOf(userAgent: string | null | undefined): AppPlatform {
  const ua = userAgent ?? "";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  return "desktop";
}

/** Page ouverte depuis l'icône de l'application installée (et non dans le navigateur). */
export function openedFromIcon(win: Pick<Window, "matchMedia"> & { navigator: Navigator & { standalone?: boolean } }): boolean {
  return win.navigator.standalone === true || win.matchMedia("(display-mode: standalone)").matches || win.matchMedia("(display-mode: fullscreen)").matches;
}
