/**
 * Boss encounters (issue #56), Phase 1 slice "Release Deadline".
 *
 * Covers the boss-specific pieces: the objective evaluation (defeatBoss), the
 * phase controller (tickBossPhases), the spit/mitosis/panic behaviour, the
 * break-out leap, HP-based shrink, and the win path (defeating the boss ships
 * the map). Note: defeating the boss is what completes a boss map now, so there
 * is no separate objective-gate helper to test.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
vi.mock("@/lib/gameAudio", () => ({ playBouncerKickSound: () => {}, playWallHitSound: () => {}, playCutClaimedSound: () => {}, playLevelCompleteSound: () => {}, playBallLockSound: () => {}, playBossJumpSound: () => {}, playBossLandSound: () => {}, playBossChargeSound: () => {} }));
vi.mock("@/lib/gameHaptics", () => ({ vibrateBallLock: () => {}, vibrateFenceComplete: () => {}, vibrateBouncerKick: () => {}, vibrateFenceBreak: () => {} }));
// Safety net: a Math.random spy in the spit tests must never leak into others.
afterEach(() => vi.restoreAllMocks());

import { tickBossPhases, tickBossSpit } from "@/lib/physics/bossPhases";
import { bossTrapIsDamage, escalateBoss } from "@/lib/physics/checkBallWonState";
import { evaluateObjective } from "@/lib/mapObjectives";
import { updateBall } from "@/lib/physics/updateBall";
import { createRectPolygon } from "@/lib/polygon";
import { createBallEffectState, getSquishEffect, updateBallEffects } from "@/lib/ballEffects";
import type { CanvasGameState } from "@/types/gameState";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";

/** The real map list, for pinning authored boss numbers. */
const REAL_LEVELS = (yaml.load(
  readFileSync(resolve(__dirname, "../../public/maps-archive.yml"), "utf8"),
) as { levels: LevelConfig[] }).levels;
import type { LevelConfig } from "@/types/level";
import type { Ball } from "@/types/game";
import type { MapObjective } from "@/types/objective";
import { simNow } from "@/lib/simClock";

const SHIP_IT: MapObjective = {
  id: "ship-it", name: "Ship It", description: "d", kind: "lockCount", reward: 8, params: { count: 2 },
};

function gameWith(part: Partial<CanvasGameState>): CanvasGameState {
  return {
    lockedBallsCount: 0, superiorLockCount: 0, wallCount: 0, activePlaySeconds: 0,
    objective: null, bossFiredPhases: [], balls: [], spaceGrid: null,
    ...part,
  } as unknown as CanvasGameState;
}

function activeBall(id: string): Ball {
  return {
    id, typeId: "red", state: "active", speed: 100, baseSpeed: 100, topSpeed: 100, radius: 12,
    position: { x: 300, y: 300 }, velocity: { x: 100, y: 0 }, regionId: "r", color: "#f00",
    rotation: 0, flashIntensity: 0, effects: createBallEffectState(), wonSpinSpeed: 0, wonTime: 0,
    assimScale: 1, assimColorFade: 0, ability: "none", lockMultiplier: 1, spawnTime: 0, minimumSpeed: 80,
  } as unknown as Ball;
}

describe("tickBossPhases (#56 phase controller)", () => {
  const level: LevelConfig = {
    id: "level-10", level: 10, sizeThreshold: 15, expectedCuts: 16, points: 20, maxBalls: 2,
    boss: { name: "B", intro: "x", objective: SHIP_IT, phases: [{ id: "p", atSeconds: 3, spawnAdds: 1 }] },
  };

  it("fires once at the threshold, spawns the add, and does not re-fire", () => {
    const game = gameWith({ activePlaySeconds: 5, balls: [activeBall("a")] });
    tickBossPhases(game, level, 10);
    expect(game.bossFiredPhases).toContain("p");
    expect(game.balls.length).toBe(2); // one add spawned

    tickBossPhases(game, level, 10); // same phase must not fire again
    expect(game.balls.length).toBe(2);
  });

  it("does not fire before the threshold", () => {
    const game = gameWith({ activePlaySeconds: 1, balls: [activeBall("a")] });
    tickBossPhases(game, level, 10);
    expect(game.bossFiredPhases).toEqual([]);
    expect(game.balls.length).toBe(1);
  });

  it("never deadlocks: with no active anchor it still fires but spawns nothing", () => {
    const won = { ...activeBall("a"), state: "won" } as Ball;
    const game = gameWith({ activePlaySeconds: 5, balls: [won] });
    tickBossPhases(game, level, 10);
    expect(game.bossFiredPhases).toContain("p"); // marked fired
    expect(game.balls.length).toBe(1);           // but nothing spawned
  });

  it("is a no-op on non-boss maps", () => {
    const plain: LevelConfig = { id: "l", level: 11, sizeThreshold: 10, expectedCuts: 5, points: 20, maxBalls: 2 };
    const game = gameWith({ activePlaySeconds: 99, balls: [activeBall("a")] });
    tickBossPhases(game, plain, 11);
    expect(game.balls.length).toBe(1);
  });
});

describe("boss ball fight (#56 the Release Candidate)", () => {
  function bossBall(hp: number): Ball {
    return { ...activeBall("boss"), isBoss: true, bossHp: hp, bossMaxHp: hp, radius: 24, speed: 120, baseSpeed: 120, minimumSpeed: 90 } as Ball;
  }

  it("a trap DAMAGES the boss while HP remains, DEFEATS it on the last", () => {
    expect(bossTrapIsDamage(bossBall(3))).toBe(true);  // 3 -> break out
    expect(bossTrapIsDamage(bossBall(2))).toBe(true);  // 2 -> break out
    expect(bossTrapIsDamage(bossBall(1))).toBe(false); // 1 -> the trap that defeats it
    expect(bossTrapIsDamage(activeBall("x"))).toBe(false); // a normal ball is never a boss
  });

  const bossLevel: LevelConfig = {
    id: "level-10", level: 10, sizeThreshold: 15, expectedCuts: 16, points: 20, maxBalls: 1,
    boss: {
      name: "B", intro: "x",
      objective: { id: "d", name: "D", description: "d", kind: "defeatBoss", reward: 12 },
      bossBall: { hp: 3, spitIntervalSeconds: 5, maxMinions: 4 },
    },
  };

  /** Drive several spits (wind-up + bud) and return the spawned minions. */
  function spitMinions(boss: Ball): Ball[] {
    const game = gameWith({ balls: [boss], bossMinionCount: 0 });
    for (let s = 5; s <= 30; s += 5) {
      game.activePlaySeconds = s;
      tickBossSpit(game, bossLevel);                   // may start a wind-up
      if (boss.spitChargeStart !== undefined) {
        boss.spitChargeStart -= 1000;                  // pretend the wind-up finished
        tickBossSpit(game, bossLevel);                 // the bud emerges
      }
    }
    return game.balls.filter((b) => b.id.includes("minion"));
  }

  // ── The concurrent minion cap ─────────────────────────────────────────────

  /**
   * The cap counts ACTIVE minions, not minions ever spawned, and that is the
   * whole fight.
   *
   * A total cap would let the player clear the adds once and then face an inert
   * boss. Capping the live ones means locking a minion frees its slot and the
   * boss immediately buds another, so the map is about KEEPING them sealed
   * rather than out-clearing a crowd. Nothing tested this before, which is
   * uncomfortable given it is the entire second layer of the level-10 boss.
   */
  function spitUntilCapped(boss: Ball, level: LevelConfig, game = gameWith({ balls: [boss], bossMinionCount: 0 })) {
    for (let s = 5; s <= 60; s += 5) {
      game.activePlaySeconds = s;
      tickBossSpit(game, level);
      if (boss.spitChargeStart !== undefined) {
        boss.spitChargeStart -= 1000;
        tickBossSpit(game, level);
      }
    }
    return game;
  }

  const cappedLevel = (maxMinions: number): LevelConfig => ({
    ...bossLevel,
    boss: { ...bossLevel.boss!, bossBall: { hp: 3, spitIntervalSeconds: 5, maxMinions } },
  });

  it("never exceeds its concurrent minion cap, however long the map runs", () => {
    for (const cap of [1, 2, 3]) {
      const boss = bossBall(3);
      const game = spitUntilCapped(boss, cappedLevel(cap));
      const live = game.balls.filter(b => b.isMinion && b.state === "active");
      expect(live.length, `cap ${cap}`).toBeLessThanOrEqual(cap);
    }
  });

  it("buds a replacement once a minion is LOCKED, so pressure never stops", () => {
    const boss = bossBall(3);
    const game = spitUntilCapped(boss, cappedLevel(2));
    const atCap = game.balls.filter(b => b.isMinion && b.state === "active");
    expect(atCap.length).toBe(2);

    // Lock one away: 'won' is what checkBallWonState sets on a sealed ball.
    atCap[0].state = "won";

    boss.rainbowSpawnCount = 0;                 // let the spit clock come due again
    const before = game.balls.length;
    spitUntilCapped(boss, cappedLevel(2), game);
    expect(game.balls.length, "a freed slot should refill").toBeGreaterThan(before);
    expect(game.balls.filter(b => b.isMinion && b.state === "active").length).toBe(2);
  });

  it("counts only its own minions toward the cap, not the boss or ordinary balls", () => {
    const boss = bossBall(3);
    const game = gameWith({ balls: [boss, activeBall("plain-1"), activeBall("plain-2")], bossMinionCount: 0 });
    spitUntilCapped(boss, cappedLevel(2), game);
    expect(game.balls.filter(b => b.isMinion && b.state === "active").length).toBe(2);
    expect(boss.isMinion ?? false).toBe(false);
  });

  /**
   * The authored number, pinned. It is a balance decision rather than a
   * mechanism, so it belongs in the map file, but a silent drift back to the
   * old value would change the fight without anyone noticing.
   */
  it("holds the level-10 boss to two adds at a time", () => {
    const level10 = REAL_LEVELS.find(l => l.id === "level-10");
    expect(level10?.boss?.bossBall, "level-10 should still be a boss map").toBeTruthy();
    expect(level10!.boss!.bossBall!.maxMinions).toBe(2);
  });

  it("spits its own minion type (red), never a random one, when the white roll misses", () => {
    // Force the 25% white roll to MISS so every minion is the boss's own type.
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const boss = bossBall(3); // typeId "red"
    const minions = spitMinions(boss);
    rnd.mockRestore();
    expect(minions.length).toBeGreaterThanOrEqual(3);
    expect(minions.every((m) => m.typeId === boss.typeId)).toBe(true); // red only, never random
    expect(new Set(minions.map((m) => m.typeId)).size).toBe(1);        // no variety
    // Each spawns as a small bud attached to the boss (mitosis), not full size.
    expect(minions.every((m) => m.birthParentId === boss.id && (m.bornRadius ?? 0) > m.radius)).toBe(true);
  });

  it("spits a WHITE tappable minion when the 25% roll hits (#57)", () => {
    // Force the white roll to HIT (< 0.25).
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0.1);
    const boss = bossBall(3); // typeId "red"
    const minions = spitMinions(boss);
    rnd.mockRestore();
    expect(minions.length).toBeGreaterThanOrEqual(1);
    // The rolled minions are the white tappable ball, still budded off the boss.
    expect(minions.every((m) => m.typeId === "white" && m.ability === "tappable")).toBe(true);
    expect(minions.every((m) => m.birthParentId === boss.id)).toBe(true);
  });

  it("escalates the boss on a hit: faster, smaller (never below the floor)", () => {
    const b = bossBall(3);
    const r0 = b.radius, s0 = b.speed;
    escalateBoss(b);
    expect(b.speed).toBeGreaterThan(s0);
    expect(b.radius).toBeLessThan(r0);
    expect(b.radius).toBeGreaterThanOrEqual(12); // floor
  });

  it("shrinks toward a normal ball as HP drains, reaching normal size on the last life", () => {
    const b = { ...bossBall(3), radius: 30, bossFullRadius: 30, bossMinRadius: 12 } as Ball;
    b.bossHp = 2; escalateBoss(b);                     // first hit -> hp 2 (midway)
    expect(b.radius).toBeCloseTo(12 + (30 - 12) * 0.5, 3); // 21
    b.bossHp = 1; escalateBoss(b);                     // second hit -> hp 1 (last life)
    expect(b.radius).toBeCloseTo(12, 3);               // exactly a normal ball's size
  });

  it("stops dividing on its last life (bossHp 1)", () => {
    const level: LevelConfig = {
      id: "level-10", level: 10, sizeThreshold: 15, expectedCuts: 16, points: 20, maxBalls: 1,
      boss: {
        name: "B", intro: "x",
        objective: { id: "d", name: "D", description: "d", kind: "defeatBoss", reward: 12 },
        bossBall: { hp: 3, spitIntervalSeconds: 5, maxMinions: 4 },
      },
    };
    const boss = bossBall(1); // down to its last life
    const game = gameWith({ balls: [boss], bossMinionCount: 0 });
    for (let s = 5; s <= 20; s += 5) { game.activePlaySeconds = s; tickBossSpit(game, level); }
    expect(game.balls.filter((b) => b.id.includes("minion")).length).toBe(0);
  });

  it("defeatBoss objective is met only once the boss is defeated", () => {
    const obj: MapObjective = { id: "d", name: "Defeat", description: "d", kind: "defeatBoss", reward: 12 };
    expect(evaluateObjective(obj, { lockedBalls: 0, superiorLocks: 0, cuts: 0, par: 16, activeSeconds: 0, bossDefeated: false }).met).toBe(false);
    expect(evaluateObjective(obj, { lockedBalls: 0, superiorLocks: 0, cuts: 0, par: 16, activeSeconds: 0, bossDefeated: true }).met).toBe(true);
  });

});

describe("boss minion mitosis (#56 attached bud that grows then pinches off)", () => {
  const BOARD = createRectPolygon(0, 0, 600, 400);
  function gameFor(balls: Ball[]): CanvasGameState {
    return { boardPolygon: BOARD, obstaclePolygons: [], walls: [], movers: [], regions: [], creepFactor: 1, balls, mapMutator: null } as unknown as CanvasGameState;
  }
  function parent(): Ball {
    return { ...activeBall("boss"), id: "boss", isBoss: true, radius: 30, position: { x: 300, y: 200 } } as Ball;
  }
  function bud(bornAt: number, p: Ball): Ball {
    return { ...activeBall("m"), radius: 3, bornRadius: 12, bornAt, birthParentId: p.id, birthDirX: 1, birthDirY: 0, position: { x: 340, y: 200 }, velocity: { x: 0, y: 0 } } as Ball;
  }

  it("stays attached to the parent's rim and grows while young", () => {
    const p = parent();
    const b = bud(simNow(), p);
    updateBall(b, 1 / 120, gameFor([p, b]));
    expect(b.birthParentId).toBe("boss");                    // still attached
    expect(b.radius).toBeLessThan(12);                       // still growing
    expect(Math.hypot(b.position.x - p.position.x, b.position.y - p.position.y)).toBeCloseTo(p.radius * 0.85, 0);
  });

  it("follows the parent as it moves (a bud on the cell, not a free ball)", () => {
    const p = parent();
    const b = bud(simNow(), p);
    p.position = { x: 120, y: 90 }; // parent bounced elsewhere
    updateBall(b, 1 / 120, gameFor([p, b]));
    expect(Math.hypot(b.position.x - 120, b.position.y - 90)).toBeCloseTo(p.radius * 0.85, 0);
  });

  it("pinches off at full size and is released outward once grown", () => {
    const p = parent();
    const b = bud(simNow() - 2000, p); // past SPLIT_MS
    updateBall(b, 1 / 120, gameFor([p, b]));
    expect(b.birthParentId).toBeUndefined();
    expect(b.radius).toBe(12);
    expect(b.velocity.x).toBeGreaterThan(0); // released along its birth direction (+x)
  });

  it("releases immediately if the parent is already gone", () => {
    const p = parent();
    const b = bud(simNow(), p);
    updateBall(b, 1 / 120, gameFor([b])); // parent not in the game
    expect(b.birthParentId).toBeUndefined();
  });

  it("breaks out with a full-stop wind-up, an arcing leap, then a landing splat", () => {
    const now = simNow();
    const mk = (dtBack: number) => ({
      ...activeBall("boss"), isBoss: true, position: { x: 100, y: 200 }, velocity: { x: 40, y: 0 },
      bossLeapAt: now - dtBack, leapFromX: 100, leapFromY: 200, leapToX: 300, leapToY: 200,
    } as Ball);

    // Wind-up: a full stop at the trap spot (still at the start, not moving).
    const crouch = mk(50);
    updateBall(crouch, 1 / 120, gameFor([crouch]));
    expect(crouch.position.x).toBeCloseTo(100, 3);
    expect(crouch.position.y).toBeCloseTo(200, 3);
    expect(crouch.bossLeapAt).toBeDefined();

    // Mid-arc (after the 190ms wind-up): ~halfway across and lifted by the hop.
    const arc = mk(190 + 260);
    updateBall(arc, 1 / 120, gameFor([arc]));
    expect(arc.position.x).toBeGreaterThan(150);
    expect(arc.position.x).toBeLessThan(250);
    expect(arc.position.y).toBeLessThan(200);
    expect(arc.bossLeapAt).toBeDefined();

    // Past the full duration: lands on target, clears the leap, fires the squish.
    const land = mk(5000);
    updateBall(land, 1 / 120, gameFor([land]));
    expect(land.bossLeapAt).toBeUndefined();
    expect(land.position.x).toBeCloseTo(300, 3);
    expect(land.position.y).toBeCloseTo(200, 3);
    // The AXIS is recorded on the landing frame; the shape follows over the
    // next few, because the contact face forms before the mass slumps and the
    // ball is still exactly round on the frame it lands. So the axis is checked
    // here and the deformation one tick later.
    expect(getSquishEffect(land.effects).ny).toBeCloseTo(1, 3); // straight down
    updateBallEffects(land.effects, 1 / 60, simNow() + 60);
    expect(getSquishEffect(land.effects).active).toBe(true);    // landing squash
  });

  it("the boss stops dead and swells ~25% mid-division, then restores", () => {
    const now = simNow();
    const dividing = { ...activeBall("boss"), isBoss: true, radius: 20, position: { x: 300, y: 200 }, velocity: { x: 120, y: 0 }, splitAnimAt: now - 600 } as Ball;
    const normal = { ...activeBall("boss2"), isBoss: true, radius: 20, position: { x: 300, y: 200 }, velocity: { x: 120, y: 0 } } as Ball;
    updateBall(dividing, 1 / 120, gameFor([dividing]));
    updateBall(normal, 1 / 120, gameFor([normal]));
    expect(dividing.position.x).toBeCloseTo(300, 3);          // immobile while dividing
    expect(normal.position.x).toBeGreaterThan(300);           // a normal boss keeps moving
    expect(dividing.radius).toBeCloseTo(25, 3);               // swollen +25% at the mid-point
    // Past SPLIT_MS it deflates back to its remembered base size.
    dividing.splitAnimAt = now - 2000;
    updateBall(dividing, 1 / 120, gameFor([dividing]));
    expect(dividing.splitAnimAt).toBeUndefined();
    expect(dividing.radius).toBeCloseTo(20, 3);
  });
});
