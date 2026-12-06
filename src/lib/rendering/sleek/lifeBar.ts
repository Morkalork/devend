/**
 * The life bar over a breakable slab: how much of it is left, in a glance.
 *
 * Asked for on 2026-12-06 after the Monolith's Core: dents and colour said
 * "damaged" but never "how close". The bar says it in the board's one
 * universal idiom. Pure: what to draw, not how; fxLayer draws it over the
 * board in both renderers.
 *
 * Only slabs that take more than one hit carry one. A brittle brick breaks on
 * its first touch, so a bar would only ever read full, and a ladder of 27
 * bricks would wear 27 bars.
 */
import type { DestructibleState } from "@/types/game";

export interface LifeBar {
  /** What is left, 0 to 1. */
  left: number;
  /** The fill: green while healthy, amber past half, red in the last quarter. */
  color: number;
  /** Hit marks across the bar, one between each hit, when they fit (up to 12 hits). */
  ticks: number;
}

export const LIFE_GREEN = 0x3ddc84;
export const LIFE_AMBER = 0xffc24a;
export const LIFE_RED = 0xff5b5b;
/** The most hits a bar marks one by one; past it the marks would be a smear. */
export const LIFE_TICK_MAX = 12;

/** Whether a destructible wears a bar: a standing slab of more than one hit. */
export function hasLifeBar(d: DestructibleState): boolean {
  return !d.destroyed && !d.buried && !d.brittle && d.kind !== "mirror" && d.kind !== "mover"
    && d.maxHits > 1 && d.obstaclePolygon !== undefined;
}

export function lifeBar(hits: number, maxHits: number): LifeBar {
  const left = maxHits > 0 ? Math.max(0, Math.min(1, 1 - hits / maxHits)) : 0;
  const color = left > 0.5 ? LIFE_GREEN : left > 0.25 ? LIFE_AMBER : LIFE_RED;
  const whole = Math.round(maxHits);
  const ticks = whole > 1 && whole <= LIFE_TICK_MAX ? whole - 1 : 0;
  return { left, color, ticks };
}
