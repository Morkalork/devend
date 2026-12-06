import { Ball, Vector2 } from "@/types/game";
import { autoscaleRadius, DEFAULT_AUTOSCALE_MAX } from "@/lib/physics/autoscale";
import { CanvasGameState } from "@/types/gameState";
import {
  areaForLock,
  areaStyle,
  coloredAreaAt,
  gateAreas,
  regionWithinAreas,
  regionCoversAreas,
  regionCoversAnyArea,
  regionCoverFraction,
} from "@/lib/coloredAreas";
import type { ColoredArea } from "@/types/level";

/** A lock counts as "inside" a colored area once it covers this fraction of the
 *  area's cells (issue: the whole-region-inside rule was too hard). */
const AREA_COVER_FRACTION = 0.7;
import { GameModifiers } from "@/hooks/useActiveModifiers";
import { GameCallbacks } from "./gameCallbacks";
import {
  findGridRegions,
  countActiveCells,
  buildGridRegionMap,
  findGridRegionForBall,
  ballInClaimedSpace,
  worldToGridIndex,
  isRegionTrulySealed,
  floodRemovedEnclosure,
  gridIndexToWorld,
  isPositionActive,
  CellState,
} from "@/lib/spaceGrid";
import { vec2Length, lineSegmentIntersection, pointInPolygon, polygonBounds } from "@/lib/polygon";
import { traceContours, snapOutlineToWalls } from "@/lib/rendering/regionContour";
import { effectiveBallSpeedFactor } from "@/lib/ballTypes";
import { LockDustParticle } from "@/types/game";
import { BALL_WON_REGION_THRESHOLD, FAST_LOCK_FACTOR } from "@/lib/gameConstants";
import { playBallLockSound } from "@/lib/gameAudio";
import { vibrateBallLock } from "@/lib/gameHaptics";
import { getLockValue, getLockQuality, getLampLockMultiplier } from "@/lib/scoring";
import { isPlayerFence } from "@/lib/wallGeometry";
import { liveWellAt } from "@/lib/physics/gravityWells";
import { claimPickupsInPocket } from "@/lib/pickups";
import { regionHoldsNeededSlab, regionHoldsStandingBrick, smashesOwed } from "@/lib/physics/smashReach";
import { bandAllowsLock, ballsSharingPocket } from "@/lib/physics/lockBand";
import { getFenceType } from "@/lib/fences";
import { qualifiedHoursFor } from "@/lib/qualifiedOvertime";
import type { WinSpec } from "@/types/winSpec";
import { recordLockDecision, type LockOutcome } from "@/lib/lockDiagnostics";
import { runStream } from "@/lib/runRng";
import { simNow } from "@/lib/simClock";
import { nearestFreeBall } from "@/lib/offerPerks";

// ── Boss ball helpers (issue #56) ────────────────────────────────────────────

/** True when trapping this boss should merely DAMAGE it (HP to spare), not lock it. */
export function bossTrapIsDamage(ball: Ball): boolean {
  return !!ball.isBoss && (ball.bossHp ?? 1) > 1;
}

/**
 * Escalate a boss after a hit: faster, and smaller by HP. The radius is
 * interpolated from bossFullRadius (at full HP) down to bossMinRadius (a normal
 * ball's size) at the last life, so shrinking to "just another ball" telegraphs
 * that it is one trap from defeat. Call AFTER decrementing bossHp. Pure.
 */
export function escalateBoss(ball: Ball): void {
  const up = 1.12, minR = 12;
  ball.speed *= up;
  ball.baseSpeed *= up;
  ball.topSpeed *= up;
  ball.minimumSpeed = (ball.minimumSpeed ?? 0) * up;
  ball.velocity = { x: ball.velocity.x * up, y: ball.velocity.y * up };
  const maxHp = ball.bossMaxHp ?? 1;
  let hpRadius: number;
  if (maxHp > 1 && ball.bossFullRadius !== undefined && ball.bossMinRadius !== undefined) {
    // frac = 1 at full HP, 0 at the last life (bossHp 1).
    const frac = Math.max(0, Math.min(1, ((ball.bossHp ?? 1) - 1) / (maxHp - 1)));
    hpRadius = ball.bossMinRadius + (ball.bossFullRadius - ball.bossMinRadius) * frac;
  } else {
    hpRadius = Math.max(minR, (ball.autoscaleBase ?? ball.radius) * 0.88); // fallback if unseeded
  }
  // An autoscaling boss (level 40): HP sets the size it shrinks TO, and its
  // room still decides how far above that it is. It eases there rather than
  // snapping, like any Autoscaler.
  if (ball.ability === "autoscale" && ball.autoscaleBase !== undefined) {
    ball.autoscaleBase = hpRadius;
    ball.autoscaleTarget = autoscaleRadius(hpRadius, ball.autoscaleMax ?? DEFAULT_AUTOSCALE_MAX, ball.autoscaleShare ?? 1);
    return;
  }
  ball.radius = hpRadius;
}

/**
 * Boss "REVERTED" regression (issue #56): queue the fence that sealed the most
 * space to break, re-opening that captured region (a regression clawing back your
 * progress). Reuses the existing fence-break pipeline (game.pendingWallBreaks),
 * which restores the cells and rebuilds regions safely on the next frame.
 */
function queueBossClawback(game: CanvasGameState): void {
  let best: (typeof game.walls)[number] | null = null;
  for (const w of game.walls) {
    if (!isPlayerFence(w)) continue;
    const rc = w.rasterCells;
    if (!rc || rc.length === 0) continue;
    if (!best || rc.length > (best.rasterCells?.length ?? 0)) best = w;
  }
  if (!best) return;
  if (!game.pendingWallBreaks.includes(best)) game.pendingWallBreaks.push(best);
}

/**
 * A boss got trapped but still has HP: break it out. Escalate it, then LEAP it
 * out of the sealed pocket to a comfortably-open active spot (never a soon-to-lock
 * sliver). The leap is set up here (arc endpoints + landing region) and animated
 * in updateBall so the escape is VISIBLE, not a teleport; on landing the boss runs
 * with the velocity aimed here toward open space. Region is reassigned up front so
 * the ownership invariant holds (updateBall skips physics while it is airborne).
 */
function breakBossOut(
  game: CanvasGameState,
  ball: Ball,
  gridRegionMap: ReturnType<typeof buildGridRegionMap>,
  denominator: number,
): void {
  // Cancel any in-progress cell division; the break-out takes over the boss.
  ball.splitAnimAt = undefined;
  ball.splitBaseRadius = undefined;
  escalateBoss(ball);
  if (!game.spaceGrid || !game.boardPolygon) return;
  const grid = game.spaceGrid, board = game.boardPolygon;
  const b = polygonBounds(board);
  const threshold = game.lockWinThresholdPercent ?? BALL_WON_REGION_THRESHOLD;

  // Sample an active landing spot whose region is above `minPct` of the win
  // denominator (so it can't immediately re-lock). Returns null after 100 tries.
  const findSpot = (minPct: number): Vector2 | null => {
    for (let i = 0; i < 100; i++) {
      // Seeded: WHERE a trapped boss lands changes the rest of the map, so a
      // shared-seed run has to land it in the same place for everyone. The
      // particle rolls further down are left on Math.random deliberately -
      // they are pixels, and seeding them would only make the stream
      // sensitive to how many sparks a frame happened to draw.
      const roll = runStream("bossLandingSpot");
      const p = { x: b.minX + roll() * (b.maxX - b.minX), y: b.minY + roll() * (b.maxY - b.minY) };
      if (!pointInPolygon(p, board)) continue;
      if (!isPositionActive(grid, p)) continue;
      const region = findGridRegionForBall(grid, gridRegionMap, p.x, p.y);
      if (!region) continue;
      const pct = (region.cellIndices.length / Math.max(1, denominator)) * 100;
      if (pct > minPct) return p;
    }
    return null;
  };

  // Prefer a comfortably-open region; fall back to any active spot; and as a last
  // resort (board almost fully captured, near defeat) leap IN PLACE. Always setting
  // bossLeapAt is what matters: the lock-check skips a leaping boss, so it can lose
  // at most one HP per leap instead of one per frame if no landing exists.
  const landing = findSpot(threshold * 2) ?? findSpot(0) ?? { x: ball.position.x, y: ball.position.y };

  ball.leapFromX = ball.position.x; ball.leapFromY = ball.position.y;
  ball.leapToX = landing.x; ball.leapToY = landing.y;
  ball.bossLeapAt = simNow();
  ball.bossLeapLaunched = false;
  // Aim it inward for the moment it lands, so it heads into open space.
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const ddx = cx - landing.x, ddy = cy - landing.y;
  const dlen = Math.hypot(ddx, ddy) || 1;
  const spd = vec2Length(ball.velocity) || ball.baseSpeed || 1;
  ball.velocity = { x: (ddx / dlen) * spd, y: (ddy / dlen) * spd };
  const owner = game.regions.find((r) => pointInPolygon(landing, r.polygon));
  if (owner) ball.regionId = owner.id;
}

/**
 * MicroManager: each locked ball slows the survivors. Caps every active ball's
 * speed to a fraction of its NORMAL (type) base speed that shrinks as more
 * balls are locked — but never below MIN_BALL_SPEED_FACTOR of normal once the
 * ballSpeedMultiplier is folded in (issue #42). The floor is enforced by
 * effectiveBallSpeedFactor so the cap and the bottom-bar readout agree.
 */
export function applyMicroManagerSpeedCap(
  balls: Ball[],
  activeModifiers: GameModifiers,
  totalLocked: number,
): void {
  if (activeModifiers.microManagerPerLock <= 0 || totalLocked <= 0) return;
  const microFactor = Math.pow(1 - activeModifiers.microManagerPerLock, totalLocked);
  const combined = effectiveBallSpeedFactor(activeModifiers.ballSpeedMultiplier, microFactor);
  // Spawn folded ballSpeedMultiplier (floored) into baseSpeed, so divide it back
  // out to recover the ball's normal type speed before applying the floored cap.
  const spawnScale = effectiveBallSpeedFactor(activeModifiers.ballSpeedMultiplier, 1);
  for (const ball of balls) {
    if (ball.state === 'won' || ball.speed === 0) continue;
    const actualSpeed = vec2Length(ball.velocity);
    const normalSpeed = ball.baseSpeed / spawnScale;
    const cappedSpeed = normalSpeed * combined;
    if (actualSpeed > cappedSpeed && cappedSpeed > 0) {
      const ratio = cappedSpeed / actualSpeed;
      ball.velocity.x *= ratio;
      ball.velocity.y *= ratio;
      ball.speed = cappedSpeed;
    }
  }
}

/**
 * Can a ball sealed in this region reach a portal mouth?
 *
 * Asked as "does the pocket TOUCH the mouth", not "does the pocket contain its
 * centre". A portal is built as an obstacle, so the grid has already removed
 * the cells underneath it - its centre cell belongs to no region at all, and
 * the containment version of this test could never fire. It passed its own unit
 * test and refused nothing in a real game, which is the failure shape this file
 * keeps producing: a guard that is exactly as expensive to run as a working one
 * and does nothing.
 *
 * So the scan is over the cells AROUND each mouth. The margin is TWO cells, and
 * that is measured rather than guessed: a portal is a solid, so the grid has
 * already removed everything under it, and the first ACTIVE cell around a
 * 30-unit mouth on a 15-unit grid sits about 46 units out - one inflation cell
 * was not enough and the guard silently refused nothing. Two cells is 30 units,
 * still less than a ball's 36-unit diameter, so it cannot reach into a pocket
 * the ball could not physically get to the mouth from.
 *
 * Bounded work: a handful of portals, each a small box, rather than a walk of
 * the region.
 */
function regionHoldsPortal(game: CanvasGameState, cellIndices: number[]): boolean {
  const grid = game.spaceGrid;
  if (!grid || !game.portals?.size) return false;
  const cells = new Set(cellIndices);
  for (const spec of game.portals.values()) {
    const reach = spec.radius + grid.cellSize * 2;
    const c0 = Math.max(0, Math.floor((spec.centre.x - reach - grid.originX) / grid.cellSize));
    const c1 = Math.min(grid.width - 1, Math.ceil((spec.centre.x + reach - grid.originX) / grid.cellSize));
    const r0 = Math.max(0, Math.floor((spec.centre.y - reach - grid.originY) / grid.cellSize));
    const r1 = Math.min(grid.height - 1, Math.ceil((spec.centre.y + reach - grid.originY) / grid.cellSize));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        if (!cells.has(row * grid.width + col)) continue;
        const wx = grid.originX + col * grid.cellSize + grid.cellSize / 2;
        const wy = grid.originY + row * grid.cellSize + grid.cellSize / 2;
        if (Math.hypot(wx - spec.centre.x, wy - spec.centre.y) <= reach) return true;
      }
    }
  }
  return false;
}

export function checkAndUpdateBallWonStates(
  game: CanvasGameState,
  activeModifiers: GameModifiers,
  cumulativeLockedBalls: number,
  callbacks: Pick<GameCallbacks, 'setLockedBallsCount' | 'onBallTypeLocked' | 'onBallCountChanged' | 'onBossState'>,
  /**
   * Grid cell states from before this cut's reachability capture. When present,
   * a ball only locks in a REALLY sealed pocket (isRegionTrulySealed) — never
   * one closed off purely by severing a gap too narrow for the ball. Null skips
   * the check (locks as before).
   */
  preCaptureCells: Uint8Array | null = null,
  /**
   * Grid regions + cell->region map already computed for THIS grid state (by
   * applyCut's reachability capture, whose grid cells are unchanged before this
   * runs). Reuses them to skip a redundant findGridRegions + ~3600-entry Map
   * build. Omit to compute here (other callers / tests).
   */
  precomputed: {
    gridRegions: ReturnType<typeof findGridRegions>;
    gridRegionMap: ReturnType<typeof buildGridRegionMap>;
  } | null = null,
  /**
   * The map's win spec, so a pocket holding a slab the map still needs broken
   * can refuse the lock. Omitted (tests, older callers) means no such refusal:
   * this only ever REMOVES locks, so a caller without a spec behaves as before.
   */
  winSpec: WinSpec | null = null,
  /**
   * The fence type of the cut that just sealed things, for the lock bands.
   *
   * Optional for the same reason `winSpec` is: omitted (tests, older callers)
   * means no band, and no band is how every fence but Mutex and Semaphore
   * behaves - so a caller that does not know what sealed the pocket keeps the
   * behaviour it always had.
   */
  sealingFenceTypeId: string | null = null,
): boolean {
  if (!game.spaceGrid) return false;

  let anyBallWon = false;
  const prevLockedCount = game.lockedBallsCount;
  const wonThisPass: typeof game.balls = [];
  /**
   * How many balls share a pocket, memoised per region.
   *
   * Balls lock one at a time in the loop below but a band asks about the POCKET,
   * and once the first of a pair is marked `won` the second would read the
   * pocket as holding one. Answered once per region against the state the pass
   * started in, so both balls of a Semaphore pair see the same two.
   */
  const pocketCounts = new Map<string | number, number>();
  const ballsInPocket = (regionId: string | number): number => {
    const seen = pocketCounts.get(regionId);
    if (seen !== undefined) return seen;
    const n = ballsSharingPocket(game, regionId, (x, y) =>
      findGridRegionForBall(game.spaceGrid!, gridRegionMap, x, y) ?? null);
    pocketCounts.set(regionId, n);
    return n;
  };
  /** Balls whose lock graded SUPERIOR this pass (tight pocket). */
  const superiorIds = new Set<string>();
  /** Colored area each lock counted as landing in; drives the tint AND the pay. */
  const lockAreaById = new Map<string, ColoredArea>();
  const lockQuality = getLockQuality();
  const gridRegions = precomputed ? precomputed.gridRegions : findGridRegions(game.spaceGrid);
  const gridRegionMap = precomputed ? precomputed.gridRegionMap : buildGridRegionMap(gridRegions);

  // Snapshot the win denominator inputs ONCE before the loop. Computing these
  // per-ball makes the win threshold order-dependent: as earlier balls lock,
  // `activeBalls` shrinks and later balls in the same pass get a different
  // verdict, so two balls in symmetric regions could disagree.
  const currentActive = countActiveCells(game.spaceGrid);
  const activeBalls = game.balls.filter(b => b.state !== 'won' && b.state !== 'dormant' && b.speed > 0).length;
  const denominator = Math.max(currentActive, Math.floor(game.spaceGrid.initialActiveCount / Math.max(1, activeBalls)));

  // Snapshot: a claimed Fork pickup appends a new ball mid-loop; the clone
  // spawns in a live region and must not be lock-checked in this same pass.
  for (const ball of [...game.balls]) {
    if (ball.state === 'won' || ball.speed === 0) continue;
    if (ball.state === 'dormant') continue; // un-booted (#73): not trappable until woken
    if (ball.bossLeapAt !== undefined) continue; // mid break-out leap: not trappable

    // Use neighbour-search fallback: ball may sit in a REMOVED cell (e.g. its grid-cell
    // centre fractionally overlaps a mirror-polygon boundary even though the ball itself
    // is outside the obstacle).
    const found = findGridRegionForBall(game.spaceGrid, gridRegionMap, ball.position.x, ball.position.y);

    /**
     * STRANDED: no region, because the ball is standing on ground the player
     * already claimed. A portal is the door to this today - seal the far
     * chamber, then send a ball in the near mouth - and without this it is a
     * dead end: no region means the sweep skips the ball on every pass, so it
     * bounces around finished board forever and its lock is simply gone.
     *
     * It locks, and the reasoning is that the seal ALREADY EXISTS. The player
     * spent the fences to close that ground off; a ball delivered into it has
     * been delivered into a sealed pocket, just one that was paid for earlier.
     * The alternative was to refuse the warp, which keeps a ball in play at the
     * cost of a portal that sometimes silently does nothing - and an object
     * that works except when it does not is worse to read than one that pays.
     */
    const stranded = !found
      && ball.state === 'active'
      && ballInClaimedSpace(game.spaceGrid, ball.position.x, ball.position.y);
    if (!found && !stranded) continue;

    /**
     * The pocket, for a stranded ball: one cell, its own.
     *
     * Synthesised rather than special-cased all the way down, so the lock takes
     * the SAME path as every other one - the sound, the assimilation animation,
     * the counters, the area check. A lock that skipped those would be a ball
     * quietly vanishing, which is the failure this whole branch exists to stop.
     *
     * It is never graded superior (see `isSuperior`): a superior lock is a
     * tight pocket the player built on purpose, and a one-cell region would
     * take that grade automatically for what is really a delivery.
     */
    const ballRegion = found ?? {
      id: -1,
      cellIndices: [worldToGridIndex(game.spaceGrid, ball.position.x, ball.position.y)],
      centroid: { x: ball.position.x, y: ball.position.y },
      cellCount: 1,
    } as unknown as NonNullable<typeof found>;

    // Lock rule (configurable via game-config.yml `lock:`; see GameCanvas):
    // a ball locks when its region is small enough by PERCENT of the win
    // denominator, OR — when the sliver floor is enabled — at/below an absolute
    // cell count (so a ball can't bounce forever in a tiny region just above
    // the %).
    const regionCells = ballRegion.cellIndices.length;
    const threshold = game.lockWinThresholdPercent ?? BALL_WON_REGION_THRESHOLD;
    const minCells = game.lockMinRegionCells ?? 0;
    const percentage = (regionCells / denominator) * 100;
    const lockedByPercent = percentage <= threshold;
    const lockedBySliver = minCells > 0 && regionCells <= minCells;

    // Boss + Colored Area (level-10 fix): fencing the boss INTO the pink area
    // ships it - its whole region sealed WITHIN the area - without needing the
    // normal shrink-to-lock. The area is far larger than the lock threshold, so a
    // fenced-in boss would otherwise never register as "locked" and thus never
    // be defeated. This settles it the moment its region is contained.
    // Only GATE areas decide the map; a bonus pocket (required: false) pays its
    // multiplier but never ships a boss, satisfies the gate or fails the map.
    const areas = game.coloredAreas ?? [];
    const gates = gateAreas(areas);
    const areaGate = gates.length > 0;
    // SEALED INSIDE AN AREA IS A LOCK, for any ball (rule change: areas were
    // too hard to activate).
    //
    // Activation already accepted "ball centre inside the area" - what actually
    // blocked it was the LOCK. This early-lock shortcut used to be boss-only, so
    // every other ball had to shrink its pocket to the normal threshold; a
    // colored area is frequently LARGER than that threshold, so fencing a ball
    // neatly into one produced a pocket that simply never locked, and the area
    // could not be activated at all.
    //
    // The test stays STRICT - the ball's WHOLE region sealed within the area,
    // not mere overlap - because a ball on the open board sits in a region that
    // trivially contains the area, and anything looser would fire the moment a
    // map with an area started.
    const containedInArea = areas.length > 0
      && regionWithinAreas(game.spaceGrid, ballRegion.cellIndices, areas);
    // Only containment in a GATE area can settle the win/fail decision below.
    const containedInGate = areaGate
      && regionWithinAreas(game.spaceGrid, ballRegion.cellIndices, gates);
    const bossContainedInArea = ball.isBoss && containedInGate;

    // Why a Colored Area did or did not pay. Computed from the SAME inputs
    // areaForLock uses below (the settled pocket centroid, not the arbitrary
    // bounce position), so the diagnostic can never disagree with the payout.
    // `bestCoverFraction` is the one that answers "my zone should have counted":
    // a value just under AREA_COVER_FRACTION means the rule was the problem,
    // a value near zero means the cut was.
    const areaVerdict = areas.length === 0 ? null : {
      creditedKind: (areaForLock(
        game.spaceGrid, ballRegion.cellIndices,
        ballRegion.centroid.x, ballRegion.centroid.y,
        areas, AREA_COVER_FRACTION,
      )?.kind ?? null) as string | null,
      centroidInside: coloredAreaAt(ballRegion.centroid.x, ballRegion.centroid.y, areas) !== null,
      pocketWithin: containedInArea,
      bestCoverFraction: Math.max(
        0,
        ...areas.map(a => regionCoverFraction(game.spaceGrid!, ballRegion.cellIndices, [a])),
      ),
    };

    // Diagnostics (devend:lockDebug): capture the inputs while the pocket still
    // exists. Shared by all three exits below so they can't drift apart.
    const diagnose = (outcome: LockOutcome, trulySealed: boolean | null) => {
      recordLockDecision({
        ballId: ball.id, ballColor: ball.color, isBoss: !!ball.isBoss,
        regionCells, denominator, percentage, thresholdPercent: threshold,
        lockedByPercent, lockedBySliver, containedInArea, trulySealed,
        area: areaVerdict, outcome,
      });
    };

    if (!stranded && !lockedByPercent && !lockedBySliver && !containedInArea) {
      // Near-misses only. Every ball on the open board fails this gate on every
      // cut, and logging those would push the interesting entries out of the ring.
      if (percentage <= threshold * 3) diagnose('below-gate', null);
      continue;
    }

    // A pocket with a PORTAL in it is not a pocket. The ball can leave through
    // it, so sealing it is not a lock however small the region is - paying out
    // for a seal the ball escapes from a second later is the one outcome no
    // screen could ever explain.
    //
    // A rule rather than an oversight, and the most interesting thing about the
    // object: a portal makes one pocket a place you must NOT use, which is what
    // gives a portal map an order to solve it in.
    // A stranded ball is exempt: the pocket it is in is claimed ground, not a
    // region it could escape from, and it is standing in it BECAUSE of a portal.
    if (!stranded && game.portals?.size && regionHoldsPortal(game, ballRegion.cellIndices)) {
      diagnose('below-gate', null);
      continue;
    }

    // A pocket around a slab the map still needs BROKEN is not a pocket either,
    // and for a sharper reason than the portal: sealing it does not merely fail
    // to pay, it takes the map away. A breakable is smashed by driving a ball
    // into it, so burying the ball that could do it leaves an objective still
    // drawn, still pulsing, and impossible - the map is over and keeps running.
    //
    // Refused rather than failed, because there IS a ball in here: the pocket
    // stays open, the ball keeps bouncing, and the slab is still the player's
    // to break. The seal simply does not count. (The no-ball case cannot be
    // refused - there is nothing to refuse for and the ground is already
    // claimed - so evaluateWinConditions fails the map outright instead.)
    //
    // Lifted once the clause is satisfied: past that the slabs stop being
    // objectives and a pocket around one is an ordinary lock again.
    //
    // And armed like the brick pocket below: when the slab in here breaks, the
    // lock pass runs again with no further cut (applyCut's
    // settleBrickHeldLocks). Without that a ball shut in beside a slab broke it
    // and then bounced in a lock-sized pocket until the clock, which is the
    // play map 3 is built around ("break one and lock up").
    if (!stranded && winSpec && regionHoldsNeededSlab(game, winSpec, ballRegion.cellIndices)) {
      game.brickHeldLocks = true;
      diagnose('below-gate', null);
      continue;
    }

    // And around ANY brick still standing, owed or not (BRICKS_PLAN.md): a ball
    // and a brick in one pocket do not lock, because the lock would bury the
    // brick. The pocket is the right size and stays open; it locks when its
    // last brick breaks, with no further cut (applyCut's settleBrickHeldLocks,
    // which this flag arms).
    if (!stranded && regionHoldsStandingBrick(game, ballRegion.cellIndices)) {
      game.brickHeldLocks = true;
      diagnose('below-gate', null);
      continue;
    }

    // A lock band on the sealing cut (Mutex, Semaphore): the pocket has to hold
    // the right crowd. Refused rather than failed, exactly like the slab above -
    // the ball keeps bouncing and the player can cut again in here.
    //
    // Not applied to a STRANDED ball: its "pocket" is one synthesised cell on
    // ground the player already claimed, and the seal it locks into was paid
    // for by some earlier cut. Judging it by the band of whatever fence
    // completed most recently would refuse a delivery for a rule it had no part
    // in.
    if (!stranded && !bandAllowsLock(sealingFenceTypeId, ballsInPocket(ballRegion.id))) {
      diagnose('below-gate', null);
      continue;
    }

    // The last ball stays in play while the win still owes bricks. With every
    // ball locked nothing can break anything, so this lock would end a map the
    // bricks could still win. Held like the brick pocket above, and for as
    // long: it locks once the bricks are paid (which wins the map anyway), and
    // if they can no longer be reached the map is lost for THAT reason, said
    // as such (evaluateWinConditions, "objectiveBuried").
    if (!stranded && winSpec && smashesOwed(game, winSpec)
        && !game.balls.some(b => b !== ball && b.state === 'active')) {
      game.brickHeldLocks = true;
      diagnose('below-gate', null);
      continue;
    }

    // Require a REAL seal: a small region that only became small because the
    // capture severed a sub-ball-width gap still opens onto living space, so the
    // ball must keep playing until the player actually closes it off. (Skipped
    // when no snapshot was passed.)
    const trulySealed = stranded ? true : (preCaptureCells
      ? isRegionTrulySealed(game.spaceGrid, preCaptureCells, ballRegion.cellIndices)
      : null);
    if (trulySealed === false) {
      diagnose('rejected-unsealed', false);
      continue;
    }
    // Past every lock gate. A boss may still break out downstream rather than
    // ship, but the lock ELIGIBILITY question is settled here.
    diagnose('locked', trulySealed);

    // Grade the lock: a pocket at most superiorThresholdFraction of the BASE
    // threshold is a SUPERIOR lock and pays superiorMultiplier below. Graded
    // against the config's base threshold, not the upgrade-widened one, so
    // lockThresholdBonus never also widens the superior bar. A sliver-floor
    // lock is by definition tiny and always grades superior.
    const baseThreshold = game.lockBaseThresholdPercent ?? threshold;
    const isSuperior = !stranded
      && (lockedBySliver || percentage <= baseThreshold * lockQuality.superiorThresholdFraction);
    if (isSuperior) superiorIds.add(ball.id);

    // Boss ball (issue #56): a trap is a HIT, not an instant win. While it has HP
    // to spare the boss BREAKS OUT (repositions to open space, faster and smaller)
    // instead of locking; only its final HP actually locks and marks it defeated.
    // It never counts as a normal lock (no lockedBallsCount bump, no lock bonus).
    // Colored Area win gate (MAP_DESIGN_GUIDELINES.md): the target ball's lock LOCATION
    // decides the map. Boss map -> the boss is the target; otherwise any ball is.
    //
    // HP AND THE GATE. The damage branch below used to be skipped whenever a
    // gate was present, which meant multi-HP bosses could not exist: every boss
    // map in the game has a gate, so `hp` was inert on all four and the whole
    // break-out/escalate/REVERTED system was unreachable content. Worse, it made
    // all four fights the same question - seal it in the box on the first try,
    // or lose a life - with only an added annoyance to tell them apart.
    //
    // So HP now applies whether or not there is a gate, and the two rules
    // compose instead of one cancelling the other: while the boss has HP to
    // spare a trap ANYWHERE wears it down (and costs no life, which is what
    // makes a long fight fair), and only the FINAL hit is judged by location.
    // hp: 1, which is what the teaching boss on level 10 uses, is exactly the
    // behaviour it always had, because a one-HP boss never enters this branch.
    // A contained boss (region sealed within the area) counts as inside even if
    // its exact centre sits a hair past the rect edge on a boundary cell.
    // A locked ball counts as INSIDE the gate if its centre is in one OR its
    // sealed pocket covers >=70% of the GATE areas' cells. The pocket may spill
    // outside the zone; it just has to cover most of it (issue: the old rule was
    // too strict). Only reached after the lock gate above, so `ballRegion` is a
    // real seal, not the open board.
    const inArea = (areaGate && coloredAreaAt(ball.position.x, ball.position.y, gates) !== null)
      || (areaGate && regionCoversAnyArea(game.spaceGrid, ballRegion.cellIndices, gates, AREA_COVER_FRACTION))
      || containedInGate;
    const isAreaTarget = game.balls.some(x => x.isBoss) ? ball.isBoss : true;

    if (bossTrapIsDamage(ball)) {
      ball.bossHp = (ball.bossHp ?? 1) - 1;
      game.bossHp = ball.bossHp;
      breakBossOut(game, ball, gridRegionMap, denominator);
      // First hit ("REVERTED"): a regression re-opens a region you had captured.
      if (ball.bossHp === (ball.bossMaxHp ?? 1) - 1) queueBossClawback(game);
      callbacks.onBossState?.(ball.bossHp, ball.bossMaxHp ?? ball.bossHp, false);
      // The break-out's own jump/land sounds carry the audio (fired from
      // updateBall); the elaborate lock jingle is reserved for real locks.
      vibrateBallLock();
      continue;
    }
    if (ball.isBoss && (!areaGate || inArea)) {
      // Ship this boss ball. A PAIR (#64) is only defeated once BOTH balls are
      // shipped, so a single trap can't end the map or pop its partner.
      ball.bossShipped = true;
      const bossBalls = game.balls.filter(b => b.isBoss);
      const allShipped = bossBalls.every(b => b.bossShipped && (b.id === ball.id || b.state === 'won'));
      if (allShipped && !game.bossDefeated) {
        game.bossDefeated = true;
        game.bossHp = 0;
        game.bossActive = false;
        // Defeating the boss SHIPS it: pop any live minions (and the just-locked
        // partner) so the board clears with the boss instead of leaving hotfixes
        // bouncing after the win.
        const defeatNow = simNow();
        for (const m of game.balls) {
          if (m.id !== ball.id && m.state === 'active') {
            m.state = 'won';
            m.wonTime = defeatNow;
            m.velocity = { x: 0, y: 0 };
            m.speed = 0;
          }
        }
        callbacks.onBossState?.(0, ball.bossMaxHp ?? 0, true);
      }
    }
    // Only the TARGET ball's lock inside satisfies the WIN gate. The COUNT is
    // what a win asking for two balls in one zone reads; the boolean is the
    // same fact and stays for the callers that only need "any".
    if (areaGate && isAreaTarget && inArea) {
      game.coloredAreaSatisfied = true;
      game.coloredAreaTargets = (game.coloredAreaTargets ?? 0) + 1;
    }
    // Visual "used" light-up: ANY ball locked inside ANY area lights it, gate or
    // bonus, so the player sees the zone is occupied - not only the win-target
    // (the boss, whose lock also ends the map). Fall back to the sole GATE area
    // when the gate counted this lock as inside without the ball's centre being
    // in it (boss contained on a boundary cell, or the >=70% coverage rule).
    if (areas.length > 0) {
      // Settled position, not the bounce position: `ball.position` is still
      // wherever the ball happened to be on the frame the lock fired, and it is
      // overwritten with the region centroid a few lines below precisely because
      // that is arbitrary. Reading it here made the zone light up (or not) on a
      // coin flip. Recorded for the payout loop so both agree by construction.
      const hit = areaForLock(
        game.spaceGrid, ballRegion.cellIndices,
        ballRegion.centroid.x, ballRegion.centroid.y,
        areas, AREA_COVER_FRACTION,
      ) ?? (inArea && gates.length === 1 ? gates[0] : null);
      if (hit) {
        // Re-stamped on every credited lock, not just the first, so a second
        // ball into an already-used zone still visibly confirms it counted.
        hit.satisfiedAt = simNow();
        hit.satisfied = true;
        lockAreaById.set(ball.id, hit);
      }
    }

    ball.state = 'won';
    ball.wonTime = simNow();
    // How fast it was going when the pocket closed, kept for Afterburner: the
    // lock stops the ball on the next line, and the payout below runs after.
    ball.lockedAtSpeed = ball.speed;
    ball.velocity = { x: 0, y: 0 };
    ball.speed = 0;

    // Centre the locked ball in its region: its bounce position at the instant
    // of lock is off-centre, which showed up as a misplaced ball once motion
    // stopped (most visibly on the frozen level-clear frame). Physics state
    // snaps immediately; the RENDER position glides there over the lock pulse
    // (see the tween in useGameLoop's interpolation pass, keyed off the
    // assimilation's ballPos = the catch position captured below).
    const catchPos = { x: ball.position.x, y: ball.position.y };
    {
      const c = ballRegion.centroid;
      ball.position = { x: c.x, y: c.y };
      ball.prevPosition = { x: c.x, y: c.y };
      ball.renderPosition = { x: catchPos.x, y: catchPos.y };
    }

    // Track this lock for tutorial ball-type intel: fires once per lock, BEFORE
    // the assimilation state is built below, so a first-time capture can
    // decorate that same lock animation with the "Info Unlocked" flash.
    const isFirstEncounter = callbacks.onBallTypeLocked?.(ball.typeId) ?? false;

    if (ballRegion.cellIndices.length > 0) {
      // Smooth outline of the locked pocket for the flash fill: trace contour
      // loops (Chaikin-rounded) around the pocket cells. Built once here, not
      // per frame. Loops may include hole loops (an obstacle enclosed by the
      // pocket); fill them even-odd. Interior movers are punched out at render
      // (they aren't grid cells, so they fall inside a loop).
      //
      // The ACTIVE cells alone are NOT enough: the cut rasterizer removes every
      // cell whose centre is within half a cell (+ half the wall thickness) of
      // the fence line, stranding a REMOVED band up to a cell wide between the
      // pocket and the fence. Tracing only ACTIVE cells undershoots the fence
      // by that band - most visibly as 15px stair-steps along a diagonal fence
      // (the recurring "pixelated lock flash"). Reclaim the pocket's side of
      // the band the same way the persistent tint does (applyCut's lockCaptured
      // flood): expand across REMOVED cells, stopping at real wall segments
      // (fences, board edges, obstacle edges), and trace the union - flush with
      // every bounding line, still incapable of crossing one.
      const grid = game.spaceGrid;
      const gw = grid.width;
      const cellSet = new Set(ballRegion.cellIndices);
      const seeds: number[] = [];
      for (const idx of ballRegion.cellIndices) {
        const a = gridIndexToWorld(grid, idx);
        const row = (idx / gw) | 0;
        const col = idx % gw;
        const consider = (nIdx: number) => {
          if (grid.cells[nIdx] !== CellState.REMOVED) return;
          const b = gridIndexToWorld(grid, nIdx);
          // Only seed band cells on OUR side of the fence: a step that crosses
          // a wall segment is the far side's territory.
          for (const w of game.walls) {
            if (lineSegmentIntersection(a, b, w.start, w.end)) return;
          }
          seeds.push(nIdx);
        };
        if (row > 0) consider(idx - gw);
        if (row < grid.height - 1) consider(idx + gw);
        if (col > 0) consider(idx - 1);
        if (col < gw - 1) consider(idx + 1);
      }
      // Bound the reclaim to the POCKET'S OWN BOUNDING BOX, inflated a couple
      // of cells for the fence's raster band.
      //
      // A plain depth cap under-filled: a triangular corner or a narrow crevice
      // needs the flood to reach several cells along a taper, and cutting it
      // short left visible holes in the fill. A cell budget was no better - it
      // cannot tell "deep into a crevice" from "escaped through a gap". The box
      // can: crevices are inside it, leaks are outside it. So the flood fills
      // freely within the pocket and simply cannot reach the space beyond it.
      const bandCells = 2;
      let minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity;
      for (const idx of ballRegion.cellIndices) {
        const r = (idx / gw) | 0;
        const c = idx % gw;
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
      }
      for (const idx of floodRemovedEnclosure(grid, seeds, game.walls, {
        bounds: {
          minCol: minCol - bandCells, maxCol: maxCol + bandCells,
          minRow: minRow - bandCells, maxRow: maxRow + bandCells,
        },
        // This ball's own diameter: a slit it could not pass is not part of the
        // pocket it was sealed in, so the flash must not cross one. The box
        // alone cannot tell a crevice from a leak that stays inside it.
        minThroatWidth: ball.radius * 2,
      })) cellSet.add(idx);
      // Snap the lattice contour onto the pocket's bounding walls so the flash
      // fills flush with the fence line (same treatment as the persistent tint).
      const contours = snapOutlineToWalls(
        traceContours(grid, (col, row) => cellSet.has(row * gw + col)),
        game.walls,
        grid.cellSize,
      );

      // Pickups: a token sealed in with this lock is claimed (the whole point
      // of the mechanic — lead the ball to the token, then lock them together).
      // Uses the flood-expanded set so a token flush against the fence counts.
      claimPickupsInPocket(game, cellSet, callbacks, activeModifiers.pickupPayoutLevel);

      const PARTICLE_COUNT = 110;
      const particles: LockDustParticle[] = [
        ...Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
          angle: (i / PARTICLE_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.25,
          speed: 12 + Math.random() * 60,
          lifetime: 350 + Math.random() * 550,
          size: 0.6 + Math.random() * 2.0,
          lengthPx: 4 + Math.random() * 10,
        })),
        ...Array.from({ length: 20 }, (_, i) => ({
          angle: (i / 20) * Math.PI * 2 + (Math.random() - 0.5) * 0.15,
          speed: 40 + Math.random() * 80,
          lifetime: 250 + Math.random() * 300,
          size: 1.0,
          lengthPx: 18 + Math.random() * 22,
        })),
      ];

      game.assimilations.set(ball.id, {
        ballId: ball.id,
        cellIndices: [...ballRegion.cellIndices],
        contours,
        centroid: { ...ballRegion.centroid },
        startTime: simNow(),
        ballPos: catchPos,
        ballColor: ball.color,
        particles,
        firstEncounter: isFirstEncounter,
        superior: isSuperior,
        zoneColor: (() => {
          const a = lockAreaById.get(ball.id);
          return a ? areaStyle(a.kind).color : null;
        })(),
      });
      playBallLockSound();
      vibrateBallLock();
    }

    game.lockedBallsCount += 1;
    wonThisPass.push(ball);

    // Containment (Sprint Planning): every lock holds the nearest free ball
    // still, by the freeze path. Its re-freeze cooldown is left alone, so the
    // player's own freeze is still theirs to spend on it.
    if (activeModifiers.lockStunSeconds > 0) {
      const now = simNow();
      const held = nearestFreeBall(game.balls, ball.position, now);
      if (held) held.frozenUntil = now + activeModifiers.lockStunSeconds * 1000;
    }

    // Thaw Cycle: every lock hands back Feature Freeze taps. The HUD's count
    // is refreshed by the lock callback below (GameCanvas mirrors it there).
    if (activeModifiers.freezeUsesPerLock > 0) {
      game.freezeUsesRemaining = (game.freezeUsesRemaining ?? 0)
        + Math.max(0, Math.round(activeModifiers.freezeUsesPerLock));
    }

    applyMicroManagerSpeedCap(
      game.balls,
      activeModifiers,
      cumulativeLockedBalls + game.lockedBallsCount,
    );

    callbacks.setLockedBallsCount(game.lockedBallsCount);
    anyBallWon = true;
  }

  // Simultaneous-trap bonus: trapping multiple balls in a single cut multiplies
  // the locking points. 1 ball → ×1, 2 balls → ×2 (double), 3 → ×3 (triple).
  // Each ball contributes its own lock-multiplier (issue #37: e.g. green/yellow
  // ×2, black ×4), and the green "money ball" triples every subsequent lock this
  // map via game.moneyMultiplier.
  const newlyLocked = game.lockedBallsCount - prevLockedCount;
  if (newlyLocked > 0) {
    // Chain Reaction (lock set bonus): every lock pass counts as N balls
    // bigger for the simultaneous-trap multiplier.
    const simultaneousMultiplier = newlyLocked + activeModifiers.simultaneousLockBonus; // 1× / 2× / 3× ...

    // Green "money ball" tripling. It applies to every other lock — including
    // balls trapped in the SAME cut as the green — and to all subsequent locks
    // this map (via game.moneyMultiplier). A green's own lock is never tripled
    // by itself, so each ball is tripled by every green this pass except itself.
    const greensThisPass = wonThisPass.filter(b => b.ability === 'moneyBall').length;
    // Whole-map gravity (the shifting-gravity mutator). A property of the map
    // rather than of any ball, so it is read once per pass.
    const mapGravity = game.mapMutator?.behavior === 'gravity' && !!game.gravityConfig;
    const lampMultiplier = getLampLockMultiplier();
    let standardPoints = 0;
    let superiorPoints = 0;
    // Raw lock capacity: lockMultiplier alone, with every quality multiplier
    // stripped off. This is the DELIVERY axis's numerator, and subtracting the
    // hours it buys from what the pass actually paid is what CRAFT is scored
    // on. Splitting it here rather than at score time is the only way to be
    // honest about it: the multipliers sit inside a product, so there is no
    // way to recover the raw share from the total after the fact.
    let rawCapacity = 0;
    // The same two totals with every zone multiplier forced to 1. Subtracting
    // the two is the only honest way to say what the Colored Areas actually
    // paid: the multiplier sits inside a product with the money, frozen and
    // simultaneous multipliers, so it has no standalone "bonus" to add up.
    let standardBase = 0;
    let superiorBase = 0;
    // Each ball's own points, so the debrief can say what its lock paid.
    const perBall: { id: string; points: number; superior: boolean; zone: boolean }[] = [];
    for (const b of wonThisPass) {
      const selfGreen = b.ability === 'moneyBall' ? 1 : 0;
      const mult = game.moneyMultiplier * Math.pow(3, greensThisPass - selfGreen);
      // Frozen Assets: a ball locked while still frozen pays a multiplied lock
      // bonus (wonTime is "now" for this pass, so compare frozenUntil to it).
      const lockedWhileFrozen =
        b.frozenUntil !== undefined && b.frozenUntil > (b.wonTime ?? simNow());
      const frozenMult =
        lockedWhileFrozen && activeModifiers.frozenLockBonus > 0
          ? 1 + activeModifiers.frozenLockBonus
          : 1;
      // Free Fall: a ball locked UNDER GRAVITY pays a multiplied lock bonus.
      // That is a live well, or anywhere on a map running the gravity mutator.
      //
      // Wells alone would not have been enough. They are authored onto a
      // handful of maps, so a well-only upgrade is dead on most of a run - the
      // trap pick this family exists to avoid - and folding the mutator in also
      // gives it a build to belong to. A DORMANT well pays nothing, which falls
      // out of asking for a live one: an inert patch of floor is not a risk, so
      // locking in it is not brave.
      const underGravity =
        activeModifiers.gravityLockBonus > 0 &&
        (mapGravity ||
          liveWellAt(
            b.position.x, b.position.y, game.gravityWells, game.spaceRemainingPercent,
          ) !== null);
      const gravityMult = underGravity ? 1 + activeModifiers.gravityLockBonus : 1;
      // Afterburner: a ball locked while running hot pays more. Its speed is
      // read off `lockedAtSpeed` (taken as the lock stopped it),
      // against the ball's own base, so a ball that is merely a fast TYPE does
      // not qualify: something has to have sped it up (a Flare fence, mostly).
      const fastMult =
        activeModifiers.fastLockBonus > 0 && (b.baseSpeed ?? 0) > 0 && (b.lockedAtSpeed ?? 0) >= b.baseSpeed * FAST_LOCK_FACTOR
          ? 1 + activeModifiers.fastLockBonus
          : 1;
      // The Lamp: this is the ball currently lighting the board, and sealing it
      // pays extra. Read from the lamp state BEFORE this pass reassigns it
      // (advanceLamp runs on the next frame, once these balls are no longer
      // active), so a ball is still the lamp at the moment it is locked.
      //
      // Sat here with frozen and gravity rather than beside zoneMult on
      // purpose: everything in `basePoints` is a QUALITY multiplier, which is
      // to say it never touches `rawCapacity` below and therefore never touches
      // Delivery. The whole bonus lands in Craft, where the ceiling already
      // bounds it. That is what makes the number safe to tune.
      const lampMult = game.lamp?.ballId === b.id ? lampMultiplier : 1;
      // Colored Area: a ball locked inside a map-authored area pays its kind
      // multiplier on top of everything else. Gate and bonus areas both pay.
      // Uses the SAME verdict that lit the zone up, so the zone can never glow
      // without paying or pay without glowing.
      const lockArea = lockAreaById.get(b.id);
      const zoneMult = lockArea ? areaStyle(lockArea.kind).multiplier : 1;
      rawCapacity += b.lockMultiplier ?? 1;
      // Tallied by ball type, so a win can name the ball it wants sealed.
      if (b.typeId) {
        const byType = (game.lockedByType ??= {});
        byType[b.typeId] = (byType[b.typeId] ?? 0) + 1;
      }
      // And WHERE it was caught, so a win can ask about position.
      //
      // The point, not a side: which side it counts for depends on how the
      // map's clause divides the board, and that is a question for the
      // evaluator. Recorded from the ball rather than from the pocket's
      // centroid because this is its position at the moment it was sealed,
      // which is by definition inside the pocket - a pocket straddling the
      // line belongs to the side the ball is actually sitting in.
      (game.lockPoints ??= []).push({ x: b.position.x, y: b.position.y });
      const basePoints = (b.lockMultiplier ?? 1) * mult * frozenMult * gravityMult * fastMult * lampMult;
      const ballPoints = basePoints * zoneMult;
      if (superiorIds.has(b.id)) { superiorPoints += ballPoints; superiorBase += basePoints; }
      else { standardPoints += ballPoints; standardBase += basePoints; }
      perBall.push({ id: b.id, points: ballPoints, superior: superiorIds.has(b.id), zone: !!lockArea });
    }
    // Each lock-multiplier point is worth lockValue overtime hours (the
    // economy's main income; scoring-config.yml), and a SUPERIOR lock's points
    // pay superiorMultiplier on top. Rounded per tier so the results screen's
    // Locks / Superior Locks split always sums to what was actually paid.
    // Still folds under the per-map cap with everything else.
    const lockValue = getLockValue();
    const standardPay = Math.round(standardPoints * simultaneousMultiplier * lockValue);
    const superiorPay = Math.round(superiorPoints * simultaneousMultiplier * lockValue * lockQuality.superiorMultiplier);
    const superiorCountThisPass = wonThisPass.filter(b => superiorIds.has(b.id)).length;
    game.lockBonus += standardPay + superiorPay;

    // QUALIFIED overtime: the pay that escapes the per-map backstop, and the
    // only income in the game that does. Keyed to `newlyLocked` - the real ball
    // count - and NEVER to simultaneousMultiplier, which Chain Reaction inflates
    // and which would otherwise let a set bonus buy a bracket. See
    // lib/qualifiedOvertime.ts for why it is a flat table nothing multiplies.
    if (sealingFenceTypeId) {
      const qualified = qualifiedHoursFor(
        getFenceType(sealingFenceTypeId), newlyLocked, lockValue);
      if (qualified > 0) {
        game.qualifiedOvertime = (game.qualifiedOvertime ?? 0) + qualified;
        game.qualifiedLockCount = (game.qualifiedLockCount ?? 0) + 1;
      }
    }
    // Delivery's share, never multiplied by anything. Craft is the remainder.
    game.lockDeliveryBonus = (game.lockDeliveryBonus ?? 0) + Math.round(rawCapacity * lockValue);
    game.superiorLockBonus += superiorPay;
    game.superiorLockCount += superiorCountThisPass;

    // Colored Areas (issue: an area lock was indistinguishable from a normal
    // one on the results screen, so the whole mechanic was invisible once the
    // zone stopped glowing). Report what the zones added, by pricing this pass
    // a second time with no zone multiplier and taking the difference. Rounded
    // the same way as the pay above, so the reported figure is exactly the
    // hours the areas contributed and never drifts from lockBonus.
    const baseStandardPay = Math.round(standardBase * simultaneousMultiplier * lockValue);
    const baseSuperiorPay = Math.round(superiorBase * simultaneousMultiplier * lockValue * lockQuality.superiorMultiplier);
    const zonePay = (standardPay + superiorPay) - (baseStandardPay + baseSuperiorPay);
    if (zonePay > 0) game.zoneLockBonus += zonePay;
    game.zoneLockCount += wonThisPass.filter(b => lockAreaById.has(b.id)).length;

    // Multi-locks, reported for the same reason the zones above are: sealing
    // three balls in one cut pays triple, and NOTHING said so. The multiplier
    // sits inside the same product as everything else, so from the player's
    // side a big multi-lock and three ordinary locks looked identical.
    //
    // The baseline is the same balls locked ONE AT A TIME, which is the choice
    // the player actually had - not "with no multiplier at all", which is a
    // board state they could never have reached. Locking them separately would
    // have paid (1 + chainBonus) per pass, so the difference is what holding
    // the cut until they lined up was worth. Zero by construction for a single
    // lock, and it never claims hours that were not paid: it is a second
    // pricing of a payout already added to lockBonus, rounded the same way.
    if (newlyLocked > 1) {
      const soloMultiplier = 1 + activeModifiers.simultaneousLockBonus;
      const soloStandardPay = Math.round(standardPoints * soloMultiplier * lockValue);
      const soloSuperiorPay = Math.round(
        superiorPoints * soloMultiplier * lockValue * lockQuality.superiorMultiplier,
      );
      const multiPay = (standardPay + superiorPay) - (soloStandardPay + soloSuperiorPay);
      if (multiPay > 0) game.multiLockBonus += multiPay;
      // The BIGGEST cut of the map, not a running total: "you locked 3 at once"
      // is the thing worth saying, and summing passes would turn three separate
      // doubles into an unearned "6".
      game.multiLockBest = Math.max(game.multiLockBest, newlyLocked);
    }

    // Severance Package: flat overtime per locked ball, deliberately outside
    // the money/simultaneous/quality multipliers so it reads as a predictable
    // "+N per lock" (still folded under the per-map cap with the rest of
    // lockBonus; a superior ball's share lands in the superior split).
    if (activeModifiers.overtimePerLock > 0) {
      game.lockBonus += newlyLocked * activeModifiers.overtimePerLock;
      game.superiorLockBonus += superiorCountThisPass * activeModifiers.overtimePerLock;
    }

    // Severance Package (Equity Package): extra flat overtime paid only on
    // SUPERIOR locks, on top of overtimePerLock. Lands wholly in the superior
    // split; rewards sealing balls into tight pockets.
    if (activeModifiers.overtimePerSuperiorLock > 0 && superiorCountThisPass > 0) {
      const superiorExtra = superiorCountThisPass * activeModifiers.overtimePerSuperiorLock;
      game.lockBonus += superiorExtra;
      game.superiorLockBonus += superiorExtra;
    }

    // What each of these locks paid, priced the way the totals above were, for
    // the end-of-map debrief (lib/scoreDebrief.ts). Rounded per ball, so the
    // tags can differ from the totals by an hour of rounding; never by more.
    const payouts = (game.lockPayouts ??= {});
    for (const p of perBall) {
      const quality = p.superior ? lockQuality.superiorMultiplier : 1;
      payouts[p.id] = {
        hours: Math.round(p.points * simultaneousMultiplier * lockValue * quality)
          + activeModifiers.overtimePerLock
          + (p.superior ? activeModifiers.overtimePerSuperiorLock : 0),
        superior: p.superior,
        zone: p.zone,
        together: newlyLocked,
      };
    }

    if (greensThisPass > 0) game.moneyMultiplier *= Math.pow(3, greensThisPass);
  }

  return anyBallWon;
}
