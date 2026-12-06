/**
 * The dealt tree (lib/treeDeal.ts): every run its own order of families, four
 * cheap ones to start, and a family's end opening the next.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import type { UpgradeData } from "@/types/upgrade";
import { ROSTER_MAX } from "@/lib/roster";
import {
  FLEET_FAMILY, START_FAMILIES, advanceDeal, dealTree, dealUnlocked, familiesOf, familyEnds, fleetNodeId,
  openDeal, ownsWith, parseDeal,
} from "@/lib/treeDeal";

const data = yaml.load(readFileSync(resolve(__dirname, "../../public/tree.yml"), "utf8")) as UpgradeData;
const families = familiesOf(data.upgrades, ROSTER_MAX);
const fam = (id: string) => families.find(f => f.id === id)!;

/** mulberry32: a small seed still gives a well-spread first draw. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("the tree's families", () => {
  it("are the catalogue's, plus the fleet: the second ball, then the third", () => {
    expect(fam("compile").nodes.map(n => n.id)).toEqual(["fast_compile", "fast_compile_plus"]);
    expect(fam("throttle").nodes.map(n => n.id)).toEqual(["rate_limiter", "refactor", "merge_conflict", "control_freak"]);
    expect(fam(FLEET_FAMILY).nodes).toEqual([
      { id: fleetNodeId(2), requires: [] },
      { id: fleetNodeId(3), requires: [fleetNodeId(2)] },
    ]);
    expect(fam(FLEET_FAMILY).cheap).toBe(false);
    expect(familyEnds(fam("guardrail")).sort()).toEqual(["crash_barrier", "tensioned_wire"]);
  });
});

describe("a run's deal", () => {
  it("opens four cheap families, from the seed, the same every time", () => {
    const a = dealTree(families, seeded(11));
    expect(a).toEqual(dealTree(families, seeded(11)));
    expect(a.opened).toHaveLength(START_FAMILIES);
    for (const o of a.opened) {
      expect(fam(o.family).cheap, o.family).toBe(true);
      expect(o.from).toBeNull();
    }
    expect([...a.order].sort()).toEqual(families.map(f => f.id).sort());
  });

  it("differs from run to run, and never starts with the fleet", () => {
    const starts = new Set<string>();
    let withCompile = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const d = dealTree(families, seeded(seed));
      starts.add(d.opened.map(o => o.family).sort().join(","));
      expect(d.opened.map(o => o.family)).not.toContain(FLEET_FAMILY);
      if (d.opened.some(o => o.family === "compile")) {
        withCompile += 1;
      }
    }
    expect(starts.size).toBeGreaterThanOrEqual(25);
    // Fast Compile is one cheap family of ten: in about four runs of ten.
    expect(withCompile).toBeGreaterThan(5);
    expect(withCompile).toBeLessThan(30);
  });

  it("opens the next family when an end is bought, once per family, hanging off that end", () => {
    const deal = { order: ["compile", "pad", "freeze", "bonus", "fleet", "guardrail"], opened: ["compile", "pad", "freeze", "bonus"].map(family => ({ family, from: null, after: null })) };
    // Fast Compile alone is not an end.
    expect(advanceDeal(deal, families, ownsWith(["fast_compile"], 1))).toBe(deal);
    const one = advanceDeal(deal, families, ownsWith(["fast_compile", "fast_compile_plus"], 1));
    expect(one.opened[4]).toEqual({ family: "fleet", from: "compile", after: "fast_compile_plus" });
    // Nothing more from the same family.
    expect(advanceDeal(one, families, ownsWith(["fast_compile", "fast_compile_plus"], 1))).toBe(one);
    // The fleet's end is the third ball, read from the roster.
    const two = advanceDeal(one, families, ownsWith(["fast_compile", "fast_compile_plus"], 3));
    expect(two.opened[5]).toEqual({ family: "guardrail", from: "fleet", after: fleetNodeId(3) });
  });

  it("locks a node while its family is closed or its parents are not owned", () => {
    const deal = { order: ["compile", "pad", "freeze", "bonus", "fleet"], opened: ["compile", "pad", "freeze", "bonus"].map(family => ({ family, from: null, after: null })) };
    const owns = ownsWith([], 1);
    expect(dealUnlocked(deal, families, "fast_compile", owns)).toBe(true);
    expect(dealUnlocked(deal, families, "fast_compile_plus", owns)).toBe(false);
    expect(dealUnlocked(deal, families, "fast_compile_plus", ownsWith(["fast_compile"], 1))).toBe(true);
    expect(dealUnlocked(deal, families, "hot_start", owns)).toBe(false);
    expect(dealUnlocked(deal, families, fleetNodeId(2), owns)).toBe(false);
    expect(dealUnlocked(openDeal(families), families, fleetNodeId(2), owns)).toBe(true);
    expect(dealUnlocked(openDeal(families), families, fleetNodeId(3), owns)).toBe(false);
    expect(dealUnlocked(openDeal(families), families, fleetNodeId(3), ownsWith([], 2))).toBe(true);
  });

  it("survives a save", () => {
    const deal = advanceDeal(dealTree(families, seeded(5)), families, ownsWith(data.upgrades.map(u => u.id), 1));
    expect(parseDeal(JSON.parse(JSON.stringify(deal)))).toEqual(deal);
    expect(parseDeal(undefined)).toBeNull();
    expect(parseDeal({ order: "x" })).toBeNull();
  });
});
