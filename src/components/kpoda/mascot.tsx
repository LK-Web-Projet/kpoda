import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * La « troupe » de la page d'accueil : chaque facture est un personnage (SBEE, SONEB, loyer…).
 * Dessins décoratifs (aria-hidden) : le nom est toujours écrit à côté.
 * Lumière en haut à gauche, ombre à droite. `mood` : calme (sourire), panique (yeux ronds) ou repos (yeux fermés, rien à signaler).
 * Partagés par la page de présentation et l'application (inscription, pages vides, réussites).
 */
export type MascotId = "sbee" | "soneb" | "loyer" | "ecole" | "net" | "tontine";
export const MASCOTS: readonly MascotId[] = ["sbee", "soneb", "loyer", "net", "ecole", "tontine"];

function Legs({ color }: { color: string }) {
  return <path d="M48 112V128H40M74 112V128H82" stroke={color} strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />;
}

/** Corps et hauteur des yeux de chaque personnage. */
const BODIES: Record<MascotId, { legs: string; eyes: number; body: ReactNode }> = {
  sbee: {
    legs: "#7a5200",
    eyes: 50,
    body: (
      <>
        <path d="M61 8C36 8 20 26 20 48C20 64 30 72 38 82C42 87 43 92 43 98H79C79 92 80 87 84 82C92 72 102 64 102 48C102 26 86 8 61 8Z" fill="#ffcf4d" />
        <path d="M61 8C86 8 102 26 102 48C102 64 92 72 84 82C80 87 79 92 79 98H66C84 70 90 34 61 8Z" fill="#f2ab1d" />
        <path d="M32 36C36 26 44 20 52 18" stroke="#fff3c9" strokeWidth="6" strokeLinecap="round" fill="none" />
        <path d="M44 98H78V106C78 112 74 116 68 116H54C48 116 44 112 44 106Z" fill="#8a8580" />
        <path d="M44 104H78" stroke="#57534e" strokeWidth="3" />
      </>
    ),
  },
  soneb: {
    legs: "#0c4a6e",
    eyes: 74,
    body: (
      <>
        <path d="M61 4C44 30 22 52 22 78C22 100 40 116 61 116S100 100 100 78C100 52 78 30 61 4Z" fill="#3bb3ee" />
        <path d="M61 4C78 30 100 52 100 78C100 100 82 116 61 116C86 100 88 50 61 4Z" fill="#1688c4" />
        <path d="M36 74C36 64 42 54 48 46" stroke="#c9efff" strokeWidth="6" strokeLinecap="round" fill="none" />
      </>
    ),
  },
  loyer: {
    legs: "#5c1f10",
    eyes: 72,
    body: (
      <>
        <rect x="26" y="50" width="70" height="66" rx="4" fill="#ff9d7e" />
        <path d="M80 50H92C94 50 96 52 96 54V112C96 114 94 116 92 116H80Z" fill="#e2704f" />
        <path d="M12 56L61 12L110 56Z" fill="#b4372a" />
        <path d="M61 12L110 56H86Z" fill="#8f2719" />
        <rect x="80" y="18" width="12" height="24" fill="#8f2719" />
        <rect x="54" y="98" width="16" height="18" rx="2" fill="#7c2213" />
      </>
    ),
  },
  ecole: {
    legs: "#500724",
    eyes: 54,
    body: (
      <>
        <path d="M42 26C42 4 80 4 80 26" stroke="#831843" strokeWidth="7" fill="none" />
        <rect x="22" y="20" width="78" height="96" rx="20" fill="#f06aa9" />
        <path d="M82 20C92 20 100 30 100 40V96C100 108 92 116 80 116H76C90 96 92 44 82 20Z" fill="#cf3d80" />
        <rect x="34" y="88" width="54" height="20" rx="6" fill="#831843" />
        <path d="M34 96H88" stroke="#f9a8d4" strokeWidth="3" />
      </>
    ),
  },
  net: {
    legs: "#134e4a",
    eyes: 70,
    body: (
      <>
        <path d="M30 50V10M92 50V10" stroke="#134e4a" strokeWidth="6" strokeLinecap="round" />
        <circle cx="30" cy="10" r="5" fill="#5eead4" />
        <circle cx="92" cy="10" r="5" fill="#5eead4" />
        <rect x="12" y="46" width="98" height="66" rx="16" fill="#2cc5b0" />
        <path d="M92 46H96C104 46 110 52 110 62V96C110 106 104 112 94 112H88C98 92 100 66 92 46Z" fill="#14907f" />
        <g fill="#ccfbf1">
          <circle cx="30" cy="102" r="3.5" />
          <circle cx="42" cy="102" r="3.5" />
          <circle cx="54" cy="102" r="3.5" />
        </g>
      </>
    ),
  },
  tontine: {
    legs: "#431407",
    eyes: 74,
    body: (
      <>
        <path d="M36 34H86L82 46H40Z" fill="#7c2d12" />
        <ellipse cx="61" cy="34" rx="27" ry="8" fill="#431407" />
        <circle cx="50" cy="27" r="9" fill="#fcd34d" />
        <circle cx="68" cy="24" r="9" fill="#fbbf24" />
        <circle cx="68" cy="24" r="5" fill="#f59e0b" />
        <path d="M40 46C20 54 14 68 14 82C14 104 34 116 61 116S108 104 108 82C108 68 102 54 82 46Z" fill="#d0703a" />
        <path d="M82 46C102 54 108 68 108 82C108 104 88 116 61 116C90 104 96 66 82 46Z" fill="#a94f22" />
        <path d="M20 98C40 106 82 106 102 98" stroke="#ffe0b8" strokeWidth="4" strokeDasharray="2 8" strokeLinecap="round" fill="none" />
      </>
    ),
  },
};

const FADE = "transition-opacity duration-300 motion-reduce:transition-none";

export type MascotMood = "calm" | "panic" | "rest";

export function Mascot({ id, mood = "calm", className }: { id: MascotId; mood?: MascotMood; className?: string }) {
  const { legs, eyes: y, body } = BODIES[id];
  return (
    <svg aria-hidden viewBox="0 0 122 134" className={cn("block h-auto w-full overflow-visible", className)}>
      <Legs color={legs} />
      {body}
      <g className={FADE} opacity={mood === "calm" ? 1 : 0}>
        <circle cx="48" cy={y - 8} r="4.5" fill="#1c1917" />
        <circle cx="74" cy={y - 8} r="4.5" fill="#1c1917" />
        <circle cx="49.5" cy={y - 9.5} r="1.5" fill="#fff" />
        <circle cx="75.5" cy={y - 9.5} r="1.5" fill="#fff" />
        <path d={`M51 ${y + 3}C55 ${y + 12} 67 ${y + 12} 71 ${y + 3}Z`} fill="#1c1917" />
      </g>
      <g className={FADE} opacity={mood === "panic" ? 1 : 0}>
        <circle cx="46" cy={y - 8} r="9" fill="#fff" />
        <circle cx="76" cy={y - 8} r="9" fill="#fff" />
        <circle cx="48" cy={y - 6} r="3.5" fill="#1c1917" />
        <circle cx="74" cy={y - 6} r="3.5" fill="#1c1917" />
        <path d={`M36 ${y - 20}L52 ${y - 16}M86 ${y - 20}L70 ${y - 16}`} stroke="#1c1917" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="61" cy={y + 9} rx="7" ry="6" fill="#1c1917" />
      </g>
      {mood === "rest" ? (
        <g fill="none" stroke="#1c1917" strokeWidth="3.5" strokeLinecap="round">
          <path d={`M42 ${y - 9}Q48 ${y - 4} 54 ${y - 9}M68 ${y - 9}Q74 ${y - 4} 80 ${y - 9}`} />
          <path d={`M55 ${y + 5}Q61 ${y + 9} 67 ${y + 5}`} />
        </g>
      ) : null}
    </svg>
  );
}

/** Nom affiché sous chaque personnage. */
export const MASCOT_NAMES: Record<MascotId, string> = {
  sbee: "SBEE",
  soneb: "SONEB",
  loyer: "Loyer",
  net: "CanalBox",
  ecole: "Scolarité",
  tontine: "Tontine",
};
