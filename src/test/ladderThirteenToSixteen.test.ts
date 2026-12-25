/**
 * Maps 13 to 16 (map.yml notes): the regrowing brick, the one-way membrane,
 * the hatching brick and the tipping room, each the only new thing on its
 * map. Each pins the shape the notes promise and the brief it shows.
 */
import { describe, it, expect } from "vitest";
import { LADDER, byLevel } from "./fixtures/maps";
import { briefOf } from "@/ui/game/mapBriefModel";
import { toolboxProblems } from "@/lib/toolbox";
import { mutatorById } from "@/lib/mapMutators";
import { normaliseGravity } from "@/lib/physics/gravity";
import type { LevelConfig } from "@/types/level";

type Rect = { id: string; kind: string; shape: string; x: number; y: number; width: number; height: number; brittle?: boolean; regrow?: number; hatch?: string; oneWay?: string };

const rects = (map: LevelConfig) => (map.entities ?? []) as unknown as Rect[];
const bricks = (map: LevelConfig) => rects(map).filter(e => e.brittle);
const smashed = (map: LevelConfig) => map.win!.require.find(c => c.kind === "smashed") as { count: number } | undefined;

describe("every map from 13 to 16", () => {
  it.each([13, 14, 15, 16])("map %d is a Meet: one new thing, a brief of its own, a toolbox, and pay that rises", (n) => {
    const map = byLevel(LADDER, n) as LevelConfig;
    expect(map.premise).toMatch(/^The one where/);
    expect(briefOf({ ...map, brief: undefined }).action).toBe(map.brief!.action);
    expect(toolboxProblems(map.toolbox)).toEqual([]);
    expect(map.toolbox!.some(t => t.tool !== "standard")).toBe(true);
    expect(map.maxBalls).toBe(2);
    expect(map.points).toBeGreaterThan((byLevel(LADDER, n - 1) as LevelConfig).points ?? 0);
    expect(map.guest).toBeUndefined();
    // Every counted clause leaves spare (MAP_DESIGN_CARD.md section 3).
    expect(smashed(map)!.count).toBeLessThan(bricks(map).length);
  });
});

describe("map 13, Flaky Tests: MEET the regrowing brick", () => {
  const map = byLevel(LADDER, 13) as LevelConfig;
  it("is two rows of six bricks, every one regrowing in twelve seconds, seven down at once to win in sixty", () => {
    const all = bricks(map);
    expect(all).toHaveLength(12);
    expect(all.every(b => b.regrow === 12)).toBe(true);
    const rows = new Set(all.map(b => b.y));
    expect(rows.size).toBe(2);
    expect(smashed(map)!.count).toBe(7);
    expect(map.timeLimit).toBe(60);
    expect(map.brief).toEqual({ action: "regrowBrick", how: "claimCleared" });
    expect(map.toolbox).toEqual([{ tool: "standard", count: 6 }, { tool: "tripwire", count: 2 }]);
  });
});

describe("map 14, Read Only: MEET the one-way membrane", () => {
  const map = byLevel(LADDER, 14) as LevelConfig;
  it("is map 7's wall with a membrane for a door, letting balls in, and nine bricks in the vault, seven to win", () => {
    const ents = rects(map);
    const jambs = ents.filter(e => e.id.startsWith("jamb-"));
    const door = ents.find(e => e.oneWay)!;
    expect(jambs).toHaveLength(2);
    expect(door.oneWay).toBe("right");
    expect(door.x).toBe(jambs[0].x);
    expect(door.y).toBe(jambs[0].y + jambs[0].height);
    expect(door.y + door.height).toBe(jambs[1].y);
    const vault = bricks(map);
    expect(vault).toHaveLength(9);
    expect(vault.every(b => b.x > door.x + door.width)).toBe(true);
    expect(smashed(map)!.count).toBe(7);
    expect(map.brief!.action).toBe("throughOneWay");
    expect(map.neverRotates).toBeUndefined();
  });
});

describe("map 15, Fork Bomb: MEET the hatching brick", () => {
  const map = byLevel(LADDER, 15) as LevelConfig;
  it("is a block of sixteen, every other one hatching a fork, fourteen to win in thirty", () => {
    const all = bricks(map);
    expect(all).toHaveLength(16);
    const hatching = all.filter(b => b.hatch === "fork");
    expect(hatching).toHaveLength(4);
    // The heart of the block: none of the four touches the block's edge.
    const xs = [...new Set(all.map(b => b.x))].sort((a, b) => a - b);
    const ys = [...new Set(all.map(b => b.y))].sort((a, b) => a - b);
    for (const h of hatching) {
      expect([xs[1], xs[2]]).toContain(h.x);
      expect([ys[1], ys[2]]).toContain(h.y);
    }
    expect(smashed(map)!.count).toBe(14);
    expect(map.timeLimit).toBe(30);
    expect(map.toolbox!.find(t => t.tool === "guardrail")?.count).toBe(2);
  });
});

describe("map 16, Memory Leak: MEET the tipping room", () => {
  const map = byLevel(LADDER, 16) as LevelConfig;
  it("falls everywhere and tips a quarter every ten seconds, with time for five tips", () => {
    const mutator = mutatorById(map.mutator)!;
    expect(mutator.behavior).toBe("gravity");
    const cfg = normaliseGravity(mutator.gravity)!;
    expect(cfg.period).toBe(10);
    expect(new Set(cfg.sequence).size).toBe(4);
    expect(map.timeLimit! / cfg.period).toBeGreaterThanOrEqual(5);
    // One pull to read, not two, and always dealt upright.
    expect(map.gravityWells ?? []).toEqual([]);
    expect(map.neverRotates).toBe(true);
  });

  it("is a block that looks the same whichever side is up, and more than one side wins it", () => {
    const all = bricks(map);
    expect(all).toHaveLength(36);
    const at = new Set(all.map(b => `${b.x + b.width / 2},${b.y + b.height / 2}`));
    for (const b of all) {
      expect(b.width).toBe(b.height);
      // A quarter turn about the board's centre lands on another brick.
      const x = b.x + b.width / 2 - 450, y = b.y + b.height / 2 - 450;
      expect(at.has(`${450 - y},${450 + x}`)).toBe(true);
    }
    expect(smashed(map)!.count).toBe(22);
    expect(map.brief!.action).toBe("tipOver");
    expect(map.toolbox!.find(t => t.tool === "ice")?.count).toBe(2);
  });
});
