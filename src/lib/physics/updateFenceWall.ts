import { CanvasGameState } from "@/types/gameState";
import { mutatorFenceSpeedFactor } from "@/lib/mapMutators";
import { GrowingWall } from "@/types/game";
import { LevelConfig } from "@/types/level";
import { GameModifiers } from "@/hooks/useActiveModifiers";
import { GameCallbacks } from "./gameCallbacks";
import {
  ballStruckFence, moverStruckFence, clearFreeze, FREEZE_MAX_MS,
} from "./fenceStrike";
import { readWinSnapshot } from "./applyCut";
import { resolveWinSpec, type RunWinRules } from "@/lib/winSpec";
import { mapFailure, type MapFailKind } from "@/lib/mapFailure";
import { circleCapsuleCollision, lineSegmentIntersection, pointInPolygon, vec2Distance, vec2Normalize, vec2Sub, vec2Add, vec2Scale } from "@/lib/polygon";
import { getWallSpeedBase, findRegionContainingPoint } from "@/lib/gameUtils";
import { isPositionActive } from "@/lib/spaceGrid";
import { abilityFenceRushFactor, abilityFenceShieldActive } from "@/lib/abilityEffects";
import { MINIMUM_WALL_TIME } from "@/lib/gameConstants";
import { cutSpeedFactor } from "@/lib/physics/fenceZones";
import { getFenceType } from "@/lib/fences";
import { simNow } from "@/lib/simClock";
import { headStartTime } from "@/lib/offerPerks";

export { clearFreeze, FREEZE_MAX_MS };

/**
 * Why the run just ended, built from the same spec and snapshot the win check
 * reads. Worked out at the moment of death, because the board is about to be
 * torn down and this is the only record of how close the player had got.
 */
function fenceDeath(
  kind: MapFailKind, game: CanvasGameState, level: LevelConfig,
  rules: RunWinRules,
) {
  return mapFailure(kind, resolveWinSpec(level, rules), readWinSnapshot(game, level));
}

export function updateFenceWallFn(
  dt: number,
  game: CanvasGameState,
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
  fenceSpeedBase: number,
  fenceSpeedMin: number,
  fenceSpeedPerLevel: number,
  callbacks: GameCallbacks,
  wall: GrowingWall,
): void {
  const { regions, balls } = game;
  if (!wall || wall.isComplete) return;

  // The region a fence grows in is only ever asked whether it still exists.
  // It stops existing two ways, and only one of them should end the fence:
  // its ground was captured out from under it, or the regions were REBUILT
  // and given new ids while it grew (a brick or slab breaking anywhere on the
  // board does that, destructibles.rebuildRegionsKeepAll; so does a second cut
  // completing and splitting this one's room). The second used to read as the
  // first, and the fence vanished half-drawn with no life lost and no word
  // said, several times a map on the brick ladder. Now the fence is asked
  // where its origin stands: on live ground it carries on, re-homed in
  // whichever region holds that point; only a fence whose own ground is gone
  // is dropped.
  if (!regions.some(r => r.id === wall.activeRegionId)) {
    const grid = game.spaceGrid;
    const home = findRegionContainingPoint(regions, wall.origin.x, wall.origin.y);
    const live = grid ? isPositionActive(grid, wall.origin) : home !== null;
    if (!live) {
      game.activeWalls = game.activeWalls.filter(w => w !== wall);
      return;
    }
    if (home) {
      wall.activeRegionId = home.id;
    }
  }

  const wallSpeedBase = getWallSpeedBase(levelNumber, fenceSpeedBase, fenceSpeedMin, fenceSpeedPerLevel);
  // Knowledge Transfer: every ball locked this map speeds up fence generation
  // for the rest of the map (lockedBallsCount resets per map). Continuous
  // Delivery does the same per completed fence (wallCount resets per map too).
  const lockTempo = 1
    + activeModifiers.fenceSpeedPerLock * game.lockedBallsCount
    + activeModifiers.fenceSpeedPerFence * game.wallCount;
  // Fence Overclock ability (#38): cuts build much faster for a few seconds.
  const rush = abilityFenceRushFactor(game);
  // Fence-speed ground. Folded in here with the other multipliers rather than
  // applied to each frame's growth: growth is driven by an ease curve over
  // elapsed time and force-snapped when it completes, so a per-tip factor would
  // change the SHAPE of the build and not its duration - the one thing a slow
  // zone exists to change. Computed over the longer half's whole path, once.
  const terrain = cutSpeedFactor(game.fenceZones, wall.startWaypoints, wall.endWaypoints);
  // What the fence TYPE costs (FENCE_TYPES_PLAN.md). This is the whole price of
  // every special fence: unlimited once owned, and paid for in the race between
  // the cut finishing and something hitting it.
  //
  // MULTIPLIED in with the rest, never added. A sum would make an exotic fence
  // on slow ground merely slow instead of doubly so, and the mistake would be
  // invisible - the fence would still build, just not at the price it names.
  const fenceType = getFenceType(wall.fenceTypeId).buildSpeed;
  const wallSpeedEffective =
    wallSpeedBase * activeModifiers.fenceGenerationSpeedMultiplier
    * lockTempo * rush * terrain * fenceType
    // Slow Build (a late mutator): every fence on the map builds slower.
    * mutatorFenceSpeedFactor(game.mapMutator ?? null);

  let totalStartPath = 0;
  for (let i = 0; i < wall.startWaypoints.length - 1; i++) {
    totalStartPath += vec2Distance(wall.startWaypoints[i], wall.startWaypoints[i + 1]);
  }
  let totalEndPath = 0;
  for (let i = 0; i < wall.endWaypoints.length - 1; i++) {
    totalEndPath += vec2Distance(wall.endWaypoints[i], wall.endWaypoints[i + 1]);
  }
  const longestHalf = Math.max(totalStartPath, totalEndPath);
  // The 0.35s minimum build time keeps normal cuts from being degenerate-instant,
  // but it also swallows Overclock's speed-up (short cuts already sit at the
  // floor). Lower the floor by the rush factor too, so Overclock actually makes
  // cuts near-instant instead of just nudging the longest ones.
  // The floor is a MINIMUM build time, i.e. a maximum speed, and it swallows
  // speed-ups on short cuts - the note above records Overclock hitting exactly
  // this. Fast ground would hit it too, so it lifts the floor the same way.
  // Only when terrain > 1: slow ground already sits well under the cap, and
  // dividing by a factor below 1 would RAISE the floor and cap a slow fence
  // twice.
  const minWallTime = MINIMUM_WALL_TIME / (rush * Math.max(1, terrain));
  const wallSpeedFinal = Math.min(wallSpeedEffective, longestHalf / minWallTime);

  const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  let growth: number;
  if (wall.startTime) {
    const expectedDuration = longestHalf / wallSpeedFinal;
    // Platform (Sprint Planning): the fence opens part built. Fixed on the first
    // update, when the build's duration is first known: the curve jumps ahead
    // to where easeInOut reaches the head start, and the tips are carried out
    // that far in the same frame, so the rest of the build continues smoothly
    // from there. An offset on elapsed, never a shifted startTime: the grace
    // window below reads startTime and is not this perk's to shorten.
    let headStartGrowth = 0;
    if (wall.headStart && wall.headStartOffset === undefined) {
      const t0 = headStartTime(wall.headStart);
      wall.headStartOffset = t0 * expectedDuration;
      headStartGrowth = easeInOut(t0) * longestHalf;
    }
    const elapsed = (simNow() - wall.startTime) / 1000 + (wall.headStartOffset ?? 0);
    const currT = Math.max(0, Math.min(1, elapsed / expectedDuration));

    if (currT >= 1) {
      wall.startPoint = { ...wall.targetStart };
      wall.startSegmentIndex = Math.max(0, wall.startWaypoints.length - 2);
      wall.endPoint = { ...wall.targetEnd };
      wall.endSegmentIndex = Math.max(0, wall.endWaypoints.length - 2);
      wall.isComplete = true;
      return;
    }

    const prevT = Math.max(0, Math.min(1, (elapsed - dt) / expectedDuration));
    growth = (easeInOut(currT) - easeInOut(prevT)) * longestHalf + headStartGrowth;
  } else {
    growth = wallSpeedFinal * dt;
  }

  // Grow start side
  {
    let remaining = growth;
    while (remaining > 0.01 && wall.startSegmentIndex < wall.startWaypoints.length - 1) {
      const segTarget = wall.startWaypoints[wall.startSegmentIndex + 1];
      const dist = vec2Distance(wall.startPoint, segTarget);
      if (dist <= remaining + 0.5) {
        wall.startPoint = { ...segTarget };
        remaining -= dist;
        wall.startSegmentIndex++;
      } else {
        const dir = vec2Normalize(vec2Sub(segTarget, wall.startPoint));
        wall.startPoint = vec2Add(wall.startPoint, vec2Scale(dir, remaining));
        remaining = 0;
      }
    }
  }

  // Grow end side
  {
    let remaining = growth;
    while (remaining > 0.01 && wall.endSegmentIndex < wall.endWaypoints.length - 1) {
      const segTarget = wall.endWaypoints[wall.endSegmentIndex + 1];
      const dist = vec2Distance(wall.endPoint, segTarget);
      if (dist <= remaining + 0.5) {
        wall.endPoint = { ...segTarget };
        remaining -= dist;
        wall.endSegmentIndex++;
      } else {
        const dir = vec2Normalize(vec2Sub(segTarget, wall.endPoint));
        wall.endPoint = vec2Add(wall.endPoint, vec2Scale(dir, remaining));
        remaining = 0;
      }
    }
  }

  const startDone = vec2Distance(wall.startPoint, wall.targetStart) < 1;
  const endDone = vec2Distance(wall.endPoint, wall.targetEnd) < 1;
  if (startDone && endDone) {
    wall.startPoint = { ...wall.targetStart };
    wall.endPoint = { ...wall.targetEnd };
    if (!wall.isComplete) wall.isComplete = true;
  }

  if (wall.isComplete || game.isRecovering) return;

  // Collision check against all growing segments
  const allSegments: { start: typeof wall.startPoint; end: typeof wall.startPoint }[] = [];
  for (let i = 0; i < wall.startSegmentIndex; i++) {
    allSegments.push({ start: wall.startWaypoints[i], end: wall.startWaypoints[i + 1] });
  }
  allSegments.push({ start: wall.startWaypoints[wall.startSegmentIndex], end: wall.startPoint });
  for (let i = 0; i < wall.endSegmentIndex; i++) {
    allSegments.push({ start: wall.endWaypoints[i], end: wall.endWaypoints[i + 1] });
  }
  allSegments.push({ start: wall.endWaypoints[wall.endSegmentIndex], end: wall.endPoint });

  // Fence growing into a mover = lose a life (same consequence as a ball hit)
  for (const mover of game.movers) {
    // The player's own pad never breaks a fence: it is a tool, not a hazard.
    if (mover.pad) {
      continue;
    }
    const verts = mover.polygon.vertices;
    let moverHit = false;
    outer: for (const seg of allSegments) {
      // Fence tip inside mover polygon
      if (pointInPolygon(seg.end, mover.polygon)) { moverHit = true; break; }
      // Fence segment crosses a mover polygon edge
      for (let vi = 0; vi < verts.length; vi++) {
        if (lineSegmentIntersection(seg.start, seg.end, verts[vi], verts[(vi + 1) % verts.length])) {
          moverHit = true; break outer;
        }
      }
    }
    if (!moverHit) continue;

    moverStruckFence(game, level, levelNumber, activeModifiers, callbacks,
      fenceDeath("moverHitFence", game, level, activeModifiers));
    return;
  }

  // Ghost Protocol: a young fence phases through balls entirely for its first
  // fenceGraceMs of growth (no bounce either - growing fences never deflect
  // balls, so "ignore" is symmetric).
  //
  // Sourced from the Ghost Protocol upgrade family and from the Hotfix in Prod
  // loadout; it was loadout-only, and this comment used to say "capstone",
  // which it has never been.
  if (
    activeModifiers.fenceGraceMs > 0 &&
    wall.startTime &&
    simNow() - wall.startTime < activeModifiers.fenceGraceMs
  ) {
    return;
  }

  // Fence Shield ability (#38): the growing fence phases through balls for the
  // ability's window, so a cut through a busy lane survives ball hits.
  if (abilityFenceShieldActive(game)) return;

  for (const ball of balls) {
    // A Feature Flag that is off passes through a growing fence (featureFlag.ts).
    if (ball.flagOff) {
      continue;
    }
    // Grace 1 (physics/rungs.ts): Ghost Protocol for this one ball.
    if (ball.graceMs && wall.startTime && simNow() - wall.startTime < ball.graceMs) {
      continue;
    }
    let hit = false;
    for (const seg of allSegments) {
      if (circleCapsuleCollision(ball.position, ball.radius, seg.start, seg.end, wall.thickness / 2)) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;

    ballStruckFence(game, ball, level, levelNumber, activeModifiers, callbacks,
      fenceDeath("ballHitFence", game, level, activeModifiers), wall.fenceTypeId);
    return;
  }
}
