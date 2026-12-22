/**
 * Maps 10, 11 and 12 (map.yml notes): the three guests' Meets
 * (GUEST_BALLS_PLAN.md). Each pins the shape the notes promise and the guest
 * the map deals, since a map's lesson is its geometry and its line-up.
 */
import { describe, it, expect } from "vitest";
import { LADDER, byLevel } from "./fixtures/maps";
import { getBallType } from "@/lib/ballTypes";
import { briefOf } from "@/ui/game/mapBriefModel";
import type { LevelConfig } from "@/types/level";

type Rect = { id: string; kind: string; shape: string; x: number; y: number; width: number; height: number; brittle?: boolean; breakable?: boolean; bomb?: boolean; hitsToBreak?: number };
const BOARD = { min: 45, max: 855 };
const rects = (map: LevelConfig) => (map.entities ?? []) as unknown as Rect[];

describe("every guest map", () => {
  it.each([10, 11, 12])("map %d deals a guest from the catalogue, and its brief is the guest's", (n) => {
    const map = byLevel(LADDER, n) as LevelConfig;
    const guest = getBallType(map.guest!)!;
    expect(guest, `${map.id} names no guest`).toBeDefined();
    expect(guest.guestOnly).toBe(true);
    expect(briefOf({ ...map, brief: undefined }).action).toBe(map.brief!.action);
    expect(map.maxBalls).toBe(2);
    expect(map.points).toBeGreaterThanOrEqual((byLevel(LADDER, n - 1) as LevelConfig).points ?? 0);
  });

  it("deals each guest once on the ladder, in the order they were built", () => {
    const dealt = LADDER.filter(l => l.guest).map(l => [l.level, l.guest]);
    expect(dealt).toEqual([[10, "payload"], [11, "plow"], [12, "trailblazer"]]);
  });
});

describe("map 10, Hotfix: MEET the Payload", () => {
  const map = byLevel(LADDER, 10) as LevelConfig;
  const ents = rects(map);

  it("is a slab wall down the middle, four hits a slab, with a column of six bricks twelve behind it", () => {
    const slabs = ents.filter(e => e.breakable && !e.brittle).sort((a, b) => a.y - b.y);
    expect(slabs).toHaveLength(3);
    expect(slabs[0].y).toBe(BOARD.min);
    expect(slabs[2].y + slabs[2].height).toBe(BOARD.max);
    for (let i = 0; i < slabs.length; i++) {
      expect(slabs[i].x).toBe(437);
      expect(slabs[i].hitsToBreak).toBe(4);
      expect(slabs[i].bomb).toBe(false);
      if (i > 0) {
        expect(slabs[i].y - (slabs[i - 1].y + slabs[i - 1].height)).toBe(12);
      }
    }
    const bricks = ents.filter(e => e.brittle).sort((a, b) => a.y - b.y);
    expect(bricks).toHaveLength(6);
    for (const b of bricks) {
      expect(b.x).toBe(463 + 12);
      expect(b.bomb).toBeUndefined();
    }
    // The column is within the Payload's reach from a pocket pressed to the
    // wall's other face: the pocket's centre a half-width back, the wall, the gap.
    const reach = getBallType("payload")!.blastRadius!;
    const centre = { x: 437 - 30, y: 450 };
    for (const b of bricks) {
      const nearest = { x: b.x, y: Math.max(b.y, Math.min(b.y + b.height, centre.y)) };
      expect(Math.hypot(nearest.x - centre.x, nearest.y - centre.y)).toBeLessThan(reach);
    }
  });

  it("asks for five of the six bricks, in fifty seconds, with no bombs dealt", () => {
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 5, of: "shards" }]);
    expect(map.timeLimit).toBe(50);
    expect(map.shardBombChance).toBe(0);
    expect(map.brief).toEqual({ action: "lockBlast", how: "fenceIn" });
  });
});

describe("map 11, Bulldozer: MEET the Plow", () => {
  const map = byLevel(LADDER, 11) as LevelConfig;
  const ents = rects(map);

  it("is map 7's wall with its doorway plugged seven bricks deep", () => {
    const jambs = ents.filter(e => e.id.startsWith("jamb-")).sort((a, b) => a.y - b.y);
    expect(jambs).toHaveLength(2);
    expect(jambs[0].y).toBe(BOARD.min);
    expect(jambs[1].y + jambs[1].height).toBe(BOARD.max);
    const gapTop = jambs[0].y + jambs[0].height, gapBottom = jambs[1].y;
    expect(gapBottom - gapTop).toBe(120);
    const bricks = ents.filter(e => e.brittle);
    expect(bricks).toHaveLength(28);
    const columns = [...new Set(bricks.map(b => b.x))].sort((a, b) => a - b);
    expect(columns).toEqual([257, 317, 377, 437, 497, 557, 617]);
    // Touching columns, four rows filling the gap to within the gap rule.
    expect(columns[1] - columns[0]).toBe(60);
    const rows = [...new Set(bricks.map(b => b.y))].sort((a, b) => a - b);
    expect(rows).toHaveLength(4);
    expect(rows[0] - gapTop).toBeLessThanOrEqual(12);
    expect(gapBottom - (rows[3] + 22)).toBeLessThanOrEqual(12);
  });

  // Ten of twelve was won with no fence drawn at all in 72% of deals.
  it("asks for 25 of the 28, in thirty seconds", () => {
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 25, of: "shards" }]);
    expect(map.timeLimit).toBe(30);
    expect(map.brief).toEqual({ action: "plowThrough", how: "fenceDown" });
  });
});

describe("map 12, Tracer: MEET the Trailblazer", () => {
  const map = byLevel(LADDER, 12) as LevelConfig;
  const ents = rects(map);

  it("is a wide board with two lips, seven fences in the toolbox and 80% to claim", () => {
    expect(ents).toHaveLength(2);
    for (const e of ents) {
      expect(e.breakable).toBeUndefined();
      expect(e.brittle).toBeUndefined();
      expect(e.width).toBe(160);
    }
    expect(ents.some(e => e.x === BOARD.min)).toBe(true);
    expect(ents.some(e => e.x + e.width === BOARD.max)).toBe(true);
    expect(map.fenceBudget).toBeUndefined();
    expect(map.toolbox).toEqual([{ tool: "standard", count: 7 }]);
    // `threshold` is the space that may be LEFT: 20 is 80% claimed (was 45, 55% claimed).
    expect(map.win?.require).toEqual([{ kind: "space", threshold: 20 }]);
    expect(map.timeLimit).toBe(45);
    expect(map.brief).toEqual({ action: "layTrail", how: "fenceDown" });
  });
});
