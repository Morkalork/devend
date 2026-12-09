/**
 * The Plow: a guest that goes straight through bricks (GUEST_BALLS_PLAN.md).
 *
 * An ordinary ball against everything but a brittle brick. A brittle brick it
 * does not bounce off: it breaks it and carries on along the line it arrived
 * on, as a fast ball punches through (physics/destructibles.ts), at any speed.
 * Each brick costs it a step of speed, down to its minimum, so a long row
 * leaves it crawling in the rubble where it stopped. The player lines it up
 * rather than fencing it, and the fence they draw is the one that catches it
 * where it comes to rest.
 */
import type { Ball } from "@/types/game";

export const DEFAULT_PLOW_SPEED_LOSS = 45;

/** Does this ball drive through the brick it just broke? */
export function plowsThrough(ball: Pick<Ball, "ability">, brittle: boolean | undefined): boolean {
  return ball.ability === "plow" && brittle === true;
}

/** The speed it keeps after a brick: a step less, never under its floor. */
export function plowSpeedAfter(ball: Pick<Ball, "speed" | "minimumSpeed" | "plowSpeedLoss">): number {
  const loss = ball.plowSpeedLoss ?? DEFAULT_PLOW_SPEED_LOSS;
  return Math.max(ball.minimumSpeed, ball.speed - loss);
}
