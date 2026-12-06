/**
 * A growing fence outlives a region rebuild.
 *
 * Reported from play on the brick ladder: "I draw a fence, release, then
 * half-way through completion it stops and disappears." Whenever a brick or
 * slab broke, the board's regions were rebuilt with fresh ids
 * (destructibles.rebuildRegionsKeepAll), and the fence updater dropped any
 * fence whose region id it could no longer find, as if its ground had been
 * captured. No life, no sound, no message: it read as a bug, and it was one.
 *
 * Now a fence whose region has gone asks whether its own origin still stands
 * on live ground, and carries on if so. Only a fence whose ground was really
 * captured is dropped, which is what the check was for.
 */
import { describe, it, expect } from "vitest";
import { createBotGame, stepBot, tryCut, plainModifiers, installClock, releaseClock } from "@/lib/bot/headlessGame";
import { setRunSeedText } from "@/lib/runRng";
import { CellState, worldToGridIndex } from "@/lib/spaceGrid";
import type { LevelConfig } from "@/types/level";
import type { BotGame } from "@/lib/bot/headlessGame";
import { BRICK_BLOCK, SLAB_QUARTERS } from "./fixtures/maps";

/** Both balls held still in the far corners, one fence started at the left edge of the board. */
function fenceStarted(level: LevelConfig, seed: string): BotGame {
  installClock();
  setRunSeedText(seed);
  const ctx = createBotGame({ ...level, timeLimit: 300 } as LevelConfig, 2, plainModifiers({ spawnFreezeSeconds: 9999 }), { lives: 3 });
  const g = ctx.game;
  g.balls[0].position = { x: 150, y: 150 };
  g.balls[1].position = { x: 750, y: 750 };
  expect(tryCut(ctx, { x: 120, y: 450 }, { x: 0, y: 1 })).toBe(true);
  stepBot(ctx);
  stepBot(ctx);
  expect(g.activeWalls).toHaveLength(1);
  return ctx;
}

const landed = (ctx: BotGame) => ctx.game.walls.filter(w => w.id.startsWith("wall-")).length;

function finish(ctx: BotGame): void {
  for (let f = 0; f < 600 && ctx.game.activeWalls.length > 0; f++) {
    stepBot(ctx);
  }
}

describe("a fence growing when a breakable goes", () => {
  it("carries on and lands when a brick breaks", () => {
    try {
      const ctx = fenceStarted(BRICK_BLOCK, "brick-mid-fence");
      const g = ctx.game;
      const before = g.regions.map(r => r.id);
      const brick = g.destructibles[0];
      brick.destroyed = true;
      g.pendingDestroys.push(brick);
      stepBot(ctx);
      // The regions were rebuilt under it...
      expect(g.regions.map(r => r.id)).not.toEqual(before);
      // ...and the fence is still growing, then lands, with no life lost.
      expect(g.activeWalls).toHaveLength(1);
      finish(ctx);
      expect(g.activeWalls).toHaveLength(0);
      expect(landed(ctx)).toBeGreaterThan(0);
      expect(ctx.events.livesLost).toBe(0);
    } finally {
      releaseClock();
    }
  });

  it("carries on and lands when a slab breaks and reopens its ground", () => {
    try {
      const ctx = fenceStarted(SLAB_QUARTERS, "slab-mid-fence");
      const g = ctx.game;
      const slab = g.destructibles.find(d => d.id === "slab-ne")!;
      slab.hits = slab.maxHits;
      slab.destroyed = true;
      g.pendingDestroys.push(slab);
      stepBot(ctx);
      expect(g.activeWalls).toHaveLength(1);
      finish(ctx);
      expect(landed(ctx)).toBeGreaterThan(0);
      expect(ctx.events.livesLost).toBe(0);
    } finally {
      releaseClock();
    }
  });

  it("is still dropped when its own ground is captured", () => {
    // The case the check was written for: the fence's origin is no longer
    // live ground. Staged directly on the grid, with the regions renamed as a
    // rebuild would rename them.
    try {
      const ctx = fenceStarted(BRICK_BLOCK, "captured-under");
      const g = ctx.game;
      const grid = g.spaceGrid!;
      const wall = g.activeWalls[0];
      grid.cells[worldToGridIndex(grid, wall.origin.x, wall.origin.y)] = CellState.REMOVED;
      g.regions = g.regions.map(r => ({ ...r, id: `${r.id}-renamed` }));
      stepBot(ctx);
      expect(g.activeWalls).toHaveLength(0);
      expect(landed(ctx)).toBe(0);
    } finally {
      releaseClock();
    }
  });
});
