import { GrowingWall, Ball, Region, Vector2, WinReason } from "@/types/game";
import { traceContours, snapOutlineToWalls } from "@/lib/rendering/regionContour";
import { CanvasGameState } from "@/types/gameState";
import { LevelConfig } from "@/types/level";
import { GameModifiers } from "@/hooks/useActiveModifiers";
import { GameCallbacks } from "./gameCallbacks";
import { checkAndUpdateBallWonStates, applyMicroManagerSpeedCap } from "./checkBallWonState";
import { lockedInsideUnarmedLauncher } from "./launcher";
import { handleGameOverFn } from "./handleGameOver";
import { ballStruckFence } from "./fenceStrike";
import { fenceBudgetOutcome } from "@/lib/fenceBudget";
import { nextFence, spendTool, toolboxExhausted } from "@/lib/toolbox";
import { mapFailure, type MapFailure, type MapFailKind } from "@/lib/mapFailure";
import { criterionMet, winConditions } from "@/lib/winConditions";
import type { TFunction } from "i18next";
import {
  pointToSegmentDistance,
  lineSegmentIntersection,
  vec2Length,
} from "@/lib/polygon";
import { Wall } from "@/lib/wallGeometry";
import {
  CellState,
  rasterizeCutToGrid,
  findGridRegions,
  getRemainingPercent,
  captureUnreachableCells,
  buildGridRegionMap,
  findGridRegionForBall,
  floodRemovedEnclosure,
  worldToGridIndex,
} from "@/lib/spaceGrid";
import {
  reassignBallsToRegions,
  validateAllBallOwnership,
  wouldWallOrphanBall,
  paintCellRegionIds,
} from "@/lib/regionOwnership";
import { generateRegionId, generateWallId } from "@/lib/gameUtils";
import { findSubRegionsGrid, buildPolygonFromSamples } from "@/lib/regionSplit";
import { rebuildWallGrid } from "@/lib/physics/wallGrid";
import { buryClaimedBricks } from "@/lib/physics/destructibles";
import { reportFenceFinished, reportLifeLost } from "@/lib/gameTelemetry";
import { engagementProgress } from "@/lib/scoreEngagement";
import { calculateScore, getShipEarlyPercent } from "@/lib/scoring";
import { readLockAxes } from "@/lib/lockCapacity";
import { effectivePar } from "@/lib/par";
import { tickBoardTilt } from "@/lib/physics/boardTiltTick";
import { getMapTimeLimit, isTimingExempt } from "@/lib/mapTiming";
import { anyGateTargetCanReach, bossTrappedOutside, gateAreas, sealedPendingCells } from "@/lib/coloredAreas";
import { getFenceType, STANDARD_FENCE_ID } from "@/lib/fences";
import { smashRequirementLost } from "@/lib/physics/smashReach";
import { cutWouldBuryArea } from "@/lib/physics/areaReach";
import { retargetAutoscalers } from "@/lib/physics/autoscale";
import { smashCounts } from "@/lib/destructibleClass";
import { lostRequirement } from "@/lib/physics/requirementReach";
import { mutatorOvertimePremium } from "@/lib/mapMutators";
import { objectiveClearReward } from "@/lib/mapObjectives";
import { wasteCapturedPickups } from "@/lib/pickups";
import { tickCircuitOnCut } from "@/lib/physics/circuit";
import { tickChargeOnCut } from "@/lib/physics/charge";
import { tickDataStreamOnCut } from "@/lib/physics/dataStream";
import { LOCK_TOTAL_DURATION, LEVEL_CLEAR_HOLD_MS, BASE_BALL_RADIUS } from "@/lib/gameConstants";
import { buildScoreDebrief } from "@/lib/scoreDebrief";
import { anyLockFlashActive } from "@/lib/lockFlash";
import { playCutClaimedSound, playLevelCompleteSound } from "@/lib/gameAudio";
import {
  resolveWinSpec, isWinMet, winReasonFor, winBonusPercent, metAlternative, requirementsMet,
  evaluateWinCondition,
} from "@/lib/winSpec";
import type { WinSnapshot, WinSpec } from "@/types/winSpec";
import { deliveredCount } from "@/lib/physics/deliveryBox";
import { simNow } from "@/lib/simClock";

function isBallOnCutLine(ball: Ball, wall: GrowingWall): boolean {
  const checkWaypoints = (waypoints: Vector2[]): boolean => {
    for (let i = 0; i < waypoints.length - 1; i++) {
      if (pointToSegmentDistance(ball.position, waypoints[i], waypoints[i + 1]) < 0.5) return true;
    }
    return false;
  };
  return checkWaypoints(wall.startWaypoints) || checkWaypoints(wall.endWaypoints);
}

/**
 * Balls you can still do something with.
 *
 * The counter behind both "every ball is locked" and the HUD's last-ball
 * warning, defined once because those two must not be able to disagree: a
 * warning that says "this is your last ball" on a board the win check thinks
 * still has two is worse than no warning.
 *
 * A dormant ball (#73) counts as in play - it has not entered yet, so the
 * lock-all win must not fire until it has been booted and then trapped. A won
 * ball has speed 0 and is excluded by both tests.
 */
export function countBallsInPlay(
  balls: ReadonlyArray<{ state: string; speed: number }>,
): number {
  let n = 0;
  for (const b of balls) {
    if (b.state !== 'won' && (b.speed > 0 || b.state === 'dormant')) n++;
  }
  return n;
}

function areAllBallsWon(game: CanvasGameState): boolean {
  // Single allocation-free scan (runs every frame via the win-condition check):
  // true iff at least one ball counts and every counting ball is won.
  let any = false;
  for (const b of game.balls) {
    if (b.speed > 0 || b.state === 'won' || b.state === 'dormant') { any = true; break; }
  }
  return any && countBallsInPlay(game.balls) === 0;
}

function getGridRemainingPercent(game: CanvasGameState): number {
  if (game.spaceGrid) return getRemainingPercent(game.spaceGrid);
  const combined = game.regions.reduce((s, r) => s + (r.estimatedArea ?? 0), 0);
  return (combined / game.originalArea) * 100;
}

function wouldWallTrapBallCheck(start: Vector2, end: Vector2, game: CanvasGameState): boolean {
  return wouldWallOrphanBall(start, end, game.balls, game.regions, game.walls, game.spaceGrid);
}

/**
 * Capture (REMOVE from the space grid) every cell no active ball can physically
 * reach. This captures fenced-off, ball-free areas AND pockets sealed behind an
 * obstacle by a gap too narrow for the ball to fit through (which plain 1-cell
 * connectivity wrongly counts as reachable — the "shadow behind the obstacle").
 * A won ball counts as no ball, so a region a ball just locked in is captured.
 * game.gridRegions is left holding only the surviving (ball-bearing) regions.
 */
function captureUnreachableSpace(game: CanvasGameState): {
  gridRegions: ReturnType<typeof findGridRegions>;
  gridRegionMap: ReturnType<typeof buildGridRegionMap>;
} | null {
  if (!game.spaceGrid) return null;
  // Wall segments let the capture verify borderline corridors geometrically
  // instead of severing every gap the cell grid can't resolve (false locks).
  captureUnreachableCells(game.spaceGrid, game.balls, game.walls);
  // The bricks that ground was holding go with it (BRICKS_PLAN.md rule 4).
  buryClaimedBricks(game);

  // Recompute the surviving regions (all now ball-reachable) for downstream
  // bookkeeping. Neighbour-search fallback locates balls whose grid-cell centre
  // sits in a REMOVED cell (e.g. touching a mirror boundary).
  const gridRegions = findGridRegions(game.spaceGrid);
  const gridRegionMap = buildGridRegionMap(gridRegions);
  const regionsWithBalls = new Set<(typeof gridRegions)[number]>();
  for (const ball of game.balls) {
    if (ball.state === 'won') continue;
    const ballRegion = findGridRegionForBall(game.spaceGrid, gridRegionMap, ball.position.x, ball.position.y);
    if (ballRegion) regionsWithBalls.add(ballRegion);
  }
  game.gridRegions = [...regionsWithBalls];
  // Return the FULL region set + map: checkBallWonState needs the same thing and
  // the grid cells don't change before it runs, so it reuses these instead of
  // recomputing findGridRegions + a ~3600-entry Map every cut.
  return { gridRegions, gridRegionMap };
}

/** How long a claim flash lives, in ms. Short: it is punctuation, not an event. */
const CLAIM_FLASH_MS = 420;
/** Below this many cells a claim is a sliver, and flashing it is just noise. */
const CLAIM_MIN_CELLS = 6;

/**
 * The lock pass: lock every ball whose pocket now qualifies, then capture and
 * tint what those locks closed off.
 *
 * Lifted out of applyCutFn so it can run WITHOUT a cut. A pocket that holds a
 * ball and a brick does not lock (the brick would be buried); it locks when its
 * last brick breaks, and nothing is being cut at that moment
 * (settleBrickHeldLocks below). One body for both, so a lock that waited is
 * paid, captured and tinted exactly like one that did not.
 *
 * Returns false when the pass ended the map (a ball sealed inside a barrel
 * that had not finished ejecting): the caller stops there.
 */
function runLockPass(
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  cumulativeLockedBalls: number,
  callbacks: GameCallbacks,
  preCaptureCells: Uint8Array | null,
  capturedRegions: Parameters<typeof checkAndUpdateBallWonStates>[5],
  fenceTypeId: string,
): boolean {
  const lockedBefore = game.lockedBallsCount;
  game.percentBeforeLocks = getGridRemainingPercent(game);
  // Snapshot the superior tally so the tint pass below can tell whether the
  // lock it is about to paint was a tight seal. The grade is decided inside
  // checkBallWonState and nothing else carries it out here.
  const superiorBefore = game.superiorLockCount;
  // Who was already sealed before this cut, so the launcher check below reads
  // only the balls THIS cut locked.
  const wonBefore = new Set(game.balls.filter(b => b.state === "won").map(b => b.id));
  const anyBallWon = checkAndUpdateBallWonStates(
    game, activeModifiers, cumulativeLockedBalls, callbacks, preCaptureCells, capturedRegions,
    resolveWinSpec(level, activeModifiers),
    // The cut that SEALED it decides the lock band and the qualified pay, not
    // the walls that happen to bound the pocket. "I closed this with a
    // Semaphore" is what the player did; a rule read off the boundary would
    // depend on geometry they were not thinking about.
    fenceTypeId,
  );
  // A boss that broke out of a trap has jumped to another room: read it again.
  if (game.spaceGrid) {
    retargetAutoscalers(game.balls, game.regions, game.spaceGrid.initialActiveCount);
  }
  const wasSuperior = game.superiorLockCount > superiorBefore;

  // A ball sealed inside a barrel that has not finished ejecting fails the map.
  // Reached only if a cut ever completes while a launcher is un-armed - which
  // the fence block in useGameInput is meant to prevent - so this is the rule's
  // safety net rather than its everyday path. Same shape as the time-up fail:
  // dock ONE life and restart the map fresh, or end the run at the last life.
  if (anyBallWon) {
    const justWon = game.balls.filter(b => b.state === "won" && !wonBefore.has(b.id));
    if (lockedInsideUnarmedLauncher(game, justWon)) {
      failMapCostingALife(
        game, level, levelNumber, activeModifiers, callbacks,
        mapFailure("launcherPrematureLock", resolveWinSpec(level, activeModifiers), readWinSnapshot(game, level)));
      return false;
    }
  }
  if (anyBallWon) {
    // How many balls this cut locked: the simultaneous-trap multiplier pays
    // x2/x3 for multi-locks, and the tint mask below stores the same count so
    // multi-ball pockets render brighter (pay and visual stay in sync).
    const newlyLocked = Math.max(1, game.lockedBallsCount - lockedBefore);
    // A ball locked during this cut. It was still an active ball when the capture
    // above ran, so the region it locked in wasn't captured then and would linger
    // as an uncaptured (active) region beside the obstacle until the next cut -
    // the "shadow behind the obstacle". Capture ball-free regions again now that
    // it's won, and repaint (the region-fill's space-grid mask then renders those
    // cells as captured instead of punching them dark).
    const grid = game.spaceGrid;
    // Snapshot ACTIVE cells so we can tag what this lock captures and give it
    // the persistent accent tint that marks locked territory.
    const before = grid ? Uint8Array.from(grid.cells) : null;
    captureUnreachableSpace(game);
    if (grid && before) {
      if (!grid.lockCaptured) grid.lockCaptured = new Uint8Array(grid.cells.length);
      // The capture diff alone under-covers the pocket: the sealing fence's own
      // raster band and any cells captured in the PRE-lock pass (e.g. the acute
      // tip of a wedge the ball never fit into) aren't in the diff, so they
      // rendered as dark, cell-quantized fringes between the tint and the fence
      // line. Flood from the diff across REMOVED cells, stopping at actual wall
      // segments: the tint then spans the whole enclosed chamber, up to (never
      // across) each bounding fence, obstacle edge and board edge.
      const seeds: number[] = [];
      for (let i = 0; i < grid.cells.length; i++) {
        if (before[i] === CellState.ACTIVE && grid.cells[i] === CellState.REMOVED) {
          seeds.push(i);
        }
      }
      if (seeds.length > 0) {
        // The mask stores the lock INTENSITY (balls locked by this cut), not
        // just 0/1: pockets that trapped 2+ balls at once render a brighter
        // tint (see GameCanvas step 2b). Never downgrade an earlier pocket.
        const intensity = Math.min(newlyLocked, 255);
        // Bounded to the captured area's own box, generously inflated so the
        // tint can still pick up cells captured in an earlier pass within the
        // same chamber, while a flood escaping through a sub-ball-width gap
        // cannot reach the space beyond. A cell budget could not tell those two
        // apart; a box can.
        const pad = 6;
        let minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity;
        for (const idx of seeds) {
          const r = (idx / grid.width) | 0;
          const c = idx % grid.width;
          if (c < minCol) minCol = c;
          if (c > maxCol) maxCol = c;
          if (r < minRow) minRow = r;
          if (r > maxRow) maxRow = r;
        }
        // Smallest ball still in play, so the gate only blocks a slit that NO
        // ball could have passed. Blocking on a bigger ball's width would wall
        // off gaps a smaller one legitimately uses, and under-fill the tint.
        const liveRadii = game.balls
          .filter(b => b.state !== 'won' && b.state !== 'dormant')
          .map(b => b.radius);
        const throatWidth = 2 * (liveRadii.length > 0 ? Math.min(...liveRadii) : BASE_BALL_RADIUS);
        const bounded = floodRemovedEnclosure(grid, seeds, game.walls, {
          bounds: {
            minCol: minCol - pad, maxCol: maxCol + pad,
            minRow: minRow - pad, maxRow: maxRow + pad,
          },
          minThroatWidth: throatWidth,
        });
        if (!grid.superiorCaptured) grid.superiorCaptured = new Uint8Array(grid.cells.length);
        for (const idx of bounded) {
          if (grid.lockCaptured[idx] < intensity) grid.lockCaptured[idx] = intensity;
          // Never downgrade: a pocket that ever held a superior lock keeps the
          // mark, the same way lockCaptured keeps its highest intensity.
          if (wasSuperior) grid.superiorCaptured[idx] = 1;
        }
      }
    }
  }

  return true;
}

/**
 * Lock the pockets that were waiting on their bricks.
 *
 * A pocket holding a ball and a brick is refused as a lock (checkBallWonState),
 * and nothing cuts when its last brick breaks, so the lock that is now due
 * would wait for the player's next fence. This runs the lock pass at once:
 * called each frame after the destroys are processed, and a no-op unless a
 * brick broke while a lock was waiting.
 *
 * Everything a cut does after its lock pass, minus what belongs to the fence:
 * no cut is counted and no fence effect fires.
 */
export function settleBrickHeldLocksFn(
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  cumulativeLockedBalls: number,
  callbacks: GameCallbacks,
): void {
  if (!game.brickLockRecheckDue) {
    return;
  }
  game.brickLockRecheckDue = false;
  if (game.levelComplete || game.gameOver || !game.spaceGrid) {
    return;
  }
  // Re-armed by the pass itself if a pocket is still held by a brick.
  game.brickHeldLocks = false;
  const lockedBefore = game.lockedBallsCount;
  if (!runLockPass(
    game, level, levelNumber, activeModifiers, cumulativeLockedBalls, callbacks,
    null, null, STANDARD_FENCE_ID,
  )) {
    return;
  }
  if (game.lockedBallsCount === lockedBefore) {
    return;
  }
  wasteCapturedPickups(game);
  callbacks.repaintRegionCanvas();
  callbacks.render();
  applyMicroManagerSpeedCap(game.balls, activeModifiers, cumulativeLockedBalls + game.lockedBallsCount);
  const percent = evaluateWinConditions(game, level, levelNumber, activeModifiers, callbacks);
  if (percent !== null) {
    game.spaceRemainingPercent = percent;
  }
}

/**
 * Flash the ground this cut just took.
 *
 * The cells are the difference between the grid before the capture and after,
 * traced into smooth outlines the same way a lock flash traces its pocket, so
 * the two effects speak in one visual language rather than one being cells and
 * the other a shape.
 *
 * Silent for tiny claims. Every cut shaves a few cells off somewhere, and
 * flashing those turns the punctuation into a stutter.
 */
function recordClaimFlash(game: CanvasGameState, before: Uint8Array | null): void {
  const grid = game.spaceGrid;
  if (!grid || !before) return;
  const cells = grid.cells;
  const claimed = new Set<number>();
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== before[i]) claimed.add(i);
  }
  if (claimed.size < CLAIM_MIN_CELLS) return;

  const gw = grid.width;
  const contours = snapOutlineToWalls(
    traceContours(grid, (col, row) => claimed.has(row * gw + col)),
    game.walls,
    grid.cellSize,
  );
  if (contours.length === 0) return;
  (game.claimFlashes ??= []).push({ contours, startTime: simNow() });
}

export function applyCutFn(
  wall: GrowingWall,
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  tutorialMode: boolean,
  tutorialCutMade: boolean,
  cumulativeLockedBalls: number,
  callbacks: GameCallbacks,
): void {
  const { balls } = game;

  for (const ball of balls) {
    if (ball.state === 'won') continue;
    if (ball.state === 'dormant') continue; // un-booted (#73): fences pass through it
    if (isBallOnCutLine(ball, wall)) {
      // The same death as a ball cutting a growing fence, caught at completion
      // instead of during growth - so it costs the same. It used to end the run
      // outright while the growth path docked one life, and which one you got
      // came down to whether the fence finished a frame before the ball arrived
      // or a frame after. That is not something a player decides or can even
      // see, so it cannot be something they are charged differently for.
      ballStruckFence(game, ball, level, levelNumber, activeModifiers, callbacks,
        mapFailure("ballHitFence", resolveWinSpec(level, activeModifiers), readWinSnapshot(game, level)),
        wall.fenceTypeId);
      return;
    }
  }

  // Reject walls that would orphan a ball
  {
    const allSegs: { start: Vector2; end: Vector2 }[] = [];
    for (let i = 0; i < wall.startWaypoints.length - 1; i++) {
      allSegs.push({ start: wall.startWaypoints[i], end: wall.startWaypoints[i + 1] });
    }
    for (let i = 0; i < wall.endWaypoints.length - 1; i++) {
      allSegs.push({ start: wall.endWaypoints[i], end: wall.endWaypoints[i + 1] });
    }
    for (const seg of allSegs) {
      if (wouldWallTrapBallCheck(seg.start, seg.end, game)) {
        game.activeWalls = game.activeWalls.filter(w => w !== wall);
        // Say so. Both refusals in this block happen at COMPLETION, so the
        // fence draws the whole way across and then vanishes - which reads
        // less like a rule than a cut that never started, and was reported as
        // "could there be an invisible object there?". See lib/gameMessages.
        callbacks.onGameMessage?.("cutWouldTrapBall");
        return;
      }
    }
    // A fence that buries bricks the win still needs is NOT refused: any fence
    // may be drawn (BRICKS_PLAN.md). If enough bricks are left elsewhere the
    // map goes on; if not, it is lost, like any other requirement that can no
    // longer be met (evaluateWinConditions, "objectiveBuried").
    // And for the zone the win still needs a ball locked in: sealing it empty
    // used to cost a life on the spot (the areaUnreachable failure below), on
    // the map that introduces the zone. See areaReach.cutWouldBuryArea.
    const spec = resolveWinSpec(level, activeModifiers);
    if (cutWouldBuryArea(game, spec, readWinSnapshot(game, level), allSegs, wall.thickness)) {
      game.activeWalls = game.activeWalls.filter(w => w !== wall);
      callbacks.onGameMessage?.("cutWouldBuryArea");
      return;
    }
  }

  // Commit fence segments to wall list and rasterize them into the grid.
  // Each segment keeps the cell indices its rasterization removed, plus its
  // fence type's durability budget — both needed if the fence later breaks
  // (see breakFenceWall.ts).
  // One id for the whole gesture, shared by every segment it lays down. A cut
  // that bounces is several walls and one fence, and the Redeploy throw is
  // spent per FENCE.
  const cutId = generateWallId();
  reportFenceFinished(game, levelNumber, wall.fenceTypeId);
  const addSegmentWalls = (waypoints: Vector2[]) => {
    const now = simNow();
    for (let i = 0; i < waypoints.length - 1; i++) {
      const segment: Wall = {
        id: generateWallId(),
        start: { ...waypoints[i] },
        end: { ...waypoints[i + 1] },
        thickness: wall.thickness,
        createdAt: now,
        // Every segment of one cut is the same kind of fence. Carried per
        // segment rather than per cut because a fence is only ever read as
        // walls after this point - the GrowingWall is gone.
        fenceTypeId: wall.fenceTypeId ?? STANDARD_FENCE_ID,
        player: wall.player ?? 0,
        cutId,
      };
      if (game.spaceGrid) {
        segment.rasterCells = rasterizeCutToGrid(game.spaceGrid, waypoints[i], waypoints[i + 1], wall.thickness);
      }
      // Durability: the fence type's own budget, when it states one.
      const ownHits = getFenceType(wall.fenceTypeId).maxHits;
      if (ownHits != null) {
        // Tensioned Wire: more touches for a fence that has a budget at all.
        const hits = ownHits + (game.fenceExtraHits ?? 0);
        segment.maxHits = hits;
        segment.hitsLeft = hits;
      }
      game.walls.push(segment);
    }
  };
  addSegmentWalls(wall.startWaypoints);
  addSegmentWalls(wall.endWaypoints);

  // Snapshot the grid with the new fence rasterized but BEFORE reachability
  // capture severs any sub-ball-width gaps. The lock check uses it to demand a
  // REAL seal: a ball only locks in a pocket enclosed by actual barriers, not
  // one the capture "closed" across a gap the ball merely can't fit through.
  const preCaptureCells = game.spaceGrid ? Uint8Array.from(game.spaceGrid.cells) : null;

  // The grid regions this computes are still valid at the lock check below (no
  // code between mutates grid cells), so hand them off to avoid recomputing.
  const capturedRegions = captureUnreachableSpace(game);
  recordClaimFlash(game, preCaptureCells);

  // Update sample-based regions.
  //
  // Built fresh rather than reusing game.wallGrid: the fence's own segments were
  // pushed above, and a stale index would let samples adjacent to the new fence
  // connect straight through it - silently merging the two halves of the cut the
  // player just made. One O(walls) build per cut is nothing next to what the
  // index saves inside the split (profiled at ~90% of the whole cut pass).
  const splitIndex = rebuildWallGrid(null, game.walls, game.boardPolygon ?? null);
  const updatedRegions: Region[] = [];
  for (const region of [...game.regions]) {
    const subRegions = findSubRegionsGrid(region, game.balls, game.walls, splitIndex);
    if (subRegions.length <= 1) {
      if (subRegions.length === 1) {
        updatedRegions.push({
          ...region,
          samplePoints: subRegions[0].samples,
          estimatedArea: subRegions[0].samples.length * 15 * 15,
        });
      }
      continue;
    }
    // A ball-free part normally goes: the capture just took its ground. On a
    // board with a membrane, a gate or a portal the capture may have KEPT it,
    // because a ball can still get in that way (GridLink), and then it has to
    // stay a region, or the ball that comes through has nowhere to belong and
    // is thrown back out of it.
    const grid = game.spaceGrid;
    const keptByLink = (samples: Vector2[]) => {
      if (!grid?.links?.length || samples.length === 0) return false;
      let live = 0;
      for (const p of samples) {
        const i = worldToGridIndex(grid, p.x, p.y);
        if (i >= 0 && grid.cells[i] === CellState.ACTIVE) live++;
      }
      return live * 2 > samples.length;
    };
    for (const sub of subRegions.filter(r => r.hasBalls || keptByLink(r.samples))) {
      const result = buildPolygonFromSamples(sub.samples, sub.samples.length);
      if (result && result.estimatedArea > 100) {
        updatedRegions.push({ id: generateRegionId(), polygon: result.polygon, estimatedArea: result.estimatedArea, samplePoints: result.samplePoints });
      }
    }
  }
  game.regions = updatedRegions;
  if (game.spaceGrid) paintCellRegionIds(game.spaceGrid, game.regions);

  callbacks.collectAndDrawRemovedSamples();
  // paintCellRegionIds ran just above for the new regions, so the grid gives
  // each ball's region in O(1) here (falling back to the sample scan near walls)
  // instead of the O(balls x regions x samples x walls) scan this used to be.
  reassignBallsToRegions(game.balls, game.regions, game.walls, game.spaceGrid);
  validateAllBallOwnership(game.balls, game.regions, game.walls, game.spaceGrid);
  // Autoscalers read their new room here, with every ball in its region.
  if (game.spaceGrid) {
    retargetAutoscalers(game.balls, game.regions, game.spaceGrid.initialActiveCount);
  }
  game.activeWalls = game.activeWalls.filter(w => w !== wall);
  playCutClaimedSound();

  // Remaining space as this cut left it, BEFORE any lock drains the board.
  //
  // Locking the last ball captures everything still unreachable, so remaining
  // drops to 0% and the size threshold is then met as a CONSEQUENCE of the lock.
  // Comparing against that would let every all-locked win claim it also cleared
  // the board. Measured here, the number is the space this cut genuinely
  // captured, so "the space target was also met" can only be said when it is
  // independently true.
  if (!runLockPass(
    game, level, levelNumber, activeModifiers, cumulativeLockedBalls, callbacks,
    preCaptureCells, capturedRegions, wall.fenceTypeId ?? STANDARD_FENCE_ID,
  )) {
    return;
  }

  // Pickups: any token whose cell got captured WITHOUT a lock claiming it is
  // wasted (empty-space capture, or the fence was drawn straight over it).
  // Runs after the lock pass, so a properly sealed token was already claimed.
  wasteCapturedPickups(game);

  // "Wire the Integration": light any circuit terminals this fence routed
  // through; completing the circuit opens its sealed bonus vault (reopens space
  // + repaints), reflected by the single paint below.
  tickCircuitOnCut(game, wall, callbacks);

  // "Deploy Charge": arm any fuse this fence routed over (it detonates later,
  // on its telegraphed delay, in tickCharges).
  tickChargeOnCut(game, wall, callbacks);

  // "Data Stream": harvest any seam spans this fence ran along (scaled payoff).
  tickDataStreamOnCut(game, wall, callbacks);

  // Paint the region canvas ONCE per cut, here at the end, reflecting the FINAL
  // grid (post-capture, post-lock), then present. It used to repaint mid-cut AND
  // again after a lock's recapture - two full contour-trace + GPU-texture passes
  // on the hitchiest frame. One pass halves that work on lock frames.
  callbacks.repaintRegionCanvas();
  callbacks.render();

  // Issue #37: ball speeds are flat — no per-cut acceleration ramp. Only the
  // MicroManager upgrade still caps speeds, floored so the stack never drops a
  // ball below MIN_BALL_SPEED_FACTOR of normal (issue #42).
  applyMicroManagerSpeedCap(balls, activeModifiers, cumulativeLockedBalls + game.lockedBallsCount);

  // This fence completed and partitioned the space: it counts toward the fence
  // budget (only successful cuts do).
  game.completedCuts += 1;
  callbacks.setCompletedCuts?.(game.completedCuts);
  // The toolbox (lib/toolbox.ts): a completed cut spends one of its fence
  // type, and the next cut draws the same type while any is left, else the
  // first fence tool that has some. Spent here, with the budget, for the same
  // reason the budget counts completed cuts only: a fence a ball destroys
  // mid-draw was never built.
  if (game.toolbox) {
    spendTool(game.toolbox, wall.fenceTypeId ?? STANDARD_FENCE_ID);
    const next = nextFence(game.toolbox, game.selectedFenceTypeId);
    if (next !== null) {
      game.selectedFenceTypeId = next;
    }
    callbacks.onToolboxChanged?.();
  }

  const percent = evaluateWinConditions(game, level, levelNumber, activeModifiers, callbacks);

  // Sporadic board tilt (issue #77). Rolled here, right after a cut has changed
  // how much is cleared, because the tiers are PROGRESS not time: tying them to
  // a clock means a well-played map ends before the first roll and the tilt only
  // ever hits players who were already struggling.
  //
  // Landing it just after a committed fence is also when it bites hardest: you
  // have just decided where your walls go, and the board turns under them.
  if (percent !== null) {
    // Recorded before the tilt roll so anything reading cleared space this
    // frame (dormant wells) sees the same number the roll used.
    game.spaceRemainingPercent = percent;
    tickBoardTilt(game, level, levelNumber, 100 - percent);
  }

  if (percent !== null && tutorialMode && !tutorialCutMade && percent < 100) {
    callbacks.setTutorialCutMade(true);
    callbacks.onTutorialCutSuccess?.();
  }

  // Fence budget / WIP Limit. In normal play the last allowed fence completing
  // without finishing the map costs a life (evaluateWinConditions ran first, so
  // a winning final cut wins instead of failing here). Mid-PUSH it banks
  // instead: the map was already won when the prompt opened, so running out of
  // fences ends the bet rather than taking back the win.
  // A toolbox map's budget is the toolbox: every count at zero is the last
  // allowed fence completing. The same outcome rules (fail, or bank mid-push).
  const flags = {
    levelComplete: game.levelComplete, gameOver: game.gameOver,
    pushMode: game.pushMode, pushPromptPending: game.pushPromptPending,
  };
  const budget = game.toolbox
    ? (toolboxExhausted(game.toolbox) ? fenceBudgetOutcome(1, 1, flags) : "none")
    : fenceBudgetOutcome(level.fenceBudget, game.completedCuts, flags);
  if (budget === "fail") {
    // Out of moves. Name the budget AND what was still outstanding, or the map
    // just stops with the player's last fence looking like it did nothing.
    //
    // Costs a life, not the run. A WIP limit is a puzzle you solve by replaying
    // it with a better opening, which is the same argument the deadline makes,
    // and the deadline has always docked one life.
    failMapCostingALife(game, level, levelNumber, activeModifiers, callbacks,
      mapFailure(game.toolbox ? "outOfTools" : "outOfFences", resolveWinSpec(level, activeModifiers), readWinSnapshot(game, level)));
  } else if (budget === "bank") {
    triggerLevelComplete(game, level, levelNumber, activeModifiers, callbacks, 'space');
  }
}

/**
 * Evaluate BOTH win conditions in the canonical order and act on them: all
 * balls locked finishes the level immediately; otherwise the space-clear check
 * runs (opening the push-your-luck prompt at/under the goal).
 *
 * This is the single shared entry point for every win check — the post-cut and
 * post-destroy checks AND the per-frame safety net in the game loop. Making it
 * frame-safe is the whole point: triggerLevelComplete and checkSpaceWin each
 * guard against re-entry, so re-running this every active frame is a cheap
 * no-op until a win is genuinely reachable. That guarantees the top bar can
 * never sit on CLEAR while an unfinished, non-pushing map quietly fails to end
 * (the win was previously only evaluated when a cut or a destroy fired, so any
 * other path to the goal could strand the map showing CLEAR forever).
 *
 * Returns the remaining percent from the space check, or null when the
 * all-balls-won path finished the level (no percent was computed).
 */
/**
 * Lose the map, not the run: dock one life, name the reason, restart.
 *
 * Extracted rather than copied when the lock-out failure needed the same
 * ending as the deadline. The sequence is not obvious - the failure has to be
 * computed BEFORE the life is docked and the board torn down, because it is
 * the only record of what the player had actually achieved, and the reason has
 * to survive the red flash so it can be READ before the level remounts. That
 * remount used to happen behind the flash, which is how a life could go with
 * nothing on screen having named the clock. Two hand-copied versions of that
 * would eventually disagree about which half to keep.
 *
 * Distinct from handleGameOverFn, which ends the whole RUN. Stranding a map is
 * a mistake you learn from by replaying it, not one that should cost twenty
 * minutes of progress.
 */
export function failMapCostingALife(
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  callbacks: GameCallbacks,
  failure: MapFailure,
): void {
  const newLives = callbacks.getLives() - 1;
  reportLifeLost(game, levelNumber, failure, newLives);
  callbacks.setLivesRef(newLives);
  callbacks.setDisplayLives(newLives);
  callbacks.onLivesChange(newLives);
  if (newLives <= 0) {
    handleGameOverFn(game, level, levelNumber, activeModifiers, callbacks, failure);
    return;
  }
  game.gameOver = true;
  game.failure = failure;
  if (callbacks.shakeTimeoutRef.current) clearTimeout(callbacks.shakeTimeoutRef.current);
  callbacks.setScreenFlash("red");
  callbacks.setIsShaking(true);
  callbacks.shakeTimeoutRef.current = setTimeout(() => {
    callbacks.shakeTimeoutRef.current = null;
    callbacks.setScreenFlash("none");
    callbacks.setIsShaking(false);
    callbacks.onMapTimedOut?.(failure);
  }, 700);
}

export function evaluateWinConditions(
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  callbacks: GameCallbacks,
): number | null {
  if (game.levelComplete || game.gameOver) return null;
  // Hard map deadline. Runs on the pausable active-play clock, so
  // shops/holds/recovery never count; fires only during normal play and before
  // any win registers, so beating the buzzer still wins. Out of time costs ONE
  // life and restarts the map fresh (not a whole-run loss); the run ends only
  // when the last life is spent.
  const timeLimit = getMapTimeLimit(level, levelNumber);
  if (timeLimit != null && game.activePlaySeconds >= timeLimit) {
    // Worked out BEFORE the life is docked and the board is torn down: this is
    // the only record of what the player had actually achieved, and the map is
    // about to restart from nothing.
    failMapCostingALife(
      game, level, levelNumber, activeModifiers, callbacks,
      mapFailure("timeUp", resolveWinSpec(level, activeModifiers), readWinSnapshot(game, level)));
    return null;
  }
  // ── The win, read from the map's spec rather than from a chain of ifs ────
  //
  // resolveWinSpec derives an identical spec from the legacy fields when a map
  // has no authored `win:` block, so all 40 existing maps behave exactly as
  // before: a gate area or a boss is still the SOLE win, and the space clear
  // still carries threadLockRequired alongside it.
  const spec = resolveWinSpec(level, activeModifiers);
  const snap = readWinSnapshot(game, level);

  // The area gate has a FAIL state as well as a win: if no target can still
  // reach a zone, the map is lost rather than merely unfinished. That is a
  // property of the board, not of the spec, so it is checked whenever the win
  // actually depends on an area.
  //
  // Against the AREA CLAUSE, not against the whole win. Level 8 asks for a ball
  // in the zone AND an 81% clear, and this used to fire whenever any part of
  // that was outstanding - so a player who landed the zone and fell short on
  // the clear was told "The zone can no longer be reached" about a zone they
  // had already reached. The truthful reason there is the lock-out below, and
  // this is the same guard the smash check right after it already applies.
  //
  // ONLY ONCE THE PLAYER HAS CUT. Both stranding checks below (this one and the
  // buried objective) describe what a fence did to the board, so before the
  // first fence exists there is nothing for them to be true about. Their
  // failure is also the one that loops: a map failing on a board property at
  // frame one costs a life, shows the overlay, and the retry remounts into the
  // same first frame and fails again, and again, until the lives are gone.
  // Level 8 did exactly that (see below). A wrong guard can still cost one
  // map after this; it can no longer eat a run without the player touching it.
  const playerHasCut = game.wallCount > 0;
  const areaClause = spec.require.find(c => c.kind === "area");
  if (playerHasCut && areaClause && !evaluateWinCondition(areaClause, snap).met) {
    // Dormant and frozen targets count as live - a dormant ball has not entered
    // play yet, a frozen one will thaw. See gateTargets for why the old
    // `speed > 0` test made a gate-area circuit map lose on its first frame.
    //
    // ALIVE IS NOT THE SAME AS ABLE. This asked only whether a target still
    // existed, so a board that had fenced the zone away from every ball kept
    // running: reported from level 8 with two balls bouncing, the var zone
    // sealed in ground they could no longer enter, and the map going on until
    // the clock ran out - so the reason finally given was the clock, which was
    // true and useless. anyGateTargetCanReach asks the question that was
    // actually being decided.
    //
    // THE ZONES COME FROM THE GAME, NOT THE LEVEL. From level 4 up a map is
    // dealt in one of four rotations, and `game.coloredAreas` is the level's
    // zones turned into that deal by initGame - the same rectangles every
    // lock is credited against. An earlier version read `level.coloredAreas`,
    // the authored rectangles, on the argument that the runtime copy was
    // assigned by the canvas; it is, and it is also what the harness carries,
    // and the authored rectangle is simply the wrong place on three deals in
    // four. Reported from level 8: one ordinary cut, nowhere near the zone,
    // and "the zone can no longer be reached" - because the un-turned
    // rectangle sat on the floor that cut had just claimed.
    //
    // Cells still behind an unbroken reveal are handed in as pending: they
    // are REMOVED on the grid like claimed ground, and they are not claimed
    // ground. Level 8's whole zone is behind its curtain.
    const reachable = anyGateTargetCanReach(game.spaceGrid, game.balls,
      gateAreas(game.coloredAreas ?? []), sealedPendingCells(game.destructibles));
    if (!reachable) {
      // No target left that could still reach the zone. Nothing on the board
      // shows this - the map simply becomes unwinnable - so it has to be said.
      //
      // A life, not the run, for the same reason the lock-out costs one: the
      // map is stranded and a replay fixes it. Ending the run here was the
      // harshest price on the board for the quietest mistake.
      failMapCostingALife(game, level, levelNumber, activeModifiers, callbacks,
        mapFailure("areaUnreachable", spec, snap));
      return null;
    }
  }

  // A slab the map still needs BROKEN, fenced off with no ball beside it.
  //
  // The other half of the rule in smashReach. A pocket sealed WITH a ball in it
  // refuses to lock, so the slab stays winnable; sealed with no ball there is
  // nothing to refuse for - the ground is claimed, nothing can reach the slab
  // again, and the smash clause can never be met. Same shape as the gate-area
  // check above, and the same argument: the board shows no sign of it, the map
  // simply stops being winnable and keeps running until the clock says
  // something true and useless about the clock.
  //
  // Costs a life and restarts, like every other stranding. Checked against the
  // REQUIREMENT rather than any single slab, so a map with slack can lose the
  // slabs it did not need.
  // Only while a ball is still in play. With everything locked the truer
  // reason is the lock-out below - the slab is unreachable because nothing is
  // moving, not because of where the fences went - and reporting the slab
  // would blame the last cut for a decision made several cuts earlier.
  if (playerHasCut && !isWinMet(spec, snap) && countBallsInPlay(game.balls) > 0
      && smashRequirementLost(game, spec)) {
    failMapCostingALife(
      game, level, levelNumber, activeModifiers, callbacks,
      mapFailure("objectiveBuried", spec, snap));
    return null;
  }

  // A boss trapped outside the boxes. It is locked and was not shipped, so the
  // boss clause can never be met; say so on the trap rather than at the clock
  // (bossTrappedOutside says why a pair needed this).
  if (!game.bossDefeated && bossTrappedOutside(game.balls)) {
    failMapCostingALife(
      game, level, levelNumber, activeModifiers, callbacks,
      mapFailure("bossOutside", spec, snap));
    return null;
  }

  // And the same question for every OTHER clause that names a place.
  //
  // The two checks above were written one per mechanic, which left level 2 with
  // none: its win wants a lock on each side of the midline, one cut can put the
  // far side beyond every ball forever, and levels 1-3 have no deadline to end
  // the map afterwards - so it neither finished nor failed, and the only exit
  // was to lock the last ball on the wrong side on purpose. requirementReach
  // asks what all three are asking (where does this clause need something to
  // happen, and is that ground still usable) across the whole union, so the
  // next clause kind cannot ship without an answer.
  //
  // Same guards, for the same reasons: after a cut, because this describes what
  // a fence did to the board; with a ball still in play, because with none the
  // truer reason is the lock-out below.
  if (playerHasCut && !isWinMet(spec, snap) && countBallsInPlay(game.balls) > 0
      && lostRequirement(game, spec, snap)) {
    failMapCostingALife(
      game, level, levelNumber, activeModifiers, callbacks,
      mapFailure("requirementUnreachable", spec, snap));
    return null;
  }

  // An ALTERNATIVE win ends the map outright. "Every ball locked" is the one
  // every ordinary map carries, and it has always shipped immediately for a
  // plain reason: there is nothing left to push with. Checked before the
  // requirements, exactly as the old chain checked areAllBallsWon before the
  // space clear - reading the win as one boolean and then deciding on the
  // shape of `require` sent an all-locked win into the push prompt and offered
  // the player a push on an empty board.
  if (metAlternative(spec, snap)) {
    triggerLevelComplete(
      game, level, levelNumber, activeModifiers, callbacks, winReasonFor(spec, snap));
    return null;
  }

  if (requirementsMet(spec, snap)) {
    // The ordinary clear keeps the push-your-luck prompt: that is the whole
    // push mechanic. Anything else (a gate zone, a boss, a named ball) ships
    // the moment it lands, the way those wins always have.
    if (isPlainSpaceWin(spec)) {
      return checkSpaceWin(game, level, callbacks, levelNumber, activeModifiers);
    }
    triggerLevelComplete(
      game, level, levelNumber, activeModifiers, callbacks, winReasonFor(spec, snap));
    return null;
  }

  // Not won, and no ball left in play: the requirements are final and unmet.
  //
  // Locking every ball is the shortcut this exists to close. It used to win
  // outright through the `allLocked` alternative, and dropping that alone
  // would have changed nothing, because captureUnreachableCells writes off the
  // whole board the moment nothing is in play - so `space` was satisfied as a
  // CONSEQUENCE of the last lock, and any map asking only for space was beaten
  // with every object on it untouched.
  //
  // The blast radius is deliberately narrow. A map whose requirements are met
  // by that capture (every derived spec: space, plus a lock count the locks
  // themselves satisfy) still wins above, exactly as before. Only a map that
  // asks for something a lock cannot produce - a smashed slab, a ball in a
  // zone - can reach here, and only by the player stranding it.
  if (snap.allLocked) {
    failMapCostingALife(
      game, level, levelNumber, activeModifiers, callbacks,
      mapFailure("lockedOut", spec, snap));
    return null;
  }

  // Not won yet. Only a spec that can still end through the space clear needs
  // the percent recomputed for the HUD; a gate map's top bar is not counting
  // down to anything.
  if (spec.require.some(c => c.kind === "space")) {
    return checkSpaceWin(game, level, callbacks, levelNumber, activeModifiers);
  }
  return null;
}

/** The counters every win condition reads, gathered from live game state. */
export function readWinSnapshot(game: CanvasGameState, level: LevelConfig): WinSnapshot {
  return {
    remainingPercent: Math.round(getGridRemainingPercent(game)),
    lockedBalls: game.lockedBallsCount,
    superiorLocks: game.superiorLockCount,
    delivered: deliveredCount(game),
    // Breakables only, by class, and derived from the list rather than from a
    // counter: a destroyed destructible is NOT spliced out, it stays with
    // destroyed: true, so both halves of the fraction come from one place and
    // cannot drift. Mirrors and movers are destructible too and deliberately
    // excluded - they are scenery a ball happens to hit. See
    // lib/destructibleClass for why shards and monoliths are counted apart.
    smashed: smashCounts(game.destructibles ?? []),
    // Both derived from the runtime lists rather than from counters kept
    // alongside them, for the reason `smashed` is: a second copy of the same
    // fact needs every path that can light or harvest to remember to bump it.
    terminals: (game.circuit?.terminals ?? []).filter(t => t.lit).length,
    harvested: (game.dataStream?.harvested ?? []).filter(Boolean).length,
    areaTargets: game.coloredAreaTargets ?? 0,
    lockedByType: game.lockedByType ?? {},
    lockPoints: game.lockPoints ?? [],
    // The deal, so a clause that names a place can be turned into the board the
    // player is looking at. See dealtSplit.
    mapRotation: game.mapRotation ?? 0,
    bossDefeated: game.bossDefeated,
    allLocked: areAllBallsWon(game),
    cuts: game.wallCount,
    par: level.expectedCuts ?? null,
    activeSeconds: game.activePlaySeconds,
  };
}

/**
 * Is this the ordinary "clear the board" ending?
 *
 * Only that one opens the push-your-luck prompt. A gate zone, a boss or a
 * named-ball lock ships the map the instant it lands, which is the behaviour
 * those wins have always had and the reason the prompt cannot simply be
 * attached to every win.
 */
function isPlainSpaceWin(spec: WinSpec): boolean {
  return spec.require.every(c => c.kind === "space" || c.kind === "locks");
}





/**
 * Recompute the remaining space and open the push-your-luck prompt when the
 * win condition is met. Shared by every path that can shrink the playable
 * space: a completed cut (applyCut above) AND post-cut object destroys, which
 * can capture pocket cells without a fence involved — previously those could
 * cross the threshold with "CLEAR" in the top bar but no prompt.
 *
 * NB the comparison is <= to match the HUD: the top bar shows CLEAR at
 * remaining == sizeThreshold, and a win check of strictly-less left the map
 * unfinished on an exact landing. That comparison now lives in the space
 * clause rather than here.
 *
 * IT READS THE SPEC. It used to complete the level from `level.sizeThreshold`
 * and `level.threadLockRequired` directly, which is the same win stated twice
 * in two places free to disagree - and they did. Every caller reaches this
 * function on paths where the spec has NOT been satisfied (the per-frame HUD
 * update, a destroy that captured pocket cells), so any requirement the legacy
 * fields do not model was simply skipped: level 8's authored Colored Area gate
 * could be walked past by clearing to 19% with the zone empty, and every act I
 * map that now asks for a smashed slab would have been beatable without
 * touching it. For the derived specs the two readings are identical by
 * construction - the derivation IS sizeThreshold plus threadLockRequired - so
 * nothing changes on a map that never authored a win.
 *
 * Returns the rounded remaining percent for the caller's own bookkeeping.
 */
export function checkSpaceWin(
  game: CanvasGameState,
  level: LevelConfig,
  callbacks: GameCallbacks,
  levelNumber: number,
  activeModifiers: GameModifiers,
): number {
  const percent = Math.round(getGridRemainingPercent(game));
  callbacks.setRemainingPercent(percent);

  if (game.pushMode === "pushing" && percent < game.bestRemainingPercent) {
    game.bestRemainingPercent = percent;
  }

  // Never prompt on a board with nothing left in play. Push Your Luck is a bet
  // that you can keep clearing while the balls are still loose, so with every
  // ball locked there is no bet to make: the offer just hands the player an
  // empty map and a spent decision. Guarded here as well as at the call above,
  // because this is the mechanic's own precondition and not a property of any
  // one route into it.
  if (requirementsMet(resolveWinSpec(level, activeModifiers), readWinSnapshot(game, level))
      && game.pushMode === "none" && !game.pushPromptPending && !game.levelComplete) {
    // Push Your Luck is a bet that you can keep clearing while the balls are
    // still loose. With every ball locked there is no bet to make, so the offer
    // would hand the player an empty map and a spent decision. Banks straight
    // through instead of skipping: skipping would leave the top bar reading
    // CLEAR on a map that never ends, which is the one thing the win check is
    // there to make impossible.
    if (areAllBallsWon(game) || activeModifiers.disablePushYourLuck > 0) {
      triggerLevelComplete(
        game, level, levelNumber, activeModifiers, callbacks,
        areAllBallsWon(game) ? 'allLocked' : 'space');
      return percent;
    }
    // The frame is already drawn (loop render + the post-cut render above) and
    // pushMode is still "none" here, so these would be pixel-identical repaints.
    // The two redundant full renders spiked this frame to 4 redraws and caused a
    // visible twitch right as the push-your-luck modal mounted.
    game.levelClearedTime = simNow();
    // Ship Early: freeze the tempo clock at the first win moment, so time spent
    // in the prompt or pushing is never taxed. Only reachable once per map
    // (guarded by pushMode === "none" / pushPromptPending).
    game.clearedActiveSeconds = game.activePlaySeconds;
    callbacks.setClearedPercent(percent);
    game.bestRemainingPercent = percent;
    game.pushStartPercent = percent;
    // If a lock flash is still playing (the winning cut usually locked a ball),
    // hold the world and let it finish before the modal mounts; the game loop
    // opens the prompt when the flash ends. Otherwise open it right away.
    if (anyLockFlashActive(game.assimilations.values(), simNow())) {
      game.pushPromptPending = true;
    } else {
      game.pushMode = "prompt";
      callbacks.setPushMode("prompt");
    }
  }
  return percent;
}

type CompleteCallbacks = Pick<GameCallbacks, 'setRemainingPercent' | 'setPushMode' | 'onLevelComplete' | 'startDissolve' | 'onMapComplete' | 'freezeOnComplete' | 'keepBoardAtEnd'>;

/** Keys for text: the criteria are built only for their checks here, never read. */
const KEY_T = ((key: string) => key) as unknown as TFunction;

/**
 * Each Acceptance Criterion met or not, in winConditions' order, on the board
 * as it stands. Built from the same list the pre-map ticket shows, so the
 * Debrief can zip the two together without the lists drifting apart.
 */
export function acceptanceMarks(
  game: CanvasGameState, level: LevelConfig, levelNumber: number, rules: GameModifiers,
  failure: MapFailKind | null = null,
): (boolean | null)[] {
  const ctx = {
    snap: readWinSnapshot(game, level),
    areasSatisfied: (game.coloredAreas ?? []).map(a => !!a.satisfied),
    failure,
  };
  return winConditions(KEY_T, level, levelNumber, rules).map(c => criterionMet(c, ctx));
}

/** Finalise the level: score it, fire onLevelComplete, and start the dissolve (or keep the board). */
export function triggerLevelComplete(
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  callbacks: CompleteCallbacks,
  /**
   * Which condition finished the map. Required rather than defaulted: four
   * different wins funnel through here and a default would quietly mislabel
   * whichever one a future caller forgets about, which is exactly how
   * `wonByAllLocked` came to be hardcoded true for all of them.
   */
  reason: WinReason,
): void {
  if (game.levelComplete) return;
  game.levelComplete = true;
  game.levelCompleteTime = simNow(); // anchors the space bar fade-out
  playLevelCompleteSound();
  const percent = Math.round(getGridRemainingPercent(game));
  callbacks.setRemainingPercent(percent);
  // The Acceptance Criteria, marked on the board as it was won: the Debrief
  // draws the ticket the player read before the map, filled in.
  const criteriaMet = acceptanceMarks(game, level, levelNumber, activeModifiers);

  // Ship Early: the all-balls-locked path never opens the push prompt, so the
  // tempo clock freezes here; banking after a prompt keeps the earlier value.
  if (game.clearedActiveSeconds == null) game.clearedActiveSeconds = game.activePlaySeconds;
  // Ship Early is disabled on the tutorial band (levels 1-3), which also has no
  // time limit — early play stays pressure free.
  const shipEarlyPercent = isTimingExempt(levelNumber)
    ? 0
    : getShipEarlyPercent(game.clearedActiveSeconds, game.balls.length, activeModifiers.shipEarlySecondsPerBall);

  // Locking the last ball can finish the level MID-PUSH (the per-frame win
  // check). End the push here: award the chunks banked so far and drop the
  // pushing HUD. Bank & Continue guards on levelComplete, so its button can
  // never queue a second, competing completion pipeline after this one.
  let pushBonus = 0;
  if (game.pushMode === "pushing") {
    const chunkSize = game.pushStartPercent * 0.25;
    const areaCleared = Math.max(0, game.pushStartPercent - game.bestRemainingPercent);
    pushBonus = chunkSize > 0
      ? Math.round(Math.floor(areaCleared / chunkSize) * activeModifiers.pushBonusMultiplier)
      : 0;
  }
  if (game.pushMode !== "none") {
    game.pushMode = "none";
    callbacks.setPushMode("none");
  }

  // Per-map objective bonus (issue #55): if the rolled objective is met at
  // clear, its reward folds under the cap too. Optional and non-failing.
  const objectiveBonus = objectiveClearReward(game.objective, {
    lockedBalls: game.lockedBallsCount,
    superiorLocks: game.superiorLockCount,
    cuts: game.wallCount,
    par: effectivePar(level.expectedCuts, activeModifiers),
    activeSeconds: game.activePlaySeconds,
    bossDefeated: game.bossDefeated,
  });

  // Fold lock + break + push + map-mutator + objective bonuses in before the cap
  // so a single map can't exceed the per-map ceiling (issue #43); ship-early is
  // paid as a percent ABOVE the cap (see shipEarlyPercent).
  // The map's own win premium: what its conditions said they were worth, for
  // the ones it actually met. Recomputed here rather than passed in, so every
  // caller of triggerLevelComplete gets it without having to remember to.
  const winSpec = resolveWinSpec(level, activeModifiers);
  const winPct = winBonusPercent(winSpec, readWinSnapshot(game, level));
  const { levelScore, breakdown, shipEarlyBonus, winBonus } = calculateScore(
    game.wallCount, effectivePar(level.expectedCuts, activeModifiers), percent, level.sizeThreshold, level.points, {
      scoreMultiplier: activeModifiers.scoreMultiplier,
      // Upgrade multipliers raise an axis CEILING, so a lane you never played
      // has nothing for them to multiply. That is the build commitment.
      underParBonusMultiplier: activeModifiers.underParBonusMultiplier,
      spaceBonusMultiplier: activeModifiers.spaceBonusMultiplier,
      tempoCeilingMultiplier: activeModifiers.shipEarlyBonusMultiplier,
      // Delivery + Craft, read as a fraction of this map's own lock capacity.
      locks: readLockAxes(game),
      // Push-your-luck is the same bet as clearing past the requirement, so
      // it banks into Greed. The map's own features no longer do; see below.
      greedBonus: pushBonus,
      // The map's own features, as their own axis. It used to ride in on
      // greedBonus above and drown there: Greed's pot is shared with
      // clearing, so on any map where you also cleared it was full.
      engagement: engagementProgress(game),
      // Owed regardless of route: the mutator's hazard premium, the objective
      // reward, and Stock Options / Comp Time, which used to raise a ceiling
      // that no longer binds anything.
      flatBonus: mutatorOvertimePremium(game.mapMutator) + objectiveBonus
        + activeModifiers.overtimeCapBonus + (game.pickupCapBonus ?? 0),
      postCapBonus: game.pickupOvertime ?? 0,
      qualifiedOvertime: game.qualifiedOvertime ?? 0,
      // The Ship Early ladder's percent, which the Tempo axis is scored on.
      shipEarlyPercent,
      winBonusPercent: winPct,
      // Demolition multiplier: compounds ×1.15 per destructible smashed.
      payoutMultiplier: game.breakMultiplier ?? 1,
    },
  );
  // What the map paid, kept on the state as well as handed to onLevelComplete:
  // that callback fires behind a timer, which the headless bot never runs, and
  // the upgrade sweep (src/test/upgradeSweep.test.ts) reads the payout here.
  game.completedLevelScore = levelScore;
  const lockDelay = game.assimilations.size > 0 ? LOCK_TOTAL_DURATION + 200 : 0;
  // The debrief: once any lock animations settle, each thing on the board that
  // scored is boxed and tagged with what it paid (lib/scoreDebrief.ts), before
  // the board shatters into the completion overlay.
  game.debrief = buildScoreDebrief(game, {
    underParBonus: breakdown.underParBonus,
    fencesUsed: game.wallCount,
    par: effectivePar(level.expectedCuts, activeModifiers),
    spaceBonus: breakdown.spaceBonus,
    remainingPercent: percent,
    thresholdPercent: level.sizeThreshold,
    shipEarlyBonus,
    winBonus,
    objectiveBonus,
    hazardPay: mutatorOvertimePremium(game.mapMutator),
    pushBonus,
  });
  game.shimmerStart = simNow() + lockDelay;
  game.shimmerFrozen = callbacks.freezeOnComplete?.() ?? false;
  callbacks.onMapComplete?.(); // freeze the background code for the "dead" beat
  // Dev/playground freeze: hold the debriefed board instead of advancing to
  // the completion overlay / dissolve.
  if (game.shimmerFrozen) return;
  // After the debrief, a short beat, then shatter the board away and only then
  // mount the completion overlay (mounting it at the exact end read as a jerky
  // cut, and hid the shatter behind the card).
  setTimeout(() => {
    const deliver = () => {
      callbacks.onLevelComplete({
        levelNumber, levelId: level.id, cutCount: game.wallCount,
        activeSeconds: game.activePlaySeconds, mutatorId: game.mapMutator?.id ?? null,
        expectedCuts: effectivePar(level.expectedCuts, activeModifiers), basePoints: level.points,
        levelScore,
        remainingPercent: percent, thresholdPercent: level.sizeThreshold, pushBonus,
        underParBonus: breakdown.underParBonus, spaceBonus: breakdown.spaceBonus,
        spaceBonusRaw: breakdown.spaceBonusRaw, performanceMultiplier: breakdown.performanceMultiplier,
        fencesUnderPar: breakdown.fencesUnderPar, fencesOverPar: breakdown.fencesOverPar,
        extraPercent: breakdown.extraPercent, axes: breakdown.axes, winBonus, winBonusPercent: winPct, lockBonus: game.lockBonus,
        lockedBallsCount: game.lockedBallsCount,
        superiorLockCount: game.superiorLockCount, superiorLockBonus: game.superiorLockBonus,
        zoneLockCount: game.zoneLockCount, zoneLockBonus: game.zoneLockBonus,
        zoneCount: (game.coloredAreas ?? []).length,
        multiLockBonus: game.multiLockBonus, multiLockBest: game.multiLockBest,
        lockedByType: { ...(game.lockedByType ?? {}) },
        breakBonus: game.breakBonus,
        breakMultiplier: game.breakMultiplier,
        chestRewards: (game.chestRewardsLog && game.chestRewardsLog.length > 0) ? [...game.chestRewardsLog] : undefined,
        shipEarlyBonus, clearTimeSeconds: game.clearedActiveSeconds ?? undefined,
        pickupBonus: game.pickupOvertime || undefined,
        // Every power-up claimed this map (#59), so the finish screen lists them.
        pickupsClaimed: (game.pickupsClaimedLog && game.pickupsClaimedLog.length > 0) ? [...game.pickupsClaimedLog] : undefined,
        winReason: reason,
        criteriaMet,
        // Both conditions genuinely landed on the same cut: the space target was
        // already met by what this cut captured, and then the lock ended the map
        // before the space win could open the Push Your Luck prompt. Naming only
        // the winner would be true but not the whole truth.
        alsoClearedSpace: reason === 'allLocked'
          && game.percentBeforeLocks != null
          && game.percentBeforeLocks <= level.sizeThreshold,
        // Only the all-balls-locked win drains the board to 0% remaining, which
        // makes the Remaining row meaningless and worth hiding. This was
        // hardcoded true, on a comment claiming this path was reachable only
        // that way - it is reached four ways, so boss, area and
        // push-disabled space wins were all hiding a row that mattered.
        wonByAllLocked: reason === 'allLocked',
      });
    };
    // The ticket Debrief opens over the finished board, overlays and all, so
    // the board stays; the full Debrief is a screen of its own, so it shatters.
    if (callbacks.keepBoardAtEnd?.()) deliver();
    else callbacks.startDissolve(deliver);
  }, lockDelay + game.debrief.durationMs + LEVEL_CLEAR_HOLD_MS);
}
