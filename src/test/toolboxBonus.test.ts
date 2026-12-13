/**
 * The tree adds one to every count (TOOLBOX_PLAN.md, the owner's decision of
 * 2026-12-13): Contingency Budget, a Principal node in the fences branch,
 * `toolboxExtraCount` in the modifiers, read wherever the toolbox is dealt or
 * shown. A tool the map gives none of stays at none.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import type { UpgradeData } from "@/types/upgrade";
import { bonusCount, resolveToolbox, toolboxTotal } from "@/lib/toolbox";
import { computeGameModifiers, DEFAULT_MODIFIERS } from "@/hooks/useActiveModifiers";
import { createBotGame, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK } from "./fixtures/maps";

const tree = yaml.load(readFileSync(resolve(__dirname, "../../public/tree.yml"), "utf8")) as UpgradeData;
const NODE = tree.upgrades.find(n => n.id === "contingency_budget");
const LEVEL = { ...BRICK_BLOCK, id: "bonus", toolbox: [{ tool: "standard", count: 4 }, { tool: "flare", count: 2 }, { tool: "magnet", count: 0 }] } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

describe("Contingency Budget", () => {
  it("is a node in the fences branch that adds one to the toolbox", () => {
    expect(NODE).toBeTruthy();
    expect(NODE!.branch).toBe("fences");
    expect(NODE!.modifiers).toEqual({ toolboxExtraCount: 1 });
    expect(NODE!.grantsFenceType).toBeUndefined();
  });

  it("reaches the modifiers when owned, and nothing without it", () => {
    const lookup = new Map(tree.upgrades.map(n => [n.id, n]));
    expect(computeGameModifiers(["contingency_budget"], lookup).toolboxExtraCount).toBe(1);
    expect(computeGameModifiers([], lookup).toolboxExtraCount).toBe(0);
    expect(DEFAULT_MODIFIERS.toolboxExtraCount).toBe(0);
  });
});

describe("one more of every tool", () => {
  it("adds to what the map gives and invents nothing", () => {
    expect(bonusCount({ tool: "standard", count: 4 }, 1)).toBe(5);
    expect(bonusCount({ tool: "magnet", count: 0 }, 1)).toBe(0);
    expect(bonusCount({ tool: "standard", count: 4 }, 0)).toBe(4);
    expect(bonusCount({ tool: "standard", count: 4 }, -2)).toBe(4);
    expect(toolboxTotal(LEVEL.toolbox!)).toBe(6);
    expect(toolboxTotal(LEVEL.toolbox!, 1)).toBe(8);
  });

  it("is dealt into the toolbox the board plays, and refills with it", () => {
    expect(resolveToolbox(LEVEL, 1)!.map(t => [t.id, t.count, t.left])).toEqual([["standard", 5, 5], ["flare", 3, 3], ["magnet", 0, 0]]);
    installClock();
    setRunSeedText("bonus");
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: {} }]);
    const ctx = createBotGame(LEVEL, 2, plainModifiers({ toolboxExtraCount: 1 }));
    expect(ctx.game.toolbox!.find(t => t.id === "standard")!.left).toBe(5);
    const plain = createBotGame(LEVEL, 2, plainModifiers());
    expect(plain.game.toolbox!.find(t => t.id === "standard")!.left).toBe(4);
  });

  it("is read by the canvas, the brief and the ticket, and has a Playground knob", () => {
    const canvas = readFileSync(resolve(__dirname, "../components/game/GameCanvas.tsx"), "utf8");
    expect(canvas).toContain("resolveToolbox(level, activeModifiers.toolboxExtraCount)");
    const brief = readFileSync(resolve(__dirname, "../ui/game/MapBrief.tsx"), "utf8");
    expect(brief).toContain("resolveToolbox(level, toolboxBonus ?? 0)");
    const screen = readFileSync(resolve(__dirname, "../components/game/GameScreen.tsx"), "utf8");
    expect(screen).toContain("toolboxBonus={activeModifiers.toolboxExtraCount}");
    const ticket = readFileSync(resolve(__dirname, "../lib/winConditions.ts"), "utf8");
    expect(ticket).toContain("toolboxTotal(level.toolbox, rules.toolboxExtraCount ?? 0)");
    const playground = readFileSync(resolve(__dirname, "../components/admin/PlaygroundScreen.tsx"), "utf8");
    expect(playground).toMatch(/toolboxExtraCount:\s*\{ label/);
  });
});
