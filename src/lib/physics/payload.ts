/**
 * The Payload: a guest that locks with a bang (GUEST_BALLS_PLAN.md).
 *
 * An ordinary ball until it is locked. Then its fuse is lit, and `fuseSeconds`
 * later it goes off where it sits: the bricks and slabs in reach break, the
 * claimed ground round the pocket takes a crater with a rim, and the balls in
 * reach are thrown, exactly as a bomb's blast does (lib/bombCore.ts,
 * physics/blastCarve.ts). The lock still counts and still pays; the crater is
 * the price. So the player locks it close to what they want broken, and in as
 * small a pocket as they dare.
 *
 * The fuse runs on the sim clock, so a pause holds it, and both phones of a
 * pair light it on the same frame. The blast itself is queued for the destroy
 * pass (processDestroysFn), which settles the ground it opens with everything
 * else that frame.
 */
import type { Ball } from "@/types/game";
import type { CanvasGameState } from "@/types/gameState";
import type { BombBlast } from "@/lib/bombCore";

export const DEFAULT_FUSE_SECONDS = 2;
export const DEFAULT_PAYLOAD_RADIUS = 90;
/** The blow a slab in reach takes, and the kick a ball gets: a shard bomb's. */
export const PAYLOAD_DAMAGE = 1.5;
export const PAYLOAD_BALL_BOOST = 1.5;

/** Arm a freshly made Payload. */
export function armPayload(ball: Ball, fuseSeconds: number | undefined, blastRadius: number | undefined): void {
  ball.fuseSeconds = fuseSeconds ?? DEFAULT_FUSE_SECONDS;
  ball.payloadRadius = blastRadius ?? DEFAULT_PAYLOAD_RADIUS;
  ball.detonated = false;
}

/** The fuse's remaining share, 1 at the lock and 0 at the blast; null when it is not burning. */
export function fuseLeft(ball: Ball, now: number): number | null {
  if (ball.ability !== "payload" || ball.fuseLitAt === undefined || ball.detonated) {
    return null;
  }
  const span = (ball.fuseSeconds ?? DEFAULT_FUSE_SECONDS) * 1000;
  if (!(span > 0)) {
    return 0;
  }
  return Math.max(0, Math.min(1, 1 - (now - ball.fuseLitAt) / span));
}

export function payloadBlast(ball: Ball): BombBlast {
  return { radius: ball.payloadRadius ?? DEFAULT_PAYLOAD_RADIUS, damage: PAYLOAD_DAMAGE, ballBoost: PAYLOAD_BALL_BOOST };
}

/**
 * Every frame: light the fuse of a Payload that has just locked, and queue the
 * blast of one whose fuse has run. Returns how many went off this frame.
 */
export function tickPayloads(game: CanvasGameState, now: number): number {
  let fired = 0;
  for (const ball of game.balls) {
    if (ball.ability !== "payload" || ball.detonated) {
      continue;
    }
    if (ball.state !== "won") {
      continue;
    }
    if (ball.fuseLitAt === undefined) {
      ball.fuseLitAt = ball.wonTime ?? now;
    }
    if (fuseLeft(ball, now) === 0) {
      ball.detonated = true;
      (game.pendingBlasts ??= []).push({
        centre: { x: ball.position.x, y: ball.position.y },
        blast: payloadBlast(ball),
        by: ball.id,
      });
      fired++;
    }
  }
  return fired;
}
