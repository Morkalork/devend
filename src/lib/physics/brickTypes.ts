/**
 * Two brick types beyond glass and amber (BRICKS_PLAN.md, maps 13 and 15):
 *
 * - the REGROWING brick stands again `regrow` seconds after it breaks, unless
 *   the ground under it has been claimed (a brick never grows on the player's
 *   ground) or a ball is over it (which only delays it). A regrown brick is
 *   not counted as smashed any more (destructibleClass.smashCounts reads the
 *   `destroyed` flag), so a win counted in bricks is a count of bricks down at
 *   once, and the fence's second job on such a map is to claim the cleared
 *   ground before it grows back;
 * - the HATCHING brick gives birth to a ball of the named type where it
 *   stood: a loose ball, nobody's, like a guest (GUEST_BALLS_PLAN.md), with
 *   the breaker's speed scale and size. More hammers, more balls to run into a
 *   growing fence.
 *
 * Both are flags on a breakable entity (`regrow`, `hatch`), carried onto its
 * DestructibleState at init. Scheduling and hatching ride the destroy pass;
 * regrowth ticks every physics step in both loops.
 */
import type { CanvasGameState } from "@/types/gameState";
import type { Ball, DestructibleState } from "@/types/game";
import { polygonCentroid } from "@/lib/polygon";
import { CellState, worldToGridIndex } from "@/lib/spaceGrid";
import { getBallType } from "@/lib/ballTypes";
import { createBall } from "@/lib/initGame";
import { findRegionContainingPoint } from "@/lib/gameUtils";
import { restoreBrick } from "@/lib/physics/mapBeats";
import { rebuildRegionsKeepAll } from "@/lib/physics/destructibles";
import { BASE_BALL_RADIUS } from "@/lib/gameConstants";
import { runStream } from "@/lib/runRng";

let hatchCounter = 0;

/** A broken regrowing brick books its return. */
export function scheduleRegrowth(d: DestructibleState, now: number): void {
  if (d.regrowSeconds !== undefined && d.regrowSeconds > 0 && !d.buried) {
    d.regrowAt = now + d.regrowSeconds * 1000;
  }
}

/** Is the ground under this brick the player's now? Then it never comes back. */
function groundClaimed(game: CanvasGameState, d: DestructibleState): boolean {
  const grid = game.spaceGrid;
  const poly = d.obstaclePolygon;
  if (!grid || !poly) {
    return false;
  }
  const c = polygonCentroid(poly);
  const idx = worldToGridIndex(grid, c.x, c.y);
  return idx >= 0 && grid.cells[idx] !== CellState.ACTIVE;
}

/**
 * Regrow every brick whose time has come. One whose ground was claimed stays
 * broken for good; one with a ball over it waits for the next step. Returns
 * how many came back, so the caller can repaint.
 */
export function tickRegrowth(game: CanvasGameState, now: number, onRegrown?: () => void): number {
  let regrown = 0;
  for (const d of game.destructibles) {
    if (d.regrowAt === undefined || d.regrowAt > now) {
      continue;
    }
    if (!d.destroyed || d.buried || groundClaimed(game, d)) {
      d.regrowAt = undefined;
      continue;
    }
    if (restoreBrick(game, d.id)) {
      d.regrowAt = undefined;
      regrown += 1;
    }
  }
  if (regrown > 0) {
    // The sample regions were flooded past the brick's ground while it was
    // gone; a ball on that ground would otherwise sit "outside every region".
    rebuildRegionsKeepAll(game);
    onRegrown?.();
  }
  return regrown;
}

/**
 * The ball a hatching brick gives birth to, where the brick stood, heading
 * anywhere. Its size and speed are the breaker's where one is known, so it is
 * indistinguishable from a ball the player brought; its id names the brick.
 */
export function hatchFromBrick(game: CanvasGameState, d: DestructibleState, now: number): Ball | null {
  if (!d.hatch || !d.obstaclePolygon) {
    return null;
  }
  const type = getBallType(d.hatch);
  if (!type || type.baseSpeed <= 0) {
    return null;
  }
  const breaker = game.balls.find(b => b.id === d.destroyedBy) ?? game.balls.find(b => b.state === "active");
  const radius = breaker?.radius ?? BASE_BALL_RADIUS;
  const at = polygonCentroid(d.obstaclePolygon);
  const ball = createBall(type, { x: at.x, y: at.y }, game.ballSpeedScale || 1, radius, `hatch-${d.id}-${++hatchCounter}`, now, game.activePlaySeconds);
  // Away from the breaker, so the two do not sit inside each other on the
  // first frame; anywhere when nothing broke it (a scripted break).
  const away = breaker
    ? { x: at.x - breaker.position.x, y: at.y - breaker.position.y }
    : { x: Math.cos(runStream("hatchHeading")() * Math.PI * 2), y: Math.sin(runStream("hatchHeading")() * Math.PI * 2) };
  const len = Math.hypot(away.x, away.y) || 1;
  ball.velocity = { x: (away.x / len) * ball.speed, y: (away.y / len) * ball.speed };
  ball.regionId = findRegionContainingPoint(game.regions, at.x, at.y)?.id ?? breaker?.regionId ?? "";
  game.balls.push(ball);
  return ball;
}

/** How many balls the map\'s bricks have hatched so far (the HUD and the tests). */
export function hatchedCount(game: CanvasGameState): number {
  return game.balls.filter(b => b.id.startsWith("hatch-")).length;
}
