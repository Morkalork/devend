import { Vector2, Polygon } from '@/lib/polygon';
import { BallEffectState } from '@/lib/ballEffects';
import type { BankedAxes } from "@/types/scoring";

export type GameScreen = 'welcome' | 'tutorial' | 'game' | 'upgradeShop' | 'chainPick' | 'capstoneDraft' | 'runDraft' | 'result' | 'certificateStore' | 'offers' | 'options' | 'achievements' | 'hallOfFame' | 'jukebox' | 'admin' | 'pairLobby' | 'mapBuilder' | 'animationTest' | 'upgradeAtlas' | 'pairLoopback' | 'nearbyDiagnostics' | 'deviceCheck';

/** Progress of the interactive "draw your first fence" tutorial on level 1. */
export type TutorialStep = 'showingHint' | 'waitingForSuccessfulCut' | 'completed';

export type { Vector2 };

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Polygon-based region for diagonal cuts
export interface Region {
  id: string;
  polygon: Polygon;
  estimatedArea?: number; // Grid-based area estimate for accurate calculations after cuts
  samplePoints?: Vector2[]; // Grid sample points for accurate rendering
}

// 'dormant' (issue #73): an un-booted ball the player must WAKE by wiring its
// circuit terminal. While dormant it does not move, collide, block fences, or
// lock, and it reserves an uncapturable pocket so its space can't be cleared
// until it is woken and then trapped like a normal ball.
export type BallState = 'active' | 'won' | 'dormant';

export interface Ball {
  id: string;
  position: Vector2;
  velocity: Vector2;
  radius: number;
  speed: number;
  baseSpeed: number; // original speed at init, used by MicroManager to compute proportional reduction
  /** Its speed at the moment it was locked (the lock then stops it). Read by Afterburner. */
  lockedAtSpeed?: number;
  topSpeed: number;
  color: string; // hex color with #
  regionId: string; // which region this ball is in
  rotation: number; // current rotation angle in radians for spinning effect
  flashIntensity: number; // 0-1, LEGACY - kept for compatibility, use effects instead
  effects: BallEffectState; // Visual effect state for pulse, wall hit, ball hit
  state: BallState; // 'active' = normal, 'won' = captured in small region, 'dormant' = un-booted (#73)
  wonSpinSpeed: number; // Spin speed when in WON state
  wonTime: number;      // timestamp when entering WON state
  assimScale: number;   // visual scale factor for assimilation animation (default 1.0)
  assimColorFade: number; // 0→1 fade from ball color to accent color (default 0)
  prevPosition?: Vector2;    // position at start of last fixed physics step (for interpolation)
  renderPosition?: Vector2;  // interpolated render position (set each frame, used by render only)
  trailPositions?: Vector2[]; // ring buffer of last N render positions for motion trail (world coords); slots reused in place
  trailHead?: number;         // ring-buffer write cursor (index of the next slot to overwrite)
  trailCount?: number;        // number of valid entries in the ring buffer (<= its length)
  // ── Feature Freeze upgrade (tap-to-freeze) ──────────────────────────────
  frozenUntil?: number;      // performance.now() timestamp until which the ball is held still (tap-frozen)
  freezeReadyAt?: number;    // performance.now() timestamp before which the ball cannot be re-frozen (cooldown)
  // ── Bug Squash upgrade ─────────────────────────────────────────────────────
  // While set and in the future, this ball is stuck flat against the wall it
  // just hit. The HOLD itself rides frozenUntil (same immovable-in-collisions,
  // no-trail, frozen-lock-bonus rules as a tap-freeze); this only tells the
  // renderer to draw a squash rather than frost. See maybeBugSquash.
  bugSquashUntil?: number;
  /**
   * What the stuck ball is stuck TO, in contact space, for the liquid splat
   * (splatScene.ts). `null` is "pending": set by maybeBugSquash, filled on the
   * NEXT physics step, once every collision of the step that stuck it has
   * finished moving the ball and its resting position is final. Absent or
   * stale once the ball is moving again; the renderer only reads it while the
   * squash is held.
   */
  splatScene?: import('@/lib/splatScene').SplatScene | null;
  /**
   * Where the ball's mass is DRAWN while the liquid splat is up, in world
   * units. Set by the ball layer each frame it draws the liquid, cleared
   * otherwise; render-only, like renderPosition. The light pool follows it:
   * on a corner the ball's position is a radius out in the air from the
   * liquid, and a pool of light centred there was a halo hanging beside the
   * ball rather than under it.
   */
  splatMass?: Vector2;
  // ── Ball type / abilities (issue #37) ───────────────────────────────────
  typeId: string;            // ball-type id from ballTypes.ts (red, blue, yellow, …)
  ability: import('@/lib/ballTypes').BallAbility; // gameplay ability this ball carries
  lockMultiplier: number;    // lock-bonus multiplier when this ball is locked away
  spawnTime: number;         // performance.now() at map start — used by the grey "slow down" ability
  minimumSpeed: number;      // scaled speed floor; slow-down/slow-others/range never go below this
  /**
   * A bomb's blast threw this ball (lib/bombCore.ts): it eases from the kick
   * back down to `blastRestSpeed`, the speed it had before the first blast, by
   * `blastBoostUntil` (sim ms). Further blasts restart the kick, never stack it.
   */
  blastRestSpeed?: number;
  blastBoostFrom?: number;
  blastBoostAt?: number;
  blastBoostUntil?: number;
  speedReduction?: number;   // purple (slowOthers): scaled speed each struck ball loses per hit
  speedRange?: [number, number]; // yellow: current (scaled) [lo, hi] random-speed range; shrinks when slowed
  lastSpeedStepAt?: number;  // yellow: debounce so one contact changes speed once
  /**
   * Debounce for an ice/flare fence's speed step (FENCE_TYPES_PLAN.md).
   *
   * Its OWN timestamp rather than sharing the yellow ball's: a yellow ball
   * bouncing off ice must get both effects, and one shared debounce would have
   * whichever fired first silently eating the other.
   */
  lastFenceStepAt?: number;
  /** Lodestone: how hard, and how far, it pulls the other balls. */
  attractTurnRate?: number;
  attractRadius?: number;
  // ── Autoscaler (autoscale, LATE_GAME_PLAN.md) ─────────────────────────────
  /** Its radius as an ordinary ball: the size it shrinks to when penned in. */
  autoscaleBase?: number;
  /** Its radius on the open board, as a multiple of autoscaleBase. */
  autoscaleMax?: number;
  /** The radius it is easing toward, set after every cut from its room's share. */
  autoscaleTarget?: number;
  /** Its room's share of the board's starting space at the last read (0-1). */
  autoscaleShare?: number;
  // ── Feature Flag (featureFlag, LATE_GAME_PLAN.md) ────────────────────────
  /** Seconds on, then seconds off, from the ball type. */
  flagOnSeconds?: number;
  flagOffSeconds?: number;
  /** Seconds into its cycle at active-play second 0, so two flags never blink as one. */
  flagPhase?: number;
  /** Off right now: drawn faint, and growing fences are safe from it. Set every frame. */
  flagOff?: boolean;
  // ── Payload (payload, GUEST_BALLS_PLAN.md) ───────────────────────────────
  /** Seconds between its lock and its blast, from the ball type. */
  fuseSeconds?: number;
  /** How far its blast reaches, world units, from the ball type. */
  payloadRadius?: number;
  /** Sim ms the fuse was lit: the moment it locked. Unset until then. */
  fuseLitAt?: number;
  /** It has gone off; the crater is on the board and the ball is spent. */
  detonated?: boolean;
  // ── Plow (plow, GUEST_BALLS_PLAN.md) ─────────────────────────────────────
  /** Speed it loses for each brittle brick it drives through, scaled like its speed; down to minimumSpeed. */
  plowSpeedLoss?: number;
  // ── Trailblazer (trail, GUEST_BALLS_PLAN.md) ─────────────────────────────
  /** Seconds a piece of its trail stands before it fades, from the ball type. */
  trailSeconds?: number;
  /** Where its last piece of trail ended, so the next starts there. */
  trailLast?: Vector2;
  // ── Compass ability (turnTimer) ─────────────────────────────────────────
  /** active-play second of this ball's next quarter turn. */
  nextTurnAt?: number;
  /** Seconds between its turns, from the ball type. */
  turnIntervalSeconds?: number;
  /** Which way the NEXT turn goes. Decided when the previous one lands, so the
   *  countdown ring can show it for the whole cycle rather than only at the end. */
  turnClockwise?: boolean;
  // ── Rainbow ability (timed spawner) ─────────────────────────────────────
  spawnActiveSeconds?: number; // game.activePlaySeconds when this ball appeared (spawn-timer anchor)
  rainbowSpawnCount?: number;  // rainbow only: how many balls it has spit out so far
  // ── Boss ball (issue #56) ────────────────────────────────────────────────
  isBoss?: boolean;    // the boss antagonist ("Release Candidate")
  isMinion?: boolean;  // a boss-spawned add (for the active-minion spawn cap)
  bossHp?: number;     // hits remaining; each trap costs one until the last locks it
  bossMaxHp?: number;  // starting HP, for the health bar
  bossFullRadius?: number; // radius at full HP; shrinks toward bossMinRadius as HP drains
  bossMinRadius?: number;  // radius at the last life = a normal ball's size
  // Break-out leap: after a non-fatal trap the boss arcs out of the pocket back
  // onto the open map instead of teleporting. Physics is skipped while airborne.
  bossLeapAt?: number; // performance.now() the leap began (undefined = not leaping)
  bossLeapLaunched?: boolean; // the launch whoosh has fired (once, after the wind-up)
  /** Bouncer that last kicked this ball, and when, for the per-bouncer cooldown. */
  lastBouncerId?: string;
  lastBouncerAt?: number;
  /** Deformable that last took a dent from this ball, and when. Same cooldown
   *  problem as the bouncer: a ball resting in the band would dent 120 times a
   *  second and be taxed to a standstill inside one. */
  lastDeformId?: string;
  lastDeformAt?: number;
  /** When this ball last came out of a portal, so a pair cannot become a loop. */
  lastPortalAt?: number;
  // ── Bug buffs (types/bugs.ts, physics/bugEffects.ts) ─────────────────────
  //
  // NOT the Bug Squash upgrade above: these come from squashing one of the
  // flying power-ups, and the older field is about this ball being squashed.
  /**
   * Force Push: until this moment the ball deals triple damage, breaks what it
   * hits in one go, and fractures the player's own fences on contact.
   */
  wreckingUntil?: number;
  /**
   * All Hands: until this moment the ball pulls the others toward it, on the
   * lodestone ball type's own steering fields (attractTurnRate/attractRadius
   * above, borrowed for the duration and taken back by expireBugBuffs).
   */
  attractUntil?: number;
  /**
   * Radius this ball started the map at, so Feature Bloat's ceiling is a
   * multiple of its ORIGINAL size rather than of whatever it grew to last. Set
   * at spawn; a ball without it reads its current radius as the baseline, which
   * is correct on the first bloat and is the only case that matters for a ball
   * built by a test fixture.
   */
  bugBaseRadius?: number;
  /**
   * The obstacle this ball is currently punching through, and until when.
   *
   * A ball fast enough to destroy something outright carries straight on
   * through it rather than bouncing (destructibles.punchesThrough). The wreck
   * is not gone yet at that instant - it is queued, and processDestroys clears
   * its walls and its polygon after the step - so without this the ball would
   * bounce off the far side of a slab that no longer exists, which is the
   * opposite of what it just earned.
   *
   * Same shape as lastPortalAt above, and for the same kind of reason: a
   * short, ball-local grace that lets one contact mean what it should.
   */
  punchThroughId?: string;
  punchThroughUntil?: number;
  leapFromX?: number; leapFromY?: number; // arc start (where it was trapped)
  leapToX?: number;   leapToY?: number;   // arc end (open-space landing spot)
  // ── Mitosis birth (boss minion split-off, issue #56) ─────────────────────
  bornAt?: number;        // performance.now() when spawned; drives the grow-in animation
  bornRadius?: number;    // target radius the minion grows to (its full size)
  splitAnimAt?: number;   // performance.now() a split began; the boss stops dead and swells while it divides
  splitBaseRadius?: number; // the boss's pre-swell radius, restored when the division ends
  splitDirX?: number;     // unit direction the current bud emerges (drives the birth splash)
  splitDirY?: number;
  spitChargeStart?: number; // performance.now() a spit wind-up (telegraph) began
  bornSplashAt?: number;    // performance.now() the wet birth splash started (at the bud spawn)
  lastPanicAt?: number;     // performance.now() of the boss's last last-life panic lunge
  birthParentId?: string; // while set, this bud is attached to its parent and growing (mitosis)
  birthDirX?: number;     // unit direction from the parent it buds along / is released toward
  birthDirY?: number;
  // ── Enlarged "big ball" gift (issue #64) ─────────────────────────────────
  enlarged?: boolean;     // rolled at spawn (5% past L11): radius x1.3, harder to fence
  // ── The roster (lib/roster.ts): set on a ball the player brought under the tree rule set ──
  /** 1-based roster slot; absent on a ball the map or a spawner made. */
  slot?: number;
  /** The rungs this ball holds, drawn as marks on it. Their rules: physics/rungs.ts. */
  rungs?: Partial<Record<import('@/lib/roster').RungId, import('@/lib/roster').RungRank>>;
  /** Weight: this ball's density, over its type's (destructibles.ts ballMass). */
  density?: number;
  /** Weight 2+: wears mirrors and movers like the black ball, and ignores an Ice fence. */
  heavy?: boolean;
  /** Weight 3: a mover it hits is shoved off its patrol for a moment. */
  shoves?: boolean;
  /** Pace 2+: holds a steady speed; no fence, bumper or ball changes it. */
  steady?: boolean;
  /** Frost 1: surface hits counted toward the next freeze. */
  frostBounces?: number;
  /** Grace: a growing fence phases through this ball for its first graceMs. */
  graceMs?: number;
  /** Grace 2+: fences this ball may cut this map at the cost of the fence, not the life. */
  graceLives?: number;
  // ── Boss pair (issue #64) ────────────────────────────────────────────────
  bossShipped?: boolean;  // this boss ball was locked into the win area; a pair
                          // is only defeated once EVERY boss ball is shipped
  // ── Boss periodic fence-wipe attack (issue #64) ──────────────────────────
  lastFenceWipeAt?: number; // game.activePlaySeconds of the last fence wipe (L30/L35)
  fenceWipeChargeStart?: number; // performance.now() the wipe wind-up (vibrate telegraph) began
}

/**
 * A chain linking two balls (issue #64). A short verlet rope: `nodes` are the
 * live positions (node 0 pinned to ball A, last to ball B), `prev` the previous
 * frame's positions (verlet integration). A boss chain (`breaksFences`) sweeps
 * and shatters player fences; an ordinary chain (yellow/purple gift) only
 * tethers + snags on obstacles.
 */
export interface ChainState {
  aId: string;
  bId: string;
  nodes: Vector2[];
  prev: Vector2[];
  breaksFences: boolean;
  /** Max distance the two balls may drift apart (the taut chain length). */
  restLength: number;
}

/**
 * A phasing obstacle (issue #64): the same obstacle polygon toggling between a
 * solid (`in`) and intangible (`out`) phase on a repeating cycle. While `out`,
 * balls/fences/chains pass through it; the in->out transition fires a shockwave.
 */
export interface PhasingObjectState {
  id: string;
  polygon: Polygon;
  wallIds: string[];   // ids of this obstacle's edge walls (skipped while out)
  startedAt: number;   // game.activePlaySeconds when the cycle anchor began
  cycleSeconds: number;
  phase: 'in' | 'out';
  alpha: number;       // 1 = fully solid, 0 = fully phased out (drives render + collision)
  firedOutAt?: number; // guard so the phase-out shockwave fires once per cycle
  /**
   * LATCH: this object does not cycle on a clock, it opens when the player has
   * done something - and stays open.
   *
   * Modelled as a phasing object rather than a mechanic of its own because
   * `phase`/`alpha` is already the single source of truth for tangibility AND
   * for how the thing is drawn. A latch that invented its own openness would
   * have to be taught to every collision path and both renderers again.
   */
  latchAfter?: number;
  latchOn?: 'locks' | 'smashes';
  /** CAGE mouth: the cage owns this object's phase, so tickPhasing skips it. */
  cageOf?: string;
}

// Diagonal growing wall - extends from origin in +/- direction
export interface GrowingWall {
  origin: Vector2;           // Starting point of the cut
  direction: Vector2;        // Normalized direction of the cut
  // Waypoint paths for mirror reflections: [origin, bounce1, ..., finalTarget]
  startWaypoints: Vector2[];   // Path in -direction
  endWaypoints: Vector2[];     // Path in +direction
  startSegmentIndex: number;   // Current segment being grown in startWaypoints
  endSegmentIndex: number;     // Current segment being grown in endWaypoints
  startPoint: Vector2;       // Current endpoint in -direction
  endPoint: Vector2;         // Current endpoint in +direction
  targetStart: Vector2;      // = last of startWaypoints
  targetEnd: Vector2;        // = last of endWaypoints
  thickness: number;
  isComplete: boolean;
  activeRegionId: string;    // the region this wall is growing in
  startTime?: number;        // performance.now() when growth began (for easing)
  /** Platform (Sprint Planning): fraction of the build done at the start (offerPerks.ts). */
  headStart?: number;
  /** Seconds of the ease curve the head start skipped, fixed on the first update. */
  headStartOffset?: number;
  /**
   * Which KIND of fence this cut is drawing (FENCE_TYPES_PLAN.md).
   *
   * Fixed at the moment the cut starts and never re-read from the player's
   * selection afterwards: switching slots mid-growth must not change a fence
   * already on its way, or the thing you drew is not the thing you chose.
   *
   * Absent = the standard fence. Every reader goes through getFenceType, which
   * resolves absent and unknown alike, so an old save is an ordinary fence
   * rather than a crash.
   */
  fenceTypeId?: string;
  /**
   * Who drew it (lib/net/commands.ts).
   *
   * Solo play is all player 0; in a pair this is what gives each player's
   * fences their own colour. Optional, so every fixture and test that builds a
   * wall by hand keeps working and reads as player 0.
   */
  player?: import("@/lib/net/commands").PlayerId;
}

export interface GameState {
  regions: Region[];
  originalArea: number;
  balls: Ball[];
  activeWall: GrowingWall | null;
  remainingPercent: number;
  isGameOver: boolean;
  isWin: boolean;
}

export interface SwipeData {
  startX: number;
  startY: number;
  deltaX: number;
  deltaY: number;
}

export interface GameResult {
  isWin: boolean;
  /** Why the map was lost, when it was. Absent on a win. */
  failure?: import("@/lib/mapFailure").MapFailure;
  remainingPercent: number;
  levelId: string;
  levelNumber: number;
  completedAllLevels?: boolean;
  totalScore?: number;
  levelScore?: number;
  cutCount?: number;
  expectedCuts?: number | null;
  basePoints?: number;
}

// ── Lock / dissolve animation types (used by GameCanvas rendering) ────────

export interface LockDustParticle {
  angle: number;    // radians
  speed: number;    // world units / sec
  lifetime: number; // ms
  size: number;     // world units at birth (unused for streaks but kept for compat)
  lengthPx: number; // screen-space streak length in pixels
}

export interface LockFlashState {
  ballId: string;
  cellIndices: number[]; // captured cells of the locked pocket (source for `contours`)
  contours: Vector2[][]; // Chaikin-smoothed outline loops of the pocket; the flash fills these (even-odd)
  centroid: Vector2;
  startTime: number;
  ballPos: Vector2;      // ball position at moment of lock
  ballColor: string;     // ball colour for dust tint
  particles: LockDustParticle[];
  /** True when this lock was the player's first-ever capture of this ball type
   *  (tutorial ball-types intel). Draws a rising "Info Unlocked" flash above the
   *  ball on top of the usual lock animation. */
  firstEncounter: boolean;
  /** True when the lock graded SUPERIOR (tight pocket; scoring-config.yml
   *  lockQuality). Triggers a distinct gold pocket-throb + expanding gold rings
   *  (a longer SUPERIOR_LOCK_DURATION celebration), not a text label. */
  superior: boolean;
  /**
   * Hex colour of the Colored Area this lock was credited to, or null when it
   * paid no zone multiplier. Tints the pocket flash, so hitting a var/let/const
   * box is unmistakable AT THE MOMENT OF THE LOCK. Before this the only signal
   * was the zone quietly lighting up, which is easy to miss and impossible to
   * tell apart from a near miss.
   */
  zoneColor: string | null;
}

export interface DissolveTile {
  sx: number; sy: number; sw: number; sh: number; // source rect in captured canvas
  cx: number; cy: number;   // centre position at start
  vx: number; vy: number;   // initial velocity (px/s)
  rotSpeed: number;          // rad/s
  delay: number;             // seconds before tile starts moving
}

export interface DissolveState {
  captured: HTMLCanvasElement;
  tiles: DissolveTile[];
  startTime: number;
  onComplete: () => void;
}

// ── Destructible objects (issue #37 Phase 2: black ball) ──────────────────

/**
 * A breakable object: a mirror/mover (black ball only, issue #37) or a
 * breakable obstacle (any ball; issue #38). Hits accumulate to maxHits.
 */
/**
 * A recorded impact on a breakable: where the ball struck (world space) and how
 * hard, as a depth multiplier (~0.5 light chip .. ~1.3 heavy smash) so the dent
 * and its cracks scale with the force of that particular hit.
 */
export interface ImpactDent {
  x: number;
  y: number;
  s: number;   // depth/size multiplier for this hit
}

/**
 * A piece knocked off a breakable, sliding across the board (physics/rubble.ts).
 *
 * A real deflector while it lasts - a ball bounces off it - and deliberately
 * nothing else: never a wall, never in the space grid, never an occluder for
 * reachability. It can change where a ball goes; it can never change what the
 * map wants.
 */
export interface RubbleChunk {
  id: string;
  x: number; y: number;
  vx: number; vy: number;
  /** World units. Collision radius and draw size are the same number. */
  radius: number;
  rotation: number;
  rotSpeed: number;
  bornAt: number;
  lifeMs: number;
  color: string;
  /** Cooldown bookkeeping, so one contact is one deflection. */
  lastBallId?: string;
  lastHitAt?: number;
}

export interface DestructibleState {
  id: string;                  // stable id (the level entity id)
  kind: 'mirror' | 'mover' | 'breakable';
  hits: number;                // accumulated hits, 0..maxHits
  maxHits: number;             // hits needed to destroy (3)
  lastHitAt: number;           // performance.now() of last counted hit (debounce)
  destroyed: boolean;          // queued/processed for removal
  /**
   * Fenced off with no ball beside it: its ground was captured and the brick
   * went with it (BRICKS_PLAN.md). Gone from the board, never counted as
   * smashed, and no ball can reach it (destructibles.ts buryClaimedBricks).
   */
  buried?: boolean;
  destroyedBy?: string;        // id of the ball that landed the killing hit
  mirrorPolygon?: Polygon;     // mirror: reference into obstacle/mirror polygon arrays
  moverId?: string;            // mover: id of the MoverState
  // ── Breakable obstacles (issue #38) ──────────────────────────────────────
  obstaclePolygon?: Polygon;   // breakable: reference into obstaclePolygons
  objective?: boolean;         // breakable: smashing it awards more bonus
  brittle?: boolean;           // breakable: the first debounced contact breaks it, whatever the damage
  /**
   * A hull round a bomb (lib/bombCore.ts). Hits wear the hull up to
   * `bombExposeAt`, which exposes the bomb; the next counted hit detonates it
   * and spends the rest of the box at once.
   */
  bomb?: boolean;
  bombExposeAt?: number;
  bombExposed?: boolean;
  /** simNow() when the bomb came into view, for its reveal flash. */
  bombExposedAt?: number;
  /** The box went up by its bomb (rather than a scripted or charge break). */
  bombDetonated?: boolean;
  /**
   * A brittle shard carrying a bomb (lib/bombCore.ts): when it breaks it goes
   * up with the full blast and strikes every breakable within reach.
   */
  shardBomb?: boolean;
  /** Regrows this many seconds after breaking (physics/brickTypes.ts). */
  regrowSeconds?: number;
  /** simNow() at which it regrows, set when it breaks; cleared once it has, or once its ground was claimed. */
  regrowAt?: number;
  /** The ball type born where it breaks (physics/brickTypes.ts). */
  hatch?: string;
  /**
   * World-space wear, rendered as inward bites and cracks.
   *
   * PERMANENT and monotonic: one is cut each time the slab loses another
   * fraction of its integrity, and none is ever removed. It used to be a ring
   * buffer of the six most recent CONTACTS, which is why a slab that had been
   * hit a lot did not look it - the seventh contact healed the first bite, so
   * the damage appeared to wander around the slab instead of adding up.
   */
  dents?: ImpactDent[];
  fenceStyle?: boolean;        // breakable: render as a barrier/fence line, not a block
  /**
   * The drill fence that was eating this slab when it died, so the fence can
   * resume growing through the gap (FENCE_TYPES_PLAN.md).
   *
   * On the DESTRUCTIBLE rather than the wall because the slab is the thing
   * about to disappear, and because a slab can only ever be continued through
   * once - clearing it is how that is guaranteed.
   */
  drilledByWallId?: string;
  sealedCells?: number[];      // breakable gate: grid cells of the sealed area to reopen on break
  chest?: boolean;             // treasure chest (#38): smashing it grants a run bonus
  chestRewards?: string[];     // chest: hybrid reward pool (empty/absent = full default pool)
  /**
   * Bug id this shard holds, released at its centroid when it breaks
   * (physics/bugs.ts). Absent = it holds nothing.
   *
   * Resolved ONCE, at map init, rather than rolled at the moment of the smash.
   * That is the whole reason the mechanic reads: the shard is drawn as carrying
   * something from the first frame, so breaking it is a choice the player made
   * rather than a surprise they were handed.
   */
  bug?: string;
}

/**
 * A stacked obstacle in the support graph (issue #38). When the thing it rests
 * on is removed, it topples (falls toward the board bottom and shatters).
 */
export interface StackObject {
  id: string;
  polygon: Polygon;            // reference into obstaclePolygons
  breakable: boolean;
  supporterId: string | null;  // id of the obstacle it rests on, or null = ground
  toppled: boolean;            // already falling/removed
}

/** An obstacle mid-collapse: its shape animates toward the board bottom. */
export interface FallingObject {
  vertices: Vector2[];         // world-space polygon (snapshot at fall start)
  color: string;               // hex with #
  startTime: number;
  durationMs: number;
  fallSpeed: number;           // initial downward speed (world units/sec)
  shattered?: boolean;         // guard so the landing debris is spawned only once
}

export interface ObjectDebrisParticle {
  x: number; y: number;        // world-space position at birth
  vx: number; vy: number;      // world units / sec
  rotation: number;
  rotSpeed: number;            // rad / sec
  size: number;                // world units
}

/** A short collapse animation spawned when a destructible is destroyed. */
export interface ObjectDebrisState {
  startTime: number;
  durationMs: number;
  color: string;               // hex with #
  particles: ObjectDebrisParticle[];
  /** How far the blast's light reaches, world units, when the emitter knows (a bomb's reach). */
  reach?: number;
  /**
   * How big a blast this is, 0..1, when the emitter knows better than the
   * particle count: a shard's break is small however many pieces it throws.
   * The 3D renderer sizes its flash from this when set.
   */
  blast?: number;
}

/** One tile of a dematerializing shell section: a small rect that flies off. */
export interface ShellTile {
  x: number; y: number;        // world-space centre at release
  w: number; h: number;        // world units
  vx: number; vy: number;      // world units / sec at release
  rotation: number;            // radians at release
  rotSpeed: number;            // rad / sec
}

/**
 * One section of a shell that dematerializes on its own beat. Until its delay
 * has elapsed the section is still drawn whole, as the slab it was; after it,
 * the tiles fly.
 */
export interface ShellSection {
  vertices: Vector2[];         // world-space polygon of the intact section
  delay: number;               // ms after startTime before this section lets go
  tiles: ShellTile[];
}

/**
 * A launcher shell coming apart section by section once its last ball has
 * left (src/lib/physics/launcherShell.ts). The model has already removed the
 * shell when this is created; this is only the picture of it going.
 */
export interface ShellShatterState {
  startTime: number;
  /** How long each section's tiles fly, from that section's own release. */
  flightMs: number;
  sections: ShellSection[];
}

/**
 * A loot gem flung from a smashed treasure chest (issue #38). Falls under
 * gravity and bounces off the board floor like a rubber ball (see chests.ts).
 * `reward` is an ability id (a catalogue key; kept as a string here to avoid a
 * types↔lib import cycle). Cosmetic only — the ability charge is granted on the
 * break, and the gem is coloured by the ability.
 */
/**
 * A transient full-board flash + ring burst played when a player ability fires
 * (issue #38), so the player always sees *something* happen even if their
 * current situation (one ball, already at the edge) shows no ball change.
 * `expand` = rings emanate outward (most abilities); false = converge inward
 * (Magnet). Rendered in both renderers, culled by lifetime.
 */
export interface AbilityFx {
  color: string;       // hex with '#', the ability's colour
  expand: boolean;     // true = rings grow outward, false = converge inward
  startTime: number;   // performance.now() at trigger
  durationMs: number;
  center: Vector2;     // world-space board centre
}

export interface ChestLoot {
  id: string;
  reward: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornActiveSeconds: number;   // active-play clock at spawn (lifetime anchor)
  settled: boolean;            // true once it has come to rest on the floor
}

/**
 * Which win condition finished the map.
 *
 * Only `space` opens the Push Your Luck prompt; the other three bank the map the
 * instant they fire, which reads as the prompt appearing at random until you
 * know that. That is what the results screen reports.
 */
export type WinReason =
  /** Cleared down to the map's size threshold. */
  | 'space'
  /** Every ball locked, which ends the map whatever space is left. */
  | 'allLocked'
  /** Boss beaten. On a boss map the space-clear path never applies at all. */
  | 'boss'
  /** Target ball locked inside a gate colored area, the sole win on those maps. */
  | 'area'
  /** The map's breakable objective smashed. */
  | 'smashed'
  /** A ball herded into a delivery box. */
  | 'delivered'
  /** The map's circuit wired up. */
  | 'wired'
  /** The map's data stream harvested. */
  | 'harvested';

/** One row of the filled-in Acceptance Criteria ticket. */
export interface AcceptanceRow {
  group: "required" | "optional" | "either" | "trade" | "fail";
  text: string;
  met: boolean | null;
}

export interface LevelScoreData {
  levelNumber: number;
  levelId: string;
  /** The map's name and premise (LevelConfig), for the Debrief's ticket. */
  levelName?: string;
  levelPremise?: string;
  cutCount: number;
  /** Active-play seconds the map took (pauses and holds excluded), for analytics. */
  activeSeconds?: number;
  /** The map's mutator id, or null, for analytics. */
  mutatorId?: string | null;
  /** The map's par, or null for a map without one: no fences line against it. */
  expectedCuts: number | null;
  basePoints: number;
  levelScore: number;
  remainingPercent: number;
  overcutBonus?: number;
  thresholdPercent?: number;
  pushFailed?: boolean; // true if player failed during push-your-luck mode
  pushBonus?: number; // bonus OT earned from push-your-luck area removal
  /**
   * Fences each player drew, for a pair (TWO_PLAYER_PLAN.md step 7).
   *
   * The ONE per-player stat this mode keeps. Anything more (points each, locks
   * each, a winner) turns a co-op run into a scoreboard, which is a different
   * game from the one two people playing on the same board asked for. This one
   * earns its place because it answers the question a pair actually asks after
   * a map: who was doing the work.
   */
  fencesByPlayer?: [number, number];
  /**
   * The Performance Review banking: what each axis paid and what it
   * could have paid. The overlay reads this to show which lanes the run
   * committed to, which is the whole point of the axis economy - a player who
   * cannot see that Craft was full and Tempo empty has no basis for choosing a
   * different tactic, or an upgrade to support it.
   */
  axes?: BankedAxes;
  /**
   * Hours withheld because the map's colored areas were left alone, so the
   * results screen can show what skipping them cost rather than the player
   * seeing only a smaller total with no explanation.
   */
  zoneShareWithheld?: number;
  /** The base pay the scorer actually used, multipliers included. */
  multipliedBase?: number;
  /** What this map could have paid: base + every axis ceiling. The "y". */
  mapCeiling?: number;
  /**
   * Hours paid OUTSIDE the map's own lanes, itemised so the level-complete
   * breakdown adds up to the payout.
   *
   * These were in the payout and on no row: the screen showed the base, the
   * lanes and a "Score", and then announced a larger "Overtime Earned" with
   * nothing to explain the difference. See issue #79.
   */
  capBonus?: number;          // Stock Options + Comp Time pickups (flatBonus)
  qualifiedOvertime?: number; // paid above the backstop (lib/qualifiedOvertime)
  /** Hours the map's win conditions paid on top of its earned pay, and the
   *  percent they asked for, so the results row can name the premium. */
  winBonus?: number;
  winBonusPercent?: number;
  // New scoring system fields
  underParBonus?: number;
  spaceBonus?: number;
  spaceBonusRaw?: number;
  performanceMultiplier?: number;
  fencesUnderPar?: number;
  fencesOverPar?: number;
  extraPercent?: number;
  // Tier multiplier for score boost display
  tierMultiplier?: number;
  // Lock bonus from capturing balls
  lockBonus?: number;
  lockedBallsCount?: number;
  // Superior locks (tight pockets): count and their share of lockBonus, for
  // the results screen's Locks / Superior Locks split
  superiorLockCount?: number;
  superiorLockBonus?: number;
  /**
   * How many balls of each TYPE were sealed this map, keyed by ball type id.
   *
   * Already maintained on the game state so a win condition can name the ball
   * it wants sealed; carried out to the results so an assignment can set the
   * same kind of bounty across a block.
   */
  lockedByType?: Record<string, number>;
  /**
   * Where each locked ball was when its pocket closed, for the `splitLocks`
   * win clause. Positions rather than per-side counts: the clause chooses which
   * way and where the board is divided, and the runtime cannot tally against a
   * line it does not know yet.
   */
  lockPoints?: { x: number; y: number }[];
  /** Locks that landed in a Colored Area, and the hours those zones added. */
  zoneLockCount?: number;
  /**
   * How many colored areas the MAP offered, so the summary can say "1 of 2"
   * rather than a bare count. Without it the screen could report a miss (it
   * knew the withheld share) and not a success, which is how a player came to
   * seal a zone and be told nothing at all.
   */
  zoneCount?: number;
  /** Hours the simultaneous-lock multiplier added (see CanvasGameState). */
  multiLockBonus?: number;
  /** Most balls sealed by one cut this map. */
  multiLockBest?: number;
  zoneLockBonus?: number;
  // Bonus from smashing breakable objects (issue #38)
  breakBonus?: number;
  /** Overtime collected from bumpers this map (paid above the per-map cap). */
  bouncerOvertime?: number;
  // Demolition multiplier applied to the map payout (×1.15 per smash, issue #38)
  breakMultiplier?: number;
  // Ship Early tempo bonus (folded under the cap like lock/push/break)
  shipEarlyBonus?: number;
  // Pickup overtime tokens claimed this map (paid AFTER the per-map cap)
  pickupBonus?: number;
  // Every pickup claimed this map (resolved effect + value), for the overlay's
  // hold-info list (issue #48)
  pickupsClaimed?: { effect: string; value: number }[];
  // Treasure-chest reward ids smashed this map, for the overlay summary (#38)
  chestRewards?: string[];
  // Free-store-item tokens claimed this map: each makes the next OPEN store's
  // cheapest offer free (carried by the session until consumed)
  freeShopItemsEarned?: number;
  // Active-play seconds to first meet the win condition (drives the row label)
  clearTimeSeconds?: number;
  // True when the map was won by locking every ball (an auto-win). The board
  // fully drains once no ball is left in play, so "remaining space" is 0% and
  // meaningless here - the results screen hides the Remaining row.
  wonByAllLocked?: boolean;
  /** Which condition finished the map; shown on the results screen. */
  winReason?: WinReason;
  /**
   * Each Acceptance Criterion met (true), missed (false) or with nothing to
   * check (null), in winConditions' order, marked as the map was won.
   */
  criteriaMet?: (boolean | null)[];
  /**
   * The criteria themselves with their marks, as the player read them before
   * the map (GameScreen joins the text to criteriaMet). The Debrief's ticket.
   */
  acceptance?: AcceptanceRow[];
  /**
   * An all-locked win where the cut had ALSO cleared to the size threshold on
   * its own, before the lock drained the board. Both were genuinely true, and
   * the lock is simply what got checked first, so the screen says so.
   */
  alsoClearedSpace?: boolean;
}

/**
 * A player-placed Slow Area (ability): a patch of board where balls crawl for
 * the rest of the map.
 *
 * Runtime state, not authored content, so it lives here rather than in
 * types/level.ts beside gravity wells and coloured areas. It is placed in WORLD
 * space, already un-tilted by the input handler, so it sits in the same frame
 * as everything else on the board and rotates with it.
 */
export interface SlowArea {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Displacement multiplier inside it (0.5 = half speed). */
  factor: number;
}
