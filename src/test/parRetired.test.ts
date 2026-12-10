/**
 * Par retired (TOOLBOX_PLAN.md step 5): a ladder map has no `expectedCuts`,
 * and a map without par is scored, shown and authored as such: no fence
 * multiplier, no Thrift, no goal row, no scissors card, no under-par line on
 * the results screen, no underPar clause or objective.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectivePar } from "@/lib/par";
import { calculateScore, calculateScoreBreakdown, getPerformanceMultiplier, DEFAULT_SCORING_CONFIG } from "@/lib/scoring";
import { mapGoals } from "@/lib/goalTracker";
import { resolveWinSpec, winSpecProblems, NO_RUN_RULES } from "@/lib/winSpec";
import { selectMapObjective } from "@/lib/mapObjectives";
import { cutsCard } from "@/ui/game/specsModel";
import { levelCompleteModel } from "@/ui/screens/levelCompleteModel";
import type { LevelConfig } from "@/types/level";
import type { WinSnapshot } from "@/types/winSpec";
import type { MapObjective } from "@/types/objective";
import { LADDER, ARCHIVE } from "./fixtures/maps";

const t = ((key: string, opts?: Record<string, unknown>) => `${key}${opts ? ":" + JSON.stringify(opts) : ""}`) as never;

const NO_PAR: LevelConfig = { id: "no-par", level: 3, sizeThreshold: 30, points: 20, toolbox: [{ tool: "standard", count: 4 }] } as LevelConfig;
const WITH_PAR: LevelConfig = { ...NO_PAR, id: "with-par", expectedCuts: 4 } as LevelConfig;

function snap(over: Partial<WinSnapshot>): WinSnapshot {
  return {
    remainingPercent: 20, lockedBalls: 1, superiorLocks: 0, splitLocks: 0, lockTypes: {}, delivered: 0,
    smashed: {}, terminals: 0, harvested: 0, zones: [], lockPoints: [], mapRotation: 0, bossDefeated: false,
    allLocked: false, cuts: 3, par: null, activeSeconds: 10, ...over,
  } as unknown as WinSnapshot;
}

describe("the ladder has no par", () => {
  it("no ladder map carries expectedCuts or a fence budget; the archive keeps both", () => {
    for (const level of LADDER) {
      expect(level.expectedCuts, level.id).toBeUndefined();
      expect(level.fenceBudget, level.id).toBeUndefined();
      expect(level.toolbox, `${level.id} has a toolbox in place of par`).toBeTruthy();
    }
    expect(ARCHIVE.every(l => typeof l.expectedCuts === "number")).toBe(true);
  });

  it("effectivePar is null without a par, whatever Padded Estimate says", () => {
    expect(effectivePar(undefined, { parBonus: 3 })).toBeNull();
    expect(effectivePar(null)).toBeNull();
    expect(effectivePar(4, { parBonus: 2 })).toBe(6);
  });
});

describe("scoring without par", () => {
  it("has no fence multiplier and no Thrift, and keeps the space bonus", () => {
    expect(getPerformanceMultiplier(9, null, DEFAULT_SCORING_CONFIG)).toEqual({ multiplier: 1, fencesOverPar: 0, fencesUnderPar: 0 });
    const many = calculateScoreBreakdown(12, null, 0.9, 0.7, DEFAULT_SCORING_CONFIG);
    const few = calculateScoreBreakdown(2, null, 0.9, 0.7, DEFAULT_SCORING_CONFIG);
    expect(many.performanceMultiplier).toBe(1);
    expect(many.underParBonus).toBe(0);
    expect(many.spaceBonus).toBeGreaterThan(0);
    // The fence count changes nothing.
    expect(many).toEqual(few);
  });

  it("pays the same for twelve fences as for two", () => {
    const a = calculateScore(12, null, 10, 30, 20, {});
    const b = calculateScore(2, null, 10, 30, 20, {});
    expect(a.levelScore).toBe(b.levelScore);
    // With a par, the twelfth fence costs.
    expect(calculateScore(12, 4, 10, 30, 20, {}).levelScore).toBeLessThan(calculateScore(2, 4, 10, 30, 20, {}).levelScore);
  });
});

describe("the interface without par", () => {
  it("the goal tracker shows no budget row", () => {
    const spec = resolveWinSpec(NO_PAR, NO_RUN_RULES);
    const rows = mapGoals(spec, snap({ par: null, cuts: 7 }));
    expect(rows.find(g => g.key === "par")).toBeUndefined();
    const withPar = mapGoals(resolveWinSpec(WITH_PAR, NO_RUN_RULES), snap({ par: 4, cuts: 7 }));
    expect(withPar.find(g => g.key === "par")?.over).toBe(true);
  });

  it("the details panel has no cuts card", () => {
    expect(cutsCard(t, 5, null)).toBeNull();
    expect(cutsCard(t, 5, 4)?.overPar).toBe(true);
  });

  it("the results screen counts the fences and lines them against nothing", () => {
    const base = {
      levelNumber: 2, levelId: "x", cutCount: 6, basePoints: 20, levelScore: 30, remainingPercent: 10,
      thresholdPercent: 30, underParBonus: 0, spaceBonus: 2, spaceBonusRaw: 2, performanceMultiplier: 1,
      fencesUnderPar: 0, fencesOverPar: 0, totalBonus: 2,
    };
    const none = levelCompleteModel({ ...base, expectedCuts: null } as never, t);
    expect(none.fencesText).toBe("6");
    expect(none.underPar).toBeNull();
    expect(none.overPar).toBeNull();
    const some = levelCompleteModel({ ...base, expectedCuts: 4, fencesOverPar: 2, performanceMultiplier: 0.4 } as never, t);
    expect(some.fencesText).toBe("6 / 4");
    expect(some.overPar).not.toBeNull();
  });
});

describe("authoring without par", () => {
  it("an underPar clause is a problem on a map without par", () => {
    const spec = { require: [{ kind: "underPar" as const, delta: 0 }], alsoWinIf: [], authored: true };
    expect(winSpecProblems(spec, NO_PAR).join(" ")).toMatch(/needs a par/);
    expect(winSpecProblems(spec, WITH_PAR).join(" ")).not.toMatch(/needs a par/);
  });

  it("an underPar objective is never dealt to a map without par", () => {
    const pool: MapObjective[] = [
      { id: "under", name: "Under", description: "", kind: "underPar", params: { delta: 0 }, reward: 1, weight: 1 },
    ] as unknown as MapObjective[];
    const always = () => 0.01;
    expect(selectMapObjective(20, always, pool, 0, true)?.kind).toBe("underPar");
    expect(selectMapObjective(20, always, pool, 0, false)).toBeNull();
  });

  it("the Map Builder's par field can be left blank, and the loader does not demand one", () => {
    const panel = readFileSync(resolve(__dirname, "../components/admin/LevelPanel.tsx"), "utf8");
    expect(panel).toMatch(/e\.target\.value === "" \? rest/);
    const loader = readFileSync(resolve(__dirname, "../hooks/useLevelManager.ts"), "utf8");
    expect(loader).not.toMatch(/missing expectedCuts/);
  });
});
