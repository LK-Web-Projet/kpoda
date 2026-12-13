/**
 * QR code dessiné chez nous, sans service extérieur : son contenu peut être secret
 * (clé de double authentification). Fonction pure, testée dans tests/core/qr.test.ts.
 */
import { encode } from "uqr";

/** Marge blanche autour du code, en cases : en dessous de 4, certains téléphones ne le lisent pas. */
const QUIET_ZONE = 4;

export type QrDrawing = {
  /** Côté du dessin, en cases (marge comprise). */
  readonly size: number;
  /** Tracé SVG des cases noires. */
  readonly path: string;
};

export function qrDrawing(text: string): QrDrawing {
  const { size, data } = encode(text, { ecc: "M", border: QUIET_ZONE });
  const path = data
    .flatMap((row, y) => {
      // Les cases noires voisines forment un seul rectangle : pas de fine ligne blanche entre elles.
      const bars: string[] = [];
      let start = -1;
      [...row, false].forEach((dark, x) => {
        if (dark && start < 0) start = x;
        if (!dark && start >= 0) {
          bars.push(`M${start} ${y}h${x - start}v1h${start - x}z`);
          start = -1;
        }
      });
      return bars;
    })
    .join("");
  return { size, path };
}
