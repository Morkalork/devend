/**
 * A bomb blast taking a bite out of the board (physics/blastCarve.ts):
 * "make them able to blast holes in walls. Also, from now on, a locked off
 * area is considered one big wall, so blowing up part of it takes a chunk of
 * it." Walls means fences AND the map's own walls; a locked off area means any
 * captured ground.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";
import { createInitialGameData } from "@/lib/initGame";
import { DEFAULT_MODIFIERS } from "@/hooks/useActiveModifiers";
import { carveBlast, carvableObstacles } from "@/lib/physics/blastCarve";
import { CellState, getRemainingPercent, rasterizeCutToGrid, sealPolygonToGrid, worldToGridIndex } from "@/lib/spaceGrid";
import { pointInPolygon, polygonCentroid, pointToSegmentDistance } from "@/lib/polygon";
import { resetMapIds } from "@/lib/gameUtils";
import { DEFAULT_SHARD_BOMB_CONFIG } from "@/lib/bombCore";
import { processDestroysFn, registerObjectHit } from "@/lib/physics/destructibles";
import { setRunSeedText } from "@/lib/runRng";
import type { LevelData, LevelConfig } from "@/types/level";
import type { CanvasGameState } from "@/types/gameState";
import { createWallsFromPolygon, type Wall } from "@/lib/wallGeometry";

const read = (p: string) => readFileSync(p, "utf8");
const LEVELS = (yaml.load(read("public/maps-archive.yml")) as LevelData).levels;

function build(n: number): CanvasGameState {
  resetMapIds();
  const level = LEVELS.find(l => l.level === n) as LevelConfig;
  const game = createInitialGameData(level, level.level, DEFAULT_MODIFIERS) as unknown as CanvasGameState;
  const g = game as unknown as Record<string, unknown>;
  for (const k of ["objectDebris", "pendingDestroys", "deliveryBoxes", "launchers", "phasingObjects"]) g[k] ??= [];
  for (const b of game.balls) { b.state = "active"; b.speed = 200; }
  return game;
}

/** A fence the player drew, rasterized into the grid as a real cut is. */
function fence(game: CanvasGameState, x1: number, y1: number, x2: number, y2: number): Wall {
  const w: Wall = { id: `wall-test-${x1}-${y1}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 6, createdAt: 1, fenceTypeId: "standard" };
  w.rasterCells = rasterizeCutToGrid(game.spaceGrid!, w.start, w.end, 6);
  game.walls = [...game.walls, w];
  return w;
}

/** Claim every live cell right of `x`, as a capture would; put the balls left of it. */
function claimRightOf(game: CanvasGameState, x: number) {
  const grid = game.spaceGrid!;
  for (let i = 0; i < grid.cells.length; i++) {
    const col = i % grid.width;
    const cx = grid.originX + (col + 0.5) * grid.cellSize;
    if (cx > x && grid.cells[i] === CellState.ACTIVE) { grid.cells[i] = CellState.REMOVED; grid.activeCount--; }
  }
  game.balls.forEach((b, i) => { b.position = { x: 150, y: 200 + i * 60 }; });
}

const cellAt = (game: CanvasGameState, x: number, y: number) => game.spaceGrid!.cells[worldToGridIndex(game.spaceGrid!, x, y)];

describe("the blast reaches further", () => {
  it("is 100 now", () => {
    expect(DEFAULT_SHARD_BOMB_CONFIG.blastRadius).toBe(100);
    expect(read("public/game-config.yml")).toMatch(/\n\s+blast_radius: 100\n/);
  });

  it("and every bomb carves as it goes up, a shard's or a slab's", () => {
    const src = read("src/lib/physics/destructibles.ts");
    expect(src).toContain("const blast = d.shardBomb ? game.shardBombBlast : d.bomb ? game.boxBombBlast : null;");
    expect(src).toContain("opened += carveBlast(game, c, blast.radius).opened;");
  });
});

describe("a fence in the blast", () => {
  it("is cut in two, and nothing of it is left inside the hole", () => {
    const game = build(1);
    const f = fence(game, 200, 450, 700, 450);
    const r = carveBlast(game, { x: 450, y: 450 }, 100);
    expect(r.fencesCut).toBe(1);
    expect(game.walls.includes(f)).toBe(false);
    const pieces = game.walls.filter(w => w.start.y === 450 && w.end.y === 450 && !w.id.startsWith("obstacle-") && !w.id.startsWith("board-"));
    expect(pieces).toHaveLength(2);
    for (const p of pieces) {
      expect(pointToSegmentDistance({ x: 450, y: 450 }, p.start, p.end)).toBeGreaterThan(95);
      expect(p.id).not.toBe(f.id);
    }
  });

  it("gives back the fence's band inside the hole", () => {
    const game = build(1);
    fence(game, 200, 450, 700, 450);
    expect(cellAt(game, 450, 450)).toBe(CellState.REMOVED);
    carveBlast(game, { x: 450, y: 450 }, 100);
    expect(cellAt(game, 450, 450)).toBe(CellState.ACTIVE);
  });
});

describe("a map wall in the blast", () => {
  it("loses the part inside the circle, and keeps the rest as solids with walls of their own", () => {
    const game = build(10);
    const pillar = carvableObstacles(game).find(o => o.id === "pillar")!;
    expect(pillar).toBeTruthy();
    const c = polygonCentroid(pillar.polygon);
    // Blast centred off the pillar's middle, so a piece of it survives.
    const at = { x: c.x + 60, y: c.y };
    const r = carveBlast(game, at, 60);
    expect(r.wallsCarved).toBe(1);
    expect(game.obstaclePolygons.includes(pillar.polygon)).toBe(false);
    expect(game.walls.some(w => w.id.startsWith("obstacle-pillar-edge-"))).toBe(false);
    const pieces = game.stackObjects.filter(s => s.id.startsWith("pillar~b"));
    expect(pieces.length).toBeGreaterThan(0);
    for (const p of pieces) {
      expect(game.obstaclePolygons).toContain(p.polygon);
      expect(game.walls.some(w => w.id === `obstacle-${p.id}-edge-0`)).toBe(true);
      // Nothing of a piece stands inside the blast.
      for (const v of p.polygon.vertices) expect(Math.hypot(v.x - at.x, v.y - at.y)).toBeGreaterThan(59);
    }
    // The renderers' obstacle caches are told.
    expect(game.obstacleVersion).toBe(1);
  });

  it("never touches the board's edge, a destructible or a mirror", () => {
    const game = build(13);
    const before = { mirrors: game.mirrorPolygons.length, board: game.walls.filter(w => w.id.startsWith("board-")).length };
    const m = game.mirrorPolygons[0];
    carveBlast(game, polygonCentroid(m), 120);
    expect(game.mirrorPolygons).toHaveLength(before.mirrors);
    expect(game.mirrorPolygons[0]).toBe(m);
    expect(game.walls.filter(w => w.id.startsWith("board-")).length).toBe(before.board);
    const ids = carvableObstacles(build(7)).map(o => o.id);
    expect(ids.some(id => id.startsWith("chest") || id.startsWith("partition"))).toBe(false);
  });
});

describe("claimed ground is one big wall", () => {
  it("a blast through the fence opens a chunk of it, which counts against the cleared %", () => {
    const game = build(1);
    fence(game, 450, 45, 450, 855);
    claimRightOf(game, 452);
    const before = getRemainingPercent(game.spaceGrid!);
    expect(cellAt(game, 500, 450)).toBe(CellState.REMOVED);
    const r = carveBlast(game, { x: 450, y: 450 }, 100);
    expect(r.opened).toBeGreaterThan(0);
    expect(cellAt(game, 500, 450)).toBe(CellState.ACTIVE);
    // Cleared ground handed back: the remaining % went UP.
    expect(getRemainingPercent(game.spaceGrid!)).toBeGreaterThan(before);
  });

  it("and the hole in it has sides: the crater's edge is walled where claimed ground goes on", () => {
    const game = build(1);
    fence(game, 450, 45, 450, 855);
    claimRightOf(game, 452);
    const r = carveBlast(game, { x: 450, y: 450 }, 100);
    expect(r.rimWalls).toBeGreaterThan(0);
    const rims = game.walls.slice(-r.rimWalls);
    for (const w of rims) {
      const mx = (w.start.x + w.end.x) / 2, my = (w.start.y + w.end.y) / 2;
      // On the circle, and only on the claimed side of the old fence.
      expect(Math.hypot(mx - 450, my - 450)).toBeGreaterThan(95);
      expect(mx).toBeGreaterThan(450);
    }
  });

  it("and those sides are one thick border, not scraps: every point of the claimed arc has a rim wall", () => {
    // Reported from the Monolith: the craters in claimed ground showed no
    // border. The rim was laid in scraps, because each step's ground test
    // sampled 9 px off a circle biting 15 px cells (the sample fell in a
    // reopened cell just outside the edge) and read the rim walls already laid
    // as holding the next step's sample.
    for (const [cx, cy, radius] of [[450, 440, 70], [430, 480, 60], [450, 450, 90], [440, 420, 50]] as const) {
      const game = build(1);
      fence(game, 450, 45, 450, 855);
      claimRightOf(game, 452);
      carveBlast(game, { x: cx, y: cy }, radius);
      const rims = game.walls.filter(w => w.cutId && !w.isObstacleBoundary);
      const gaps: number[] = [];
      for (let deg = 0; deg < 360; deg += 3) {
        const a = deg * Math.PI / 180;
        const p = { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
        // The arc on the claimed side, clear of where it meets the old fence
        // (the circles sit in the door gap, clear of the jambs: a solid's side
        // is held ground, which the rim does not run along).
        if (p.x < 452 + 12) continue;
        if (!rims.some(w => pointToSegmentDistance(p, w.start, w.end) <= 5)) gaps.push(deg);
      }
      expect(gaps, `blast at ${cx},${cy} r${radius}: unwalled degrees`).toEqual([]);
    }
  });

  it("and the rim runs on to a pillar's corner: no gap beside a solid standing across the edge", () => {
    // The jambs (437..463 wide) stand in the claimed side. A crater whose edge
    // passes a cell from a jamb used to stop short of it, because the ground
    // beside a solid is held by its own wall and never read as claimed.
    for (const [cx, cy, radius] of [[450, 282, 70], [440, 400, 50], [450, 450, 100]] as const) {
      const game = build(1);
      fence(game, 450, 45, 450, 855);
      claimRightOf(game, 452);
      const carved = carveBlast(game, { x: cx, y: cy }, radius);
      const rims = game.walls.filter(w => w.cutId && !w.isObstacleBoundary);
      const solids = game.walls.filter(w => w.isObstacleBoundary);
      const gaps: number[] = [];
      for (let deg = 0; deg < 360; deg += 3) {
        const a = deg * Math.PI / 180;
        const p = { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
        if (p.x < 452 + 12) continue;
        // A rim wall, or the pillar's own wall where the circle runs into it.
        const walled = rims.some(w => pointToSegmentDistance(p, w.start, w.end) <= 5)
          || solids.some(w => pointToSegmentDistance(p, w.start, w.end) <= 8);
        if (!walled) gaps.push(deg);
      }
      expect(gaps, `blast at ${cx},${cy} r${radius}: unwalled degrees`).toEqual([]);
      // And no rim doubles the carved jamb's new face, which runs along the circle itself.
      const carvedFaces = solids.filter(w => Math.abs(Math.hypot((w.start.x + w.end.x) / 2 - cx, (w.start.y + w.end.y) / 2 - cy) - radius) < 3);
      if (carved.wallsCarved > 0) expect(carvedFaces.length).toBeGreaterThan(0);
      for (const r of rims) {
        const m = { x: (r.start.x + r.end.x) / 2, y: (r.start.y + r.end.y) / 2 };
        expect(carvedFaces.some(f => pointToSegmentDistance(m, f.start, f.end) <= 2), `rim at ${m.x.toFixed(0)},${m.y.toFixed(0)} doubles a carved face`).toBe(false);
      }
    }
  });

  it("and on to a breakable slab's corner: no gap beside a slab standing across the edge", () => {
    // A three-hit slab in the claimed side, sealed into the grid and walled as
    // initGame does, with the crater's edge running through it.
    for (const [cx, cy, radius] of [[450, 450, 100], [450, 430, 90], [445, 470, 80]] as const) {
      const game = build(1);
      fence(game, 450, 45, 450, 855);
      claimRightOf(game, 452);
      const slab = { vertices: [{ x: 535, y: 400 }, { x: 561, y: 400 }, { x: 561, y: 500 }, { x: 535, y: 500 }] };
      game.obstaclePolygons = [...game.obstaclePolygons, slab];
      game.walls = [...game.walls, ...createWallsFromPolygon(slab, "obstacle-slab-x")];
      sealPolygonToGrid(game.spaceGrid!, slab);
      game.destructibles = [...game.destructibles, { id: "slab-x", kind: "breakable", hits: 0, maxHits: 3, lastHitAt: 0, destroyed: false, obstaclePolygon: slab }];
      carveBlast(game, { x: cx, y: cy }, radius);
      const rims = game.walls.filter(w => w.cutId && !w.isObstacleBoundary);
      const gaps: number[] = [];
      for (let deg = 0; deg < 360; deg += 3) {
        const a = deg * Math.PI / 180;
        const p = { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
        if (p.x < 452 + 12) continue;
        // Inside the slab the rim runs through it (breakableBorderingClaimed);
        // right at its faces its own walls stand. Everywhere else: a rim wall.
        const inSlab = pointInPolygon(p, slab) || slab.vertices.some((v, i) => pointToSegmentDistance(p, v, slab.vertices[(i + 1) % 4]) <= 4);
        if (inSlab) continue;
        if (!rims.some(w => pointToSegmentDistance(p, w.start, w.end) <= 5)) gaps.push(deg);
      }
      expect(gaps, `blast at ${cx},${cy} r${radius}: unwalled degrees`).toEqual([]);
    }
  });

  it("and on to a brittle brick's corner: no gap beside a brick standing across the edge", () => {
    // A one-touch brick in the claimed side: walled for the ball as initGame
    // does (brittle edges) but never sealed into the grid, with the crater's
    // edge running through it or along its face.
    for (const [cx, cy, radius] of [[450, 450, 100], [450, 430, 90], [445, 470, 80], [440, 445, 85], [500, 300, 100], [500, 550, 100]] as const) {
      const game = build(1);
      fence(game, 450, 45, 450, 855);
      claimRightOf(game, 452);
      const brick = { vertices: [{ x: 535, y: 410 }, { x: 585, y: 410 }, { x: 585, y: 440 }, { x: 535, y: 440 }] };
      game.obstaclePolygons = [...game.obstaclePolygons, brick];
      const edges = createWallsFromPolygon(brick, "obstacle-brick-x");
      for (const w of edges) w.brittle = true;
      game.walls = [...game.walls, ...edges];
      game.destructibles = [...game.destructibles, { id: "brick-x", kind: "breakable", hits: 0, maxHits: 1, lastHitAt: 0, destroyed: false, brittle: true, obstaclePolygon: brick }];
      carveBlast(game, { x: cx, y: cy }, radius);
      const rims = game.walls.filter(w => w.cutId && !w.isObstacleBoundary);
      const solids = game.walls.filter(w => w.isObstacleBoundary && !w.brittle);
      const gaps: number[] = [];
      for (let deg = 0; deg < 360; deg += 3) {
        const a = deg * Math.PI / 180;
        const p = { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
        if (p.x < 452 + 12) continue;
        const inBrick = pointInPolygon(p, brick) || brick.vertices.some((v, i) => pointToSegmentDistance(p, v, brick.vertices[(i + 1) % 4]) <= 4);
        if (inBrick) continue;
        // A rim wall, or a jamb's own wall where the circle runs into one.
        const walled = rims.some(w => pointToSegmentDistance(p, w.start, w.end) <= 5)
          || solids.some(w => pointToSegmentDistance(p, w.start, w.end) <= 8);
        if (!walled) gaps.push(deg);
      }
      expect(gaps, `blast at ${cx},${cy} r${radius}: unwalled degrees`).toEqual([]);
    }
  });

  it("and meets the cut fence: no gap between the fence's end and the rim's", () => {
    // The band beside the surviving fence piece is held ground and never read
    // as claimed, so the rim used to stop a cell short of the fence, a strip
    // a ball could follow into the claimed ground beside it.
    for (const [cx, cy, radius] of [[450, 450, 100], [500, 300, 100], [480, 470, 80], [430, 440, 60]] as const) {
      const game = build(1);
      fence(game, 450, 45, 450, 855);
      claimRightOf(game, 452);
      carveBlast(game, { x: cx, y: cy }, radius);
      // A rim wall, or a jamb's own wall where the circle meets the fence under one.
      const closers = game.walls.filter(w => (w.cutId && !w.isObstacleBoundary) || w.isObstacleBoundary);
      const pieces = game.walls.filter(w => w.fenceTypeId && !w.cutId && w.start.x === 450 && w.end.x === 450);
      const ends = pieces.flatMap(w => [w.start, w.end]).filter(p => Math.abs(Math.hypot(p.x - cx, p.y - cy) - radius) < 1);
      expect(ends.length).toBeGreaterThan(0);
      for (const e of ends) {
        const nearest = Math.min(...closers.map(w => pointToSegmentDistance(e, w.start, w.end)));
        expect(nearest, `blast at ${cx},${cy} r${radius}: fence end ${e.x},${e.y.toFixed(0)}`).toBeLessThanOrEqual(game.spaceGrid!.cellSize);
      }
    }
  });

  it("and on to the board's edge: no gap along the frame where the crater touches it", () => {
    // Claimed ground against the board's right edge and top (the board runs
    // 45..855); craters through the fence at x = 780 that run out over the frame.
    for (const [cx, cy, radius] of [[815, 450, 100], [795, 300, 80], [815, 120, 90], [830, 700, 60]] as const) {
      const game = build(1);
      fence(game, 780, 45, 780, 855);
      claimRightOf(game, 782);
      const xs = game.boardPolygon!.vertices.map(v => v.x), ys = game.boardPolygon!.vertices.map(v => v.y);
      const right = Math.max(...xs), top = Math.min(...ys);
      carveBlast(game, { x: cx, y: cy }, radius);
      const rims = game.walls.filter(w => w.cutId && !w.isObstacleBoundary);
      const solids = game.walls.filter(w => w.isObstacleBoundary);
      const gaps: number[] = [];
      for (let deg = 0; deg < 360; deg += 3) {
        const a = deg * Math.PI / 180;
        const p = { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
        if (p.x < 782 + 12) continue;
        // On the frame the frame stands, and under the nook's lip its own
        // wall; everywhere else on the claimed side a rim.
        if (p.x > right - 8 || p.y < top + 8) continue;
        const walled = rims.some(w => pointToSegmentDistance(p, w.start, w.end) <= 5)
          || solids.some(w => pointToSegmentDistance(p, w.start, w.end) <= 8);
        if (!walled) gaps.push(deg);
      }
      expect(gaps, `blast at ${cx},${cy} r${radius}: unwalled degrees`).toEqual([]);
    }
  });

  it("a chunk blown out with no way in closes straight back up", () => {
    const game = build(1);
    fence(game, 450, 45, 450, 855);
    claimRightOf(game, 452);
    const before = game.spaceGrid!.activeCount;
    const r = carveBlast(game, { x: 700, y: 450 }, 100);
    expect(cellAt(game, 700, 450)).toBe(CellState.REMOVED);
    expect(game.spaceGrid!.activeCount).toBe(before);
    expect(r.rimWalls).toBe(0);
  });

  it("a map wall's footprint is new ground, not ground the player lost", () => {
    const game = build(10);
    const pillar = carvableObstacles(game).find(o => o.id === "pillar")!;
    const initial = game.spaceGrid!.initialActiveCount;
    carveBlast(game, polygonCentroid(pillar.polygon), 80);
    expect(game.spaceGrid!.initialActiveCount).toBeGreaterThan(initial);
  });

  it("never hands back a gate's sealed ground", () => {
    const game = build(8);
    const gate = game.destructibles.find(d => (d.sealedCells?.length ?? 0) > 0)!;
    expect(gate).toBeTruthy();
    const i = gate.sealedCells![Math.floor(gate.sealedCells!.length / 2)];
    const grid = game.spaceGrid!;
    const col = i % grid.width, row = (i - col) / grid.width;
    const p = { x: grid.originX + (col + 0.5) * grid.cellSize, y: grid.originY + (row + 0.5) * grid.cellSize };
    carveBlast(game, p, 100);
    for (const s of gate.sealedCells!) expect(grid.cells[s]).toBe(CellState.REMOVED);
  });

  it("solids next to the hole keep their seal in the grid", () => {
    const game = build(13);
    const m = game.mirrorPolygons[0];
    carveBlast(game, polygonCentroid(m), 120);
    const grid = game.spaceGrid!;
    for (const v of m.vertices) {
      const i = worldToGridIndex(grid, v.x, v.y);
      if (i >= 0 && pointInPolygon(v, game.boardPolygon!)) expect(grid.cells[i]).toBe(CellState.REMOVED);
    }
  });
});

describe("both phones carve the same board", () => {
  it("the same blast on the same board gives the same walls and the same ground", () => {
    const once = () => {
      const game = build(10);
      fence(game, 200, 300, 700, 300);
      carveBlast(game, { x: 430, y: 330 }, 100);
      return {
        walls: game.walls.map(w => `${w.id}:${w.start.x.toFixed(3)},${w.start.y.toFixed(3)}-${w.end.x.toFixed(3)},${w.end.y.toFixed(3)}`),
        cells: Array.from(game.spaceGrid!.cells).join(""),
      };
    };
    expect(once()).toEqual(once());
  });
});

describe("the claimed area stays claimed when the hole does not open", () => {
  // Found in a real build: a bomb beside the player's fence, its crater on the
  // claimed side too narrow to reach, so the crater closed back up - but the
  // fence stayed cut, and the bricks the blast broke a frame later handed back
  // their "shadow" through the gap: the WHOLE claimed side came back live.
  it.each(["s1", "s2", "s3"])("the bomb, then its neighbours a frame later (seed %s)", (seed) => {
    setRunSeedText(seed);
    try {
      const game = build(6);
      const g = game as unknown as Record<string, unknown>;
      for (const k of ["fallingObjects"]) g[k] ??= [];
      g.assimilations = new Map(); g.breakBonus = 0; g.breakMultiplier = 1; g.objectivesBroken = 0;
      game.shardBombBlast = { radius: 100, damage: 1.5, ballBoost: 1.5 };
      for (const b of game.balls) b.position = { x: 120, y: 820 };
      const bomb = game.destructibles.find(d => d.id === "tooth-r2b")!;
      bomb.shardBomb = true;
      const X = polygonCentroid(bomb.obstaclePolygon!).x + 40;
      fence(game, X, 45, X, 855);
      const grid = game.spaceGrid!;
      let claimed = 0;
      for (let i = 0; i < grid.cells.length; i++) {
        const x = grid.originX + ((i % grid.width) + 0.5) * grid.cellSize;
        if (x > X && grid.cells[i] === CellState.ACTIVE) { grid.cells[i] = CellState.REMOVED; grid.activeCount--; claimed++; }
      }
      registerObjectHit(game, bomb, "b1", 10_000, 1);
      for (let f = 0; f < 4; f++) processDestroysFn(game, { repaintRegionCanvas: () => {}, setRemainingPercent: () => {} }, 6);
      let live = 0;
      for (let i = 0; i < grid.cells.length; i++) {
        const x = grid.originX + ((i % grid.width) + 0.5) * grid.cellSize;
        if (x > X + 8 && grid.cells[i] === CellState.ACTIVE) live++;
      }
      // At most the crater's own chunk comes back; never the claimed side.
      expect(live).toBeLessThan(claimed * 0.05);
    } finally {
      setRunSeedText(null);
    }
  });
});

describe("a brick straddling the crater's edge", () => {
  it("does not leave a gap in the rim for the claimed ground to flood through when it breaks", () => {
    const game = build(1);
    const g = game as unknown as Record<string, unknown>;
    g.fallingObjects ??= []; g.assimilations = new Map(); g.breakBonus = 0; g.breakMultiplier = 1; g.objectivesBroken = 0;
    fence(game, 450, 45, 450, 855);
    claimRightOf(game, 452);
    // A one-touch brick sitting across the crater's edge on the claimed side.
    const brick = { vertices: [{ x: 546, y: 425 }, { x: 562, y: 425 }, { x: 562, y: 475 }, { x: 546, y: 475 }] };
    game.obstaclePolygons = [...game.obstaclePolygons, brick];
    game.destructibles = [...game.destructibles, { id: "brick-x", kind: "breakable", hits: 0, maxHits: 1, lastHitAt: 0, destroyed: false, brittle: true, obstaclePolygon: brick }];
    const grid = game.spaceGrid!;
    const claimedBefore = grid.cells.length - grid.activeCount;
    carveBlast(game, { x: 450, y: 450 }, 100);
    registerObjectHit(game, game.destructibles.find(d => d.id === "brick-x")!, "b1", 10_000, 1);
    processDestroysFn(game, { repaintRegionCanvas: () => {}, setRemainingPercent: () => {} }, 1);
    let live = 0;
    for (let i = 0; i < grid.cells.length; i++) {
      const col = i % grid.width, row = (i - col) / grid.width;
      const x = grid.originX + (col + 0.5) * grid.cellSize, y = grid.originY + (row + 0.5) * grid.cellSize;
      if (x > 452 && Math.hypot(x - 450, y - 450) > 130 && grid.cells[i] === CellState.ACTIVE) live++;
    }
    // Beyond the crater and the brick, the claimed side is still claimed.
    expect(live).toBeLessThan(claimedBefore * 0.02);
  });
});
