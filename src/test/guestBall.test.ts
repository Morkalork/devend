/**
 * The guest ball (GUEST_BALLS_PLAN.md): the one exception to "the map brings
 * no balls". A map names a guest type and deals one of it on top of whatever
 * the player brought; the brief shows it before the clock starts. And the
 * first guest, the Payload: it locks with a bang.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import { setSimNow, simNow } from "@/lib/simClock";
import { getBallType, getEligibleBallTypes, getGuestBallTypes, getSpawnableBallTypes, selectBallTypesForMap } from "@/lib/ballTypes";
import { fuseLeft, tickPayloads } from "@/lib/physics/payload";
import { processDestroysFn } from "@/lib/physics/destructibles";
import { CellState, worldToGridIndex } from "@/lib/spaceGrid";
import { BALL_MARKS } from "@/lib/rendering/sleek/ballMark";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK, LADDER } from "./fixtures/maps";

const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const GUEST_MAP: LevelConfig = { ...BRICK_BLOCK, id: "guest-map", timeLimit: 120, guest: "payload" } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

describe("a guest is dealt by name", () => {
  it("the catalogue has guests, and none of them is ever rolled or spat", () => {
    const guests = getGuestBallTypes();
    expect(guests.map(g => g.id)).toContain("payload");
    for (const g of guests) {
      expect(g.guestOnly).toBe(true);
      for (const level of [1, 10, 30, 60]) {
        expect(getEligibleBallTypes(level).map(t => t.id)).not.toContain(g.id);
        expect(getSpawnableBallTypes(level).map(t => t.id)).not.toContain(g.id);
      }
    }
    for (const map of LADDER) {
      expect(selectBallTypesForMap(map.id, map.level, 3).map(t => t.id)).not.toContain("payload");
    }
  });

  it("spawns on top of the roster under the tree, and on top of the map's balls under classic", () => {
    installClock();
    setRunSeedText("guest");
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: {} }]);
    const tree = createBotGame(GUEST_MAP, 2).game;
    expect(tree.balls.map(b => b.id).sort()).toEqual(["guest-payload", "roster-1"]);
    const guest = tree.balls.find(b => b.id === "guest-payload")!;
    expect(guest.ability).toBe("payload");
    expect(guest.fuseSeconds).toBe(2);
    expect(guest.payloadRadius).toBe(120);
    expect(guest.detonated).toBe(false);
    setActiveRuleSet("classic");
    const classic = createBotGame(GUEST_MAP, 2).game;
    expect(classic.balls.filter(b => b.id === "guest-payload")).toHaveLength(1);
    expect(classic.balls.length).toBe(3);
  });

  it("deals nothing for a map without one, or with an unknown or non-guest name", () => {
    installClock();
    setRunSeedText("guest");
    setActiveRuleSet("tree");
    expect(createBotGame(BRICK_BLOCK, 2).game.balls.map(b => b.id)).toEqual(["roster-1"]);
    const bogus = { ...GUEST_MAP, guest: "no-such-ball" } as LevelConfig;
    expect(createBotGame(bogus, 2).game.balls.map(b => b.id)).toEqual(["roster-1"]);
    // A roster type is not a guest: the map cannot deal the player a red.
    const red = { ...GUEST_MAP, guest: "red" } as LevelConfig;
    expect(createBotGame(red, 2).game.balls.map(b => b.id)).toEqual(["roster-1"]);
  });

  it("is shown in the brief, with the ball's own mark, and can be set in the Map Builder and dealt in the Playground", () => {
    expect(src("src/ui/game/MapBrief.tsx")).toMatch(/level\.guest/);
    expect(src("src/ui/game/MapBrief.tsx")).toMatch(/label="brief-guest"/);
    expect(src("src/ui/game/mapBriefScenes.ts")).toMatch(/markFor\(ability\)/);
    expect(src("src/components/admin/LevelPanel.tsx")).toMatch(/getGuestBallTypes\(\)/);
    expect(src("src/components/admin/PlaygroundScreen.tsx")).toMatch(/guestOverride/);
    expect(src("src/components/admin/PlaygroundScreen.tsx")).toMatch(/getGuestBallTypes\(\)/);
    expect(src("src/ui/dev/gallery/modals.tsx")).toMatch(/id: "MapBrief-guest"/);
  });

  it("has a name and a description in every language, with no em-dash, and a word for Guest", () => {
    for (const lang of ["en", "es", "sv", "bn"]) {
      const json = JSON.parse(src(`src/i18n/locales/${lang}.json`));
      expect(typeof json.brief.guest).toBe("string");
      if (lang !== "en") {
        const b = json.content.balls.payload;
        expect(typeof b.name).toBe("string");
        expect(b.description).not.toContain("\u2014");
      }
    }
    expect(getBallType("payload")!.description).not.toContain("\u2014");
  });
});

describe("the Payload locks with a bang", () => {
  /** A board with the Payload locked in claimed ground beside the brick block. */
  function lockedBesideTheBricks() {
    installClock();
    setRunSeedText("payload");
    setActiveRuleSet("tree");
    setActiveRoster([{ slot: 1, rungs: {} }]);
    const ctx = createBotGame(GUEST_MAP, 2, plainModifiers({ spawnFreezeSeconds: 9999 }));
    const g = ctx.game;
    const grid = g.spaceGrid!;
    const [mine, guest] = [g.balls.find(b => b.id === "roster-1")!, g.balls.find(b => b.id === "guest-payload")!];
    mine.position = { x: 150, y: 450 };
    // Everything right of x = 580 is the player's: the Payload sits locked in it.
    for (let i = 0; i < grid.cells.length; i++) {
      const col = i % grid.width;
      const x = grid.originX + (col + 0.5) * grid.cellSize;
      if (x > 580 && grid.cells[i] === CellState.ACTIVE) {
        grid.cells[i] = CellState.REMOVED;
        grid.activeCount--;
      }
    }
    guest.position = { x: 610, y: 450 };
    guest.state = "won";
    guest.wonTime = simNow();
    guest.velocity = { x: 0, y: 0 };
    guest.speed = 0;
    return { ctx, g, guest };
  }
  const callbacks = { repaintRegionCanvas: () => {}, setRemainingPercent: () => {} };

  it("lights its fuse at the lock and goes off when it has run, not before", () => {
    const { g, guest } = lockedBesideTheBricks();
    const t0 = simNow();
    expect(fuseLeft(guest, t0)).toBeNull();
    expect(tickPayloads(g, t0)).toBe(0);
    expect(guest.fuseLitAt).toBe(t0);
    expect(fuseLeft(guest, t0)).toBe(1);
    expect(tickPayloads(g, t0 + 1500)).toBe(0);
    expect(fuseLeft(guest, t0 + 1500)).toBeCloseTo(0.25, 5);
    expect(g.pendingBlasts ?? []).toHaveLength(0);
    expect(tickPayloads(g, t0 + 2000)).toBe(1);
    expect(guest.detonated).toBe(true);
    expect(g.pendingBlasts).toHaveLength(1);
    expect(g.pendingBlasts![0].centre).toEqual({ x: 610, y: 450 });
    expect(g.pendingBlasts![0].blast.radius).toBe(120);
    // Once only.
    expect(tickPayloads(g, t0 + 5000)).toBe(0);
    expect(fuseLeft(guest, t0 + 5000)).toBeNull();
  });

  it("breaks the bricks in reach, craters the claimed ground with a rim, and stays locked", () => {
    const { g, guest } = lockedBesideTheBricks();
    const grid = g.spaceGrid!;
    const bricksBefore = g.destructibles.filter(d => !d.destroyed).length;
    const at = (x: number, y: number) => grid.cells[worldToGridIndex(grid, x, y)];
    expect(at(640, 450)).toBe(CellState.REMOVED);
    const t0 = simNow();
    tickPayloads(g, t0);
    setSimNow(t0 + 2000);
    tickPayloads(g, simNow());
    processDestroysFn(g, callbacks, 2);
    // The nearest bricks (their right edge 62 units from the blast) were struck
    // and, being glass, are gone; the far column (198 away) still stands.
    const standing = g.destructibles.filter(d => !d.destroyed).length;
    expect(standing).toBeLessThan(bricksBefore);
    expect(standing).toBeGreaterThan(0);
    // The claimed ground round the lock is open again, reachable from the
    // player's ball through the broken bricks, and the crater has its rim.
    expect(at(640, 450)).toBe(CellState.ACTIVE);
    expect(at(760, 450)).toBe(CellState.REMOVED);
    expect(g.walls.some(w => w.cutId && !w.isObstacleBoundary)).toBe(true);
    // The lock itself stands: the pay was earned, the crater is the price.
    expect(guest.state).toBe("won");
    expect(guest.detonated).toBe(true);
  });

  it("wears a mark of its own, unlike any other ability's", () => {
    expect(BALL_MARKS.payload).toBeDefined();
    expect(BALL_MARKS.payload.length).toBe(2);
  });
});
