/**
 * The map brief in pictures (MAP_BRIEF_PLAN.md): what the three panels say,
 * read off the map, and the pieces the game needs around it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import i18n from "@/i18n";
import { supportedLanguages } from "@/i18n";
import { resolveWinSpec, NO_RUN_RULES } from "@/lib/winSpec";
import {
  ACTION_HITS, ACTION_PERIOD, BRIEF_ACTIONS, BRIEF_HOWS, briefGoals, briefOf, goalFigure, loopPhase,
} from "@/ui/game/mapBriefModel";
import { mutatorById } from "@/lib/mapMutators";
import type { LevelConfig } from "@/types/level";
import { LADDER, byLevel } from "./fixtures/maps";

const src = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8");
const map = (n: number) => byLevel(LADDER, n) as LevelConfig;
const goalsOf = (n: number) => briefGoals(resolveWinSpec(map(n), NO_RUN_RULES), map(n));

describe("the goal panels read the win spec", () => {
  it("counts bricks against the board: map 2 is seven of nine", () => {
    expect(goalsOf(2)).toMatchObject([{ kind: "brick", count: 7, total: 9 }]);
    expect(goalFigure(goalsOf(2)[0])).toEqual({ big: "7", small: "/ 9" });
  });

  it("shows a slab and a lock for map 3, and two sides for map 9", () => {
    expect(goalsOf(3).map(g => g.kind)).toEqual(["slab", "lock"]);
    expect(goalsOf(3)[0]).toMatchObject({ count: 1, total: 6 });
    expect(goalsOf(9).map(g => [g.kind, g.count, g.total])).toEqual([["brick", 6, 9], ["slab", 1, 2]]);
  });

  it("turns a space threshold into the share to claim", () => {
    // Map 1 asks for 40% remaining, so the brief says 60% claimed, and a lock.
    const goals = goalsOf(1);
    expect(goals.map(g => g.kind)).toEqual(["claim", "lock"]);
    expect(goals[0]).toMatchObject({ count: 60, percent: true });
    expect(goalFigure(goals[0])).toEqual({ big: "60%", small: "" });
  });
});

describe("every ladder map has a brief that matches its board", () => {
  it.each(LADDER.map(l => [l.id, l] as const))("%s", (_id, level) => {
    expect(level.brief, `${level.id} says no brief`).toBeDefined();
    expect(BRIEF_ACTIONS).toContain(level.brief!.action);
    expect(BRIEF_HOWS).toContain(level.brief!.how);
    const ents = (level.entities ?? []) as unknown as { kind?: string; brittle?: boolean; breakable?: boolean; bouncer?: boolean; bomb?: boolean }[];
    const a = level.brief!.action;
    if (a === "throughDoor") expect(ents.some(e => e.kind === "mover")).toBe(true);
    if (a === "bounceKick") expect(ents.some(e => e.bouncer)).toBe(true);
    if (a === "hitBomb") expect(ents.some(e => e.bomb && e.brittle)).toBe(true);
    if (a === "breakSlab") expect(ents.some(e => e.breakable && !e.brittle)).toBe(true);
    if (a === "breakBrick") expect(ents.some(e => e.brittle)).toBe(true);
    if (a === "breakCore") expect(level.boss).toBeDefined();
    const more = ents as { regrow?: number; hatch?: string; oneWay?: string }[];
    if (a === "regrowBrick") expect(more.some(e => e.regrow)).toBe(true);
    if (a === "hatchBall") expect(more.some(e => e.hatch)).toBe(true);
    if (a === "throughOneWay") expect(more.some(e => e.oneWay)).toBe(true);
    if (a === "tipOver") expect(mutatorById(level.mutator)?.behavior).toBe("gravity");
    if (a === "fallIn") expect((level.gravityWells?.length ?? 0) > 0).toBe(true);
  });

  it("guesses the same action from the board when a map says nothing", () => {
    for (const level of LADDER) {
      const guessed = briefOf({ ...level, brief: undefined });
      expect(BRIEF_ACTIONS).toContain(guessed.action);
      if (level.level === 2) expect(guessed.action).toBe("breakBrick");
      if (level.level === 6) expect(guessed.action).toBe("hitBomb");
      if (level.level === 7) expect(guessed.action).toBe("throughDoor");
      if (level.level === 8) expect(guessed.action).toBe("bounceKick");
    }
  });
});

describe("the loops", () => {
  it("hit inside their period and loop back to the start", () => {
    for (const action of BRIEF_ACTIONS) {
      for (const h of ACTION_HITS[action]) {
        expect(h).toBeGreaterThan(0);
        expect(h).toBeLessThan(0.96);
      }
      expect(loopPhase(action, 0)).toBe(0);
      expect(loopPhase(action, ACTION_PERIOD[action])).toBeCloseTo(0, 9);
      expect(loopPhase(action, ACTION_PERIOD[action] * 0.5)).toBeCloseTo(0.5, 9);
    }
  });
});

describe("the words behind the pictures", () => {
  it("exist in every language, for every action and how, with no em-dash", async () => {
    for (const lng of supportedLanguages) {
      await i18n.changeLanguage(lng);
      for (const a of BRIEF_ACTIONS) {
        const s = i18n.t(`brief.action.${a}`);
        expect(s, `${lng} brief.action.${a}`).not.toMatch(/^brief\./);
        expect(s).not.toContain("—");
      }
      for (const h of BRIEF_HOWS) {
        const s = i18n.t(`brief.how.${h}`);
        expect(s, `${lng} brief.how.${h}`).not.toMatch(/^brief\./);
        expect(s).not.toContain("—");
      }
      for (const k of ["doThis", "goal", "how", "readIt", "pictures", "holdHint", "tapToStart"]) {
        expect(i18n.t(`brief.${k}`), `${lng} brief.${k}`).not.toMatch(/^brief\./);
      }
    }
    await i18n.changeLanguage("en");
  });
});

describe("where the brief shows", () => {
  it("opens at every map start and when the goals are tapped, in place of the words", () => {
    const screen = src("components/game/GameScreen.tsx");
    expect(screen).toMatch(/setBriefOpen\(true\)/);
    expect(screen).toMatch(/briefOpen/);
    expect(screen).toMatch(/<MapBriefModal/);
    // In the explainer queue's gate, so the game pauses behind it.
    expect(screen).toMatch(/anyExplainerModal = !noCards && \(\s*briefOpen/);
  });

  it("lets READ IT and PICTURES be tapped without starting the map", () => {
    // Pixi taps bubble and usePress has no target check (reported: "tapping
    // the Read It button starts the map"). So the card carries no tap of its
    // own, and the scrim that dismisses is the card's sibling, not its parent.
    const brief = src("ui/game/MapBrief.tsx");
    const card = brief.slice(brief.indexOf('label="map-brief"') - 120, brief.indexOf('label="map-brief"'));
    expect(card).not.toMatch(/onTap=/);
    expect(brief).toMatch(/label="brief-dismiss" layout=\{\{ \.\.\.full/);
    expect(brief).toMatch(/label="brief-read" onTap=\{onRead\}/);
    expect(brief).toMatch(/label="brief-pictures" onTap=\{\(\) => setWords\(false\)\}/);
  });

  it("is in the Admin gallery, pictures and words", () => {
    // Read from the source: the gallery imports the canvas kit, which jsdom cannot mount.
    const gallery = src("ui/dev/gallery/modals.tsx");
    expect(gallery).toMatch(/id: "MapBrief-bricks"/);
    expect(gallery).toMatch(/id: "MapBrief-door"/);
    expect(gallery).toMatch(/id: "MapBrief-words"/);
    expect(gallery).toMatch(/<MapBriefModal/);
  });

  it("is editable in the Map Builder", () => {
    expect(src("components/admin/LevelPanel.tsx")).toMatch(/level\.brief/);
  });
});
