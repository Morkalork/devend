/**
 * The ladder started over for the brick pivot (BRICKS_PLAN.md).
 *
 * `public/map.yml` is the new ladder, built one map at a time; the 45 maps
 * that were there are in `public/maps-archive.yml`, unchanged, and open in the
 * Playground. These hold both halves: the archive is whole and still served,
 * and the two maps the new ladder starts with are what they were asked to be
 * (map 2 as the tutorial on bricks and blocks it was redesigned into).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { LADDER, ARCHIVE, byLevel } from "./fixtures/maps";
import { runBot } from "@/lib/bot/runBot";
import { plainModifiers, createBotGame, stepBot, installClock, releaseClock } from "@/lib/bot/headlessGame";
import { setRunSeedText } from "@/lib/runRng";
import { getMapTimeLimit } from "@/lib/mapTiming";
import { resolveWinSpec, NO_RUN_RULES } from "@/lib/winSpec";
import { PHYSICS_STEP } from "@/lib/gameConstants";
import type { LevelConfig } from "@/types/level";

const src = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8");

describe("the archive", () => {
  it("is the 45 maps, in a file the game serves", () => {
    expect(existsSync(resolve(__dirname, "../../public/maps-archive.yml"))).toBe(true);
    expect(ARCHIVE).toHaveLength(45);
    expect(ARCHIVE.map(l => l.level)).toEqual(Array.from({ length: 45 }, (_, i) => i + 1));
  });

  it("opens in the Playground, and is never saved from there", () => {
    const playground = src("components/admin/PlaygroundScreen.tsx");
    expect(playground).toMatch(/fetch\('\/maps-archive\.yml'\)/);
    expect(playground).toMatch(/archiveLevels\.map\(lvl =>/);
    // The two files share ids, so a save from an archived map would overwrite a ladder map.
    expect(playground).toMatch(/if \(!editDraft \|\| fromArchive\) return;/);
    expect(playground).toMatch(/disabled=\{editSaveStatus === 'saving' \|\| fromArchive\}/);
  });

  it("is not what a run is built from", () => {
    expect(src("hooks/useLevelManager.ts")).toMatch(/fetchConfig\('\/map\.yml'\)/);
    expect(src("hooks/useLevelManager.ts")).not.toMatch(/maps-archive/);
  });
});

describe("the new ladder", () => {
  it("is numbered from 1 with no gaps, and every map states its premise", () => {
    expect(LADDER.map(l => l.level)).toEqual(LADDER.map((_, i) => i + 1));
    for (const l of LADDER) {
      expect(l.premise, `${l.id} has no premise`).toMatch(/^The one where /);
      expect(l.premise).not.toContain("—");
    }
  });

  it("keeps the old first map exactly as it was", () => {
    expect(byLevel(LADDER, 1)).toEqual(byLevel(ARCHIVE, 1));
  });
});

describe("map 2: the balls start inside a glass box", () => {
  const map = byLevel(LADDER, 2) as LevelConfig;
  type Rect = { id: string; x: number; y: number; width: number; height: number; brittle?: boolean; breakable?: boolean; hitsToBreak?: number; bomb?: boolean };
  const entities = (map.entities ?? []) as Rect[];
  const glass = entities.filter(e => e.brittle === true);
  const amber = entities.filter(e => e.breakable === true && !e.brittle);
  const solid = entities.filter(e => !e.brittle && !e.breakable);

  it("is a closed ring of fourteen glass bricks and two amber blocks, with one solid lip", () => {
    expect(glass).toHaveLength(14);
    expect(amber).toHaveLength(2);
    expect(solid.map(e => e.id)).toEqual(["nook-lip"]);
    // The box is centred, and the amber blocks are the middle of its two side walls.
    const ring = [...glass, ...amber];
    const minX = Math.min(...ring.map(e => e.x)), maxX = Math.max(...ring.map(e => e.x + e.width));
    const minY = Math.min(...ring.map(e => e.y)), maxY = Math.max(...ring.map(e => e.y + e.height));
    expect((minX + maxX) / 2).toBe(450);
    expect((minY + maxY) / 2).toBe(450);
    for (const b of amber) {
      expect(b.hitsToBreak).toBe(5);
      expect(b.bomb).toBe(false);
      expect([minX, maxX - b.width]).toContain(b.x);
      expect(b.y + b.height / 2).toBe(450);
    }
    // The gap rule (MAP_DESIGN_CARD.md, section 6): every gap in the ring is 12
    // or less, so no ball leaves the box without breaking something.
    const top = glass.filter(e => e.y === minY).sort((a, b) => a.x - b.x);
    const left = ring.filter(e => e.x === minX).sort((a, b) => a.y - b.y);
    for (let i = 1; i < top.length; i++) {
      expect(top[i].x - (top[i - 1].x + top[i - 1].width)).toBeLessThanOrEqual(12);
    }
    for (let i = 1; i < left.length; i++) {
      expect(left[i].y - (left[i - 1].y + left[i - 1].height)).toBeLessThanOrEqual(12);
    }
  });

  it("names both classes it shows, each with a spare, and nothing else", () => {
    expect(map.win?.require).toEqual([
      { kind: "smashed", count: 8, of: "shards" },
      { kind: "smashed", count: 1, of: "monoliths" },
    ]);
    expect(resolveWinSpec(map, NO_RUN_RULES).authored).toBe(true);
    expect(map.maxBalls).toBe(2);
    // The glass slack is the width of one mistake: a fence through the middle
    // of the box with both balls on one side buries six bricks, and eight of
    // fourteen survives that once.
    expect(14 - 8).toBeGreaterThanOrEqual(6);
  });

  it("runs a forty-second clock, though it is in the tutorial band", () => {
    expect(map.timeLimit).toBe(40);
    expect(getMapTimeLimit(map, 2)).toBe(40);
  });

  it("deals every ball inside the box, and a brick breaks within a second with no play at all", () => {
    // Lesson one plays itself: the first contact is the box, and it is safe.
    for (let seed = 1; seed <= 16; seed++) {
      installClock();
      setRunSeedText(`bot-${seed}`);
      try {
        const ctx = createBotGame(map, 2, plainModifiers(), { lives: 3 });
        const g = ctx.game;
        for (const b of g.balls) {
          expect(b.position.x).toBeGreaterThan(306);
          expect(b.position.x).toBeLessThan(594);
          expect(b.position.y).toBeGreaterThan(306);
          expect(b.position.y).toBeLessThan(594);
        }
        let f = 0;
        for (; f < Math.ceil(1 / PHYSICS_STEP) && !g.destructibles.some(d => d.brittle && d.destroyed); f++) {
          stepBot(ctx);
        }
        expect(g.destructibles.some(d => d.brittle && d.destroyed), `seed ${seed} broke nothing in a second`).toBe(true);
        expect(ctx.events.livesLost).toBe(0);
        expect(g.failure ?? null).toBeNull();
      } finally {
        releaseClock();
      }
    }
  });

  // The clock, measured: sixteen seeds, the bot's own plain fences. Doing
  // nothing wins about half the time (the balls do find the box again); the
  // taught play, four fences around the box, 13 of 16 when this was written.
  const play = (cutEvery: number) => Array.from({ length: 16 }, (_, i) => runBot(map, 2, i + 1, {
    modifiers: plainModifiers(), maxFrames: Math.ceil(42 / PHYSICS_STEP), cutEvery, lives: 3,
  }));

  it("is not won by waiting every time, and never lost but to the clock without a fence", () => {
    const runs = play(1e9);
    const won = runs.filter(r => r.won && r.frames * PHYSICS_STEP <= 40);
    expect(won.length).toBeLessThanOrEqual(11);
    expect(won.length).toBeGreaterThanOrEqual(5);
    expect(runs.filter(r => !r.won).every(r => r.failKind === "timeUp")).toBe(true);
  });

  it("can be cleared with fences, inside the clock", () => {
    const wins = play(45).filter(r => r.won);
    expect(wins.length).toBeGreaterThanOrEqual(8);
    for (const r of wins) {
      expect(r.frames * PHYSICS_STEP).toBeLessThanOrEqual(40);
    }
  });
});

describe("the device check", () => {
  it("measures a phone on the archived maps it was tuned on", async () => {
    const { DEVICE_CHECK_LEVELS } = await import("@/lib/deviceCheck/model");
    expect(src("components/admin/DeviceCheckScreen.tsx")).toMatch(/fetch\('\/maps-archive\.yml'\)/);
    for (const n of DEVICE_CHECK_LEVELS) {
      expect(byLevel(ARCHIVE, n), `archive has no level ${n}`).toBeDefined();
    }
  });
});
