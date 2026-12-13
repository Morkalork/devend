/**
 * The toolbox (TOOLBOX_PLAN.md, step 1): the map hands out at most four
 * tools with counts; a completed cut or a fired ability spends one; every
 * count at zero with the map unwon is a life lost. A map without a toolbox
 * plays as it always has.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, stepBot, tryCut, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { drainCommands, enqueueCommand } from "@/lib/net/commands";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import {
  TOOLBOX_MAX, canDrawFence, nextFence, refillToolbox, resolveToolbox, spendTool, toolKindOf, toolboxCharges,
  toolboxExhausted, toolboxProblems, toolboxTotal,
} from "@/lib/toolbox";
import { GAME_MESSAGE_IDS } from "@/lib/gameMessages";
import { MAP_FAIL_KINDS } from "@/lib/mapFailure";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK } from "./fixtures/maps";

const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
/** The brick block with a lock to win, so the bricks going does not end the map under the test. */
const BASE: LevelConfig = { ...BRICK_BLOCK, id: "toolbox-map", timeLimit: 300, entities: [], win: { require: [{ kind: "locks", count: 1 }] } } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

describe("reading a toolbox", () => {
  it("is null for a map without one, and the map's tools in order for one with", () => {
    expect(resolveToolbox({})).toBeNull();
    const tb = resolveToolbox({ toolbox: [{ tool: "standard", count: 2 }, { tool: "flare", count: 4 }, { tool: "freezeAll", count: 1 }] })!;
    expect(tb.map(t => [t.id, t.kind, t.count, t.left])).toEqual([
      ["standard", "fence", 2, 2], ["flare", "fence", 4, 4], ["freezeAll", "ability", 1, 1],
    ]);
  });

  it("drops an unknown id, keeps a repeated id once, caps at four and floors a count at zero", () => {
    const tb = resolveToolbox({ toolbox: [
      { tool: "standard", count: 2.7 }, { tool: "no-such-tool", count: 3 }, { tool: "standard", count: 9 },
      { tool: "ice", count: -1 }, { tool: "flare", count: 1 }, { tool: "magnet", count: 1 }, { tool: "tripwire", count: 1 },
    ] })!;
    expect(tb.map(t => t.id)).toEqual(["standard", "ice", "flare", "magnet"]);
    expect(tb[0].count).toBe(2);
    expect(tb[1].count).toBe(0);
    expect(TOOLBOX_MAX).toBe(4);
    expect(toolKindOf("guardrail")).toBe("fence");
    expect(toolKindOf("shockwave")).toBe("ability");
    expect(toolKindOf("payload")).toBeNull();
  });

  it("names the problems a Map Builder shows", () => {
    expect(toolboxProblems(undefined)).toEqual([]);
    expect(toolboxProblems([{ tool: "standard", count: 1 }])).toEqual([]);
    const problems = toolboxProblems([
      { tool: "standard", count: 1 }, { tool: "standard", count: 1 }, { tool: "bogus", count: -2 },
      { tool: "ice", count: 1 }, { tool: "flare", count: 1 },
    ]);
    expect(problems.some(p => p.includes("at most 4"))).toBe(true);
    expect(problems.some(p => p.includes("listed twice"))).toBe(true);
    expect(problems.some(p => p.includes("neither"))).toBe(true);
    expect(problems.some(p => p.includes("count of 0 or more"))).toBe(true);
    expect(toolboxTotal([{ tool: "standard", count: 2 }, { tool: "flare", count: 4 }])).toBe(6);
  });

  it("spends, picks the next fence, refills, and knows when it is empty", () => {
    const tb = resolveToolbox({ toolbox: [{ tool: "standard", count: 1 }, { tool: "flare", count: 1 }, { tool: "freezeAll", count: 1 }] })!;
    expect(nextFence(tb, "flare")).toBe("flare");
    expect(nextFence(tb, undefined)).toBe("standard");
    expect(spendTool(tb, "standard")).toBe(true);
    expect(spendTool(tb, "standard")).toBe(false);
    expect(nextFence(tb, "standard")).toBe("flare");
    expect(canDrawFence(tb)).toBe(true);
    expect(spendTool(tb, "flare")).toBe(true);
    expect(canDrawFence(tb)).toBe(false);
    expect(nextFence(tb, "standard")).toBeNull();
    expect(toolboxExhausted(tb)).toBe(false);
    expect(toolboxCharges(tb)).toEqual({ freezeAll: 1 });
    expect(spendTool(tb, "freezeAll")).toBe(true);
    expect(toolboxExhausted(tb)).toBe(true);
    const fresh = refillToolbox(tb);
    expect(fresh.map(t => t.left)).toEqual([1, 1, 1]);
    expect(tb.map(t => t.left)).toEqual([0, 0, 0]);
  });
});

function board(level: LevelConfig) {
  installClock();
  setRunSeedText("toolbox");
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  const ctx = createBotGame(level, 2, plainModifiers({ spawnFreezeSeconds: 9999 }), { lives: 3 });
  const g = ctx.game;
  for (const b of g.balls) {
    b.position = { x: 150, y: 780 };
  }
  return { ctx, g };
}

/** A cut, run to completion. */
function cutAndFinish(ctx: ReturnType<typeof createBotGame>, origin: { x: number; y: number }, dir: { x: number; y: number }) {
  const ok = tryCut(ctx, origin, dir);
  for (let n = 0; ctx.game.activeWalls.length > 0 && n < 3000; n++) {
    stepBot(ctx);
  }
  return ok;
}
// Three cuts that each keep the ball's side and never shrink it to a lock:
// the left half, then its lower part, then a strip of that (about 18%).
const CUT_1 = [{ x: 450, y: 450 }, { x: 0, y: 1 }] as const;
const CUT_2 = [{ x: 150, y: 400 }, { x: 1, y: 0 }] as const;
const CUT_3 = [{ x: 300, y: 600 }, { x: 0, y: 1 }] as const;

describe("on the board", () => {
  it("a map without a toolbox plays as before: no counts, no refusal", () => {
    const { ctx, g } = board(BASE);
    expect(g.toolbox).toBeNull();
    expect(cutAndFinish(ctx, CUT_1[0], CUT_1[1])).toBe(true);
    expect(g.selectedFenceTypeId ?? "standard").toBe("standard");
    expect(ctx.events.failKind).toBeUndefined();
  });

  it("a completed cut spends its fence, the selection moves on when one runs out, and the last tool going costs a life", () => {
    const level = { ...BASE, toolbox: [{ tool: "standard", count: 2 }, { tool: "flare", count: 1 }] } as LevelConfig;
    const { ctx, g } = board(level);
    expect(g.toolbox!.map(t => t.left)).toEqual([2, 1]);
    expect(g.selectedFenceTypeId).toBe("standard");
    expect(cutAndFinish(ctx, CUT_1[0], CUT_1[1])).toBe(true);
    expect(g.toolbox!.map(t => t.left)).toEqual([1, 1]);
    expect(g.selectedFenceTypeId).toBe("standard");
    expect(cutAndFinish(ctx, CUT_2[0], CUT_2[1])).toBe(true);
    expect(g.toolbox!.map(t => t.left)).toEqual([0, 1]);
    // The standard fences are gone: the next cut is a Flare, the fence tool left.
    expect(g.selectedFenceTypeId).toBe("flare");
    expect(ctx.events.failKind).toBeUndefined();
    expect(cutAndFinish(ctx, CUT_3[0], CUT_3[1])).toBe(true);
    expect(g.walls.some(w => w.fenceTypeId === "flare")).toBe(true);
    expect(g.toolbox!.map(t => t.left)).toEqual([0, 0]);
    // Out of tools with a lock still owed: the map is lost, costing a life
    // (the restart follows the red flash, off a timer the harness never runs).
    expect(g.gameOver).toBe(true);
    expect(g.failure?.kind).toBe("outOfTools");
    expect(ctx.events.livesLost).toBe(1);
  });

  it("refuses a cut when no fence tool is left, and says so", () => {
    const level = { ...BASE, toolbox: [{ tool: "freezeAll", count: 1 }] } as LevelConfig;
    const { ctx, g } = board(level);
    expect(canDrawFence(g.toolbox!)).toBe(false);
    expect(tryCut(ctx, { x: 300, y: 450 }, { x: 0, y: 1 })).toBe(false);
    expect(g.activeWalls).toHaveLength(0);
    expect(g.lastDudAt).toBeGreaterThan(0);
  });

  it("an ability tool fires by count, is spent by the command on both devices, and the last one going is out of moves", () => {
    const level = { ...BASE, toolbox: [{ tool: "freezeAll", count: 1 }] } as LevelConfig;
    const { g } = board(level);
    const exhausted = vi.fn();
    const changed = vi.fn();
    const deps = { modifiers: plainModifiers(), onToolboxExhausted: exhausted, onToolboxChanged: changed };
    enqueueCommand(g, { kind: "ability", player: 0, abilityId: "freezeAll" });
    drainCommands(g, deps);
    expect(g.toolbox![0].left).toBe(0);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(exhausted).toHaveBeenCalledTimes(1);
    // Used up: a second press does nothing, spends nothing, raises nothing.
    enqueueCommand(g, { kind: "ability", player: 0, abilityId: "freezeAll" });
    drainCommands(g, deps);
    expect(exhausted).toHaveBeenCalledTimes(1);
    // An ability the map did not hand out does not fire on a toolbox map.
    enqueueCommand(g, { kind: "ability", player: 0, abilityId: "slowAll" });
    drainCommands(g, deps);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("refuses to select a fence tool that is used up", () => {
    const level = { ...BASE, toolbox: [{ tool: "standard", count: 1 }, { tool: "ice", count: 0 }] } as LevelConfig;
    const { g } = board(level);
    enqueueCommand(g, { kind: "selectFence", player: 0, fenceTypeId: "ice" });
    drainCommands(g, { modifiers: plainModifiers() });
    expect(g.selectedFenceTypeId).toBe("standard");
  });
});

describe("the words and the screens", () => {
  it("has a failure kind and a refusal message of its own, with words in every language", () => {
    expect(MAP_FAIL_KINDS).toContain("outOfTools");
    expect(GAME_MESSAGE_IDS).toContain("noFenceLeft");
    for (const lang of ["en", "es", "sv", "bn"]) {
      const json = JSON.parse(src(`src/i18n/locales/${lang}.json`));
      expect(typeof json.mapFailure.outOfTools).toBe("string");
      expect(typeof json.gameMessages.noFenceLeft).toBe("string");
      expect(json.winConditions.tools).toContain("{{count}}");
      for (const s of [json.mapFailure.outOfTools, json.gameMessages.noFenceLeft, json.winConditions.tools]) {
        expect(s).not.toContain("—");
      }
    }
  });

  it("the toolbox row stands in for both bars on a toolbox map, and the budget chip steps aside", () => {
    const screen = src("src/components/game/GameScreen.tsx");
    expect(screen).toMatch(/<ToolboxBar/);
    expect(screen).toMatch(/!mapComplete && !toolbox && ownsSpecialFence/);
    expect(screen).toMatch(/!mapComplete && !toolbox && \(\s*<AbilityBar/);
    expect(screen).toMatch(/level\.fenceBudget != null && !level\.toolbox/);
    const canvas = src("src/components/game/GameCanvas.tsx");
    expect(canvas).toMatch(/resolveToolbox\(level, activeModifiers\.toolboxExtraCount\)/);
    expect(canvas).toMatch(/refillToolbox\(game\.toolbox\)/);
    expect(canvas).toMatch(/onToolboxExhausted/);
  });
});

describe("the brief shows the toolbox", () => {
  it("in place of HOW, a tile per tool with its count, the rule behind a hold, in every language, and in the gallery", () => {
    const brief = src("src/ui/game/MapBrief.tsx");
    expect(brief).toMatch(/resolveToolbox\(level, toolboxBonus \?\? 0\)/);
    expect(brief).toMatch(/label="brief-tools"/);
    expect(brief).toMatch(/<ToolTiles/);
    for (const lang of ["en", "es", "sv", "bn"]) {
      const json = JSON.parse(src(`src/i18n/locales/${lang}.json`));
      expect(typeof json.brief.tools).toBe("string");
      expect(json.brief.toolsRule).not.toContain("\u2014");
    }
    expect(src("src/ui/dev/gallery/modals.tsx")).toMatch(/id: "MapBrief-toolbox"/);
  });
});
