/**
 * The Trailblazer: a guest that lays its own fence (GUEST_BALLS_PLAN.md).
 *
 * A thin trail follows it, laid in short pieces a step behind the ball, each
 * an ordinary standard fence in every way but two: it fades `trailSeconds`
 * after it was laid, and the ball that laid it passes through it. Other balls
 * bounce off it, a cut stops at it, and the capture flood treats it as the
 * wall it is, so a pocket closed by trail and one cut of the player's
 * captures. That is the tactic: read its path, and spend the one cut that
 * anchors the trail at the right moment.
 *
 * When a piece's time is up it goes the way a worn fence goes
 * (breakFenceWall.ts): only where both its sides are still live ground. A
 * piece with claimed ground on a side is load-bearing, and it hardens into a
 * fence that stays, because the claimed area's edge is always walled
 * (DEMOLITION_PLAN.md). The rest fades and gives its band back.
 */
import type { Ball } from "@/types/game";
import type { CanvasGameState } from "@/types/gameState";
import type { Wall } from "@/lib/wallGeometry";
import { generateWallId } from "@/lib/gameUtils";
import { STANDARD_FENCE_ID } from "@/lib/fences";
import { getRemainingPercent, rasterizeCutToGrid, restoreCells } from "@/lib/spaceGrid";
import { isBreakSafe, rebuildRegionsFromGrid, type WallBreakCallbacks } from "@/lib/physics/breakFenceWall";

export const DEFAULT_TRAIL_SECONDS = 4;
/** A new piece is laid once the ball is this far from the last one's end, world units. */
export const TRAIL_STEP = 18;
/** The trail ends this far behind the ball's centre, past its own radius, so it never stands on it. */
export const TRAIL_GAP = 6;
export const TRAIL_THICKNESS = 6;

/** Arm a freshly made Trailblazer. */
export function armTrail(ball: Ball, trailSeconds: number | undefined): void {
  ball.trailSeconds = trailSeconds ?? DEFAULT_TRAIL_SECONDS;
  ball.trailLast = undefined;
}

/** Is this wall a piece of this ball's own trail, which it passes through? */
export function isOwnTrail(wall: Pick<Wall, "trailOf">, ball: Pick<Ball, "id">): boolean {
  return wall.trailOf !== undefined && wall.trailOf === ball.id;
}

/** How much of a trail piece's life is left, 1 fresh to 0 fading; 1 for a wall that is not a trail. */
export function trailLife(wall: Pick<Wall, "trailUntil" | "createdAt">, now: number, trailMs = DEFAULT_TRAIL_SECONDS * 1000): number {
  if (wall.trailUntil === undefined) {
    return 1;
  }
  const span = wall.trailUntil - (wall.createdAt ?? wall.trailUntil - trailMs);
  if (!(span > 0)) {
    return 0;
  }
  return Math.max(0, Math.min(1, (wall.trailUntil - now) / span));
}

/**
 * Every physics step: each moving Trailblazer lays the next piece of its trail
 * once it has travelled a step, from where the last piece ended to a gap
 * behind its centre. Returns the pieces laid.
 */
export function tickTrails(game: CanvasGameState, now: number): Wall[] {
  const laid: Wall[] = [];
  const grid = game.spaceGrid;
  for (const ball of game.balls) {
    if (ball.ability !== "trail" || ball.state !== "active") {
      continue;
    }
    const vx = ball.velocity.x, vy = ball.velocity.y;
    const v = Math.hypot(vx, vy);
    if (!(v > 1e-6)) {
      continue;
    }
    const back = ball.radius + TRAIL_GAP;
    const tail = { x: ball.position.x - (vx / v) * back, y: ball.position.y - (vy / v) * back };
    if (!ball.trailLast) {
      ball.trailLast = tail;
      continue;
    }
    const run = Math.hypot(tail.x - ball.trailLast.x, tail.y - ball.trailLast.y);
    if (run < TRAIL_STEP) {
      continue;
    }
    // A bounce turned the ball: the last end is now ahead of it, so the piece
    // from there to the new tail would lie across the ball's own path and
    // outrun it. Start afresh from the tail instead.
    const ahead = (ball.trailLast.x - ball.position.x) * vx + (ball.trailLast.y - ball.position.y) * vy > 0;
    if (ahead || run > TRAIL_STEP * 4) {
      ball.trailLast = tail;
      continue;
    }
    const wall: Wall = {
      id: generateWallId(),
      start: { x: ball.trailLast.x, y: ball.trailLast.y },
      end: tail,
      thickness: TRAIL_THICKNESS,
      createdAt: now,
      fenceTypeId: STANDARD_FENCE_ID,
      trailOf: ball.id,
      trailUntil: now + (ball.trailSeconds ?? DEFAULT_TRAIL_SECONDS) * 1000,
    };
    if (grid) {
      wall.rasterCells = rasterizeCutToGrid(grid, wall.start, wall.end, wall.thickness);
    }
    game.walls.push(wall);
    laid.push(wall);
    ball.trailLast = tail;
  }
  return laid;
}

/**
 * Once per frame: the pieces whose time is up fade, where both their sides are
 * live, and harden where one side is claimed. Returns how many faded.
 */
export function expireTrails(game: CanvasGameState, now: number, callbacks: Pick<WallBreakCallbacks, "repaintRegionCanvas" | "setRemainingPercent">): number {
  const grid = game.spaceGrid;
  let faded = 0;
  let hardened = 0;
  for (let i = game.walls.length - 1; i >= 0; i--) {
    const wall = game.walls[i];
    if (wall.trailUntil === undefined || wall.trailUntil > now) {
      continue;
    }
    if (grid && !isBreakSafe(game, wall)) {
      // Load-bearing: the claimed ground beside it has no other edge.
      delete wall.trailUntil;
      delete wall.trailOf;
      hardened++;
      continue;
    }
    game.walls.splice(i, 1);
    if (grid && wall.rasterCells) {
      restoreCells(grid, wall.rasterCells);
    }
    faded++;
  }
  if (faded > 0 && grid) {
    rebuildRegionsFromGrid(game);
    callbacks.repaintRegionCanvas();
    callbacks.setRemainingPercent(Math.round(getRemainingPercent(grid)));
  } else if (hardened > 0) {
    callbacks.repaintRegionCanvas();
  }
  return faded;
}
