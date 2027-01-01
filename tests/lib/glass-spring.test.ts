import { describe, expect, it } from "vitest";
import { advanceSpring, cellAt, followFinger, FOLLOW, isAtRest, PRESS, SETTLE, type SpringState } from "@/lib/glass-spring";

const settle = (params: typeof FOLLOW, frameSeconds: number, frames: number, target = 200): SpringState => {
  const state = { position: 0, velocity: 0 };
  for (let i = 0; i < frames; i++) advanceSpring(state, target, params, frameSeconds);
  return state;
};

describe("ressort de la bulle", () => {
  it("reste stable quand le téléphone saute des images (32 ms, 50 ms, 1 s)", () => {
    // Bug de la maquette du 2027-01-01 : un seul pas par image de 32 ms envoyait la bulle à −2,5 × 10⁸ px.
    for (const params of [FOLLOW, SETTLE, PRESS]) {
      for (const frame of [1 / 120, 1 / 60, 0.032, 0.05, 1]) {
        const state = settle(params, frame, 120);
        expect(Math.abs(state.position - 200)).toBeLessThan(0.5);
        expect(Number.isFinite(state.velocity)).toBe(true);
      }
    }
  });

  it("sous le doigt, suit de près sans dépasser ; au relâcher, un léger rebond", () => {
    const follow = { position: 0, velocity: 0 };
    let maxFollow = 0;
    for (let i = 0; i < 60; i++) {
      advanceSpring(follow, 100, FOLLOW, 1 / 60);
      maxFollow = Math.max(maxFollow, follow.position);
    }
    expect(maxFollow).toBeLessThan(101);
    expect(settle(FOLLOW, 1 / 60, 9, 100).position).toBeGreaterThan(90); // en 150 ms

    const release = { position: 0, velocity: 0 };
    let maxRelease = 0;
    for (let i = 0; i < 60; i++) {
      advanceSpring(release, 100, SETTLE, 1 / 60);
      maxRelease = Math.max(maxRelease, release.position);
    }
    expect(maxRelease).toBeGreaterThan(102);
    expect(maxRelease).toBeLessThan(120);
  });

  it("une durée impossible ne fait rien bouger, une valeur impossible est remise sur la cible", () => {
    const state = { position: 10, velocity: 0 };
    advanceSpring(state, 50, SETTLE, Number.NaN);
    advanceSpring(state, 50, SETTLE, -1);
    expect(state).toEqual({ position: 10, velocity: 0 });
    const broken = { position: Number.POSITIVE_INFINITY, velocity: 0 };
    advanceSpring(broken, 50, SETTLE, 1 / 60);
    expect(broken).toEqual({ position: 50, velocity: 0 });
  });

  it("au repos seulement proche de la cible et presque immobile", () => {
    expect(isAtRest({ position: 99.9, velocity: 1 }, 100)).toBe(true);
    expect(isAtRest({ position: 99.9, velocity: 50 }, 100)).toBe(false);
    expect(isAtRest({ position: 90, velocity: 0 }, 100)).toBe(false);
  });
});

describe("bulle sous le doigt", () => {
  const cell = 80;
  it("centrée sous le doigt, et ne dépasse les bords que de quelques pixels", () => {
    expect(followFinger(120, cell, 4)).toBe(80);
    expect(followFinger(-500, cell, 4)).toBeGreaterThanOrEqual(-18);
    expect(followFinger(-500, cell, 4)).toBeLessThan(0);
    expect(followFinger(5000, cell, 4)).toBeLessThanOrEqual(3 * cell + 18);
    expect(followFinger(5000, cell, 4)).toBeGreaterThan(3 * cell);
  });

  it("onglet sous le doigt, borné aux onglets existants", () => {
    expect(cellAt(10, cell, 4)).toBe(0);
    expect(cellAt(170, cell, 4)).toBe(2);
    expect(cellAt(-40, cell, 4)).toBe(0);
    expect(cellAt(9999, cell, 4)).toBe(3);
    expect(cellAt(50, 0, 4)).toBe(0);
  });
});
