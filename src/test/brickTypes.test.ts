/**
 * The two brick types (physics/brickTypes.ts, BRICKS_PLAN.md maps 13 and 15):
 * a brick that grows back unless its ground was claimed, and a brick that
 * hatches a ball where it stood.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, installClock, releaseClock, plainModifiers, stepBot, advanceClock, tryCut } from "@/lib/bot/headlessGame";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import { simNow } from "@/lib/simClock";
import { CellState, worldToGridIndex } from "@/lib/spaceGrid";
import { polygonCentroid } from "@/lib/polygon";
import { smashCounts } from "@/lib/destructibleClass";
import { hatchedCount, tickRegrowth } from "@/lib/physics/brickTypes";
import { getBallType } from "@/lib/ballTypes";
import type { LevelConfig } from "@/types/level";
import type { CanvasGameState } from "@/types/gameState";
import { BRICK_BLOCK, LADDER, byLevel } from "./fixtures/maps";

const REGROW: LevelConfig = {
  ...BRICK_BLOCK, id: "regrow", timeLimit: 120,
  entities: (BRICK_BLOCK.entities ?? []).map(e => ({ ...e, regrow: 2 })),
} as LevelConfig;
const HATCH: LevelConfig = {
  ...BRICK_BLOCK, id: "hatch", timeLimit: 120,
  entities: (BRICK_BLOCK.entities ?? []).map(e => (e.id === "brick-b2" ? { ...e, hatch: "fork" } : e)),
} as LevelConfig;

function deal(level: LevelConfig) {
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  installClock();
  setRunSeedText("brick-types");
  const ctx = createBotGame(level, 2, plainModifiers({ spawnFreezeSeconds: 9999 }), { lives: 3 });
  ctx.game.balls[0].position = { x: 120, y: 120 };
  return ctx;
}

afterEach(() => {
  releaseClock();
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
});

const brick = (g: CanvasGameState, id: string) => g.destructibles.find(d => d.id === id)!;
const breakNow = (g: CanvasGameState, id: string, by?: string) => {
  const d = brick(g, id);
  d.hits = d.maxHits;
  d.destroyed = true;
  d.destroyedBy = by;
  g.pendingDestroys.push(d);
};

describe("the regrowing brick", () => {
  it("books its return when it breaks, stands again after its seconds, and stops counting as smashed", () => {
    const ctx = deal(REGROW);
    const g = ctx.game;
    expect(brick(g, "brick-a1").regrowSeconds).toBe(2);
    breakNow(g, "brick-a1");
    stepBot(ctx);
    const d = brick(g, "brick-a1");
    expect(d.destroyed).toBe(true);
    expect(d.regrowAt).toBeCloseTo(simNow() + 2000, -2);
    expect(smashCounts(g.destructibles).shards).toBe(1);
    advanceClock(1);
    stepBot(ctx);
    expect(d.destroyed).toBe(true);
    advanceClock(1.2);
    stepBot(ctx);
    expect(d.destroyed).toBe(false);
    expect(d.hits).toBe(0);
    expect(d.regrowAt).toBeUndefined();
    expect(g.obstaclePolygons).toContain(d.obstaclePolygon);
    expect(g.walls.filter(w => w.id.startsWith("obstacle-brick-a1-edge-"))).toHaveLength(4);
    expect(smashCounts(g.destructibles).shards).toBe(0);
  });

  it("waits while a ball is over it, and never comes back once its ground is claimed", () => {
    const ctx = deal(REGROW);
    const g = ctx.game;
    breakNow(g, "brick-a1");
    stepBot(ctx);
    const d = brick(g, "brick-a1");
    const c = polygonCentroid(d.obstaclePolygon!);
    // A ball standing where it was: it waits.
    g.balls[0].position = { x: c.x, y: c.y };
    advanceClock(2.5);
    stepBot(ctx);
    expect(d.destroyed).toBe(true);
    expect(d.regrowAt).toBeDefined();
    // Its ground claimed by hand: it stays broken, and forgets its return.
    g.balls[0].position = { x: 120, y: 120 };
    const grid = g.spaceGrid!;
    grid.cells[worldToGridIndex(grid, c.x, c.y)] = CellState.REMOVED;
    expect(tickRegrowth(g, simNow())).toBe(0);
    expect(d.destroyed).toBe(true);
    expect(d.regrowAt).toBeUndefined();
    advanceClock(5);
    stepBot(ctx);
    expect(d.destroyed).toBe(true);
  });

  it("a cut that claims a broken row's ground keeps the row broken: map 13's own answer", () => {
    // Map 13 itself: two rows far apart, the ball between them.
    const ctx = deal({ ...(byLevel(LADDER, 13) as LevelConfig), entities: (byLevel(LADDER, 13) as LevelConfig).entities!.map(e => ({ ...e, regrow: 2 })) } as LevelConfig);
    const g = ctx.game;
    g.balls[0].position = { x: 450, y: 450 };
    for (const id of ["top-1", "top-2", "top-3"]) {
      breakNow(g, id);
    }
    stepBot(ctx);
    expect(smashCounts(g.destructibles).shards).toBe(3);
    // Above the top row's ground, with the ball below: the strip above is claimed.
    expect(tryCut(ctx, { x: 450, y: 300 }, { x: 1, y: 0 })).toBe(true);
    for (let n = 0; g.activeWalls.length > 0 && n < 3000; n++) {
      stepBot(ctx);
    }
    expect(g.spaceGrid!.cells[worldToGridIndex(g.spaceGrid!, 285, 176)]).toBe(CellState.REMOVED);
    advanceClock(3);
    stepBot(ctx);
    for (const id of ["top-1", "top-2", "top-3"]) {
      expect(brick(g, id).destroyed, id).toBe(true);
      expect(brick(g, id).regrowAt, id).toBeUndefined();
    }
    // The three standing bricks of that row were buried with the ground, not smashed.
    expect(["top-4", "top-5", "top-6"].every(id => brick(g, id).buried === true)).toBe(true);
    expect(smashCounts(g.destructibles).shards).toBe(3);
  });

});

describe("the hatching brick", () => {
  it("gives birth to a ball of its type where it stood, heading away from the breaker", () => {
    const ctx = deal(HATCH);
    const g = ctx.game;
    const before = g.balls.length;
    const breaker = g.balls[0];
    breaker.position = { x: 300, y: 450 };
    breakNow(g, "brick-b2", breaker.id);
    stepBot(ctx);
    expect(g.balls.length).toBe(before + 1);
    expect(hatchedCount(g)).toBe(1);
    const born = g.balls[g.balls.length - 1];
    expect(born.id).toMatch(/^hatch-brick-b2-/);
    expect(born.color).toBe(getBallType("fork")!.color);
    expect(born.position.x).toBeCloseTo(450, 0);
    expect(born.position.y).toBeCloseTo(450, 0);
    expect(born.velocity.x).toBeGreaterThan(0);
    expect(born.radius).toBe(breaker.radius);
    expect(born.regionId).toBe(breaker.regionId);
    // A plain brick hatches nothing.
    breakNow(g, "brick-a1", breaker.id);
    stepBot(ctx);
    expect(g.balls.length).toBe(before + 1);
  });

  it("the hatched ball is a guest type the catalogue keeps out of every roll", () => {
    const fork = getBallType("fork")!;
    expect(fork.guestOnly).toBe(true);
    expect(fork.ability).toBe("none");
  });
});

describe("on the ladder", () => {
  it("map 13 regrows and map 15 hatches, and no other map does either", () => {
    for (const level of LADDER) {
      const ents = (level.entities ?? []) as unknown as { regrow?: number; hatch?: string }[];
      const regrows = ents.some(e => e.regrow);
      const hatches = ents.some(e => e.hatch);
      expect(regrows, `${level.id} regrows`).toBe(level.level === 13);
      expect(hatches, `${level.id} hatches`).toBe(level.level === 15);
    }
    expect((byLevel(LADDER, 15) as LevelConfig).entities!.filter(e => (e as { hatch?: string }).hatch === "fork")).toHaveLength(4);
  });

  it("the Map Builder edits both", () => {
    const panel = readFileSync(resolve(__dirname, "../components/admin/EntityPanel.tsx"), "utf8");
    expect(panel).toContain("Regrows after (seconds)");
    expect(panel).toContain("Hatches a ball");
    expect(panel).toContain("getGuestBallTypes().map(");
  });
});
