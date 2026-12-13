/**
 * A lost life refills the toolbox (TOOLBOX_PLAN.md, the owner's decision of
 * 2026-12-13). The chain: the last tool going (or any other failure) costs a
 * life, the session bumps `gameInstanceKey`, Index.tsx remounts the game on
 * it, and the canvas deals the toolbox again from the map, every count full.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { refillToolbox, resolveToolbox, spendTool, toolboxExhausted } from "@/lib/toolbox";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK } from "./fixtures/maps";

const src = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");
const LEVEL = { ...BRICK_BLOCK, id: "refill", toolbox: [{ tool: "standard", count: 2 }, { tool: "freezeAll", count: 1 }] } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

describe("a lost life refills the toolbox", () => {
  it("a fresh deal of the same map has every count full, abilities included, with the run's bonus", () => {
    installClock();
    setRunSeedText("refill");
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: {} }]);
    const first = createBotGame(LEVEL, 2, plainModifiers({ toolboxExtraCount: 1 }));
    const tools = first.game.toolbox!;
    spendTool(tools, "standard");
    spendTool(tools, "standard");
    spendTool(tools, "standard");
    spendTool(tools, "freezeAll");
    spendTool(tools, "freezeAll");
    expect(toolboxExhausted(tools)).toBe(true);
    // The remount deals from the map again, as the canvas does.
    const again = createBotGame(LEVEL, 2, plainModifiers({ toolboxExtraCount: 1 }));
    expect(again.game.toolbox!.map(t => [t.id, t.left])).toEqual([["standard", 3], ["freezeAll", 2]]);
    // And a refill in place says the same.
    expect(refillToolbox(tools).map(t => t.left)).toEqual([3, 2]);
    expect(resolveToolbox(LEVEL, 1)!.map(t => t.left)).toEqual([3, 2]);
  });

  it("the session remounts the game on a lost life, and the canvas deals the toolbox at setup", () => {
    const session = src("hooks/useGameSession.ts");
    expect(session).toMatch(/const handleMapTimedOut = useCallback\(\(\) => \{\s*setLivesAtLevelStart\(currentLives\);\s*setGameInstanceKey\(k => k \+ 1\);/);
    const index = src("pages/Index.tsx");
    expect(index).toContain("key={`game-${session.gameInstanceKey}-${session.currentLevelIndex}`}");
    const canvas = src("components/game/GameCanvas.tsx");
    expect(canvas).toContain("game.toolbox = resolveToolbox(level, activeModifiers.toolboxExtraCount)");
    expect(canvas).toContain("game.toolbox = refillToolbox(game.toolbox)");
  });

  it("the brief's rule says so, in every language", () => {
    for (const lang of ["en", "es", "sv", "bn"]) {
      const json = JSON.parse(src(`i18n/locales/${lang}.json`));
      expect(json.brief.toolsRule.length, lang).toBeGreaterThan(80);
      expect(json.brief.toolsRule).not.toContain("—");
    }
    expect(JSON.parse(src("i18n/locales/en.json")).brief.toolsRule).toContain("A lost life refills the toolbox.");
  });
});
