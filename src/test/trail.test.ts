/**
 * The Trailblazer (GUEST_BALLS_PLAN.md): a guest that lays its own fence. A
 * trail follows it and fades in a few seconds; the trail is a fence to every
 * other ball, to a cut and to the capture, and the ball that laid it passes
 * through it. A piece that borders claimed ground when its time is up hardens
 * into a wall instead of fading.
 */
import { describe, it, expect, afterEach } from "vitest";
import { createBotGame, stepBot, tryCut, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import { simNow } from "@/lib/simClock";
import { getBallType } from "@/lib/ballTypes";
import { expireTrails, isOwnTrail, tickTrails, trailLife, TRAIL_GAP, TRAIL_STEP } from "@/lib/physics/trail";
import { CellState, worldToGridIndex } from "@/lib/spaceGrid";
import { BALL_MARKS } from "@/lib/rendering/sleek/ballMark";
import { BRIEF_ACTIONS, briefOf } from "@/ui/game/mapBriefModel";
import type { LevelConfig } from "@/types/level";
import type { CanvasGameState } from "@/types/gameState";
import { BRICK_BLOCK } from "./fixtures/maps";

/** An open board: the brick block's map without its bricks, a lock to win, a long clock. */
const OPEN: LevelConfig = { ...BRICK_BLOCK, id: "trail-map", timeLimit: 300, entities: [], guest: "trailblazer", win: { require: [{ kind: "locks", count: 1 }] } } as LevelConfig;
const callbacks = { repaintRegionCanvas: () => {}, setRemainingPercent: () => {} };

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

function board(seed = "trail") {
  installClock();
  setRunSeedText(seed);
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  const ctx = createBotGame(OPEN, 2, plainModifiers({ spawnFreezeSeconds: 0 }), { lives: 9 });
  const g = ctx.game;
  const mine = g.balls.find(b => b.id === "roster-1")!;
  const guest = g.balls.find(b => b.id === "guest-trailblazer")!;
  mine.position = { x: 150, y: 780 };
  mine.velocity = { x: 0, y: 0 };
  mine.speed = 0;
  mine.frozenUntil = Number.MAX_SAFE_INTEGER;
  return { ctx, g, mine, guest };
}

const trail = (g: CanvasGameState) => g.walls.filter(w => w.trailOf === "guest-trailblazer");
const cellAt = (g: CanvasGameState, x: number, y: number) => g.spaceGrid!.cells[worldToGridIndex(g.spaceGrid!, x, y)];

describe("the catalogue and the pictures", () => {
  it("is a guest with a four second trail, a mark and a brief action of its own", () => {
    const t = getBallType("trailblazer")!;
    expect(t.guestOnly).toBe(true);
    expect(t.ability).toBe("trail");
    expect(t.trailSeconds).toBe(4);
    expect(t.description).not.toContain("—");
    expect(BALL_MARKS.trail).toHaveLength(3);
    expect(BRIEF_ACTIONS).toContain("layTrail");
    expect(briefOf({ ...OPEN, brief: undefined }).action).toBe("layTrail");
  });
});

describe("laying the trail", () => {
  it("leaves pieces behind it as it moves, each ending a gap behind the ball, and never stands on its own trail", () => {
    const { ctx, g, guest } = board();
    guest.position = { x: 450, y: 450 };
    guest.velocity = { x: 230, y: 0 };
    guest.speed = 230;
    let moved = 0;
    for (let i = 0; i < 120; i++) {
      const before = guest.position.x;
      stepBot(ctx);
      if (guest.position.x > before) {
        moved++;
      }
    }
    expect(moved).toBe(120);
    const pieces = trail(g);
    expect(pieces.length).toBeGreaterThanOrEqual(8);
    for (const w of pieces) {
      expect(isOwnTrail(w, guest)).toBe(true);
      expect(w.fenceTypeId).toBe("standard");
      expect(w.rasterCells!.length).toBeGreaterThan(0);
      expect(Math.max(w.start.x, w.end.x)).toBeLessThanOrEqual(guest.position.x - guest.radius - TRAIL_GAP + TRAIL_STEP + 1);
      expect(trailLife(w, simNow())).toBeGreaterThan(0);
    }
    // The ball itself is on live ground, not on its trail's band.
    expect(cellAt(g, guest.position.x, guest.position.y)).toBe(CellState.ACTIVE);
  });

  it("fades a piece four seconds after it was laid where both sides are live, and gives its band back", () => {
    const { ctx, g, guest } = board();
    guest.position = { x: 200, y: 450 };
    guest.velocity = { x: 230, y: 0 };
    guest.speed = 230;
    for (let i = 0; i < 60; i++) {
      stepBot(ctx);
    }
    const first = trail(g)[0];
    expect(first).toBeDefined();
    const mid = { x: (first.start.x + first.end.x) / 2, y: (first.start.y + first.end.y) / 2 };
    expect(cellAt(g, mid.x, mid.y)).toBe(CellState.REMOVED);
    // Four seconds of play is 480 steps; the first piece is gone by then.
    for (let i = 0; i < 520; i++) {
      stepBot(ctx);
    }
    expect(g.walls.includes(first)).toBe(false);
    expect(cellAt(g, mid.x, mid.y)).toBe(CellState.ACTIVE);
    // And the ball is still rolling, never thrown back by its own line.
    expect(guest.state).toBe("active");
    expect(guest.speed).toBeGreaterThan(100);
  });

  it("hardens a piece that borders claimed ground instead of fading it", () => {
    const { g, guest } = board();
    const grid = g.spaceGrid!;
    guest.position = { x: 450, y: 450 };
    guest.velocity = { x: 230, y: 0 };
    guest.speed = 230;
    const now = simNow();
    tickTrails(g, now);
    guest.position = { x: 450 + TRAIL_STEP + 2, y: 450 };
    const laid = tickTrails(g, now);
    expect(laid).toHaveLength(1);
    const piece = laid[0];
    // Claim everything above the piece's line.
    for (let i = 0; i < grid.cells.length; i++) {
      const row = Math.floor(i / grid.width);
      const y = grid.originY + (row + 0.5) * grid.cellSize;
      if (y < 440 && grid.cells[i] === CellState.ACTIVE) {
        grid.cells[i] = CellState.REMOVED;
        grid.activeCount--;
      }
    }
    expect(expireTrails(g, piece.trailUntil! + 1, callbacks)).toBe(0);
    expect(g.walls.includes(piece)).toBe(true);
    expect(piece.trailUntil).toBeUndefined();
    expect(piece.trailOf).toBeUndefined();
    expect(trailLife(piece, now)).toBe(1);
  });
});

describe("what the trail is to the balls and the fence", () => {
  it("the owner passes back through its own trail; another ball bounces off it", () => {
    const { ctx, g, guest, mine } = board();
    // The owner draws a horizontal trail along y = 450 from x 300 to 560.
    guest.position = { x: 300, y: 450 };
    guest.velocity = { x: 230, y: 0 };
    guest.speed = 230;
    for (let i = 0; i < 140; i++) {
      stepBot(ctx);
    }
    const pieces = trail(g);
    expect(pieces.length).toBeGreaterThanOrEqual(8);
    const crossX = (pieces[3].start.x + pieces[3].end.x) / 2;
    // Turn the owner round and send it straight down across its own line.
    guest.position = { x: crossX, y: 380 };
    guest.velocity = { x: 0, y: 230 };
    guest.speed = 230;
    for (let i = 0; i < 60; i++) {
      stepBot(ctx);
    }
    expect(guest.position.y).toBeGreaterThan(470);
    // The roster ball, sent down across the same line (clear of the owner's
    // new vertical trail at crossX), comes back.
    mine.frozenUntil = undefined;
    mine.position = { x: crossX + 60, y: 380 };
    mine.velocity = { x: 0, y: 230 };
    mine.speed = 230;
    for (let i = 0; i < 60; i++) {
      stepBot(ctx);
    }
    expect(mine.position.y).toBeLessThan(450);
    expect(mine.velocity.y).toBeLessThan(0);
  });

  it("a pocket closed by the trail and one cut captures, and the trail along it hardens", () => {
    const { ctx, g, guest, mine } = board();
    // A vertical trail down the board at x = 300, from the top edge to the bottom.
    guest.position = { x: 300, y: 60 };
    guest.velocity = { x: 0, y: 230 };
    guest.speed = 230;
    for (let i = 0; i < 400; i++) {
      stepBot(ctx);
    }
    const pieces = trail(g);
    expect(pieces.length).toBeGreaterThanOrEqual(30);
    expect(Math.min(...pieces.map(p => Math.min(p.start.y, p.end.y)))).toBeLessThan(90);
    expect(Math.max(...pieces.map(p => Math.max(p.start.y, p.end.y)))).toBeGreaterThan(700);
    // The owner out of the way on the right, the roster ball bottom left.
    guest.position = { x: 700, y: 450 };
    guest.velocity = { x: 230, y: 0 };
    guest.speed = 230;
    guest.trailLast = undefined;
    mine.position = { x: 150, y: 780 };
    // One cut across the left strip at y = 450: it runs from the board's edge to the trail.
    expect(tryCut(ctx, { x: 150, y: 450 }, { x: 1, y: 0 })).toBe(true);
    for (let n = 0; g.activeWalls.length > 0 && n < 3000; n++) {
      stepBot(ctx);
    }
    // The top-left pocket, with no ball in it, is the player's now.
    expect(cellAt(g, 150, 200)).toBe(CellState.REMOVED);
    expect(cellAt(g, 150, 700)).toBe(CellState.ACTIVE);
    expect(cellAt(g, 500, 200)).toBe(CellState.ACTIVE);
    // Five seconds on: the trail along the claimed pocket stands, hardened; the rest is gone.
    for (let i = 0; i < 620; i++) {
      stepBot(ctx);
    }
    const standing = g.walls.filter(w => pieces.includes(w));
    expect(standing.length).toBeGreaterThan(0);
    for (const w of standing) {
      expect(w.trailUntil).toBeUndefined();
      // On the pocket's side of the cut, or touching the cut's own band.
      expect(Math.min(w.start.y, w.end.y)).toBeLessThan(465);
    }
    expect(cellAt(g, 150, 200)).toBe(CellState.REMOVED);
    expect(cellAt(g, 150, 700)).toBe(CellState.ACTIVE);
  });
});
