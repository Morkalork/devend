/**
 * The bouncer: a pop bumper, in a game that only had walls.
 *
 * Every solid on the board is currently PASSIVE. A ball arrives, the collision
 * resolver reflects it - `v - 2(v.n)n`, which preserves magnitude exactly - and
 * it leaves at the speed it came in. That is true of the board edge, of a
 * fence, of a pillar and of a mirror. Nothing on the board has ever given a
 * ball energy, so nothing on the board has ever felt like pinball.
 *
 * A bouncer is the one solid that does. It KICKS: the ball leaves faster than
 * it arrived, and it leaves radially outward from the bouncer's middle rather
 * than along the reflection of its approach. Both halves matter.
 *
 *   The GAIN is what separates it from the round pillars a map already has. A
 *   bouncer that only reflected would be a pillar with a different paint job.
 *
 *   The RADIAL kick is what makes it read as a bumper rather than a wall. A
 *   real pop bumper fires the ball away from itself whatever angle it arrived
 *   at, which is why a pinball table's bumper cluster scatters a ball instead
 *   of returning it along its own line. Specular reflection off a small circle
 *   is nearly a rebound straight back the way it came, which is the one
 *   behaviour that would make a cluster feel dead.
 *
 * ── The ceiling, which is not optional ──────────────────────────────────────
 *
 * Nothing in the engine damps a ball: `minimumSpeed` only ever scales speed UP,
 * bounces preserve magnitude, and there is no drag anywhere in src/lib/physics.
 * So a gain applied per hit COMPOUNDS, for the whole map, with no natural limit
 * - and collision is discrete. A ball is tested against a wall by distance from
 * its centre within `radius + thickness/2 + 2`, once per 1/120s step, so once it
 * travels more than twice that band in a step it can cross a fence without ever
 * being tested against it. At an 18-unit ball and a 6-unit fence that is about
 * 5520 units per second, and a 250-speed ball reaches it in roughly sixteen
 * hits at a 1.2x gain. Sixteen hits is an afternoon in a bumper cluster.
 *
 * Hence `maxSpeedScale`, and hence it is a multiple of the BALL's own base speed
 * rather than an absolute: a 340-speed purple and a 200-speed grey should be
 * allowed the same headroom relative to themselves, not the same absolute
 * ceiling that would be generous for one and a hard stop for the other.
 *
 * ── The brake, which is now the archive's rule and not the board's ─────────
 *
 * For a while a CHARGED bumper did not kick at all: it took 5% off instead,
 * while it still had hours, so green bumpers braked and paid and only a spent
 * red one kicked. It was the archive's answer to the launcher's wager (a shot
 * at 3x base is permanent, and the chain of bumpers on archive map 11 was the
 * paid-for way to tame it). On the brick ladder it read as the opposite of
 * what a bumper promises: every bumper a player meets is green, so every
 * bumper they meet slows the ball, and "the corners kick the ball back faster"
 * on map 8 was simply not true until the bank ran dry. Reported 2026-12-19 as
 * "the bumpers need to give a lot more boost, you should really feel the
 * power of using them".
 *
 * So the brake is OPT-IN now, `brake: true` on the spec (`bounceBrake` on the
 * entity), set on the archive maps that were designed around it and nowhere
 * else. A bumper without it kicks whether or not it has hours; the bank still
 * pays per bump while it lasts, so green and red remain "pays" and "paid out",
 * and the ladder's own brake for a ball made too fast is the Ice fence.
 *
 * A ball already ABOVE its ceiling (a launcher shot at 3x arrives at one) is
 * still redirected and never kicked further.
 */
import type { Ball } from "@/types/game";
import type { Vector2 } from "@/lib/polygon";
import { BEARING_VECTOR, type Bearing } from "@/lib/physics/obstacleRules";

export interface BouncerSpec {
  id: string;
  /** Middle of the bouncer: the kick points from here to the ball. */
  centre: Vector2;
  /** Speed multiplier per hit. 1 makes it an ordinary (if oddly painted) wall. */
  kick: number;
  /** Ceiling, as a multiple of the ball's OWN base speed. */
  maxSpeedScale: number;
  /**
   * Overtime hours left in this bumper's bank.
   *
   * A bumper pays BOUNCER_HOURS_PER_BUMP per bump until it runs dry, and then
   * keeps bouncing for nothing. Mutable, and mutated in place: this object is shared by the
   * polygon map and every edge wall, so the bank cannot be double-spent by the
   * two collision systems seeing the same contact - which the one-kick-per-
   * contact cooldown already guarantees.
   *
   * The bank is what makes the idea safe. It is a fixed, visible, per-map
   * amount, so it cannot be farmed: a player who stalls forever gets exactly
   * what the map authored and no more.
   */
  hours: number;
  /**
   * What `hours` STARTED at, so the countdown can be drawn as a fraction.
   *
   * Held beside the live bank rather than derived from BOUNCER_HOURS, because a
   * map may author any bank it likes: assuming the default would draw a bumper
   * authored with two hours as though it were already three-fifths spent, which
   * is a gauge that lies from the first frame.
   *
   * Never zero - initGame floors it at 1 - so the renderer can divide by it
   * without a guard that would quietly hide a broken spec.
   */
  maxHours: number;
  /**
   * KICKER: fire along this fixed bearing instead of radially outward.
   *
   * The difference between a pop bumper and a slingshot, and it is the whole
   * reason to have both. A radial bouncer SCATTERS - which way a ball leaves
   * depends on where it happened to hit, so a cluster of them is a pinball
   * and not a plan. A kicker always fires the same way, so it can be aimed:
   * a designer can build a lane that feeds a ball somewhere on purpose, and a
   * player can learn it.
   */
  bearing?: Bearing;
  /**
   * BRAKE while charged: take BOUNCER_SLOW off the ball instead of kicking it,
   * for as long as the bank has hours. The archive's rule (see the header);
   * off by default, so a bumper is a bumper.
   */
  brake?: boolean;
}

/**
 * Authoring defaults, so a map that just says `bouncer: true` gets a good one.
 *
 * The kick was 1.25 and felt like a pillar with lights on. At 1.75 one bump
 * takes a red or blue (base 250) to 437, past PUNCH_THROUGH_SPEED (420,
 * destructibles.ts), so a brick it breaks next it also goes straight through;
 * two bumps reach the ceiling (2.6x, 650), where damage (speed to the 1.6) is
 * capped at a slab's three hits. That is the power a bumper is meant to hand
 * out: off two bumpers the ball is a hammer, and a worse neighbour for every
 * fence. The ceiling is still far under the ~5500 units/s where a ball can
 * cross a fence between two steps (see the header).
 */
export const BOUNCER_KICK = 1.75;

/**
 * What a CHARGED bumper with `brake` multiplies a ball's speed by, instead of
 * kicking it.
 *
 * Small on purpose. A bumper's bank is five bumps deep (BOUNCER_HOURS over
 * BOUNCER_HOURS_PER_BUMP, below), so one bumper can only ever take a ball to
 * 0.95^5 = 77% of what it arrived at, and undoing a launcher shot means
 * draining a whole cluster - paying the player the entire time. A bigger
 * number would let one well-placed bumper cancel that shot in two bumps,
 * which would make the shot not worth taking.
 */
export const BOUNCER_SLOW = 0.95;

/**
 * Hours a bumper is worth, and how many it pays per bump.
 *
 * The point is a reason NOT to take the quick win: Tempo pays for shipping
 * early, and until now nothing paid for staying. A bank rather than a rate
 * because a rate is farmable - a player who parked a ball in a bumper cluster
 * and went to make tea would out-earn one who played well.
 *
 * ── Why one hour in five payments rather than five in one ──────────────────
 *
 * This bank is TWO numbers wearing one coat. It is what the bumper pays, and -
 * because a bumper brakes exactly while it has hours left (see `charged`
 * below) - the count of brakes it has in it is `BOUNCER_HOURS /
 * BOUNCER_HOURS_PER_BUMP`. BOUNCER_SLOW's note above depends on that count
 * being five.
 *
 * It was 5 and 1, and the hours-by-4 deflation (src/lib/economyDeflation.ts)
 * swept the YAML configs and never saw it, so a bumper kept paying five hours
 * into an economy where a good map pays ~34h: a two-bumper map handed over a
 * quarter of itself away in hazard pay.
 *
 * Quartering the bank alone would have taken the brakes with it - one brake,
 * 0.95 instead of 0.95^5, and a bumper that can no longer meaningfully undo a
 * launcher shot. So the payout moved and the brake count did not: a fifth of
 * an hour per bump, five bumps, one hour a bumper. Both numbers say what they
 * said before, in the currency that now exists.
 */
export const BOUNCER_HOURS = 1;
export const BOUNCER_HOURS_PER_BUMP = 0.2;
export const BOUNCER_MAX_SPEED_SCALE = 2.6;

/**
 * How long one bouncer ignores the same ball after kicking it, in ms.
 *
 * A ball resting in the collision band is resolved every step, so without this
 * a bouncer fires 120 times a second and the ball is at its ceiling instantly -
 * and the sound and the flash machine-gun with it. Long enough to be one event,
 * short enough that a genuine second approach is never swallowed: at the
 * ceiling speed a ball crosses its own diameter in about 7ms.
 */
export const BOUNCER_COOLDOWN_MS = 90;

/** How long a bouncer stays lit after firing, in ms. */
export const BOUNCER_FLASH_MS = 220;

/**
 * How full a bumper's bank is, 0..1.
 *
 * Pure and shared, because the countdown is drawn from it and a second copy of
 * "hours over the starting hours" inside the renderer is the kind of duplicate
 * that only disagrees once a map authors a bank that is not the default.
 * Clamped both ways: a spec with more hours than it started with is a bug
 * somewhere else, and a gauge over 1 would draw outside the rim it is measured
 * against.
 */
export function bouncerCharge(spec: Pick<BouncerSpec, "hours" | "maxHours">): number {
  const max = Math.max(1, spec.maxHours);
  return Math.max(0, Math.min(1, spec.hours / max));
}

/** Whether this bouncer is allowed to act on this ball right now. */
export function bouncerReady(ball: Ball, spec: BouncerSpec, now: number): boolean {
  if (ball.lastBouncerId !== spec.id) return true;
  return now - (ball.lastBouncerAt ?? -Infinity) >= BOUNCER_COOLDOWN_MS;
}

export interface BouncerHit {
  velocity: Vector2;
  speed: number;
  /** How hard it fired, 0..1, for the flash and the sound. */
  intensity: number;
}

/**
 * The velocity a ball leaves a bouncer with.
 *
 * Pure, and separated from updateBall for the usual reason: every failure here
 * looks fine in motion. A gain that never bites is a pillar; one that never
 * caps is a ball through a fence twenty seconds later, on a different part of
 * the board, with nothing to connect it back.
 */
export function bouncerKick(ball: Ball, spec: BouncerSpec): BouncerHit {
  const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
  const base = ball.baseSpeed > 0 ? ball.baseSpeed : speed || 1;
  const ceiling = base * Math.max(1, spec.maxSpeedScale);

  // A KICKER fires along its bearing whatever the approach; a bouncer fires
  // outward from its middle. Everything below - the brake, the gain, the
  // ceiling - is identical, because the only thing that differs between the
  // two is which way "away" points.
  let dx: number, dy: number, len: number;
  if (spec.bearing) {
    const [bx, by] = BEARING_VECTOR[spec.bearing];
    dx = bx; dy = by; len = 1;
  } else {
    // Outward from the middle. A ball sitting exactly on the centre has no
    // outward direction to give, so it keeps the heading it had - never a zero
    // vector, which would strand it there for the rest of the map.
    dx = ball.position.x - spec.centre.x;
    dy = ball.position.y - spec.centre.y;
    len = Math.hypot(dx, dy);
    if (len < 1e-6) { dx = ball.velocity.x; dy = ball.velocity.y; len = speed; }
    if (len < 1e-6) { dx = 1; dy = 0; len = 1; }
  }

  // A BRAKING bumper with hours left brakes; everything else kicks. See the
  // header: the brake is the archive's rule, paid for out of the bank, and a
  // ladder bumper never has it.
  //
  // The floor is the ball's own minimumSpeed, honoured here rather than left to
  // the universal floor at the end of updateBall. Both would stop the ball from
  // crawling, but only this one makes the returned `speed` true - and that is
  // what the caller writes onto the ball and what the flash is scaled from.
  // Epsilon, not `> 0`: the bank is spent in fifths of an hour, and five
  // subtractions of 0.2 from 1 leave a float residue rather than a clean zero.
  // Without this a drained bumper reads as charged for one extra bump.
  const charged = spec.brake === true && spec.hours > 1e-9;
  const floor = Math.max(0, ball.minimumSpeed ?? 0);
  const next = charged
    ? Math.max(floor, speed * BOUNCER_SLOW)
    // Never slower than it arrived: at or above the ceiling this is a pure
    // redirect, so a bumper can only ever turn a fast ball, never add.
    : Math.max(speed, Math.min(speed * Math.max(1, spec.kick), ceiling));

  return {
    velocity: { x: (dx / len) * next, y: (dy / len) * next },
    speed: next,
    // How much of what it could do it actually did, either way: a full brake and
    // a full kick both flash at 1, and one clipped by the floor or the ceiling
    // flashes weaker.
    intensity: speed > 0
      ? (charged
          ? Math.min(1, (speed - next) / Math.max(1e-6, speed * (1 - BOUNCER_SLOW)))
          : Math.min(1, (next - speed) / Math.max(1e-6, speed * (spec.kick - 1))))
      : 1,
  };
}
