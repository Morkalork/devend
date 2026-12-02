/**
 * Moving Pad (tree.yml `moving_pad`, physics/movingPad.ts): the player's own
 * mover, on a free row near the bottom of every ladder map.
 */
import { describe, it, expect } from "vitest";
import { createInitialGameData } from "@/lib/initGame";
import { DEFAULT_MODIFIERS } from "@/hooks/useActiveModifiers";
import { PAD_ID, PAD_WIDTH, placePad, polygonBox } from "@/lib/physics/movingPad";
import { LADDER } from "./fixtures/maps";

const arena = { left: 0, top: 0, right: 1000, bottom: 1000 };

describe("where the pad goes", () => {
  it("patrols the bottom of an empty board", () => {
    const pad = placePad(arena, [])!;
    expect(pad).not.toBeNull();
    expect(pad.pad).toBe(true);
    expect(pad.axis).toBe("horizontal");
    expect(pad.homeY).toBeGreaterThan(900);
    expect(pad.range).toBeGreaterThan(PAD_WIDTH * 4);
  });

  it("climbs above a wall along the bottom, and gives up on a board with no room", () => {
    const wall = { minX: 0, minY: 850, maxX: 1000, maxY: 1000 };
    const pad = placePad(arena, [wall])!;
    expect(pad.homeY + 8).toBeLessThan(850);
    const full = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
    expect(placePad(arena, [full])).toBeNull();
  });

  it("patrols the widest free stretch of its row", () => {
    const post = { minX: 200, minY: 900, maxX: 260, maxY: 1000 };
    const pad = placePad(arena, [post])!;
    expect(pad.homeX).toBeGreaterThan(260);
  });
});

describe("the pad on the ladder", () => {
  it.each(LADDER.map(l => [l.id, l] as const))("%s gets a pad clear of everything standing", (_id, level) => {
    const game = createInitialGameData({ ...level, neverRotates: true }, level.level ?? 1, { ...DEFAULT_MODIFIERS, movingPads: 1 });
    const pad = game.movers.find(m => m.id === PAD_ID);
    expect(pad, `${level.id} has no room for a pad`).toBeDefined();
    expect(game.destructibles.some(d => d.moverId === PAD_ID)).toBe(false);
    // Its whole patrol, end to end, touches no obstacle.
    const box = polygonBox(pad!.polygon);
    const swept = { minX: box.minX - pad!.range / 2, maxX: box.maxX + pad!.range / 2, minY: box.minY, maxY: box.maxY };
    for (const poly of game.obstaclePolygons) {
      const b = polygonBox(poly);
      const hit = b.maxX > swept.minX && b.minX < swept.maxX && b.maxY > swept.minY && b.minY < swept.maxY;
      expect(hit, `${level.id}: the pad's rail crosses an obstacle`).toBe(false);
    }
  });

  it("is not there without the node", () => {
    const level = LADDER[1];
    const game = createInitialGameData({ ...level, neverRotates: true }, 2, DEFAULT_MODIFIERS);
    expect(game.movers.some(m => m.id === PAD_ID)).toBe(false);
  });
});
