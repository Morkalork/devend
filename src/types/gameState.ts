/**
 * CanvasGameState — the mutable game world held in GameCanvas's gameRef.
 *
 * All fields that change during gameplay live here. React state is kept
 * separately for UI-visible values; this object is never set via setState.
 */

import { SpaceGrid, GridRegion } from "@/lib/spaceGrid";
import { Region, Ball, GrowingWall, LockFlashState, DissolveState, DestructibleState, ObjectDebrisState, ShellShatterState, RubbleChunk, StackObject, FallingObject, ChestLoot, AbilityFx, ChainState, PhasingObjectState, SlowArea } from "@/types/game";
import { Wall } from "@/lib/wallGeometry";
import { WallGrid } from "@/lib/physics/wallGrid";
import type { MapRotation } from "@/lib/mapRotation";
import { Polygon, Vector2 } from "@/lib/polygon";
import { BoardRect } from "@/lib/boardConstants";
import { MoverState } from "@/lib/physics/moverState";
import { ScopeCreepConfig } from "@/lib/scopeCreep";
import { ActiveMapMutator } from "@/types/mapMutator";
import type { GravityWell } from "@/types/level";
import type { GravityConfig } from "@/lib/physics/gravity";
import type { BoardEdgeSpecs } from "@/lib/physics/boardEdges";
import type { TiltState } from "@/lib/boardTilt";
import { ColoredArea } from "@/types/level";
import { ActiveMapObjective } from "@/types/objective";
import { PickupState, PickupFeedback, PickupConfig, PickupEffect } from "@/types/pickups";
import { BugState, BugSplat, BugConfig } from "@/types/bugs";
import type { LampState } from "@/lib/lampBall";
import type { ObstacleRuleMap } from "@/lib/physics/obstacleRules";
import type { BouncerSpec } from "@/lib/physics/bouncer";
import type { DeformState } from "@/lib/physics/deformable";
import type { PortalSpec } from "@/lib/physics/portal";
import type { CageState } from "@/lib/physics/cage";
import type { FenceZone } from "@/lib/physics/fenceZones";
import type { LauncherState } from "@/lib/physics/launcher";
import type { DeliveryBoxState } from "@/lib/physics/deliveryBox";

/** A circuit terminal in world space with its runtime lit state (issue #73). */
export interface CircuitRuntimeTerminal {
  x: number;
  y: number;
  radius: number;
  lit: boolean;
  /** Id of the dormant ball this terminal boots when lit. */
  ballId: string;
}

/**
 * "Wire the Integration" runtime state (issue #73 rewrite): terminals the player
 * lights by routing fences through them; each lit terminal WAKES its dormant
 * ball. No vault - the payoff is booting the ball so its reserved space can be
 * cleared.
 */
export interface CircuitRuntime {
  terminals: CircuitRuntimeTerminal[];
  /** i18n telegraph key flashed when a terminal boots its ball (optional). */
  announce?: string;
}

/**
 * "Deploy Charge" runtime state: a fuse the player arms by routing a fence over
 * it, which after a telegraphed delay detonates its target obstacle slab.
 */
export interface ChargeRuntime {
  /** Fuse point (world space). */
  fuse: { x: number; y: number };
  /** Arm distance: a fence segment within this of the fuse arms it. */
  radius: number;
  /** Id of the breakable obstacle destroyed on detonation. */
  targetId: string;
  /** Balls flung + player fences fractured within this of the blast. */
  blastRadius: number;
  /** Telegraphed wind-up (active-play seconds) between arming and detonation. */
  delaySeconds: number;
  /** active-play seconds when the fuse was armed, or null while unarmed. */
  armedAt: number | null;
  /** True once it has detonated (spent). */
  blown: boolean;
  /** i18n telegraph key flashed on detonation (optional). */
  announce?: string;
}

/**
 * "Data Stream" runtime state: the seam polyline and which of its segments the
 * player has already harvested by running a fence along them.
 */
export interface DataStreamRuntime {
  path: { x: number; y: number }[];
  width: number;
  reward: { kind: "overtime" | "freezeCharge"; value: number };
  /** One flag per seam segment (path.length - 1); true once harvested. */
  harvested: boolean[];
  /** Accumulated coverage fraction toward the next whole freeze charge. */
  freezeProgress: number;
  announce?: string;
}

export interface CanvasGameState {
  // ── Space model ────────────────────────────────────────────────────────
  /** Authoritative 2D grid model for space ownership. */
  spaceGrid: SpaceGrid | null;
  /** Current connected regions derived from the space grid. */
  gridRegions: GridRegion[];
  /** Legacy polygon regions — kept for rendering compatibility. */
  regions: Region[];

  // ── Geometry ───────────────────────────────────────────────────────────
  /** All walls: board edges, obstacles, and user-drawn fences. */
  walls: Wall[];
  /**
   * This map's weather, in screen-space world units per second, or absent for
   * still air. Copied from LevelConfig at init; read only by the mote field.
   */
  weather?: { x: number; y: number };
  /** Spatial index over `walls`, rebuilt once per frame for the ball collision
   *  broad-phase (see wallGrid.ts). Absent until the first frame builds it. */
  wallGrid?: WallGrid | null;
  /** Obstacle polygons used to clip user-drawn walls. */
  obstaclePolygons: Polygon[];
  /** Per-obstacle pass rules (one-way membranes, ball-type gates), by polygon identity. */
  obstacleRules?: ObstacleRuleMap;
  /**
   * Authored 3D heights (LevelEntity.rise), by polygon identity. Rendering
   * only; an obstacle not in it takes its role's default (heights3d.ts).
   */
  obstacleRise?: Map<Polygon, number>;
  /** Pop bumpers, keyed by polygon identity the same way obstacleRules is. */
  bouncers?: Map<Polygon, BouncerSpec>;
  /** Deformables: walls that dent and tax rather than break. Keyed by the same
   *  polygon object the collision resolver walks, like bouncers and portals. */
  deformables?: Map<Polygon, DeformState>;
  /** Portal mouths, keyed the same way. Balls pass through; fences do not. */
  portals?: Map<Polygon, PortalSpec>;
  /**
   * Bouncer firings this frame, for the renderer to flash. Drained by whatever
   * draws them; a kick with no visible cause reads as the ball randomly
   * speeding up, which is the one way this mechanic looks like a bug.
   */
  bouncerFlashes?: Array<{ id: string; x: number; y: number; at: number; intensity: number }>;
  /**
   * Overtime collected from bumpers this map.
   *
   * Paid ABOVE the per-map cap, with the pickups, and deliberately NOT through
   * `greedBonus` where the break bonus goes. Greed is a capped axis (25h) and a
   * flat bonus added inside that cap is clamped straight back off on any map
   * where the player earned greed anyway - the exact bug the colored-area share
   * shipped with, displaying "+9h" for a contribution worth zero. A bumper
   * counts down from five in front of the player, so one bump has to be one
   * hour, always.
   */
  bouncerOvertime?: number;
  /** Ground that changes how fast a fence builds across it. */
  fenceZones?: FenceZone[];
  /** Delivery boxes on this map, with their running counts. */
  deliveryBoxes?: DeliveryBoxState[];
  /** Launcher cups on this map. Nothing moves while one is still loaded. */
  launchers?: LauncherState[];
  /** Cages: containers that shut behind a ball and open again on a timer. */
  cages?: CageState[];
  /**
   * The power the hardest launch on this map was fired at, multiplying the
   * map's base pay. 1 (or absent) on every map without a launcher, which is
   * what keeps all 34 other maps scoring exactly as they did.
   */
  launchPower?: number;
  /** Mirror obstacle polygons (rendered in distinct cyan). */
  mirrorPolygons: Polygon[];
  /** Original board boundary polygon for ball collision. */
  boardPolygon: Polygon | null;
  /**
   * The untrimmed arena, set only when a starting capture (Onboarding, the
   * Equity Grant certificate) shrank `boardPolygon` inside it. Drawing only:
   * physics never reads it. See lib/headStartStrip.ts.
   */
  arenaPolygon?: Polygon | null;
  /** Total original board area (world units²). */
  originalArea: number;
  /** Playable area after subtracting obstacles at init. */
  basePlayableArea: number;

  // ── Entities ───────────────────────────────────────────────────────────
  balls: Ball[];
  movers: MoverState[];
  /**
   * Where movers are grinding against player fences THIS FRAME, for the fx
   * layer to spark. Rebuilt every physics step: a contact is only true for the
   * frame it was measured on.
   */
  moverFriction?: import("@/lib/physics/moverFriction").FrictionContact[];
  /** Speed one overlapping fence takes off a mover (game-config.yml `mover:`). */
  moverFenceDragPerFence?: number;
  /** Slowest a fence-dragged mover may be pushed (game-config.yml `mover:`). */
  moverFenceDragFloor?: number;
  /** Fences currently growing. Usually one; the concurrent-fence limit
   *  (1 + additionalConcurrentFences, +1 while Fence Overclock is active) lets
   *  more than one grow at once (#38). */
  activeWalls: GrowingWall[];
  /**
   * Whose go it is, in a pair (net/pairTurn.ts). Absent in solo play, which
   * is what makes every turn check a yes there.
   */
  pairTurn?: import("@/lib/net/pairTurn").PairTurn | null;

  // ── Game flags ─────────────────────────────────────────────────────────
  /**
   * The objects this map's win depends on, as rects to announce at map start.
   *
   * Computed once at init rather than per frame: they do not move, the pulse
   * that draws them lasts a few seconds, and the alternative is handing the
   * renderer a LevelConfig so it can resolve the win spec itself - a second
   * reading of the win, in the layer least able to be tested.
   */
  winHighlights?: import("@/lib/winHighlight").HighlightRect[];
  /**
   * The map's `splitLocks` clause, if it has one, for the board's "this side
   * is already done" tint (lib/splitWarn.ts). Set at map start from the
   * resolved win, so a run-added split clause gets the tint too.
   */
  splitClause?: Extract<import("@/types/winSpec").WinCondition, { kind: "splitLocks" }> | null;
  /**
   * `activePlaySeconds` when a cut was last refused for burying the slabs the
   * win still needs (a refusal since removed; nothing sets this now).
   *
   * A refused cut is silent by default - the ball-orphaning refusal beside it
   * always has been - and silence is affordable when the refusal is rare and
   * self-explanatory. This one is neither: act I asks for half its bricks now,
   * so it fires often enough that "my fence just did not appear" would be the
   * player's whole experience of it. The win markers flare instead, which says
   * WHICH slabs stopped it without inventing a second vocabulary.
   */
  smashRefusedAtSeconds?: number;
  /**
   * The fence type the next cut will draw (FENCE_TYPES_PLAN.md).
   *
   * A MODE, not a consumable: it stays selected until the player changes it,
   * and there is no charge counter anywhere. Absent = the standard fence.
   */
  selectedFenceTypeId?: string;
  /**
   * The map's toolbox as it is being spent (lib/toolbox.ts), or null/absent
   * for a map without one. Set at map start from the level, refilled on a
   * restart. The bars read it; applyCut and the ability command spend it.
   */
  toolbox?: import("@/lib/toolbox").ToolboxTool[] | null;
  /**
   * The types in the player's four swappable slots, standard excluded.
   *
   * Slot 1 is always standard and is not stored here - it cannot be unequipped,
   * so keeping it in the list would mean every reader had to remember not to
   * remove it. Empty until the first type is acquired.
   */
  fenceSlotIds?: string[];
  gameOver: boolean;
  /**
   * Why the map was lost, recorded the moment it was.
   *
   * The reason reaches the SCREEN through a callback fired 700ms later, behind
   * the red flash, so that a player reads it rather than seeing it flash past.
   * That delay makes it invisible to anything that is not a browser: the bot
   * harness saw `gameOver` with no reason at all and every act I loss reported
   * as "(none)", which is the least useful possible answer to "is this map too
   * hard". Set here at the same instant `gameOver` is, so the record does not
   * depend on a timer running.
   */
  failure?: import("@/lib/mapFailure").MapFailure;
  levelComplete: boolean;
  /**
   * Mirror of the React `paused` prop (a modal/menu is up), plus the launcher
   * and boot holds. The loop self-halts on the next frame while set, so physics
   * never advances behind a modal even when the loop was (re)started after the
   * pause effect already ran. The pause effect restarts the loop when this clears.
   */
  paused: boolean;
  /**
   * The board is still behind its boot reveal (BoardBoot): physics is held, as
   * for any pause, but frames keep drawing, because the reveal uncovers them.
   */
  bootHold?: boolean;

  // ── Input / swipe ──────────────────────────────────────────────────────
  /**
   * Player actions waiting to be applied, drained at the top of a frame
   * (lib/net/commands.ts).
   *
   * A pointer handler no longer reaches into this state directly; it queues
   * what the player did and the loop applies it. Solo play queues and drains
   * in the same frame, so nothing about the feel changes; a pair queues one
   * device's actions and the other's, and both drain the same list in the same
   * order, which is the whole of what keeps two boards identical.
   */
  pending?: import("@/lib/net/commands").GameCommand[];
  swipeStart: Vector2 | null;
  swipeRegionId: string | null;
  currentSwipePos: Vector2 | null;
  /**
   * Every sampled point of the drag in progress, oldest first (issue #66).
   *
   * A straight cut only ever needed the two ends, but a bent fence is drawn as
   * the SHAPE of the drag, so the path between them has to survive until the
   * finger lifts. Capped in the move handler: a long slow drag can otherwise
   * sample hundreds of points, and the simplifier only needs enough of them to
   * see the corners.
   */
  swipePath: Vector2[];
  /** Pointer ID that initiated the current swipe. */
  swipePointerId: number | null;
  /** Last completed cut gesture, rendered as a brief fading afterglow (issue #35). */
  swipeTrail: { start: Vector2; end: Vector2; createdAt: number } | null;
  /**
   * Hours of QUALIFIED overtime banked on this map (lib/qualifiedOvertime.ts).
   *
   * The one income that is paid ABOVE the per-map backstop, so it is kept apart
   * from lockBonus rather than folded into it: everything in lockBonus is
   * bounded by the delivery and craft ceilings, and a number that escapes them
   * has to be added after the clamp or it is not escaping anything.
   */
  qualifiedOvertime?: number;
  /** Passes that earned some, for the results line. */
  qualifiedLockCount?: number;
  /**
   * Guardrail shields spent on this map (guardrailFence.ts).
   *
   * On the MAP rather than on the walls: the budget is a property of the map,
   * and the fence that spends it is destroyed by the very hit it forgives.
   */
  guardrailShieldsUsed?: number;
  /** Where the map's Guardrail shield took a hit, for the renderer's ring. */
  guardrailFlash?: { x: number; y: number; startTime: number } | null;
  /**
   * A Redeploy fence being pulled back right now (slingFence.ts).
   *
   * Board state rather than React state: the drag starts on the canvas, from
   * the same pointerdown that would otherwise have started a cut, so there is
   * no overlay to mount and nothing to mount it from. The renderer reads this
   * to draw the stretched band and to ring what the throw would catch.
   */
  slingDrag?: {
    wallId: string;
    start: Vector2;
    current: Vector2;
    pointerId: number;
  } | null;

  /**
   * A mover being driven by hand right now (Control Freak, moverControl.ts).
   *
   * Board state for the same reason slingDrag is: the grab starts on the canvas
   * from the very pointerdown that would otherwise have begun a cut, so there is
   * no overlay to mount and nothing to mount it from.
   *
   * The pointer is written in WORLD space by the input handler and read by the
   * physics step, which is the only thing that converts it into a position on
   * the rail. Input stays dumb about rails; physics stays the only author of
   * where the mover actually is.
   */
  moverDrag?: {
    moverId: string;
    pointerId: number;
    /** Latest pointer position, world space. */
    pointer: Vector2;
    /**
     * railReading at the moment of the grab, minus the rail parameter then. The
     * drive subtracts it so the part of the mover under the finger stays under
     * the finger, instead of the body snapping its centre to the touch point.
     */
    ref: number;
    /** Drive rate ceiling as a multiple of the mover's own speed; 0 = brake only. */
    driveMultiplier: number;
    /** Whether this grab is allowed to derail the mover at its end stop. */
    canDerail: boolean;
    /** Whether releasing this grab fires a bumper snap. */
    canBand: boolean;
    /** ms held against the end stop, for the derail. */
    stopHoldMs: number;
    /** Timestamp of the last frame the hold was counting, for the renderer. */
    derailAt: number;
    /** Whose finger. A grab is exclusive, so a move or release from the other
     *  player is ignored while this one holds it. */
    player: import("@/lib/net/commands").PlayerId;
  } | null;

  /** Control Freak derails left THIS map (refills to moverDerailPerMap each map). */
  moverDerailsRemaining: number;
  /** Control Freak bumper snaps left THIS map (refills to moverBandPerMap each map). */
  moverBandsRemaining: number;

  // ── Timing / loop ──────────────────────────────────────────────────────
  lastTime: number;
  accumulator: number;
  animationId: number;
  gameLoopFn: ((timestamp: number) => void) | null;
  /**
   * WALL-clock timestamp of the last frame the loop body ran, for the
   * watchdog. Wall time on purpose: the question is whether the BROWSER has
   * called the loop lately, which sim time cannot answer (see loopWatchdog).
   * 0 = it has never run, which is a map still being built, not a stall.
   */
  loopFrameAt: number;
  /** How many times the watchdog has had to restart a dead loop this session. */
  loopRestarts: number;
  /** Active-play seconds this level (physics steps only; pause/prompt/menu excluded). */
  activePlaySeconds: number;
  /**
   * Reliability (Sprint Planning): balls move slowed for this many seconds of
   * active play at the map's start (offerPerks.ts). Set per map; 0 or absent = off.
   */
  openingSlowSeconds?: number;
  /** Permafrost: seconds an Ice fence freezes the ball it slows (0 = off). Set at map start. */
  iceFreezeSeconds?: number;
  /**
   * A lock is waiting on bricks: some pocket is the right size to lock its
   * ball but still holds a standing brick, or a slab the win still needs
   * (checkBallWonState). Read when a breakable breaks, to run the lock pass
   * again without a cut.
   */
  brickHeldLocks?: boolean;
  /** A brick broke while a lock was waiting: run the lock pass this frame. */
  brickLockRecheckDue?: boolean;
  /** Crash Barrier: Guardrail shields on top of the fence type's own. Set at map start. */
  guardrailExtraShields?: number;
  /** Tensioned Wire: touches added to a fence type's hit budget. Set at map start. */
  fenceExtraHits?: number;
  /** Hot Reload: throws a Redeploy fence has on top of its one. Set at map start. */
  slingExtraThrows?: number;
  // ── The verb cards (lib/physics/verbCards.ts). Rations set at map start. ──
  /** Breakpoint: traps this map can still set. */
  breakpointsRemaining?: number;
  /** Breakpoint: traps set and not yet tripped. */
  breakpoints?: import("@/lib/physics/verbCards").Breakpoint[];
  /** Breakpoint: where a trap just fired, for the renderer's ring. */
  breakpointTrips?: { x: number; y: number; startTime: number }[];
  /** Stash: where the balls were when the player last pressed the button, until a lost life spends it. */
  stash?: import("@/lib/physics/verbCards").BoardStash | null;
  /** Stash: sim ms the balls were last put back, for the renderer's flash. */
  stashRestoredAt?: number;
  /** Refactor: finished fences this map can still delete. */
  refactorsRemaining?: number;
  /** Merge Conflict: plain balls that collide fuse. */
  ballMerge?: boolean;
  /** Merge Conflict: where two balls just became one, for the renderer. */
  mergeFlashes?: { x: number; y: number; startTime: number }[];
  /** Rate Limiter: wall taps this map can still make. */
  stickyTapsRemaining?: number;
  /** Rate Limiter: the sticky stretches on the board right now. */
  stickyPatches?: import("@/lib/physics/verbCards").StickyPatch[];
  /** activePlaySeconds frozen the first moment the win condition was met (null = not yet). */
  clearedActiveSeconds: number | null;
  /**
   * Remaining space % as the last cut left it, measured BEFORE any lock on that
   * cut drained the board. Lets an all-balls-locked win say whether the size
   * threshold was also met on its own merits, rather than as a side effect of
   * the lock capturing everything.
   */
  percentBeforeLocks?: number;
  /**
   * Current ball displacement multiplier: Scope Creep folded with the map
   * mutator's speed factor (crunch/overclock). 1 = neither active. The trajectory
   * predictor reads this too, so mutator speed changes keep the aim line in sync.
   */
  creepFactor: number;
  /** Last Scope-Creep-only percent pushed to the HUD chip (decoupled from the
   *  mutator factor so the creep chip reads creep alone). -1 = not yet sent. */
  lastCreepPct: number;
  /** Scope Creep tuning, seeded from game-config.yml at init. */
  creepConfig: ScopeCreepConfig;
  /** Active per-map mutator (issue #54), or null. Rolled per map from the run
   *  seed; applied in the physics/scoring layer, not the GameModifiers merge. */
  mapMutator: ActiveMapMutator | null;
  /** This map's authored light (LevelConfig.light). Absent = the normal board. */
  mapLight?: number;
  /** Resolved gravity schedule while a `gravity` mutator is active (issue #77).
   *  Null on every other map. See src/lib/physics/gravity.ts. */
  gravityConfig?: GravityConfig | null;
  /**
   * Behaviour for the four outer walls, in screen space, from the level.
   * Absent on every map that does not author one, and then the board edges
   * reflect the way they always have.
   */
  boardEdges?: BoardEdgeSpecs;
  /** Active per-map objective (issue #55), or null. Optional/non-failing goal
   *  read at clear to award a bonus under the per-map cap (evaluated purely from
   *  existing counters). On a boss map (issue #56) this same field holds the
   *  MANDATORY objective that gates the win. */
  objective: ActiveMapObjective | null;
  /** Boss phase ids already fired this map (issue #56), so each fires once. */
  bossFiredPhases: string[];
  /** Map-beat ids already fired this map (MAP_DESIGN_GUIDELINES.md Turn), so each fires once. */
  firedBeats: string[];
  /** Map-beat ids whose telegraph warning has shown, so each warns once. */
  warnedBeats: string[];
  /**
   * Beats triggered but held back until their telegraph has had its lead time
   * (mapBeats.ts). Due times are in activePlaySeconds, so a pause never eats
   * the warning. Empty on maps whose beats carry no `announce`.
   */
  pendingBeats: { id: string; dueActiveSeconds: number }[];
  /**
   * When each repeating beat (`everySeconds`) next fires, in activePlaySeconds,
   * by beat id. Absent until the first repeat is scheduled.
   */
  beatNextAt?: Record<string, number>;
  /**
   * Rollback blasts a beat has queued (mapBeats.ts), carved by the next
   * destroy pass so the ground they open is settled and painted with the rest.
   */
  pendingRollbacks?: { centre: { x: number; y: number }; radius: number }[];
  /**
   * Blasts from a point that is no breakable: a Payload's, once its fuse has
   * run (physics/payload.ts). Handled by the destroy pass with the bombs: each
   * carves the board, strikes every breakable in reach and throws the balls.
   */
  pendingBlasts?: { centre: { x: number; y: number }; blast: import("@/lib/bombCore").BombBlast; by: string }[];
  /**
   * Which of the four orientations this map was dealt in (0 = as authored).
   *
   * initGame has always picked one and rotated the concrete geometry into it,
   * after which "the rest of the engine never needs to know" (mapRotation.ts).
   * A win clause that names a PLACE is the exception: it is authored text, not
   * geometry, so nothing rotates it and the reader has to. Kept on the state so
   * readWinSnapshot can hand it to every such reader at once.
   */
  mapRotation: MapRotation;
  /**
   * Colored Areas for this map (gate AND bonus), in world space, already
   * rotated (mapRotation). Gate-only consumers filter with gateAreas().
   */
  coloredAreas: ColoredArea[];
  /** Authored gravity wells for this map (issue #77), already map-rotated. */
  gravityWells?: GravityWell[];
  /**
   * Free Fall (Escape Velocity): how hard gravity bends headings this map, as a
   * multiplier on the authored turn rate. 1 = as authored, below 1 = straighter.
   *
   * Copied onto the state from activeModifiers at map init, the same way
   * freezePickups is, because updateBall runs per ball per frame and is handed
   * the game rather than the modifier bundle.
   */
  gravityBendMultiplier?: number;
  /**
   * Bug Squash: percent chance (0..100) that a wall hit sticks the ball, and
   * how long it stays stuck. Copied from the modifiers by createInitialGameData
   * rather than by GameCanvas, so the bot harness plays the same board.
   */
  bugSquashChance: number;
  bugSquashSeconds: number;
  /**
   * Bent fences (#66): corners a drawn cut may keep. 0 = straight cuts only.
   *
   * On the game state rather than read from the modifiers at the two call
   * sites, because BOTH the input handler and the cut PREVIEW have to agree on
   * the shape of the fence: a preview that draws a straight line for a cut that
   * lands bent is worse than no preview.
   */
  bentFenceBends: number;
  /**
   * Space remaining (%) as of the last resolved cut. Undefined until the first
   * one lands, which readers must treat as a full board rather than as zero.
   *
   * Lives on the state because a dormant gravity well wakes on cleared space
   * and is evaluated per ball per frame, deep inside updateBall, where the
   * cut-resolution callbacks that normally carry this number cannot reach.
   */
  spaceRemainingPercent?: number;
  /** Sporadic board tilts: the current turn, mid-ease included (#77). */
  boardTilt?: TiltState;
  /** Per-tier tilt chance, drawn once at map start so it cannot be learned. */
  tiltChance?: number;
  /** Progress tiers whose roll has already happened, so none rolls twice. */
  firedTiltTiers?: number[];
  /** A target ball has been locked inside a GATE Colored Area (the win gate). */
  coloredAreaSatisfied: boolean;
  /**
   * How many TARGET balls are locked inside a gate Colored Area.
   *
   * coloredAreaSatisfied is the same fact as a boolean and stays for the
   * existing callers; the count is what lets a win ask for two balls in one
   * zone, which the boolean made inexpressible.
   */
  coloredAreaTargets?: number;
  /**
   * Locked balls by ball-type id, for a win that names a specific ball.
   *
   * Optional, and read through a default everywhere, because game state is
   * built as a partial literal in a dozen test harnesses and in the canvas: a
   * required accumulator added here is undefined in all of them until each is
   * updated, and the first thing to touch it throws.
   */
  lockedByType?: Record<string, number>;
  /**
   * Where each locked ball was when its pocket closed, for the `splitLocks`
   * win clause. Positions rather than per-side counts: the clause chooses which
   * way and where the board is divided, and the runtime cannot tally against a
   * line it does not know yet.
   */
  lockPoints?: { x: number; y: number }[];
  /** "Wire the Integration" circuit runtime for this map (null = no circuit). */
  circuit: CircuitRuntime | null;
  /** "Deploy Charge" fuses for this map (empty = none). */
  charges: ChargeRuntime[];
  /** "Data Stream" seam for this map (null = none). */
  dataStream: DataStreamRuntime | null;
  /** Cumulative ball-speed multiplier from map-beat speed spikes (1 = none).
   *  Folded into creepFactor each frame like the mutator/ability factors. */
  beatSpeedMult: number;
  // ── Boss ball HUD/fight state (issue #56) ─────────────────────────────────
  /** True while a boss ball is in play (drives the boss banner). */
  bossActive: boolean;
  /** Boss hits remaining (mirrors the boss ball's bossHp). */
  bossHp: number;
  /** Boss starting HP, for the health bar. */
  bossMaxHp: number;
  /** True once the boss's last HP is trapped (the mandatory win gate reads this). */
  bossDefeated: boolean;
  /** Minions the boss has spit this map (capped by the boss config). */
  bossMinionCount: number;
  /** Cron Job: performance.now() of the last auto-freeze (0 = clock not yet started this map). */
  lastAutoFreezeAt: number;

  // ── Chains + phasing (issue #64) ─────────────────────────────────────────
  /** Chains linking ball pairs (boss pair chain + yellow/purple gift chains). */
  chains: ChainState[];
  /** Phasing obstacles toggling solid<->intangible on a cycle. */
  phasingObjects: PhasingObjectState[];

  // ── Layout ─────────────────────────────────────────────────────────────
  screenSize: { width: number; height: number };
  boardRect: BoardRect;

  // ── Visuals ────────────────────────────────────────────────────────────
  backgroundColor: string;
  regionColor: string;

  // ── Scoring / progression ──────────────────────────────────────────────
  wallCount: number;
  /** COMPLETED fences (successful partitions) this map, for the fence budget. */
  completedCuts: number;
  wallShieldsRemaining: number;
  fastestBallId: string | null;

  // ── Push-your-luck ─────────────────────────────────────────────────────
  pushMode: "none" | "prompt" | "pushing";
  /** Win condition met while a lock flash was still playing: the world is held
   *  (render-only, input blocked) until the flash ends, then the prompt opens. */
  pushPromptPending: boolean;
  bestRemainingPercent: number;
  pushStartPercent: number;
  levelClearedTime: number;
  /** performance.now() at which levelComplete was set — anchors the space
   *  bar's fade-out (unlike shimmerStart it is never scheduled in the future). */
  levelCompleteTime?: number;
  /** performance.now() at which the end-of-map debrief begins, after any lock
   *  flashes (0 = inactive); the loop keeps drawing the board until it ends. */
  shimmerStart: number;
  /** Dev/playground: hold the won board, debrief and all, instead of
   *  completing (the loop stops on its last frame). */
  shimmerFrozen: boolean;

  // ── Recovery state ─────────────────────────────────────────────────────
  isRecovering: boolean;
  recoveryEndTime: number;
  initialSamplePoints: Vector2[];

  // ── Frozen ball (post-fence collision) ────────────────────────────────
  frozenBallId: string | null;
  frozenBallVelocity: Vector2 | null;
  frozenBallPosition: Vector2 | null;
  /**
   * When the post-break freeze must be over, on the performance clock.
   *
   * The freeze is lifted by a setTimeout stored in the SHARED shake-timer ref,
   * and several unrelated paths (applyCut, handleGameOver, the canvas cleanup)
   * clear that ref and install callbacks of their own that know nothing about
   * unfreezing. A freeze whose timer is cancelled never lifts, and a ball whose
   * id is still in `frozenBallId` is skipped by the physics entirely - it stops
   * dead in open space and stays there for the rest of the map.
   *
   * So the deadline lives on the game itself and the loop enforces it. The
   * timer stays the normal path; this is the net under it.
   */
  frozenBallReleaseAt: number | null;

  // ── Lock bonus ─────────────────────────────────────────────────────────
  /** This map's base points (level.points), the map's overtime scale. Used to
   *  size overtime pickups proportionately to the map instead of a flat pittance. */
  mapBasePoints: number;
  /** Number of balls locked this level (for lock-bonus multiplier). */
  lockedBallsCount: number;
  lockBonus: number;
  /** What each lock paid, by ball id, for the end-of-map debrief (lib/scoreDebrief.ts). */
  lockPayouts?: Record<string, import("@/types/debrief").LockPayout>;
  /**
   * Bumped whenever a blast carves the map's walls (physics/blastCarve.ts), so
   * renderer caches keyed on the obstacle list rebuild even when the count of
   * obstacles did not change.
   */
  obstacleVersion?: number;
  /** Ids for the pieces a blast leaves of a carved wall. Per map. */
  blastPieceSeq?: number;
  /** A shard bomb's blast (lib/bombCore.ts); null = bomb blasts off (tests, the headless bot). */
  shardBombBlast?: import("@/lib/bombCore").BombBlast | null;
  /** A slab or chest bomb's blast: the same effect, bigger. */
  boxBombBlast?: import("@/lib/bombCore").BombBlast | null;
  /** How long a ball a blast threw takes to ease back to its own speed, seconds. */
  bombBoostSeconds?: number;
  /** The end-of-map debrief, built when the map is won; null until then. */
  debrief?: import("@/types/debrief").ScoreDebrief | null;
  /** Overtime the map paid, set when it is won (the bot reads it; no timer runs there). */
  completedLevelScore?: number;
  /**
   * The DELIVERY share of lockBonus: raw lockMultiplier x lockValue with every
   * quality multiplier stripped off. lockBonus minus this is what the CRAFT
   * axis is scored on (see scoreAxes.ts). Accumulated at lock time because the
   * multipliers sit inside a product and cannot be unpicked afterwards.
   */
  lockDeliveryBonus: number;
  /** Of lockedBallsCount, how many graded SUPERIOR (tight pocket; see
   *  scoring-config.yml lockQuality). */
  superiorLockCount: number;
  /** Of lockBonus, the hours earned by superior locks (for the results split). */
  superiorLockBonus: number;
  /** Locks credited to a Colored Area this map (issue: areas were invisible). */
  zoneLockCount: number;
  /**
   * Hours the SIMULTANEOUS-lock multiplier added, over locking the same balls
   * one at a time. Reported so a multi-lock is distinguishable from the same
   * number of ordinary locks, which it was not: the multiplier is folded into
   * lockBonus long before any screen sees it.
   */
  multiLockBonus: number;
  /** Most balls sealed by a single cut this map (1 when none stacked). */
  multiLockBest: number;
  /** Overtime the Colored Area multipliers ADDED, over the same locks unzoned. */
  zoneLockBonus: number;
  /** Green "money ball" multiplier applied to subsequent locks this map (default 1). */
  moneyMultiplier: number;
  /**
   * Which ball currently holds the board's light, and the handover in flight.
   * Absent until the first frame sets it; a map with no eligible ball (every
   * one still dormant) leaves `ballId` null and the renderer falls back to the
   * monitor. See src/lib/lampBall.ts.
   */
  lamp?: LampState;
  /** ballSpeedMultiplier captured at map init — scales ability speed constants. */
  ballSpeedScale: number;

  // ── Animations ─────────────────────────────────────────────────────────
  assimilations: Map<string, LockFlashState>;
  dissolve: DissolveState | null;

  // ── Bonus cut tracking ─────────────────────────────────────────────────
  /** Cells removed by previous bonus cuts — excluded from wall-adjacency checks
   *  so new cuts don't treat old cut boundaries as real walls to push against. */
  bonusCutCells: Set<string>;

  // ── Lock rule (configurable, from game-config.yml `lock:`) ─────────────
  /** A ball locks when its region is <= this % of the win denominator. */
  lockWinThresholdPercent: number;
  /** The BASE threshold before upgrade bonuses (lockThresholdBonus). Superior
   *  locks grade against this, so widening the lock bar never widens theirs. */
  lockBaseThresholdPercent: number;
  /** A region with <= this many cells always locks its ball, ignoring the %
   *  (0 = disabled). Kills balls bouncing forever in a tiny sliver. */
  lockMinRegionCells: number;

  // ── Fence durability (fence types that wear out) ───────────────────────
  /** Fences whose durability hit 0 this frame, broken after the physics step. */
  pendingWallBreaks: Wall[];

  // ── Pickups (power-up tokens) ──────────────────────────────────────────
  /** Live tokens on the board. */
  pickups: PickupState[];
  /** Spawn/lifetime tuning seeded from game-config.yml; null = disabled this map. */
  pickupConfig: PickupConfig | null;
  /** Curated spawn anchors from map.yml (may be empty). */
  pickupSpots: Vector2[];
  /** game.activePlaySeconds of the last spawn roll. */
  lastPickupRollAt: number;
  /** Seeded-run roll keying (HIGHSCORES.md Phase D): context = "pickups:<map>"
   *  set at map init, index counts rolls so each draws a fresh generator. */
  pickupRollContext: string;
  pickupRollIndex: number;
  /** Overtime hours claimed from tokens this map — paid AFTER the per-map cap. */
  pickupOvertime: number;
  /** Comp Time tokens: hours added to THIS map's overtime cap. */
  pickupCapBonus: number;
  /** Free tap-to-freeze charges (work without the Feature Freeze upgrade). */
  freezeCharges: number;
  /** Free-store-item tokens claimed this map (issue #48): each makes the next
   *  OPEN store's cheapest offer free. Carried out via LevelScoreData. */
  freeShopItems: number;
  /** Every pickup claimed this map (resolved effect + value), for the
   *  level-complete overlay's hold-to-see-what-you-got list. */
  pickupsClaimedLog: { effect: PickupEffect; value: number }[];
  /** Seconds a freeze-charge tap holds (from the claimed token's value). */
  freezeChargeSeconds: number;
  /** Feature Freeze tap-freezes left THIS map (refills to freezeUsesPerMap each
   *  map). Separate from freezeCharges (pickup tokens). */
  freezeUsesRemaining: number;
  /** Cryo Protocol: pickup tokens spawned this map never expire (rendered iced
   *  over). Set from activeModifiers at map init. */
  freezePickups: boolean;
  /** Transient claim/waste markers (culled by updatePickups). */
  pickupFeedback: PickupFeedback[];
  /** Persistent badges left in a lock area for each power-up CLAIMED by a lock
   *  (issue #59): their icon stays put in the pocket for the rest of the map so
   *  you can see what you banked. Reset each map. `bornActiveSeconds` anchors a
   *  brief pop-in on the active-play clock. */
  pickupLockMarkers?: { effect: PickupEffect; x: number; y: number; bornActiveSeconds: number }[];
  /** Short-lived bursts where a white "tappable" ball was tapped away (#57),
   *  for a quick pop-and-vanish. `startTime` is performance.now(). */
  ballPops?: { x: number; y: number; color: string; startTime: number }[];

  // ── Bugs (the flying mini power-ups; types/bugs.ts) ────────────────────
  //
  // A separate list from `pickups` rather than a flag on one, because the two
  // share nothing that matters: a token sits still and is claimed by a fence, a
  // bug flies and is claimed by a ball. Merging them would mean every reader
  // asking which kind it had before it could do anything.
  /** Bugs alive on the board. Absent on a map with bugs switched off. */
  bugs?: BugState[];
  /** Flight/spawn tuning from game-config.yml; null = no bugs this map. */
  bugConfig: BugConfig | null;
  /** Transient squash markers (culled by updateBugs). */
  bugSplats?: BugSplat[];
  /** game.activePlaySeconds of the last spawn roll. */
  lastBugRollAt: number;
  /** Seeded-run roll keying, exactly as the pickup roll does it. */
  bugRollContext: string;
  bugRollIndex: number;
  /** This map's `bugChance` from map.yml, when it states one. */
  bugChanceOverride?: number;
  /**
   * The resolved chance each eligible shard carried a bug when this map was
   * dealt. Kept so the assignment and the admin readout agree about what was
   * rolled, rather than each deriving it from the gate again.
   */
  bugCarryChance?: number;
  /**
   * Playground: spawn only this kind of bug.
   *
   * The pool is weighted and Big Bang Release sits at weight 1, so watching the
   * rarest and most dangerous entry in the catalogue behave correctly would
   * otherwise mean playing until it happened. CLAUDE.md calls that class of
   * thing untestable, and it is right.
   */
  forcedBugEffect?: string;
  /** Every bug squashed this map, and how it ended (see BugSplat.outcome). */
  bugsSquashedLog?: { effect: string; outcome: BugSplat["outcome"] }[];

  // ── Destructible mirrors/movers (Phase 2: black ball) ──────────────────
  /** All mirrors/movers that can be broken by the black ball. */
  destructibles: DestructibleState[];
  /** Destructibles that reached 0 HP this frame, removed after the physics step. */
  pendingDestroys: DestructibleState[];
  /** Active collapse animations (rendered then culled). */
  objectDebris: ObjectDebrisState[];
  /**
   * Pieces knocked off breakables, still on the board (physics/rubble.ts).
   *
   * Deflects balls and nothing else: not in `walls`, not in the space grid,
   * never consulted by a win condition or a reachability check.
   */
  rubble: RubbleChunk[];
  /** Launcher shells mid-dematerialization (rendered then culled). */
  shellShatters: ShellShatterState[];

  // ── Breakable obstacles + stacking (issue #38) ─────────────────────────
  /** Stack/support graph of obstacles, for toppling when a support breaks. */
  stackObjects: StackObject[];
  /** Obstacles currently animating their fall (rendered then culled). */
  fallingObjects: FallingObject[];
  /** Number of break-objective obstacles at level start. */
  objectivesTotal: number;
  /** Number of break-objective obstacles broken so far. */
  objectivesBroken: number;
  /** Bonus overtime hours earned by smashing breakable objects this level. */
  breakBonus: number;
  /**
   * Demolition multiplier (issue #38): starts at 1 and compounds ×1.15 for each
   * destructible smashed this map, scaling the whole pre-cap payout to offset
   * the ship-early time spent breaking things. Optional; treated as 1 if unset.
   */
  breakMultiplier?: number;
  /** True for one frame after a cut "duds" against a breakable structure. */
  lastDudAt: number;
  /** Bouncing loot gems from smashed treasure chests (issue #38; cosmetic). */
  chestLoot?: ChestLoot[];
  /** Ability ids granted by chests this map, for the completion overlay. */
  chestRewardsLog?: string[];
  /**
   * Slow Areas placed this map, in world space. Permanent for the map and
   * cleared with it, which is what distinguishes them from Slow All: one is a
   * placement decision that lasts, the other a timing decision that does not.
   */
  slowAreas?: SlowArea[];
  /**
   * Ability ids the player currently holds a charge of, mirrored from the
   * session each frame. The chest roll needs it to honour the slot cap, and it
   * runs deep inside the physics step where the session's React state cannot
   * reach.
   */
  heldAbilityIds?: string[];
  /** How many DISTINCT abilities may be held at once. */
  abilitySlots?: number;
  /** Slow All ability (#38): active-play second the global slow expires at. */
  abilitySlowUntil?: number;
  /** Slow All ability: creepFactor multiplier while the slow is active (<1). */
  abilitySlowMult?: number;
  /** Fence Overclock ability: active-play second the fence rush expires at. */
  abilityFenceRushUntil?: number;
  /** Fence Overclock: fence-growth-speed multiplier while active (>1 = faster). */
  abilityFenceRushMult?: number;
  /** Fence Shield ability: active-play second growing fences stop taking hits at. */
  abilityFenceShieldUntil?: number;
  /**
   * Territory claimed by the cut that just landed, flashed once and culled.
   *
   * Capturing space is the game's main verb and was the only thing on the board
   * with no reaction at all: the fill simply changed colour on the next redraw.
   * Locking a ball got a flash; claiming the ground around it got nothing.
   */
  claimFlashes?: { contours: Vector2[][]; startTime: number }[];
  /** Transient ability-fired flash/ring bursts (#38); rendered then culled. */
  abilityFx?: AbilityFx[];
  /** A targeted ability (Magnet) armed and awaiting a board tap; else null. Read
   *  by the input handler to consume the next tap as the target point. */
  armedAbility?: string | null;
  /** Where a Magnet was last fired: a fading magnet icon is drawn here (#38). */
  magnetMarker?: { x: number; y: number; startTime: number };
}
