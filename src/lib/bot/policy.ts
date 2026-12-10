/**
 * Where the bot cuts.
 *
 * Deliberately not a good player. A strong policy would clear maps quickly and
 * spend most of its frames in states the game handles well, which is the
 * opposite of what a bug hunt wants. This one plays plausibly - it aims at open
 * space and avoids cutting straight through a ball, because a bot that
 * instantly kills itself never reaches frame two - and is otherwise happy to be
 * reckless.
 *
 * Seeded so a violation can be replayed exactly. A fuzzer that cannot reproduce
 * its own finding has produced a rumour, not a bug report.
 */
import { BOARD_WIDTH, BOARD_HEIGHT } from "@/lib/boardConstants";
import type { CanvasGameState } from "@/types/gameState";
import type { Vector2 } from "@/types/game";
import { isPositionActive } from "@/lib/spaceGrid";
import { findRegionContainingPoint } from "@/lib/gameUtils";
import { gateAreas } from "@/lib/coloredAreas";
import { polygonCentroid } from "@/lib/polygon";

/** Small deterministic PRNG (mulberry32), so a seed replays a whole run. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CutPlan {
  origin: Vector2;
  direction: Vector2;
}

/**
 * How close a candidate may pass to a ball before the bot thinks better of it.
 *
 * Relaxed by `desperation`, and that is not a flourish. Held fixed at 70 the
 * bot refused 135 cuts in a row on level 15 with the board at 1% remaining -
 * one fence from winning - because in a nearly-cleared map every line passes
 * close to something. It then reported the MAP as possibly unfinishable, which
 * was a lie about the game caused entirely by the tester. A player who is one
 * cut from the end takes the risky cut.
 */
const BALL_CLEARANCE = 70;
/** Floor: below this the bot is cutting through balls on purpose, not bravely. */
const MIN_CLEARANCE = 12;

/**
 * Pick somewhere to cut, or null if nothing looked safe this tick.
 *
 * Samples a handful of candidates and takes the one furthest from every live
 * ball. Sampling rather than solving on purpose: an optimal cut would be one
 * behaviour repeated, and the point is to wander into odd corners of the state
 * space, not to find the best line.
 */
export function planCut(
  game: CanvasGameState, rng: () => number, desperation = 0,
  /** The win still needs a ball locked in a gate zone (an unmet `area` clause). */
  wantZone = false,
  /**
   * Every fence counts (a toolbox map, TOOLBOX_PLAN.md): take the safe cut
   * that CLAIMS the most, which is the one closest to the ball that still
   * clears it, rather than the one furthest from the ball, which sits by the
   * far wall and claims a sliver. The free-fence policy needed twenty fences
   * where a player uses four, and that was why.
   */
  thrifty = false,
): CutPlan | null {
  // 0 = pick freely, 1 = take almost anything.
  const required = Math.max(MIN_CLEARANCE, BALL_CLEARANCE * (1 - Math.min(1, desperation)));
  const live = (game.balls ?? []).filter(b => b.state === "active");
  if (thrifty) {
    return planThriftyCut(game, rng, live, required, wantZone);
  }

  // A ZONE THE WIN NEEDS comes first. Without this the bot was blind to the
  // one objective that says WHERE: it locked balls wherever its random lines
  // happened to close, so every gate map lost to areaUnreachable on most seeds
  // - level 8, which plays well by hand, swept 1 of 8 - and a sweep of a zone
  // map measured the bot rather than the map. So: close the zone when a ball is
  // in it. The other half - not locking the last ball outside it - is the
  // game's own rule now (areaReach refuses that fence), so the bot keeps
  // cutting as a player would and the refusal is exercised, not routed around.
  if (wantZone) {
    const seal = planZoneSeal(game, live);
    if (seal) return seal;
  }

  let best: CutPlan | null = null;
  let bestClearance = -Infinity;

  for (let attempt = 0; attempt < 12; attempt++) {
    const origin = {
      x: 40 + rng() * (BOARD_WIDTH - 80),
      y: 40 + rng() * (BOARD_HEIGHT - 80),
    };
    // Axis-aligned: the game's fences are, and a diagonal would only ever be
    // rejected. Horizontal or vertical, chosen by coin flip.
    const direction = rng() < 0.5 ? { x: 1, y: 0 } : { x: 0, y: 1 };

    // Legal first. Sampling without this wastes most attempts on captured space
    // and the bot ends up cutting once a minute - which looks like a shy policy
    // and is really a policy proposing moves the game was always going to
    // refuse.
    if (!game.spaceGrid || !isPositionActive(game.spaceGrid, origin)) continue;
    if (!findRegionContainingPoint(game.regions, origin.x, origin.y)) continue;

    // Distance from the nearest ball to the LINE this cut would draw, which is
    // what actually kills you, rather than to the point it starts from.
    let clearance = Infinity;
    for (const b of live) {
      const d = direction.x !== 0
        ? Math.abs(b.position.y - origin.y)
        : Math.abs(b.position.x - origin.x);
      clearance = Math.min(clearance, d);
    }
    if (clearance > bestClearance) {
      bestClearance = clearance;
      best = { origin, direction };
    }
  }

  // Everything on offer ran right through a ball: wait a beat and look again
  // rather than cutting into one. Returning null is a real move.
  if (bestClearance < required) return null;
  return best;
}

/**
 * The thrifty planner: the cut that claims the most of the ball's room while
 * clearing every ball. The claim of an axis-aligned cut is the strip of the
 * room's bounding box on the side with no ball in it; so for one ball the
 * best cut sits a clearance away from it on the room's long side, and the
 * room halves and halves again rather than losing a sliver per fence.
 */
function planThriftyCut(
  game: CanvasGameState, rng: () => number, live: CanvasGameState["balls"], required: number, wantZone: boolean,
): CutPlan | null {
  if (wantZone) {
    const seal = planZoneSeal(game, live);
    if (seal) return seal;
  }
  let best: CutPlan | null = null;
  let bestClaim = -Infinity;
  for (let attempt = 0; attempt < 24; attempt++) {
    const origin = {
      x: 40 + rng() * (BOARD_WIDTH - 80),
      y: 40 + rng() * (BOARD_HEIGHT - 80),
    };
    const direction = rng() < 0.5 ? { x: 1, y: 0 } : { x: 0, y: 1 };
    if (!game.spaceGrid || !isPositionActive(game.spaceGrid, origin)) continue;
    const region = findRegionContainingPoint(game.regions, origin.x, origin.y);
    if (!region) continue;
    // The room: the region's bounding box. The balls in it decide which side
    // the cut keeps; a ball on each side keeps both, and claims nothing.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of region.polygon.vertices) {
      x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y);
    }
    const inRoom = live.filter(b => b.position.x >= x0 && b.position.x <= x1 && b.position.y >= y0 && b.position.y <= y1);
    if (inRoom.length === 0) continue;
    const along = (p: Vector2) => (direction.x !== 0 ? p.y : p.x);
    const lo = direction.x !== 0 ? y0 : x0, hi = direction.x !== 0 ? y1 : x1;
    const line = along(origin);
    let clearance = Infinity;
    let below = 0, above = 0;
    for (const b of inRoom) {
      const d = along(b.position) - line;
      clearance = Math.min(clearance, Math.abs(d));
      if (d < 0) below++; else above++;
    }
    if (clearance < required) continue;
    if (below > 0 && above > 0) continue;
    // Nothing breakable on the claimed side: a thrifty cut claims a lot, and
    // a lot is where the bricks are. The free planner buried the win's bricks
    // on one deal in four; this one would have buried them on most.
    const keepsAbove = below > 0;
    const buries = (game.destructibles ?? []).some(d => {
      if (d.destroyed || d.buried || !d.obstaclePolygon) return false;
      const c = polygonCentroid(d.obstaclePolygon);
      if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) return false;
      const a = along(c);
      return keepsAbove ? a > line : a < line;
    });
    if (buries) continue;
    const span = direction.x !== 0 ? (x1 - x0) : (y1 - y0);
    const claim = (keepsAbove ? (hi - line) : (line - lo)) * span;
    if (claim > bestClaim) {
      bestClaim = claim;
      best = { origin, direction };
    }
  }
  return best;
}

/** Keep this far from a line the bot is about to draw across a zone's door. */
const ZONE_SEAL_CLEARANCE = 30;

/**
 * A cut along one side of a gate zone that holds a live ball, if one is safe
 * right now: every other ball clear of the line, and no mover on it. The cut
 * grows until it meets a wall, so along a side the map has left open it closes
 * the zone's door, and along a side that is already wall or board edge the
 * origin is not open ground and the side is skipped.
 */
function planZoneSeal(
  game: CanvasGameState, live: CanvasGameState["balls"],
): CutPlan | null {
  const zones = gateAreas(game.coloredAreas ?? []);
  for (const z of zones) {
    const inside = live.find(b => b.position.x > z.x && b.position.x < z.x + z.width
      && b.position.y > z.y && b.position.y < z.y + z.height);
    if (!inside) continue;
    const sides: CutPlan[] = [
      { origin: { x: z.x, y: inside.position.y }, direction: { x: 0, y: 1 } },
      { origin: { x: z.x + z.width, y: inside.position.y }, direction: { x: 0, y: 1 } },
      { origin: { x: inside.position.x, y: z.y }, direction: { x: 1, y: 0 } },
      { origin: { x: inside.position.x, y: z.y + z.height }, direction: { x: 1, y: 0 } },
    ];
    for (const side of sides) {
      if (!game.spaceGrid || !isPositionActive(game.spaceGrid, side.origin)) continue;
      if (!findRegionContainingPoint(game.regions, side.origin.x, side.origin.y)) continue;
      const vertical = side.direction.y !== 0;
      const at = vertical ? side.origin.x : side.origin.y;
      const clear = live.every(b =>
        Math.abs((vertical ? b.position.x : b.position.y) - at) >= ZONE_SEAL_CLEARANCE);
      if (!clear) continue;
      // Wait for a mover to leave the line: a fence grown into one costs a life.
      const lo = vertical ? z.y : z.x;
      const hi = vertical ? z.y + z.height : z.x + z.width;
      const blocked = (game.movers ?? []).some(m => {
        const vs = m.polygon?.vertices ?? [];
        if (vs.length === 0) return false;
        const across = vs.map(v => (vertical ? v.x : v.y));
        const along = vs.map(v => (vertical ? v.y : v.x));
        return Math.min(...across) - ZONE_SEAL_CLEARANCE <= at
          && Math.max(...across) + ZONE_SEAL_CLEARANCE >= at
          && Math.max(...along) >= lo && Math.min(...along) <= hi;
      });
      if (blocked) continue;
      return side;
    }
  }
  return null;
}

/**
 * Where to tap a freeze, if anywhere: the ball closest to a fence that is
 * still growing, when it is near the fence and heading toward it.
 *
 * The bot's whole freeze policy, and deliberately a plain one: freeze the ball
 * about to break a fence, which is the use every freeze card is sold for. It
 * lets the upgrade sweep measure the freeze cards at all; before it the bot
 * never tapped, and all of them read as changing nothing.
 */
export function planFreeze(game: CanvasGameState): { at: Vector2; regionId: string } | null {
  if (game.activeWalls.length === 0) {
    return null;
  }
  let best: { at: Vector2; regionId: string } | null = null;
  let bestDist = Infinity;
  for (const wall of game.activeWalls) {
    const path = growingPath(wall);
    for (const ball of game.balls) {
      if (ball.state !== "active" || !ball.regionId) {
        continue;
      }
      for (let i = 0; i < path.length - 1; i++) {
        const c = closestOnSegment(ball.position, path[i], path[i + 1]);
        const dx = c.x - ball.position.x;
        const dy = c.y - ball.position.y;
        const d = Math.hypot(dx, dy);
        const reach = ball.radius * 3 + 20;
        const approaching = dx * ball.velocity.x + dy * ball.velocity.y > 0;
        if (d < reach && approaching && d < bestDist) {
          bestDist = d;
          best = { at: { ...ball.position }, regionId: ball.regionId };
        }
      }
    }
  }
  return best;
}

/** The part of a growing fence that exists so far, as a polyline. */
function growingPath(wall: CanvasGameState["activeWalls"][number]): Vector2[] {
  const back = wall.startWaypoints.slice(0, wall.startSegmentIndex + 1);
  const front = wall.endWaypoints.slice(0, wall.endSegmentIndex + 1);
  return [wall.startPoint, ...back.slice(1).reverse(), wall.origin, ...front.slice(1), wall.endPoint];
}

function closestOnSegment(p: Vector2, a: Vector2, b: Vector2): Vector2 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby || 1e-6;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

// ── The toolbox's specials (TOOLBOX_PLAN.md step 4) ─────────────────────────
//
// One rule a tool, each the use the map hands it out for, so the sweep can
// read a map that deals a special at all. The bot is still not a good player:
// it never chooses a special the rule does not name.

/** A fence picked for a planned cut: the tool id, or null for whatever is left. */
export interface ToolFencePick {
  id: string;
  reason: "clock" | "fastBall" | "closeCut" | "slab" | "standard";
}

const FAST_BALL = 1.3;          // of the ball's base speed: the bumpers' work
const CLOSE_CUT = BALL_CLEARANCE * 1.5;
const SLAB_HITS = 2;            // a breakable that takes more than one hit (a brittle brick goes on one, whatever its budget)

interface ToolboxLike { id: string; left: number; kind: "fence" | "ability" }

function left(tools: readonly ToolboxLike[], id: string): number {
  return tools.find(t => t.id === id)?.left ?? 0;
}

/**
 * Which fence to draw a planned cut with, from what the toolbox still has:
 *
 * - the Tripwire when the clock is under a third (it builds 40% faster, and
 *   the first touch breaks it, which late in a map is a price worth paying);
 * - the Ice beside a ball moving well above its base speed (the bumper map);
 * - the Guardrail for a cut drawn close to a ball (its shield pays for the
 *   fence the ball runs into, not a life);
 * - the Flare in a room with a standing slab (a faster ball is a better
 *   hammer, and the slab is what the Flare was built around);
 * - the standard fence otherwise, and whatever is left when that is out.
 */
export function pickToolFence(
  game: CanvasGameState, tools: readonly ToolboxLike[], plan: CutPlan, clockFraction: number | null,
): ToolFencePick {
  const live = (game.balls ?? []).filter(b => b.state === "active");
  if (clockFraction !== null && clockFraction < 1 / 3 && left(tools, "tripwire") > 0) {
    return { id: "tripwire", reason: "clock" };
  }
  const region = findRegionContainingPoint(game.regions, plan.origin.x, plan.origin.y);
  const inRoom = region
    ? live.filter(b => findRegionContainingPoint(game.regions, b.position.x, b.position.y)?.id === region.id)
    : live;
  const fast = inRoom.some(b => Math.hypot(b.velocity.x, b.velocity.y) > FAST_BALL * (b.baseSpeed || 1));
  if (fast && left(tools, "ice") > 0) {
    return { id: "ice", reason: "fastBall" };
  }
  let clearance = Infinity;
  for (const b of live) {
    const d = plan.direction.x !== 0 ? Math.abs(b.position.y - plan.origin.y) : Math.abs(b.position.x - plan.origin.x);
    clearance = Math.min(clearance, d);
  }
  if (clearance < CLOSE_CUT && left(tools, "guardrail") > 0) {
    return { id: "guardrail", reason: "closeCut" };
  }
  if (left(tools, "flare") > 0 && region && standingSlabIn(game, region.id)) {
    return { id: "flare", reason: "slab" };
  }
  if (left(tools, "standard") > 0) {
    return { id: "standard", reason: "standard" };
  }
  const any = tools.find(t => t.kind === "fence" && t.left > 0);
  return { id: any?.id ?? "standard", reason: "standard" };
}

/** A slab (a breakable of more than one hit) standing in this region. */
function standingSlabIn(game: CanvasGameState, regionId: string): boolean {
  return (game.destructibles ?? []).some(d => {
    if (d.kind !== "breakable" || d.brittle || d.destroyed || d.buried || !d.obstaclePolygon || d.maxHits < SLAB_HITS) {
      return false;
    }
    const c = polygonCentroid(d.obstaclePolygon);
    return findRegionContainingPoint(game.regions, c.x, c.y)?.id === regionId;
  });
}

/** How far a ball counts as "at" a breakable, for the Magnet's trigger. */
const NEAR_BREAKABLE = 150;
/** Frames with no ball near a breakable before the Magnet pulls them to one. */
export const MAGNET_AFTER_FRAMES = 180;

/** Is any live ball within reach of a standing breakable? */
export function ballNearBreakable(game: CanvasGameState): boolean {
  const live = (game.balls ?? []).filter(b => b.state === "active");
  if (live.length === 0) {
    return true;
  }
  return (game.destructibles ?? []).some(d => {
    if (d.kind !== "breakable" || d.destroyed || d.buried || !d.obstaclePolygon) {
      return false;
    }
    const c = polygonCentroid(d.obstaclePolygon);
    return live.some(b => Math.hypot(b.position.x - c.x, b.position.y - c.y) < NEAR_BREAKABLE);
  });
}

export type ToolAbilityPlan =
  | { kind: "ability"; abilityId: string }
  | { kind: "abilityTarget"; abilityId: string; target: Vector2 };

/**
 * An ability tool to fire now, if its trigger is on the board:
 *
 * - Freeze All (or Slow All) when a ball is about to break a growing fence,
 *   the same moment a freeze tap is spent on (planFreeze);
 * - the Magnet when no ball has been near a breakable for a while
 *   (`farFrames`), pulled to a standing bomb if there is one, else to the
 *   nearest standing breakable.
 */
export function planToolboxAbility(
  game: CanvasGameState, tools: readonly ToolboxLike[], farFrames: number,
): ToolAbilityPlan | null {
  if ((left(tools, "freezeAll") > 0 || left(tools, "slowAll") > 0) && planFreeze(game)) {
    return { kind: "ability", abilityId: left(tools, "freezeAll") > 0 ? "freezeAll" : "slowAll" };
  }
  if (left(tools, "magnet") > 0 && farFrames >= MAGNET_AFTER_FRAMES) {
    const live = (game.balls ?? []).filter(b => b.state === "active");
    const standing = (game.destructibles ?? []).filter(d => d.kind === "breakable" && !d.destroyed && !d.buried && d.obstaclePolygon);
    const bombs = standing.filter(d => d.shardBomb || d.bomb);
    const pool = bombs.length > 0 ? bombs : standing;
    let best: Vector2 | null = null;
    let bestDist = Infinity;
    for (const d of pool) {
      const c = polygonCentroid(d.obstaclePolygon!);
      const dist = Math.min(...live.map(b => Math.hypot(b.position.x - c.x, b.position.y - c.y)));
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    if (best) {
      return { kind: "abilityTarget", abilityId: "magnet", target: best };
    }
  }
  return null;
}
