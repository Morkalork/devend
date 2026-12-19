import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("@/lib/gameAudio", () => ({
  playBallLockSound: () => {}, playBouncerKickSound: () => {}, playWallHitSound: () => {}, playBallCollideSound: () => {},
  playFenceBreakSound: () => {}, playDeathSound: () => {}, playCutClaimedSound: () => {},
  playLevelCompleteSound: () => {},
}));
vi.mock("@/lib/gameHaptics", () => ({
  vibrateBallLock: () => {}, vibrateFenceComplete: () => {}, vibrateBouncerKick: () => {}, vibrateFenceBreak: () => {},
}));

import { createInitialGameData } from "@/lib/initGame";
import { applyCutFn } from "@/lib/physics/applyCut";
import { GameModifiers } from "@/hooks/useActiveModifiers";
import { LevelConfig } from "@/types/level";
import { GrowingWall, Vector2 } from "@/types/game";
import { CanvasGameState } from "@/types/gameState";
import { BALL_WON_REGION_THRESHOLD } from "@/lib/gameConstants";
import {
  setLockDebugEnabled, getLockDecisions, clearLockDecisions, resetLockDebugCache,
} from "@/lib/lockDiagnostics";

// Regression for the FALSE LOCK: a fence sealed a pocket whose only exit was a
// corridor under an obstacle box, just wider than the ball. The ball-size-aware
// capture's cell-quantized core test couldn't see the corridor was passable
// (the ball-centre passband is narrower than a cell and may miss every cell
// centre), severed it, and the lock check right after saw the ball in a small
// disconnected region -> locked a ball that could physically escape. The core
// test now verifies boundary cells geometrically against the wall segments.

const MODS: GameModifiers = {
  ballSpeedMultiplier: 1, ballSizeMultiplier: 1, fenceGenerationSpeedMultiplier: 1,
  scoreMultiplier: 1, shopDiscountMultiplier: 1, pushBonusMultiplier: 1,
  instantFencesPerMap: 0, additionalConcurrentFences: 0, toolboxExtraCount: 0, bentFenceBends: 0, extraLives: 0, extraShopItems: 0,
  shopRestockCount: 0, extraAbilityOffers: 0, freeAbilityPerStore: 0, extraContinues: 0, extraCertificateHours: 0,
  startingCapturePercent: 0, microManagerPerLock: 0,
  fastestBallSlowPercent: 0,
  ballPathPredictionBounces: 0, ballPathPredictionBalls: 0, disablePushYourLuck: 0, ballFreezeDuration: 0,
  freezeUsesPerMap: 0, moverBrake: 0, moverDrive: 0, movingPads: 0, moverDerailPerMap: 0, moverBandPerMap: 0, slowOneBallFactor: 0, freezePickups: 0, ballFreezeCount: 0, autoFreezeDuration: 0,
  openingSlowSeconds: 0, fenceHeadStart: 0, shopInterestPercent: 0, lockStunSeconds: 0, iceFreezeSeconds: 0, freezeUsesPerLock: 0, fastLockBonus: 0, guardrailExtraShields: 0, fenceExtraHits: 0, slingExtraThrows: 0, breakpointsPerMap: 0, stashPerMap: 0, refactorsPerMap: 0, ballMerge: 0, stickyTapsPerMap: 0, startFrozenBalls: 0, scoreBonusPerMissingLife: 0,
  overtimePerLock: 0, overtimePerSuperiorLock: 0, fenceSpeedPerLock: 0, frozenLockBonus: 0, gravityLockBonus: 0, gravityBendMultiplier: 1,
  simultaneousLockBonus: 0, freezeNoCooldown: 0, fenceSpeedPerFence: 0, fenceSpeedPerMapCleared: 0, underParInstantFence: 0, winRequiresSplitLocks: 0,
  bankedSlowPerStep: 0, spaceBonusMultiplier: 1, overtimeCapBonus: 0, freeCheapestOffer: 0,
  wallShieldsPerMap: 0, fenceGraceMs: 0, shipEarlySecondsPerBall: 0,
  scopeCreepImmediate: 0, shipEarlyBonusMultiplier: 1,
  runwayInstantFenceAt: 0, runwayConcurrentFenceAt: 0, runwayFreezeAt: 0,
  spendInstantFencePerChunk: 0, spendFenceSpeedPerChunk: 0, spendCapturePerChunk: 0, spendChunkCapBonus: 0,
  lockThresholdBonus: 0, spawnFreezeSeconds: 0, bugSquashChance: 0, bugSquashSeconds: 0, pickupChanceBonus: 0, shardBombChanceBonus: 0, shardBombsPerMap: 0, pickupPayoutLevel: 0,
  destructibleHitsReduction: 0, breakMultiplierBonus: 0, smashKeepsLockMultiplier: 0,
  startingOvertime: 0, storeLockRelief: 0, parBonus: 0, underParBonusMultiplier: 1,
};

// Board is inset to (45,45)-(855,855). The box's bottom edge sits `gap` world
// units above the bottom board edge; the ball is radius 18 (36 diameter).
function levelWithGap(gap: number): LevelConfig {
  return {
    // Level 3, and it has to stay under ROTATION_MIN_LEVEL (4). From there up a
    // map is dealt in one of four rotations off an UNSEEDED rng, so `box` lands
    // somewhere different run to run - measured at level 6: (200,500)-(400,831)
    // as authored, or (500,500)-(831,700), or (69,200)-(400,400), or
    // (500,69)-(700,400). Every coordinate below (the corner the fence starts
    // at, where the two balls stand, which side the pocket is on) is computed
    // by hand for the authored deal, so in three deals out of four this
    // scenario is not the scenario at all. It usually still failed to lock, for
    // the wrong reason, and sometimes locked - which is exactly the shape of
    // the ~1-in-4 CI failure this file has been showing.
    id: `corridor-${gap}`, level: 3, sizeThreshold: 25, expectedCuts: 14, points: 40,
    maxBalls: 2,
    // Without this the level gets random obstacles, which can move the ball or
    // block the fence so ownership rejects the cut entirely. The two "does NOT
    // lock" assertions below pass either way (a rejected cut also fails to
    // lock), which is why this hid here for so long - but a test that asserts a
    // decision WAS recorded needs the cut to actually land.
    randomShapes: 0,
    entities: [
      { id: "box", kind: "wall", shape: "rect", x: 200, y: 500, width: 200, height: 355 - gap },
    ],
  } as unknown as LevelConfig;
}

function makeGame(level: LevelConfig): CanvasGameState {
  const data = createInitialGameData(level, 3, MODS);
  return {
    spaceGrid: data.spaceGrid, gridRegions: data.gridRegions, regions: data.regions,
    walls: data.walls, obstaclePolygons: data.obstaclePolygons, mirrorPolygons: data.mirrorPolygons,
    boardPolygon: data.boardPolygon, originalArea: data.originalArea,
    basePlayableArea: data.basePlayableArea, balls: data.balls, movers: data.movers,
    activeWalls: [], gameOver: false, levelComplete: false,
    swipeStart: null, swipeRegionId: null, currentSwipePos: null, swipePointerId: null,
    swipeTrail: null, lastTime: 0, accumulator: 0, animationId: 0, lastAutoFreezeAt: 0,
    screenSize: { width: 900, height: 900 },
    boardRect: { left: 0, top: 0, width: 900, height: 900, scale: 1 },
    backgroundColor: "#0a1a10", regionColor: "#1a3020", wallCount: 0,
    wallShieldsRemaining: 0, fastestBallId: data.fastestBallId,
    pushMode: "none", bestRemainingPercent: 100, pushStartPercent: 100,
    levelClearedTime: 0, shimmerStart: 0, shimmerFrozen: false, gameLoopFn: null,
    isRecovering: false, recoveryEndTime: 0, initialSamplePoints: data.initialSamplePoints,
    frozenBallId: null, frozenBallVelocity: null, frozenBallPosition: null,
    lockedBallsCount: 0, lockBonus: 0, superiorLockCount: 0, superiorLockBonus: 0, moneyMultiplier: 1, ballSpeedScale: 1,
    assimilations: new Map(), dissolve: null, bonusCutCells: new Set(),
    lockWinThresholdPercent: BALL_WON_REGION_THRESHOLD, lockMinRegionCells: 0,
    fenceDurability: null, pendingWallBreaks: [], destructibles: data.destructibles,
    pendingDestroys: [], objectDebris: [], stackObjects: data.stackObjects,
    fallingObjects: [], objectivesTotal: data.objectivesTotal, objectivesBroken: 0,
    breakBonus: 0, lastDudAt: 0,
  } as unknown as CanvasGameState;
}

const noopCallbacks = new Proxy({}, {
  get: (_t, prop) => (prop === "then" ? undefined : () => {}),
}) as never;

function completedWall(origin: Vector2, a: Vector2, b: Vector2): GrowingWall {
  return {
    origin, direction: { x: 0, y: 0 },
    startWaypoints: [origin, a], endWaypoints: [origin, b],
    startSegmentIndex: 0, endSegmentIndex: 0,
    startPoint: a, endPoint: b, targetStart: a, targetEnd: b,
    thickness: 6, isComplete: true, activeRegionId: "",
  };
}

/**
 * Seal the area right of the box with a diagonal fence from the box's
 * bottom-right corner up to the right board edge. The pocket's only exit is the
 * corridor under the box. Ball A sits in the pocket, ball B in the open field.
 */
function runScenario(gap: number): CanvasGameState {
  const level = levelWithGap(gap);
  const game = makeGame(level);
  game.balls = game.balls.slice(0, 2);
  const [A, B] = game.balls;
  A.position = { x: 600, y: 800 }; A.velocity = { x: 80, y: 60 }; A.speed = 100;
  B.position = { x: 120, y: 300 }; B.velocity = { x: -70, y: 90 }; B.speed = 114;
  const boxBottomRight = { x: 400, y: 855 - gap };
  applyCutFn(
    completedWall({ x: 620, y: (boxBottomRight.y + 700) / 2 }, boxBottomRight, { x: 855, y: 700 }),
    game, level, 3, MODS, false, false, 0, noopCallbacks,
  );
  return game;
}

describe("corridor under a box: locking requires a REAL seal", () => {
  it("gap 42 (ball diameter 36 fits): the pocket ball does NOT lock", () => {
    const game = runScenario(42);
    expect(game.balls[0].state).toBe("active");
    expect(game.lockedBallsCount).toBe(0);
  });

  // The pocket's only opening is a corridor too narrow for the ball, but it
  // still leads out to the open field where the other ball plays. A player sees
  // that gap and reasonably reads the pocket as unsealed, so locking there is
  // confusing ("either it's sealed or it's not"). Locking now demands a real
  // seal: with a visible opening to living space, the trapped ball keeps
  // playing until the gap is actually closed.
  it("gap 24 (ball cannot fit, but gap still opens to the field): does NOT lock", () => {
    const game = runScenario(24);
    expect(game.balls[0].state).toBe("active");
    expect(game.lockedBallsCount).toBe(0);
  });
});

// This pair was dropped once as flaky: the positive case needs the cut to land,
// and wouldWallOrphanBall was rejecting it about 1 run in 4 on a sightline that
// had nothing to do with this fence. That bug is fixed (see
// orphanCheckLineOfSight.test.ts).
//
// It went on flaking at about the same rate afterwards, for a second and
// entirely separate reason: the fixture was dealt a random map rotation. See
// levelWithGap. Two causes with one rate is why fixing the first one looked
// like it had worked.
describe("lock diagnostics capture the rejection", () => {
  beforeEach(() => {
    localStorage.clear();
    resetLockDebugCache();
    clearLockDecisions();
  });
  afterEach(() => setLockDebugEnabled(false));

  it("records the decision, with the numbers that explain the outcome", () => {
    setLockDebugEnabled(true);
    // A pocket really sealed (the box stands on the floor: no corridor), so a
    // lock is decided. With a corridor too narrow for the ball, that corridor
    // is a crack and stays live ground (spaceGrid.ts), the pocket and the
    // field are one region, and no lock is considered at all.
    runScenario(0);

    const all = getLockDecisions();
    // Wired to the real decision: a recorder that records nothing is worse than
    // none, because it reads as "no lock was considered" when the truth is
    // "nobody was watching".
    expect(all.length, "expected at least one recorded decision").toBeGreaterThan(0);

    // Deliberately not asserting WHICH outcome. What must hold is that every
    // row carries usable numbers.
    for (const d of all) {
      expect(d.regionCells).toBeGreaterThan(0);
      expect(d.denominator).toBeGreaterThan(0);
      expect(d.thresholdPercent).toBeGreaterThan(0);
    }
  });

  it("records nothing through a full cut while the flag is off", () => {
    runScenario(24);
    expect(getLockDecisions()).toEqual([]);
  });
});
