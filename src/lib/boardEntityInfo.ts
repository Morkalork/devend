/**
 * "What is that thing?" — hit-testing the board so any object can be held for an
 * explanation.
 *
 * The game teaches its objects with one-time modals that interrupt play, fire
 * once, and are gone forever. A player meeting a mirror for the third time, or
 * returning after a week, has no way back to the explanation. Press-and-hold is
 * already the project's standard gesture for "explain this" - it is on upgrade
 * cards, draft cards, score rows and superior-lock stars - but it was never on
 * the board itself, which is where the unfamiliar objects actually are.
 *
 * Ordered smallest-first: a pickup sitting on top of an obstacle inside a colored
 * area has to resolve to the pickup, because that is the thing the finger is on.
 * Areas come last for the same reason - they are the size of a room.
 */

import type { CanvasGameState } from "@/types/gameState";
import { pointInPolygon } from "@/lib/polygon";
import { coloredAreaAt } from "@/lib/coloredAreas";

export type BoardEntityKind =
  | "pickup"
  | "chestLoot"
  | "dormantBall"
  | "terminal"
  | "ball"
  | "chest"
  | "bombChest"
  | "bombBox"
  | "bombShard"
  | "objective"
  | "bugShard"
  | "brick"
  | "breakable"
  | "mirror"
  | "mover"
  | "phasing"
  | "deformable"
  | "obstacle"
  | "area";

export interface BoardEntityHit {
  kind: BoardEntityKind;
  /** Extra detail for kinds whose copy is parameterised (e.g. the area's type). */
  detail?: string;
}

/** Generous enough to hit on a phone, in world units. */
const TOUCH_SLOP = 22;

function near(x: number, y: number, px: number, py: number, r: number): boolean {
  const dx = x - px, dy = y - py;
  return dx * dx + dy * dy <= r * r;
}

export function boardEntityAt(game: CanvasGameState, x: number, y: number): BoardEntityHit | null {
  // ── Small, transient things first: they sit ON TOP of everything else ──────
  //
  // Bugs are deliberately NOT here. They were, for one commit, and holding one
  // turned out to be a gesture nobody could perform: nine world units across,
  // moving 10-17 units in the time a touch takes to register against 22 of
  // slop, and then a 450ms hold to survive with a 12-unit move slop. A tap
  // squashes one instead (physics/bugs.ts), and the two would fight anyway -
  // a hold that fell short of 450ms would kill the thing it was asking about.
  // What a bug does is answered by the splat's name and the tutorial roster.
  for (const p of game.pickups ?? []) {
    if (near(x, y, p.position.x, p.position.y, TOUCH_SLOP)) return { kind: "pickup", detail: p.effect };
  }
  for (const g of game.chestLoot ?? []) {
    if (near(x, y, g.x, g.y, TOUCH_SLOP)) return { kind: "chestLoot" };
  }

  for (const b of game.balls) {
    if (b.state === "won") continue;
    if (!near(x, y, b.position.x, b.position.y, Math.max(b.radius, TOUCH_SLOP))) continue;
    // A dormant ball is the one players ask about: it sits inert in a cage until
    // its terminal is wired, and looks like a bug until you know that.
    return { kind: b.state === "dormant" ? "dormantBall" : "ball", detail: b.typeId };
  }

  for (const t of game.circuit?.terminals ?? []) {
    if (near(x, y, t.x, t.y, TOUCH_SLOP)) return { kind: "terminal" };
  }

  // ── Solid furniture. Destructibles carry state, so they answer before the
  // plain polygon lists, which would otherwise swallow them. ────────────────
  for (const d of game.destructibles) {
    if (d.destroyed) continue;
    const poly = d.obstaclePolygon ?? d.mirrorPolygon;
    if (!poly || !pointInPolygon({ x, y }, poly)) continue;
    // A carrier before anything else it also is: "there is something IN this
    // one" is the fact a player is asking about when they hold a shard that is
    // visibly glowing, and it is the fact that decides whether they aim at it.
    //
    // This is the explainer gesture coming back for bugs, on the one object it
    // can work on. Holding the BUG itself was removed because a nine-unit thing
    // moving at 95 units a second cannot be pressed and held; a brick holds
    // still, so the same 450ms lands every time.
    if (d.bug) return { kind: "bugShard", detail: d.bug };
    if (d.shardBomb) return { kind: "bombShard" };
    // A box with a bomb in it (lib/bombCore.ts) says so: how to finish it
    // off is the thing worth knowing about it.
    // A box whose bomb does not blast on this map (act I: bombCore
    // boxBlastArmed) says so, rather than promising a crater that never comes.
    const quiet = game.boxBombBlast ? undefined : "quiet";
    if (d.chest) return d.bomb ? { kind: "bombChest", detail: quiet } : { kind: "chest" };
    if (d.objective) return { kind: "objective" };
    if (d.bomb) return { kind: "bombBox", detail: quiet };
    // A plain glass brick is not a block: it goes on one touch and a fence
    // runs through it (BRICKS_PLAN.md rule 7), which is the opposite of what
    // the block's card says, and map 2 teaches the two side by side.
    if (d.brittle && d.kind === "breakable") return { kind: "brick" };
    return { kind: d.kind === "mirror" ? "mirror" : "breakable" };
  }

  for (const p of game.phasingObjects ?? []) {
    if (pointInPolygon({ x, y }, p.polygon)) return { kind: "phasing" };
  }
  for (const m of game.movers ?? []) {
    if (m.polygon && pointInPolygon({ x, y }, m.polygon)) return { kind: "mover" };
  }
  for (const poly of game.mirrorPolygons) {
    if (pointInPolygon({ x, y }, poly)) return { kind: "mirror" };
  }
  // Before the plain obstacle sweep: a deformable IS in obstaclePolygons, and
  // answering "solid, balls bounce off it" for the one wall on the board that
  // quietly takes 3% off every ball would be the most useful thing this whole
  // gesture could have told the player, withheld.
  for (const poly of game.obstaclePolygons) {
    if (game.deformables?.has(poly) && pointInPolygon({ x, y }, poly)) {
      return { kind: "deformable" };
    }
  }
  for (const poly of game.obstaclePolygons) {
    if (pointInPolygon({ x, y }, poly)) return { kind: "obstacle" };
  }

  // ── Last: a zone is the size of a room, so anything standing in one wins. ──
  const area = coloredAreaAt(x, y, game.coloredAreas ?? []);
  if (area) return { kind: "area", detail: area.kind };

  return null;
}
