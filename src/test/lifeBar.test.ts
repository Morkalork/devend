/**
 * The life bar over a breakable slab (rendering/sleek/lifeBar.ts).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LIFE_AMBER, LIFE_GREEN, LIFE_RED, LIFE_TICK_MAX, hasLifeBar, lifeBar } from "@/lib/rendering/sleek/lifeBar";
import type { DestructibleState } from "@/types/game";

const poly = { vertices: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 40 }, { x: 0, y: 40 }] };
const slab = (over: Partial<DestructibleState> = {}) =>
  ({ id: "s", kind: "breakable", hits: 0, maxHits: 3, destroyed: false, obstaclePolygon: poly, ...over }) as unknown as DestructibleState;

describe("the life bar", () => {
  it("reads what is left, and turns amber past half and red in the last quarter", () => {
    expect(lifeBar(0, 21)).toMatchObject({ left: 1, color: LIFE_GREEN });
    expect(lifeBar(11, 21).color).toBe(LIFE_AMBER);
    expect(lifeBar(17, 21).color).toBe(LIFE_RED);
    expect(lifeBar(21, 21).left).toBe(0);
    expect(lifeBar(30, 21).left).toBe(0);
  });

  it("marks each hit while they fit", () => {
    expect(lifeBar(0, 3).ticks).toBe(2);
    expect(lifeBar(0, LIFE_TICK_MAX).ticks).toBe(LIFE_TICK_MAX - 1);
    expect(lifeBar(0, 21).ticks).toBe(0);
  });

  it("sits on slabs of more than one hit, never on a brick, a broken slab or a mirror", () => {
    expect(hasLifeBar(slab())).toBe(true);
    expect(hasLifeBar(slab({ maxHits: 21 }))).toBe(true);
    expect(hasLifeBar(slab({ brittle: true }))).toBe(false);
    expect(hasLifeBar(slab({ maxHits: 1 }))).toBe(false);
    expect(hasLifeBar(slab({ destroyed: true }))).toBe(false);
    expect(hasLifeBar(slab({ buried: true }))).toBe(false);
    expect(hasLifeBar(slab({ kind: "mirror" } as Partial<DestructibleState>))).toBe(false);
  });

  it("is drawn over the board, so both renderers show it", () => {
    const fx = readFileSync(resolve(__dirname, "../lib/rendering/sleek/fxLayer.ts"), "utf8");
    expect(fx).toMatch(/this\.drawLifeBars\(game, w2s, scale\);/);
  });
});
