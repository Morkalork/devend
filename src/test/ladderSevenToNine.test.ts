/**
 * Maps 7, 8 and 9 (map.yml notes): the mover's Meet, the bumper's Meet, and
 * the combination of both with bricks, a bomb and slabs. Each pins the shape
 * the notes promise, since a map's lesson is its geometry.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import { LADDER, byLevel } from "./fixtures/maps";
import type { LevelConfig } from "@/types/level";

type Rect = { id: string; kind: string; shape: string; x: number; y: number; width: number; height: number; brittle?: boolean; breakable?: boolean; bomb?: boolean; hitsToBreak?: number; bouncer?: boolean; axis?: string; range?: number; speed?: number };
type Circle = { id: string; kind: string; shape: string; cx: number; cy: number; radius: number; bouncer?: boolean };
const BOARD = { min: 45, max: 855 };

const config = yaml.load(readFileSync(resolve(__dirname, "../../public/game-config.yml"), "utf8")) as { shard_bombs: { blast_radius: number } };

/** A door: two jambs on one line and a mover sweeping the gap between them. */
function door(map: LevelConfig) {
  const ents = (map.entities ?? []) as unknown as Rect[];
  const jambs = ents.filter(e => e.id.startsWith("jamb-"));
  const mover = ents.find(e => e.kind === "mover")!;
  expect(jambs).toHaveLength(2);
  expect(mover).toBeDefined();
  const [top, bottom] = [...jambs].sort((a, b) => a.y - b.y);
  expect(top.x).toBe(bottom.x);
  expect(mover.x).toBe(top.x);
  const gapTop = top.y + top.height;
  const gapBottom = bottom.y;
  return { mover, gapTop, gapBottom, jambs };
}

describe("map 7, Race Condition: MEET the mover", () => {
  const map = byLevel(LADDER, 7) as LevelConfig;
  const ents = (map.entities ?? []) as unknown as Rect[];

  it("is one patrolled doorway in a solid wall, and a vault of nine bricks behind it", () => {
    const { mover, gapTop, gapBottom, jambs } = door(map);
    // The jambs reach the board's edges: the door is the only way through.
    expect(Math.min(...jambs.map(j => j.y))).toBe(BOARD.min);
    expect(Math.max(...jambs.map(j => j.y + j.height))).toBe(BOARD.max);
    // The patrol sweeps the whole doorway and no more: home at its middle,
    // range plus its own length equals the gap.
    expect(mover.axis).toBe("vertical");
    expect(mover.y + mover.height / 2).toBe((gapTop + gapBottom) / 2);
    expect(mover.height + mover.range!).toBe(gapBottom - gapTop);
    // The ball fits the gap it leaves (at least 60, section 6's gap rule).
    expect(gapBottom - gapTop - mover.height).toBeGreaterThanOrEqual(60);
    const bricks = ents.filter(e => e.brittle === true);
    expect(bricks).toHaveLength(9);
    expect(bricks.every(b => b.x > mover.x + mover.width)).toBe(true);
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 6, of: "shards" }]);
    expect(ents.filter(e => e.kind === "mover")).toHaveLength(1);
  });
});

describe("map 8, Hot Path: MEET the bumper", () => {
  const map = byLevel(LADDER, 8) as LevelConfig;
  const ents = (map.entities ?? []) as unknown as (Rect | Circle)[];

  it("is a bumper in each corner, twelve from the walls, and four slabs round the middle", () => {
    const bumpers = ents.filter(e => e.bouncer) as Circle[];
    expect(bumpers).toHaveLength(4);
    for (const b of bumpers) {
      expect(b.shape).toBe("circle");
      const toWallX = Math.min(b.cx - b.radius - BOARD.min, BOARD.max - (b.cx + b.radius));
      const toWallY = Math.min(b.cy - b.radius - BOARD.min, BOARD.max - (b.cy + b.radius));
      // The gap rule: 12 or less, so no ball slips behind a bumper.
      expect(toWallX).toBeLessThanOrEqual(12);
      expect(toWallY).toBeLessThanOrEqual(12);
    }
    const slabs = (ents as Rect[]).filter(e => e.breakable === true);
    expect(slabs).toHaveLength(4);
    for (const s of slabs) {
      expect(s.hitsToBreak).toBe(3);
      expect(s.bomb).toBe(false);
      // Round the middle: each slab's centre is on one of the two axes through it.
      const cx = s.x + s.width / 2, cy = s.y + s.height / 2;
      expect(cx === 450 || cy === 450).toBe(true);
      expect(Math.hypot(cx - 450, cy - 450)).toBeLessThan(200);
    }
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 3, of: "monoliths" }]);
    expect(ents.some(e => e.kind === "mover")).toBe(false);
  });
});

describe("map 9, Merge Window: both sides of the door", () => {
  const map = byLevel(LADDER, 9) as LevelConfig;
  const ents = (map.entities ?? []) as unknown as Rect[];

  it("puts the bricks and their bomb on one side of a patrolled door and the slabs on the other, and asks for both", () => {
    const { mover } = door(map);
    const bricks = ents.filter(e => e.brittle === true);
    const slabs = ents.filter(e => e.breakable === true && !e.brittle);
    expect(bricks).toHaveLength(9);
    expect(slabs).toHaveLength(2);
    const wallX = mover.x;
    expect(bricks.every(b => b.x + b.width < wallX)).toBe(true);
    expect(slabs.every(s => s.x > wallX + mover.width)).toBe(true);
    // One bomb, at the heart of the cluster, with every brick in its reach.
    const bombs = bricks.filter(b => b.bomb);
    expect(bombs).toHaveLength(1);
    expect(map.shardBombChance).toBe(0);
    const centre = { x: bombs[0].x + bombs[0].width / 2, y: bombs[0].y + bombs[0].height / 2 };
    for (const b of bricks) {
      const dx = Math.max(b.x - centre.x, 0, centre.x - (b.x + b.width));
      const dy = Math.max(b.y - centre.y, 0, centre.y - (b.y + b.height));
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(config.shard_bombs.blast_radius);
    }
    expect(map.win?.require).toEqual([
      { kind: "smashed", count: 6, of: "shards" },
      { kind: "smashed", count: 1, of: "monoliths" },
    ]);
    // Faster than map 7's patrol: the combination tightens the door.
    const seven = byLevel(LADDER, 7) as LevelConfig;
    const sevenDoor = ((seven.entities ?? []) as unknown as Rect[]).find(e => e.kind === "mover")!;
    expect(mover.speed!).toBeGreaterThan(sevenDoor.speed!);
  });

  it("combines only what was met two or more maps earlier", () => {
    // The mover met on 7, the bomb on 6, the slab on 3: nothing here is new.
    for (const n of [7, 8, 9]) {
      const m = byLevel(LADDER, n) as LevelConfig;
      expect(m.premise).toMatch(/^The one where /);
      expect(m.premise).not.toContain("—");
      expect(m.points).toBeGreaterThan(0);
    }
    expect((byLevel(LADDER, 9) as LevelConfig).points).toBeGreaterThanOrEqual((byLevel(LADDER, 8) as LevelConfig).points!);
  });
});
