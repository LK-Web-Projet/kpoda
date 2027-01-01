/**
 * Calculs de la bulle de verre de la barre iPhone (src/components/kpoda/glass-tabs.tsx) :
 * ressort, élastique au bord, onglet sous le doigt. Sans DOM, pour être testés seuls.
 *
 * Le ressort avance par petits pas fixes (1/240 s). Un seul pas par image devient instable
 * quand le téléphone saute des images (32 ms) : la bulle partait à l'infini (maquette, 2027-01-01).
 */

export type SpringParams = { readonly stiffness: number; readonly damping: number };
export type SpringState = { position: number; velocity: number };

/** Sous le doigt : suit de près, sans rebond. */
export const FOLLOW: SpringParams = { stiffness: 1400, damping: 75 };
/** Au relâcher : se pose avec un léger rebond. */
export const SETTLE: SpringParams = { stiffness: 330, damping: 21 };
/** Gonflement de la bulle à l'appui (0 → 1). */
export const PRESS: SpringParams = { stiffness: 520, damping: 34 };

const SUBSTEP = 1 / 240;
/** Au-delà, l'image est traitée comme une pause (onglet en arrière-plan) : on ne rattrape pas. */
const MAX_FRAME = 0.05;

/** Avance `state` vers `target` de `seconds` (modifié sur place). */
export function advanceSpring(state: SpringState, target: number, params: SpringParams, seconds: number): void {
  let left = Math.max(0, Math.min(MAX_FRAME, Number.isFinite(seconds) ? seconds : 0));
  while (left > 1e-6) {
    const dt = Math.min(left, SUBSTEP);
    state.velocity += (params.stiffness * (target - state.position) - params.damping * state.velocity) * dt;
    state.position += state.velocity * dt;
    left -= dt;
  }
  if (!Number.isFinite(state.position) || !Number.isFinite(state.velocity)) {
    state.position = target;
    state.velocity = 0;
  }
}

export function isAtRest(state: SpringState, target: number, tolerance = 0.3): boolean {
  return Math.abs(target - state.position) < tolerance && Math.abs(state.velocity) < tolerance * 12;
}

/**
 * Position de la bulle (bord gauche, px) pour un doigt en `fingerX` : centrée sous le doigt,
 * et qui ne dépasse les bords que de quelques pixels, comme un élastique.
 */
export function followFinger(fingerX: number, cellWidth: number, count: number): number {
  const max = (count - 1) * cellWidth;
  const raw = fingerX - cellWidth / 2;
  const stretch = (d: number) => 18 * (1 - Math.exp(-d / 50));
  if (raw < 0) return -stretch(-raw);
  if (raw > max) return max + stretch(raw - max);
  return raw;
}

/** Onglet sous le doigt, borné aux onglets existants. */
export function cellAt(fingerX: number, cellWidth: number, count: number): number {
  if (!(cellWidth > 0)) return 0;
  return Math.min(count - 1, Math.max(0, Math.floor(fingerX / cellWidth)));
}
