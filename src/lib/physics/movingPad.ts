/**
 * Moving Pad: the player's own mover.
 *
 * OUT OF THE TREE since 2026-12-06 (the owner: "not a very useful upgrade,
 * cancel it for the time being"). The engine stays, reachable from the
 * Playground's `movingPads` knob, so it can come back as one tree.yml node.
 *
 * A short bar that patrols a free row near the bottom of the board, so a ball
 * has one more thing to bounce off on its way back to the bricks. It is an
 * ordinary shuttle in every way the physics reads (moverState), with two
 * exceptions, both because the player bought it: a growing fence that meets it
 * costs nothing (updateFenceWall), and it is not a breakable.
 *
 * With Control Freak (moverBrake, moverDrive) the player holds it still or
 * drags it along its rail, which turns it into a paddle.
 *
 * Where it goes is decided here, once per map, from what already stands on the
 * board: the lowest row whose widest free stretch is long enough for a patrol,
 * clear of every obstacle, breakable and ball by a ball's width. A board with
 * no such row gets no pad rather than one inside a wall.
 */
import type { Polygon } from "@/lib/polygon";
import { BASE_BALL_RADIUS } from "@/lib/gameConstants";
import { buildMoverPolygon, type MoverState } from "./moverState";

export const PAD_ID = "player-pad";
export const PAD_WIDTH = 120;
export const PAD_HEIGHT = 16;
/** World units per second along its rail: slower than a ball, so it reads as a tool. */
export const PAD_SPEED = 110;
/** The shortest free stretch a pad will patrol, as a multiple of its own width. */
export const PAD_MIN_STRETCH = 2;

export interface PadBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PadArena {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function polygonBox(p: Polygon): PadBox {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const v of p.vertices) {
    minX = Math.min(minX, v.x);
    minY = Math.min(minY, v.y);
    maxX = Math.max(maxX, v.x);
    maxY = Math.max(maxY, v.y);
  }
  return { minX, minY, maxX, maxY };
}

/** The widest free stretch of the row [y0, y1] between `from` and `to`, or null. */
function widestFree(blockers: readonly PadBox[], y0: number, y1: number, from: number, to: number): { a: number; b: number } | null {
  const blocked = blockers
    .filter(b => b.maxY > y0 && b.minY < y1)
    .map(b => ({ a: b.minX, b: b.maxX }))
    .sort((p, q) => p.a - q.a);
  let best: { a: number; b: number } | null = null;
  let cursor = from;
  const consider = (a: number, b: number) => {
    if (b > a && (best === null || b - a > best.b - best.a)) {
      best = { a, b };
    }
  };
  for (const iv of blocked) {
    consider(cursor, Math.min(iv.a, to));
    cursor = Math.max(cursor, iv.b);
    if (cursor >= to) {
      break;
    }
  }
  consider(cursor, to);
  return best;
}

/**
 * The pad for this board, or null when no row near the bottom has room.
 * `blockers` are the boxes of everything standing on the board at the start.
 */
export function placePad(arena: PadArena, blockers: readonly PadBox[]): MoverState | null {
  const clearance = BASE_BALL_RADIUS * 2;
  const minStretch = PAD_WIDTH * PAD_MIN_STRETCH;
  const lowest = arena.bottom - clearance * 1.5 - PAD_HEIGHT / 2;
  const highest = arena.bottom - (arena.bottom - arena.top) * 0.4;
  for (let y = lowest; y >= highest; y -= 12) {
    const free = widestFree(
      blockers,
      y - PAD_HEIGHT / 2 - clearance,
      y + PAD_HEIGHT / 2 + clearance,
      arena.left + clearance,
      arena.right - clearance,
    );
    if (free === null) {
      continue;
    }
    const stretch = free.b - free.a - clearance * 2;
    if (stretch < minStretch) {
      continue;
    }
    const pad: MoverState = {
      id: PAD_ID,
      shape: "rect",
      homeX: (free.a + free.b) / 2,
      homeY: y,
      width: PAD_WIDTH,
      height: PAD_HEIGHT,
      axis: "horizontal",
      range: stretch - PAD_WIDTH,
      speed: PAD_SPEED,
      offset: 0,
      direction: 1,
      polygon: { vertices: [] },
      pad: true,
    };
    pad.polygon = buildMoverPolygon(pad);
    return pad;
  }
  return null;
}
