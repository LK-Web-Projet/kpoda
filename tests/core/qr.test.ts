import { describe, expect, it } from "vitest";
import { encode } from "uqr";
import { totpUri } from "@/lib/crypto/totp";
import { qrDrawing } from "@/lib/qr";

/** Relit le tracé SVG : la grille des cases noires. */
function cells({ size, path }: ReturnType<typeof qrDrawing>): boolean[][] {
  const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(width); i += 1) grid[Number(y)]![Number(x) + i] = true;
  }
  return grid;
}

describe("QR code de la double authentification", () => {
  const uri = totpUri("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", "rita@example.test");
  const drawing = qrDrawing(uri);
  const grid = cells(drawing);

  it("dessine exactement les cases du code", () => {
    expect(grid).toEqual(encode(uri, { ecc: "M", border: 4 }).data);
  });

  it("garde 4 cases blanches tout autour", () => {
    const edge = (i: number) => i < 4 || i >= drawing.size - 4;
    expect(grid.some((row, y) => row.some((dark, x) => dark && (edge(x) || edge(y))))).toBe(false);
    expect(grid[4]![4]).toBe(true); // premier carré de repérage
  });
});
