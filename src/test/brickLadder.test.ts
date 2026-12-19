/**
 * The ladder started over for the brick pivot (BRICKS_PLAN.md).
 *
 * `public/map.yml` is the new ladder, built one map at a time; the 45 maps
 * that were there are in `public/maps-archive.yml`, unchanged, and open in the
 * Playground. These hold both halves: the archive is whole and still served,
 * and the two maps the new ladder starts with are what they were asked to be.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { LADDER, ARCHIVE, byLevel } from "./fixtures/maps";
import { runBot } from "@/lib/bot/runBot";
import { plainModifiers, createBotGame, stepBot, tryCut, installClock, releaseClock } from "@/lib/bot/headlessGame";
import { canStillStrike } from "@/lib/physics/smashReach";
import { setRunSeedText } from "@/lib/runRng";
import { getMapTimeLimit } from "@/lib/mapTiming";
import { resolveWinSpec, NO_RUN_RULES } from "@/lib/winSpec";
import { PHYSICS_STEP } from "@/lib/gameConstants";
import { getActiveRuleSet, setActiveRuleSet } from "@/lib/cardRules";
import { getActiveRoster, setActiveRoster } from "@/lib/roster";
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

  it("keeps the old first map's board and win, with a tutorial's par and pay", () => {
    // Retuned 2026-11-24 (BOT_PLAYERS.md): par 3 to 5 and points 5 to 8, so a
    // first run can buy something after it. Everything else is the old map.
    const now = byLevel(LADDER, 1)!;
    const old = byLevel(ARCHIVE, 1)!;
    // The brief in pictures is a layer on the ticket, not the board
    // (MAP_BRIEF_PLAN.md), and the toolbox is the map's hand of fences, not
    // its board either (TOOLBOX_PLAN.md).
    const { brief: _brief, toolbox: _toolbox, ...board } = now;
    void _brief;
    void _toolbox;
    expect({ ...board, expectedCuts: old.expectedCuts, points: old.points }).toEqual(old);
    // Par is retired on the ladder (TOOLBOX_PLAN.md step 5); the archive keeps its own.
    expect(now.expectedCuts).toBeUndefined();
    expect(old.expectedCuts).toBe(3);
    // The base is the archive's 5 again (2026-12-19): with the lock pay the
    // tutorial banks it pays about 19h, a Junior root and change.
    expect(now.points).toBe(5);
  });
});

describe("map 2: nine bricks, one ball, thirty seconds", () => {
  const map = byLevel(LADDER, 2) as LevelConfig;
  const bricks = (map.entities ?? []) as { id: string; x: number; y: number; width: number; height: number; brittle?: boolean }[];

  it("is a 3x3 block of one-touch bricks in the middle of an otherwise empty board", () => {
    expect(bricks).toHaveLength(9);
    expect(bricks.every(b => b.brittle === true)).toBe(true);
    expect(new Set(bricks.map(b => b.x)).size).toBe(3);
    expect(new Set(bricks.map(b => b.y)).size).toBe(3);
    const cx = (Math.min(...bricks.map(b => b.x)) + Math.max(...bricks.map(b => b.x + b.width))) / 2;
    const cy = (Math.min(...bricks.map(b => b.y)) + Math.max(...bricks.map(b => b.y + b.height))) / 2;
    expect(cx).toBe(450);
    expect(cy).toBe(450);
    // The gap rule (MAP_DESIGN_CARD.md, section 5): 12 or less, or 60 or more.
    const xs = [...new Set(bricks.map(b => b.x))].sort((a, b) => a - b);
    const ys = [...new Set(bricks.map(b => b.y))].sort((a, b) => a - b);
    expect(xs[1] - xs[0] - bricks[0].width).toBeLessThanOrEqual(12);
    expect(ys[1] - ys[0] - bricks[0].height).toBeLessThanOrEqual(12);
  });

  it("is won by breaking seven of the nine (two spare), and by nothing else", () => {
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 7, of: "shards" }]);
    expect(resolveWinSpec(map, NO_RUN_RULES).authored).toBe(true);
    expect(map.maxBalls).toBe(2);
  });

  it("runs a thirty-second clock, though it is in the tutorial band", () => {
    expect(map.timeLimit).toBe(30);
    expect(getMapTimeLimit(map, 2)).toBe(30);
  });

  // The lesson, measured as the ladder is played: under the tree, with the
  // one ball a run starts with (weight, the trait the map is for). The open
  // board does not get there in time, and fencing the ball in does. Sixteen
  // seeds each, the bot's own plain fences.
  const play = (cutEvery: number) => {
    const rules = getActiveRuleSet();
    const roster = getActiveRoster();
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: { weight: 1 } }]);
    try {
      return Array.from({ length: 16 }, (_, i) => runBot(map, 2, i + 1, {
        modifiers: plainModifiers(), maxFrames: Math.ceil(35 / PHYSICS_STEP), cutEvery, lives: 3,
      }));
    } finally {
      setActiveRuleSet(rules);
      setActiveRoster(roster);
    }
  };

  it("is almost never cleared without a fence", () => {
    // One lucky ball in sixteen, in the last seconds: the open board is a
    // gamble against the clock, never a plan.
    const runs = play(1e9);
    expect(runs.filter(r => r.won).length).toBeLessThanOrEqual(2);
    expect(runs.filter(r => !r.won).every(r => r.failKind === "timeUp")).toBe(true);
  });

  it("is usually cleared with fences, inside the clock", () => {
    // Measured 13 of 16 (2026-11-24) with fences unlimited; 12 of 16 since the
    // toolbox (TOOLBOX_PLAN.md step 3) gives the map seven and the bot plays
    // by count (8 of 16 at six). The losses are bricks walled off and the
    // last fence spent short.
    const wins = play(45).filter(r => r.won);
    expect(wins.length).toBeGreaterThanOrEqual(10);
    for (const r of wins) {
      expect(r.frames * PHYSICS_STEP).toBeLessThanOrEqual(30);
    }
  });
});

describe("map 2 as the tutorial on bricks", () => {
  const map = byLevel(LADDER, 2) as LevelConfig;

  it("puts the first brick within reach of a ball that is left alone", () => {
    // Lesson one plays itself on most deals: the ball spawns beside the block
    // and touches a brick within seconds with no play at all. A ball on a
    // shallow bounce can miss the block's band for the whole clock, which is
    // what the fence is for, so this holds the MEDIAN and not every deal.
    const rules = getActiveRuleSet();
    const roster = getActiveRoster();
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: { weight: 1 } }]);
    const firsts: number[] = [];
    try {
      for (let seed = 1; seed <= 16; seed++) {
        installClock();
        setRunSeedText(`bot-${seed}`);
        try {
          const ctx = createBotGame(map, 2, plainModifiers(), { mutator: "roll", lives: 3 });
          const g = ctx.game;
          expect(g.balls).toHaveLength(1);
          let f = 0;
          for (; f < Math.ceil(15 / PHYSICS_STEP) && !g.destructibles.some(d => d.destroyed); f++) {
            stepBot(ctx);
          }
          firsts.push(f * PHYSICS_STEP);
          expect(ctx.events.livesLost).toBe(0);
          expect(g.failure ?? null).toBeNull();
        } finally {
          releaseClock();
        }
      }
    } finally {
      setActiveRuleSet(rules);
      setActiveRoster(roster);
    }
    // At least half the deals inside ten seconds (measured: 9 of 16 inside 7 s,
    // and a median of 4 s over 32 deals).
    expect(firsts.filter(t => t <= 10).length).toBeGreaterThanOrEqual(8);
  });

  it("shows the Breaking Things card on the first map with anything breakable, this one included", () => {
    // It waited for a wall flagged `objective`, which the ladder never sets,
    // so the card that explains bricks had never shown on the brick ladder.
    const screen = src("components/game/GameScreen.tsx");
    expect(screen).toMatch(/e\.breakable === true \|\| e\.brittle === true \|\| e\.chest === true/);
    expect(screen).not.toMatch(/e\.objective === true,\n\s*\);/);
    const bricks = (map.entities ?? []) as { brittle?: boolean }[];
    expect(bricks.some(b => b.brittle === true)).toBe(true);
  });

  it("explains a brick as a brick, in every language", () => {
    for (const locale of ["en", "es", "sv", "bn"]) {
      const bundle = JSON.parse(src(`i18n/locales/${locale}.json`));
      expect(bundle.boardInfo.brick.title, `${locale} has no brick explainer`).toBeTruthy();
      expect(bundle.boardInfo.brick.body).toBeTruthy();
      expect(bundle.game.breakTutorialBody).toBeTruthy();
      expect(bundle.boardInfo.brick.body).not.toContain("—");
      expect(bundle.game.breakTutorialBody).not.toContain("—");
    }
    const en = JSON.parse(src("i18n/locales/en.json"));
    // The card says what a fence does to glass, since that is the rule a player
    // reports when they do not know it (BRICKS_PLAN.md rule 7).
    expect(en.game.breakTutorialBody).toMatch(/Fences run through glass/);
    expect(en.game.breakTutorialBody).toMatch(/fenced away from every ball are lost/);
    expect(en.tutorial.steps.breakObstacles.description).not.toMatch(/cannot fence against/);
  });
});

describe("map 3: the slab Meets in an alcove", () => {
  const map = byLevel(LADDER, 3) as LevelConfig;
  type Rect = { id: string; x: number; y: number; width: number; height: number; breakable?: boolean; hitsToBreak?: number; bomb?: boolean };
  const entities = (map.entities ?? []) as Rect[];
  const slabs = entities.filter(e => e.breakable === true);
  const teeth = entities.filter(e => !e.breakable);

  it("is three alcoves a side, each with a slab for its back wall", () => {
    expect(slabs).toHaveLength(6);
    expect(teeth).toHaveLength(4);
    for (const slab of slabs) {
      expect(slab.hitsToBreak).toBe(3);
      expect(slab.bomb).toBe(false);
      // On a side wall, the full height of its alcove.
      expect([45, 855 - slab.width]).toContain(slab.x);
      expect(slab.height).toBe(254);
    }
    // An alcove closed at the mouth is lock-sized: under 10% of the board.
    const depth = teeth[0].width;
    expect((depth * 254) / (810 * 810)).toBeLessThanOrEqual(0.1);
    // Both sides, so a cut down the corridor never buries every slab.
    expect(slabs.filter(e => e.x === 45)).toHaveLength(3);
    expect(slabs.filter(e => e.x === 855 - e.width)).toHaveLength(3);
    // Gaps between a tooth and the slabs beside it are 0: nothing slips behind.
    for (const t of teeth) {
      expect(slabs.some(sl => sl.y + sl.height === t.y && (sl.x === t.x || sl.x + sl.width === t.x + t.width))).toBe(true);
    }
  });

  it("is won by one slab and a lock, or by three slabs, on a sixty-second clock", () => {
    expect(map.win?.require).toEqual([{ kind: "smashed", count: 1, of: "monoliths" }, { kind: "locks", count: 1 }]);
    expect(map.win?.alsoWinIf).toEqual([{ kind: "smashed", count: 3, of: "monoliths" }]);
    expect(map.timeLimit).toBe(60);
    expect(getMapTimeLimit(map, 3)).toBe(60);
  });

  it("locks on its own when the slab the ball was shut in with breaks", () => {
    // The alcove play: the ball deep in a left alcove and heading for the
    // slab, one fence across the mouth. The slab goes, the pocket locks, the
    // map is won, and no second fence is drawn.
    const rules = getActiveRuleSet();
    const roster = getActiveRoster();
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: { weight: 1 } }]);
    installClock();
    setRunSeedText("bot-1");
    try {
      const ctx = createBotGame(map, 3, plainModifiers(), { mutator: "roll", lives: 3 });
      const g = ctx.game;
      const ball = g.balls[0];
      let cuts = 0;
      for (let f = 0; f < Math.ceil(60 / PHYSICS_STEP) && !g.levelComplete && !g.gameOver; f++) {
        if (cuts === 0 && f % 3 === 0 && ball.position.x < 130 && ball.velocity.x < 0 && g.activeWalls.length === 0) {
          if (tryCut(ctx, { x: 290, y: ball.position.y }, { x: 0, y: 1 })) {
            cuts++;
          }
        }
        stepBot(ctx);
      }
      expect(cuts).toBe(1);
      expect(g.levelComplete).toBe(true);
      expect(g.lockedBallsCount).toBe(1);
      expect(ctx.events.livesLost).toBe(0);
    } finally {
      releaseClock();
      setActiveRuleSet(rules);
      setActiveRoster(roster);
    }
  });

  it("is not ended by a cut down the corridor: the ball's side keeps its slabs", () => {
    const rules = getActiveRuleSet();
    const roster = getActiveRoster();
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: { weight: 1 } }]);
    installClock();
    setRunSeedText("corridor");
    try {
      const ctx = createBotGame(map, 3, plainModifiers({ spawnFreezeSeconds: 9999 }), { lives: 3 });
      const g = ctx.game;
      expect(g.balls).toHaveLength(1);
      g.balls[0].position = { x: 520, y: 450 };
      expect(tryCut(ctx, { x: 450, y: 450 }, { x: 0, y: 1 })).toBe(true);
      for (let n = 0; g.activeWalls.length > 0 && n < 2000; n++) {
        stepBot(ctx);
      }
      expect(g.failure ?? null).toBeNull();
      expect(g.destructibles.filter(d => canStillStrike(g, d))).toHaveLength(3);
    } finally {
      releaseClock();
      setActiveRuleSet(rules);
      setActiveRoster(roster);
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
