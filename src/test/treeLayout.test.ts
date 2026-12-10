/**
 * The ball tree's map (BALL_TREE_PLAN.md phase 4; ui/screens/treeLayout.ts):
 * the run's dealt families placed by lane, every node hanging off what it
 * requires, none on top of another.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import type { UpgradeData } from "@/types/upgrade";
import { ROSTER_MAX } from "@/lib/roster";
import { advanceDeal, dealTree, familiesOf, openDeal, ownsWith, type TreeDeal } from "@/lib/treeDeal";
import { NODE_W, dealLayoutNodes, depthOf, layoutTree, overlaps, type LayoutNode } from "@/ui/screens/treeLayout";

const data = yaml.load(readFileSync(resolve(__dirname, "../../public/tree.yml"), "utf8")) as UpgradeData;
const families = familiesOf(data.upgrades, ROSTER_MAX);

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

/** A deal played forward: every node of every open family bought, until all are open. */
function playedOut(seed: number): TreeDeal {
  let deal = dealTree(families, seeded(seed));
  const owned = new Set<string>();
  for (let guard = 0; guard < 50; guard++) {
    for (const o of deal.opened) {
      for (const n of families.find(f => f.id === o.family)!.nodes) {
        owned.add(n.id);
      }
    }
    const next = advanceDeal(deal, families, ownsWith(owned, ROSTER_MAX));
    if (next === deal) {
      break;
    }
    deal = next;
  }
  return deal;
}

function noOverlaps(nodes: ReturnType<typeof layoutTree>["nodes"]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (overlaps(nodes[i], nodes[j])) {
        hits.push(`${nodes[i].id} / ${nodes[j].id}`);
      }
    }
  }
  return hits;
}

describe("the tree's map", () => {
  it("puts the four starting families one in each lane", () => {
    const deal = dealTree(families, seeded(3));
    const layout = layoutTree(dealLayoutNodes(deal, families));
    const roots = deal.opened.map(o => families.find(f => f.id === o.family)!.nodes.find(n => n.requires.length === 0)!.id);
    const at = new Map(layout.nodes.map(n => [n.id, n]));
    expect(new Set(roots.map(r => at.get(r)!.lane)).size).toBe(4);
    expect(at.get(roots[0])!.y).toBeLessThan(0);
    expect(at.get(roots[1])!.x).toBeLessThan(0);
    expect(at.get(roots[2])!.x).toBeGreaterThan(0);
    expect(at.get(roots[3])!.y).toBeGreaterThan(0);
  });

  it.each([1, 2, 3, 4, 5])("a played-out deal (seed %i) places every node once, none on another", (seed) => {
    const deal = playedOut(seed);
    const input = dealLayoutNodes(deal, families);
    const layout = layoutTree(input);
    const total = families.reduce((n, f) => n + f.nodes.length, 0);
    expect(deal.opened.length).toBe(families.length);
    expect(layout.nodes.length).toBe(total);
    expect(new Set(layout.nodes.map(n => n.id)).size).toBe(total);
    expect(noOverlaps(layout.nodes)).toEqual([]);
  });

  it("hangs a family that opened later off the end that opened it, in the same lane", () => {
    const deal = playedOut(2);
    const layout = layoutTree(dealLayoutNodes(deal, families));
    const at = new Map(layout.nodes.map(n => [n.id, n]));
    const later = deal.opened.filter(o => o.from !== null);
    expect(later.length).toBeGreaterThan(0);
    for (const o of later) {
      const root = families.find(f => f.id === o.family)!.nodes.find(n => n.requires.length === 0)!.id;
      expect(layout.edges).toContainEqual({ from: o.after, to: root });
      expect(at.get(root)!.lane).toBe(at.get(o.after!)!.lane);
    }
  });

  it("hangs a node one ring further out than what it requires, with an edge between", () => {
    const layout = layoutTree(dealLayoutNodes(openDeal(families), families));
    const byId = new Map(layout.nodes.map(n => [n.id, n]));
    for (const e of layout.edges) {
      const from = byId.get(e.from)!, to = byId.get(e.to)!;
      expect(to.depth).toBeGreaterThan(from.depth);
      expect(Math.hypot(to.x, to.y)).toBeGreaterThan(Math.hypot(from.x, from.y) + NODE_W / 4);
    }
    expect(layout.edges).toContainEqual({ from: "fast_compile", to: "fast_compile_plus" });
    expect(layout.edges).toContainEqual({ from: "crash_barrier", to: "tensioned_wire" });
    expect(layout.edges).toContainEqual({ from: "refactor", to: "control_freak" });
    expect(layout.edges).toContainEqual({ from: "fleet:2", to: "fleet:3" });
    expect(noOverlaps(layout.nodes)).toEqual([]);
  });

  it("reads depth through the chain and survives a cycle", () => {
    const input = dealLayoutNodes(openDeal(families), families);
    const byId = new Map(input.map(n => [n.id, n]));
    expect(depthOf("fast_compile", byId)).toBe(0);
    expect(depthOf("fast_compile_plus", byId)).toBe(1);
    expect(depthOf("tensioned_wire", byId)).toBe(1);
    expect(depthOf("control_freak", byId)).toBe(2);
    const loop = new Map<string, LayoutNode>([["a", { id: "a", lane: "right", requires: ["b"] }], ["b", { id: "b", lane: "right", requires: ["a"] }]]);
    expect(depthOf("a", loop)).toBeLessThanOrEqual(2);
  });

  it("bounds the content around every node with its own size", () => {
    const layout = layoutTree(dealLayoutNodes(playedOut(4), families));
    for (const n of layout.nodes) {
      expect(n.x - NODE_W / 2).toBeGreaterThanOrEqual(layout.minX);
      expect(n.x + NODE_W / 2).toBeLessThanOrEqual(layout.maxX);
    }
  });
});
