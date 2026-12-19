/**
 * createInitialGameData — pure factory for level initialisation geometry.
 *
 * Builds all stationary world data (board, obstacles, balls, space grid,
 * regions) from a level config and active modifiers.  No React, no DOM.
 *
 * Called by GameCanvas's initGame() which then applies side-effects
 * (canvas repaints, React state setters, etc.) that cannot live here.
 */

import { bombExposeAt, entityHasBomb } from "@/lib/bombCore";
import { normalizeAreaKind } from "@/lib/coloredAreas";
import { entityRise } from "@/lib/objectRise";
import { BendShapeFields, LevelConfig, LevelEntity, LevelMoverEntity, MoverCircleEntity, MoverRectEntity, WallEntity, type GravityWell, type ColoredArea } from "@/types/level";
import { MoverState, buildMoverPolygon, buildRotorOutline, moverBoundRadius } from "@/lib/physics/moverState";
import { GameModifiers, MAX_STARTING_CAPTURE_PERCENT } from "@/hooks/useActiveModifiers";
import { Ball, Region, Vector2, DestructibleState, StackObject, ChainState, PhasingObjectState } from "@/types/game";
import { Polygon } from "@/lib/polygon";
import { placePad, polygonBox, type PadBox } from "@/lib/physics/movingPad";
import { Wall } from "@/lib/wallGeometry";
import { SpaceGrid, GridRegion, resetGridRegionIds } from "@/lib/spaceGrid";
import { resetBugCounters } from "@/lib/physics/bugs";
import {
  vec2Length,
  pointInPolygon,
  polygonBounds,
  polygonCentroid,
  createRectPolygon,
  createPolygonFromShape,
  pointToSegmentDistance,
  lineSegmentIntersection,
} from "@/lib/polygon";
import { createWallsFromPolygon } from "@/lib/wallGeometry";
import {
  createSpaceGrid,
  buildGridLinks,
  findGridRegions,
  isPositionActive,
  CellState,
} from "@/lib/spaceGrid";
import { generateRandomObstacles } from "@/lib/randomObstacles";
import { resolveSlots, PROCEDURAL_MIN_LEVEL } from "@/lib/mapSlots";
import {
  pickMapRotation, rotateEntities, rotateCircuit, rotateCharge, rotateDataStream,
  rotateGravityWell, rotateColoredArea, rotatePoint, MapRotation,
} from "@/lib/mapRotation";
import type { CircuitRuntime, ChargeRuntime, DataStreamRuntime } from "@/types/gameState";
import { decoratePolygon } from "@/lib/obstacleDecorations";
import { entityIsDestructible } from "@/lib/physics/destructibles";
import { bendOutline, bowOutline, hasAngle, hasBend, shapeOutline, turnOutline } from "@/lib/bend";
import { BEARING_VECTOR, isEmptyRule, type ObstacleRule, type ObstacleRuleMap } from "@/lib/physics/obstacleRules";
import { INWARD_FROM_MOUTH, type DeliveryBoxState, type Mouth } from "@/lib/physics/deliveryBox";
import { type LauncherState } from "@/lib/physics/launcher";
import type { BoardEdgeSpecs } from "@/lib/physics/boardEdges";
import { muzzleVector, type LaunchFacing } from "@/lib/launcher";
import { BOUNCER_KICK, BOUNCER_HOURS, BOUNCER_MAX_SPEED_SCALE, type BouncerSpec } from "@/lib/physics/bouncer";
import { inwardMitres, subdivideOutline, type DeformState } from "@/lib/physics/deformable";
import type { PortalSpec } from "@/lib/physics/portal";
import type { CageState } from "@/lib/physics/cage";
import { rotateFenceZones } from "@/lib/mapRotation";
import type { FenceZone } from "@/lib/physics/fenceZones";
import { weldRectToBoard, weldPolygonToBoard, pinnedSidesOf, type PinnedSides } from "@/lib/weldToBoard";
import { armTurnTimer, DEFAULT_TURN_INTERVAL } from "@/lib/physics/turnTimer";
import { armAutoscaler, BOSS_AUTOSCALE_MAX, DEFAULT_AUTOSCALE_MAX } from "@/lib/physics/autoscale";
import { armFeatureFlag } from "@/lib/physics/featureFlag";
import { armPayload } from "@/lib/physics/payload";
import { DEFAULT_PLOW_SPEED_LOSS } from "@/lib/physics/plow";
import { armTrail } from "@/lib/physics/trail";
import {
  getVarietyDecorationConfig,
  applyRectVariation,
  applyCircleVariation,
  applyPolygonVariation,
  resetRunSeed,
  setRunSeed,
} from "@/lib/varietySystem";
import {
  BOARD_WIDTH,
  BOARD_HEIGHT,
} from "@/lib/boardConstants";
import {
  ARENA_MARGIN,
  BASE_BALL_RADIUS,
  BOX_WALL_THICKNESS,
} from "@/lib/gameConstants";
import {
  generateRegionId,
  getRandomDirection,
  resetMapIds,
} from "@/lib/gameUtils";
import { createBallEffectState } from "@/lib/ballEffects";
import { selectBallTypesForMap, getBallType, BallTypeDef, effectiveBallSpeedFactor } from "@/lib/ballTypes";
import { getActiveRuleSet } from "@/lib/cardRules";
import { getActiveRoster, rosterForMap } from "@/lib/roster";
import { applyRungsAtSpawn } from "@/lib/physics/rungs";
import { BIG_BALL_MIN_LEVEL, BIG_BALL_CHANCE, BIG_BALL_RADIUS_SCALE, BIG_BALL_LOCK_BONUS, CHAINED_MIN_LEVEL, CHAINED_CHANCE, canAnchorChain } from "@/lib/ballGifts";
import { makeChain } from "@/lib/physics/chain";
import { clampWeather } from "@/lib/rendering/motes";
import { simNow } from "@/lib/simClock";
import { getRunSeedText, getRunRng, runStream, hashString } from "@/lib/runRng";

/**
 * Build one ball of a given type at a position. Shared by map init and the
 * rainbow ball's timed spit-out so a spawned ball is indistinguishable from an
 * authored one. `speedScale` is the effective ball-speed factor; `radius` the
 * scaled ball radius; `spawnActiveSeconds` anchors any spawn timer (0 at init).
 */
export function createBall(
  type: BallTypeDef,
  position: Vector2,
  speedScale: number,
  radius: number,
  id: string,
  spawnTime: number,
  spawnActiveSeconds: number,
): Ball {
  const dir = getRandomDirection();
  const speed = type.baseSpeed * speedScale;
  const speedRange: [number, number] | undefined = type.speedRange
    ? [type.speedRange[0] * speedScale, type.speedRange[1] * speedScale]
    : undefined;
  const ball: Ball = {
    id,
    position,
    velocity: { x: dir.x * speed, y: dir.y * speed },
    radius,
    speed,
    baseSpeed: speed,
    topSpeed: speed, // flat speed; the danger tint uses an absolute reference
    color: type.color,
    regionId: "", // assigned after regions are created (or inherited by a spawner)
    // Seeded like the heading above it: cosmetic today, but a ball's spin
    // is drawn from the same state two devices must agree on, and one line
    // here is cheaper than finding out later that it was not cosmetic.
    rotation: runStream("ballSpin")() * Math.PI * 2,
    flashIntensity: 0,
    effects: createBallEffectState(),
    state: 'active' as const,
    wonSpinSpeed: 0,
    wonTime: 0,
    assimScale: 1,
    assimColorFade: 0,
    typeId: type.id,
    ability: type.ability,
    lockMultiplier: type.lockMultiplier,
    spawnTime,
    minimumSpeed: type.minimumSpeed * speedScale,
    speedReduction: type.speedReduction !== undefined ? type.speedReduction * speedScale : undefined,
    speedRange,
    lastSpeedStepAt: 0,
    spawnActiveSeconds,
    rainbowSpawnCount: 0,
    attractTurnRate: type.attractTurnRate,
    attractRadius: type.attractRadius,
  };
  // Compass: arm the first turn from the moment the ball enters the map, and
  // seed it per ball so two on one board never turn in lockstep, which would
  // read as one event rather than two independent hazards.
  if (type.ability === "turnTimer") {
    armTurnTimer(
      ball, spawnActiveSeconds,
      type.turnIntervalSeconds ?? DEFAULT_TURN_INTERVAL,
      getRunRng(`turnArm:${ball.id}`),
    );
  }
  // Autoscaler: born at its open-board size; the first cut starts it shrinking.
  if (type.ability === "autoscale") {
    armAutoscaler(ball, type.autoscaleMax);
  }
  // Feature Flag: its blink phased per ball from the run seed.
  if (type.ability === "featureFlag") {
    armFeatureFlag(ball, type.flagOnSeconds, type.flagOffSeconds, getRunRng(`flagArm:${ball.id}`)());
  }
  // Payload: its fuse and its blast, lit when it locks.
  if (type.ability === "payload") {
    armPayload(ball, type.fuseSeconds, type.blastRadius);
  }
  // Plow: the step it loses per brick, scaled as its speed is.
  if (type.ability === "plow") {
    ball.plowSpeedLoss = (type.plowSpeedLoss ?? DEFAULT_PLOW_SPEED_LOSS) * speedScale;
  }
  // Trailblazer: how long its trail stands.
  if (type.ability === "trail") {
    armTrail(ball, type.trailSeconds);
  }
  return ball;
}

// ── Return type ────────────────────────────────────────────────────────────

export interface InitialGameData {
  /**
   * This map's weather, in screen-space world units per second, or absent for
   * still air. Straight from LevelConfig, clamped; read only by the motes.
   */
  weather?: { x: number; y: number };
  walls: Wall[];
  obstaclePolygons: Polygon[];
  /** Pass rules for the obstacles above, keyed by polygon identity. */
  obstacleRules: ObstacleRuleMap;
  /** Delivery boxes: four walls with a membrane mouth, and what each wants. */
  deliveryBoxes: DeliveryBoxState[];
  launchers: LauncherState[];
  bouncers: Map<Polygon, BouncerSpec>;
  /** Authored 3D heights, by polygon identity (LevelEntity.rise). */
  obstacleRise: Map<Polygon, number>;
  deformables: Map<Polygon, DeformState>;
  portals: Map<Polygon, PortalSpec>;
  cages: CageState[];
  /** Fence-speed ground, already rotated into this deal's orientation. */
  fenceZones?: FenceZone[];
  /**
   * Gravity wells, colored areas and pickup anchors, all rotated into this
   * deal's orientation.
   *
   * Returned here rather than left to the caller, and that is a bug fix rather
   * than tidying. GameCanvas was the only place that built them, so they
   * existed in the browser and NOWHERE ELSE: every bot sweep of a map with a
   * well, a gate pocket or a curated token spot was measuring a board that had
   * none of them. Level 15's first sweep reported a clean 12/12 on a map whose
   * two wells were not there.
   *
   * That is the fourth time this shape of bug has turned up (map beats, the
   * end-of-frame passes, the map deadline), and the cure is the same each time:
   * whatever the browser needs, build it where BOTH callers already look.
   */
  gravityWells: GravityWell[];
  coloredAreas: ColoredArea[];
  pickupSpots: Vector2[];
  /** Bug Squash, copied here so the bot harness sticks balls the way the browser does. */
  bugSquashChance: number;
  bugSquashSeconds: number;
  /** Bent fences, here for the same reason: the harness must cut as the browser does. */
  bentFenceBends: number;
  mirrorPolygons: Polygon[];
  boardPolygon: Polygon;
  /**
   * The full-size arena, when a starting capture shrank the board inside it.
   * Drawing only (lib/headStartStrip.ts): the renderer frames this and shades
   * the strip between it and `boardPolygon` as captured ground, so the head
   * start shows. Absent when nothing was trimmed.
   */
  arenaPolygon?: Polygon;
  /** Behaviour for the four outer walls, from the level. Absent on most maps. */
  boardEdges?: BoardEdgeSpecs;
  originalArea: number;
  basePlayableArea: number;
  balls: Ball[];
  movers: MoverState[];
  destructibles: DestructibleState[];
  stackObjects: StackObject[];
  objectivesTotal: number;
  initialSamplePoints: Vector2[];
  spaceGrid: SpaceGrid;
  gridRegions: GridRegion[];
  regions: Region[];
  fastestBallId: string | null;
  // Boss ball (issue #56): seeded when the level has a boss.bossBall.
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  /** Chains + phasing obstacles built for this map (issue #64). */
  chains: ChainState[];
  phasingObjects: PhasingObjectState[];
  /** Which of the four orientations this map was built in (0 = standard). */
  mapRotation: MapRotation;
  /** "Wire the Integration" circuit runtime, or null when the map has none. */
  circuit: CircuitRuntime | null;
  /** "Deploy Charge" fuses for this map (empty when none). */
  charges: ChargeRuntime[];
  /** "Data Stream" seam for this map, or null when none. */
  dataStream: DataStreamRuntime | null;
}

// ── Factory ────────────────────────────────────────────────────────────────

export function createInitialGameData(
  level: LevelConfig,
  levelNumber: number,
  activeModifiers: GameModifiers,
): InitialGameData {
  // A map's ids start from scratch, so the same seed deals the same names
  // whatever else the session has already played. See resetMapIds.
  resetMapIds();
  resetGridRegionIds();
  resetBugCounters();

  const margin = Math.min(BOARD_WIDTH, BOARD_HEIGHT) * ARENA_MARGIN;
  const arenaWidth  = BOARD_WIDTH  - margin * 2;
  const arenaHeight = BOARD_HEIGHT - margin * 2;

  // startingCapturePercent (Onboarding, Equity Grant cert) shrinks the
  // playable arena and counts the trimmed margin as already-captured: the run
  // starts below 100%. computeGameModifiers already clamps this to
  // MAX_STARTING_CAPTURE_PERCENT for every normal gameplay path, so this
  // second clamp is defence in depth rather than the source of truth: this
  // function is also called directly by the bot harness, the Playground
  // preview and hand-built test fixtures, none of which are guaranteed to have
  // gone through that merge. Same constant either way, so the two clamps
  // cannot quietly disagree about where the line is.
  const startingCapture = Math.max(
    0, Math.min(MAX_STARTING_CAPTURE_PERCENT, activeModifiers.startingCapturePercent));

  /**
   * Breaking Change: knock the reduction off an object's authored integrity.
   *
   * Applied here rather than by boosting impact damage, because the upgrade
   * promises FEWER HITS and this is the number that means that: the dent
   * rendering, the fatal-hit shatter and the "about three solid hits" feel all
   * key off it. Never below 1, so nothing becomes unbreakable-by-being-free.
   */
  const hitsReduction = Math.max(0, Math.round(activeModifiers.destructibleHitsReduction ?? 0));
  const integrity = (authored: number) => Math.max(1, Math.round(authored) - hitsReduction);
  const targetRemaining = 100 - startingCapture;
  const scaleFactor  = Math.sqrt(targetRemaining / 100);
  const shrunkWidth  = arenaWidth  * scaleFactor;
  const shrunkHeight = arenaHeight * scaleFactor;
  const centerX = BOARD_WIDTH  / 2;
  const centerY = BOARD_HEIGHT / 2;

  const left   = centerX - shrunkWidth  / 2;
  const top    = centerY - shrunkHeight / 2;
  const right  = centerX + shrunkWidth  / 2;
  const bottom = centerY + shrunkHeight / 2;

  const boardPolygon = createRectPolygon(left, top, right, bottom);
  // The arena as authored, before the trim: what the player is shown the head
  // start was taken OUT of. Square and centred like the board, so no map
  // rotation can move it.
  const arenaPolygon = startingCapture > 0
    ? createRectPolygon(margin, margin, BOARD_WIDTH - margin, BOARD_HEIGHT - margin)
    : undefined;

  // ── Build walls array (board edges → obstacle edges) ───────────────────
  const allWalls: Wall[] = createWallsFromPolygon(boardPolygon, "board");
  const obstaclePolygons: Polygon[] = [];
  // Keyed by polygon identity, not by index: updateBall walks a flat Polygon[]
  // and the phasing system already looks obstacles up this way. A parallel
  // array would be one careless insert from applying the wrong rule.
  const obstacleRules: ObstacleRuleMap = new Map();
  const bouncers = new Map<Polygon, BouncerSpec>();
  const obstacleRise = new Map<Polygon, number>();
  const noteRise = (poly: Polygon, entity: LevelEntity) => {
    const r = entityRise(entity);
    if (r !== undefined) obstacleRise.set(poly, r);
  };
  const deformables = new Map<Polygon, DeformState>();
  const portals = new Map<Polygon, PortalSpec>();
  const cages: CageState[] = [];
  const deliveryBoxes: DeliveryBoxState[] = [];
  const launchers: LauncherState[] = [];
  // Collected in the entity pass and turned into sleeping balls after the
  // roster is built, the same two-stage shape the circuit's terminals use.
  const launcherSpecs: Array<{
    id: string; facing: LaunchFacing; angle?: number; ballType?: string;
    inner: { x: number; y: number; width: number; height: number };
    shell: Polygon[];
  }> = [];
  const reservingBoxes: Array<{ id: string; poly: Polygon }> = [];
  const mirrorPolygons:   Polygon[] = [];
  const destructibles:    DestructibleState[] = [];
  // Non-mirror obstacles participating in the break/topple support graph (#38).
  const obstacleEntities: Array<{ id: string; polygon: Polygon; breakable: boolean; brittle: boolean }> = [];
  // Sealed areas gated by a breakable (issue #38): carved out at init, re-opened
  // when their gate breaks. Paired with their descriptor to record cell indices.
  const sealedAreas: Array<{ destructible: DestructibleState; poly: Polygon }> = [];
  // Phasing obstacles (#64): fade solid<->intangible on a cycle.
  const phasingObjects: PhasingObjectState[] = [];
  let objectivesTotal = 0;

  // Reset run seed for new game/level (consistent variety per run). Seeded
  // (daily) runs pin it per map instead, so obstacle variation is shared by
  // every player on the seed (HIGHSCORES.md Phase D).
  const seedText = getRunSeedText();
  if (seedText !== null) {
    setRunSeed(hashString(`${seedText}::variety:${level.id}`));
  } else {
    resetRunSeed();
  }

  const variety = level.variety ?? 0;

  // Procedural slots (issue #53): from PROCEDURAL_MIN_LEVEL on, a level's `slots`
  // resolve through the run seed into extra entities, so the board varies per run
  // (and is shared per Daily seed). L1-10 stay authored/fixed (teaching cadence).
  const slotEntities =
    level.slots && level.slots.length > 0 && levelNumber >= PROCEDURAL_MIN_LEVEL
      ? resolveSlots(level, getRunRng(`slots:${level.id}`))
      : [];
  // Show the (square) board in one of four orientations. Rotate the concrete
  // authored + slot geometry before random shapes are placed, so everything
  // downstream (walls, obstacles, movers, spawns) lives in the rotated frame.
  // L1-3 stay standard. Pick once; pickup spots reuse `mapRotation` (below).
  const mapRotation: MapRotation = pickMapRotation(level.id, levelNumber, level.neverRotates);
  const authoredEntities = rotateEntities(
    [...(level.entities || []), ...slotEntities],
    mapRotation,
  );

  // "Wire the Integration" circuit (issue #73, rotated into the map's frame).
  // Each terminal boots a dormant ball; the balls + runtime are built below,
  // once the space grid exists (they reserve grid cells while asleep).
  const circuit = level.circuit ? rotateCircuit(level.circuit, mapRotation) : null;

  // "Deploy Charge" fuses (rotated into the map's frame). Each references its
  // target obstacle by id; no grid sealing needed (the target reopens its own
  // footprint through the breakable-destroy path when the charge detonates).
  const charges: ChargeRuntime[] = (level.charges ?? []).map(cfg => {
    const rc = rotateCharge(cfg, mapRotation);
    return {
      fuse: { x: rc.fuse.x, y: rc.fuse.y },
      radius: rc.radius,
      targetId: rc.targetId,
      blastRadius: rc.blastRadius ?? 220,
      delaySeconds: rc.delaySeconds ?? 1.2,
      armedAt: null,
      blown: false,
      announce: rc.announce,
    };
  });

  // "Data Stream" seam (rotated into the map's frame). One harvest flag per
  // seam segment; the mechanic (dataStream.ts) sets them as fences run along it.
  let dataStream: DataStreamRuntime | null = null;
  if (level.dataStream && level.dataStream.path.length >= 2) {
    const rs = rotateDataStream(level.dataStream, mapRotation);
    dataStream = {
      path: rs.path.map(p => ({ x: p.x, y: p.y })),
      width: rs.width,
      reward: { kind: rs.reward.kind, value: rs.reward.value },
      harvested: new Array(rs.path.length - 1).fill(false),
      freezeProgress: 0,
      announce: rs.announce,
    };
  }

  const randomObstacles = generateRandomObstacles(
    level.randomShapes ?? 20,
    authoredEntities, // random shapes avoid both fixed and slot-resolved entities
    // Ordinary balls need no avoidance: they are placed AFTER the obstacles, in
    // whatever open space is left. A circuit's sleepers are the exception and
    // the reason this is not an empty list - their positions are AUTHORED on the
    // map and fixed before anything random is rolled, so a decoration is free to
    // land on top of one. A sleeper inside a wall cannot be woken, and the space
    // it reserves cannot be cleared, which makes the map unwinnable with nothing
    // on screen to explain why.
    circuit?.terminals.map(t => ({ startX: t.ball.x, startY: t.ball.y })) ?? [],
    getRunRng(`obstacles:${level.id}`),
  );
  const allEntities = [...authoredEntities, ...randomObstacles];

  if (allEntities.length > 0) {
    let obstacleIndex = 0;
    for (const entity of allEntities) {
      if (entity.kind === "launcher") {
        // THREE walls, not four: the side named by `facing` is left open so the
        // balls can leave. Otherwise identical to a delivery box, deliberately -
        // a barrel and a box are the same construction with a different missing
        // side. The shell only lasts until the barrel is empty: once the last
        // ball has left it dematerializes (physics/launcherShell.ts) and the
        // ground it stood on is ordinary floor.
        const T = BOX_WALL_THICKNESS;
        const { x, y, width: w, height: h } = entity;
        const sides: Array<{ side: LaunchFacing; poly: Polygon }> = [
          { side: "up",    poly: createRectPolygon(x,         y,         x + w,     y + T) },
          { side: "down",  poly: createRectPolygon(x,         y + h - T, x + w,     y + h) },
          { side: "left",  poly: createRectPolygon(x,         y,         x + T,     y + h) },
          { side: "right", poly: createRectPolygon(x + w - T, y,         x + w,     y + h) },
        ];
        // The whole barrel turns as one piece, about the barrel's centre rather
        // than each wall's own centre - turnOutline pivots on the bounds it is
        // given, so rotating the sides individually would spin three small
        // rects in place and leave the cup in pieces.
        const cx = x + w / 2, cy = y + h / 2;
        const turn = hasAngle(entity.angle) ? (entity.angle! * Math.PI) / 180 : 0;
        const spin = (poly: Polygon): Polygon => {
          if (!turn) return poly;
          const cos = Math.cos(turn), sin = Math.sin(turn);
          return {
            ...poly,
            vertices: poly.vertices.map(v => {
              const dx = v.x - cx, dy = v.y - cy;
              return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
            }),
          };
        };
        const shell: Polygon[] = [];
        for (const { side, poly } of sides) {
          if (side === entity.facing) continue; // the muzzle
          const turned = spin(poly);
          obstaclePolygons.push(turned);
          noteRise(turned, entity);
          shell.push(turned);
          allWalls.push(...createWallsFromPolygon(turned, `launcher-${entity.id}-${side}`, false));
        }
        launcherSpecs.push({
          id: entity.id,
          facing: entity.facing,
          angle: entity.angle,
          ballType: entity.ballType,
          shell,
          // Kept axis-aligned and un-turned on purpose: it is the barrel's own
          // frame, and every consumer (the ball stack, the band, the muzzle
          // vector) turns it by the same angle when it needs world coordinates.
          // Two independently-rotated copies of one rectangle is exactly how the
          // band would come to sit somewhere the balls are not.
          inner: { x: x + T, y: y + T, width: w - 2 * T, height: h - 2 * T },
        });
        continue;
      }
      if (entity.kind === "cage") {
        // FOUR walls, unlike the launcher's three: a cage has a mouth rather
        // than a missing side, and the mouth is a wall that comes and goes. It
        // is registered as a phasing object so tangibility and appearance come
        // from the one field both collision systems and both renderers already
        // read - see physics/cage.ts on why it may not decide for itself.
        const T = BOX_WALL_THICKNESS;
        const { x, y, width: w, height: h } = entity;
        const sides: Array<{ side: LaunchFacing; poly: Polygon }> = [
          { side: "up",    poly: createRectPolygon(x,         y,         x + w,     y + T) },
          { side: "down",  poly: createRectPolygon(x,         y + h - T, x + w,     y + h) },
          { side: "left",  poly: createRectPolygon(x,         y,         x + T,     y + h) },
          { side: "right", poly: createRectPolygon(x + w - T, y,         x + w,     y + h) },
        ];
        const mouthId = `${entity.id}-mouth`;
        for (const { side, poly } of sides) {
          obstaclePolygons.push(poly);
          noteRise(poly, entity);
          const walls = createWallsFromPolygon(
            poly, side === entity.facing ? `obstacle-${mouthId}` : `cage-${entity.id}-${side}`, false,
          );
          if (side === entity.facing) {
            phasingObjects.push({
              id: mouthId,
              polygon: poly,
              wallIds: walls.map(wl => wl.id),
              startedAt: 0,
              cycleSeconds: 0,
              // Starts OPEN, so a cage is somewhere a ball can wander into
              // rather than a sealed box nothing can ever enter.
              phase: 'out',
              alpha: 0,
              cageOf: entity.id,
            });
          }
          allWalls.push(...walls);
        }
        cages.push({
          id: entity.id,
          inner: { x: x + T, y: y + T, width: w - 2 * T, height: h - 2 * T },
          mouthId,
          holdSeconds: Number.isFinite(entity.holdSeconds) && (entity.holdSeconds as number) > 0
            ? (entity.holdSeconds as number) : 12,
        });
        continue;
      }
      if (entity.kind === "box") {
        // Four walls around the rect, one of them a membrane. Built here rather
        // than authored as four entities so a box is one thing a designer moves
        // and one thing a lint can check; the sides are ordinary walls, so
        // fences stop against them exactly as they would against anything else.
        const T = BOX_WALL_THICKNESS;
        const { x, y, width: w, height: h } = entity;
        const sides: Array<{ side: Mouth; poly: Polygon }> = [
          { side: "up",    poly: createRectPolygon(x,         y,         x + w,     y + T) },
          { side: "down",  poly: createRectPolygon(x,         y + h - T, x + w,     y + h) },
          { side: "left",  poly: createRectPolygon(x,         y,         x + T,     y + h) },
          { side: "right", poly: createRectPolygon(x + w - T, y,         x + w,     y + h) },
        ];
        for (const { side, poly } of sides) {
          obstaclePolygons.push(poly);
          noteRise(poly, entity);
          const walls = createWallsFromPolygon(poly, `box-${entity.id}-${side}`, false);
          if (side === entity.mouth) {
            // The mouth admits balls travelling INTO the box: a lid on top is
            // crossed by a ball moving down.
            const rule: ObstacleRule = { oneWay: INWARD_FROM_MOUTH[entity.mouth] };
            obstacleRules.set(poly, rule);
            for (const wl of walls) wl.passRule = rule;
          }
          allWalls.push(...walls);
        }
        if (entity.reserves) reservingBoxes.push({ id: entity.id, poly: createRectPolygon(x + T, y + T, x + w - T, y + h - T) });
        deliveryBoxes.push({
          id: entity.id,
          inner: { x: x + T, y: y + T, width: w - 2 * T, height: h - 2 * T },
          mouth: entity.mouth,
          capacity: Math.max(1, Math.round(entity.capacity)),
          delivered: 0,
          reservedCells: [],
        });
        continue;
      }
      if (entity.kind === "wall") {
        const isMirror = !!entity.mirror;
        let basePolygon: Polygon;
        // Which sides this obstacle was authored against, carried past the
        // decoration pass so it can be pulled back onto them.
        let pinned: PinnedSides | null = null;

        if (entity.shape === "rect") {
          if (isMirror) {
            basePolygon = createPolygonFromShape("rect", {
              x: entity.x, y: entity.y,
              width: entity.width, height: entity.height,
            });
          } else {
            const jittered = applyRectVariation(
              entity.x, entity.y, entity.width, entity.height,
              variety, level.id, entity.id,
            );
            // Variety jitters width and height around the CENTRE, so an edge
            // authored flush against the play boundary drifts off it and leaves
            // a sliver of board between the obstacle and the frame. Re-pin the
            // edges that were placed on the wall on purpose; the variation is
            // absorbed by the opposite side instead.
            const authoredRect = {
              x: entity.x, y: entity.y, width: entity.width, height: entity.height,
            };
            pinned = pinnedSidesOf(authoredRect, left, right);
            const varied = weldRectToBoard(authoredRect, jittered, left, right);
            basePolygon = createPolygonFromShape("rect", {
              x: varied.x, y: varied.y,
              width: varied.width, height: varied.height,
            });
          }
        } else if (entity.shape === "polygon") {
          if (isMirror) {
            basePolygon = { vertices: entity.points.map(([x, y]) => ({ x, y })) };
          } else {
            const variedVertices = applyPolygonVariation(
              entity.points.map(([x, y]) => ({ x, y })),
              variety, level.id, entity.id,
            );
            basePolygon = { vertices: variedVertices };
          }
        } else if (entity.shape === "circle") {
          const radius = isMirror
            ? entity.radius
            : applyCircleVariation(entity.radius, variety, level.id, entity.id);
          const numSides = 64;
          const vertices: { x: number; y: number }[] = [];
          for (let i = 0; i < numSides; i++) {
            const angle = (i / numSides) * Math.PI * 2;
            vertices.push({
              x: entity.cx + Math.cos(angle) * radius,
              y: entity.cy + Math.sin(angle) * radius,
            });
          }
          basePolygon = { vertices };
        } else {
          continue;
        }

        // Edge curves are indexed against the AUTHORED points, so they are
        // applied here, before decoration adds vertices of its own. The
        // whole-object bow waits until after (see below).
        const bendFields: BendShapeFields = entity;
        if (bendFields.curves?.some(c => !!c)) {
          basePolygon = { vertices: shapeOutline(basePolygon.vertices, bendFields.curves) };
        }

        let obstaclePolygon: Polygon;
        if (isMirror) {
          obstaclePolygon = basePolygon;
        } else {
          const decorationConfig = getVarietyDecorationConfig(
            variety, level.id, entity.id, obstacleIndex,
          );
          obstaclePolygon = variety > 0
            ? decoratePolygon(basePolygon, decorationConfig)
            : basePolygon;
          // Decoration displaces the outline after the rect was welded, which
          // put a flush bar back off the wall by about three units. Pull the
          // authored-against sides home again.
          if (pinned) {
            obstaclePolygon = {
              ...obstaclePolygon,
              vertices: weldPolygonToBoard(obstaclePolygon.vertices, pinned, left, right),
            };
          }
        }

        // The bow goes last: it subdivides the outline down to ~9 units, and
        // decoratePolygon skips any edge under 20, so bowing earlier would
        // leave every bent wall silently undecorated. Applied to mirrors too -
        // they skip variety, not geometry.
        if (bendFields.bend) {
          obstaclePolygon = {
            ...obstaclePolygon,
            vertices: bowOutline(obstaclePolygon.vertices, bendFields.bend, bendFields.bendAxis),
          };
        }
        // The turn goes after the bow: a bend runs along the shape's own long
        // axis, so bending then turning gives "a bent bar, turned". Turning
        // first would re-aim the bow every time the angle was nudged.
        if (hasAngle(bendFields.angle)) {
          obstaclePolygon = {
            ...obstaclePolygon,
            vertices: turnOutline(obstaclePolygon.vertices, bendFields.angle),
          };
        }
        obstacleIndex++;

        if (isMirror) {
          mirrorPolygons.push(obstaclePolygon);
          // Mirrors can be broken by the black ball (Phase 2).
          destructibles.push({
            id: entity.id,
            kind: 'mirror',
            hits: 0,
            maxHits: integrity(3),
            lastHitAt: 0,
            destroyed: false,
            mirrorPolygon: obstaclePolygon,
          });
        }
        // A deformable's outline is resampled BEFORE anything is built from
        // it, so the polygon, the edge walls and the space grid are all made
        // from one shape. A rectangle has four corners and a dent moves
        // vertices, so an unresampled 300-unit bar would take a hit in its
        // middle and show nothing. See DENT_RESOLUTION.
        if ((entity as WallEntity).deformable) {
          obstaclePolygon = {
            ...obstaclePolygon,
            vertices: subdivideOutline(obstaclePolygon.vertices),
          };
        }
        obstaclePolygons.push(obstaclePolygon);
        noteRise(obstaclePolygon, entity);
        // One-way membranes and ball-type gates. Recorded only when they say
        // something, so an ordinary wall costs nothing and the map stays empty
        // of no-op entries.
        const rule: ObstacleRule = {
          ...(entity.oneWay ? { oneWay: entity.oneWay } : {}),
          ...(entity.passTypes?.length ? { passTypes: entity.passTypes } : {}),
        };
        const obstacleWalls = createWallsFromPolygon(obstaclePolygon, `obstacle-${entity.id}`, isMirror);
        // A brittle brick's edges bounce balls and nothing else (wallGeometry.ts).
        if ((entity as WallEntity).brittle === true) {
          for (const w of obstacleWalls) w.brittle = true;
        }
        if (!isEmptyRule(rule)) {
          obstacleRules.set(obstaclePolygon, rule);
          // The SAME object on both, so a future edit cannot update one path
          // and leave the other solid.
          for (const w of obstacleWalls) w.passRule = rule;
        }
        // Portal. Registered on the polygon and every edge wall like the bouncer,
        // but for the opposite purpose: the wall path skips the collision
        // entirely for balls, so they pass through rather than bounce. Fences
        // still stop at it, which is what makes it a hole you cannot cover.
        if ((entity as WallEntity).portal) {
          const pb = polygonBounds(obstaclePolygon);
          const spec: PortalSpec = {
            id: entity.id,
            link: (entity as WallEntity).portal as string,
            centre: { x: (pb.minX + pb.maxX) / 2, y: (pb.minY + pb.maxY) / 2 },
            radius: Math.min(pb.maxX - pb.minX, pb.maxY - pb.minY) / 2,
          };
          portals.set(obstaclePolygon, spec);
          for (const w of obstacleWalls) w.portal = spec;
        }
        // Pop bumper. Registered on the polygon AND on every edge wall, and for
        // the same reason the rule above is: an obstacle sits in both collision
        // systems, so a kick honoured in only one gives a solid that fires from
        // its face and is inert at its edges.
        if ((entity as WallEntity).bouncer) {
          const we = entity as WallEntity;
          const ob = polygonBounds(obstaclePolygon);
          const spec: BouncerSpec = {
            id: entity.id,
            // Bounds centre, not the authored cx/cy: the polygon is what the
            // ball actually hits, and it may have been bowed and turned since.
            centre: { x: (ob.minX + ob.maxX) / 2, y: (ob.minY + ob.maxY) / 2 },
            kick: Number.isFinite(we.bounceKick) && (we.bounceKick as number) > 0
              ? (we.bounceKick as number) : BOUNCER_KICK,
            maxSpeedScale: Number.isFinite(we.bounceMaxSpeedScale) && (we.bounceMaxSpeedScale as number) > 0
              ? (we.bounceMaxSpeedScale as number) : BOUNCER_MAX_SPEED_SCALE,
            hours: Number.isFinite(we.bounceHours) && (we.bounceHours as number) >= 0
              ? Math.round(we.bounceHours as number) : BOUNCER_HOURS,
            // Floored at 1: maxHours is a divisor in the renderer's gauge, and
            // a bumper authored with an empty bank should read as spent rather
            // than as a shape with no gauge at all.
            maxHours: Math.max(1, Number.isFinite(we.bounceHours) && (we.bounceHours as number) >= 0
              ? Math.round(we.bounceHours as number) : BOUNCER_HOURS),
            ...(we.bounceBearing ? { bearing: we.bounceBearing } : {}),
            ...(we.bounceBrake ? { brake: true } : {}),
          };
          bouncers.set(obstaclePolygon, spec);
          for (const w of obstacleWalls) w.bouncer = spec;
        }

        // DEFORMABLE: a wall that dents and taxes rather than breaking. The
        // state is put on the polygon AND on every edge wall, exactly as the
        // bouncer's is and for the same reason - the resolver walks both, and a
        // dent recorded in only one of them is a wall that deforms at its face
        // and stays pristine at its edges.
        if ((entity as WallEntity).deformable) {
          const state: DeformState = {
            id: entity.id,
            original: obstaclePolygon.vertices.map(v => ({ x: v.x, y: v.y })),
            polygon: obstaclePolygon,
            walls: obstacleWalls,
            // Degenerate outline -> every direction is (0,0), so the wall taxes
            // balls and never visibly moves. Better than throwing at load, and
            // it cannot happen to a shape the editor can draw.
            inward: inwardMitres(obstaclePolygon.vertices)
              ?? obstaclePolygon.vertices.map(() => ({ x: 0, y: 0 })),
            dents: [],
            totalDepth: 0,
          };
          deformables.set(obstaclePolygon, state);
          for (const w of obstacleWalls) w.deformable = state;
        }
        allWalls.push(...obstacleWalls);

        // Phasing obstacle (#64): register it so the phasing tick can toggle its
        // collision + fire the phase-out shockwave. It stays a normal obstacle
        // (polygon + edge walls); the tick just skips it while phased out.
        // A LATCH rides the phasing system without cycling: `phase`/`alpha` is
        // already the one source of truth for both tangibility and how the
        // object is drawn, so a latch gets ball collision, fence collision and
        // both renderers for free rather than teaching all of them a new idea.
        if (Number.isFinite((entity as WallEntity).latchAfter)) {
          const we = entity as WallEntity;
          phasingObjects.push({
            id: entity.id,
            polygon: obstaclePolygon,
            wallIds: obstacleWalls.map(w => w.id),
            startedAt: 0,
            cycleSeconds: 0,
            phase: 'in',
            alpha: 1,
            latchAfter: Math.max(1, Math.round(we.latchAfter as number)),
            latchOn: we.latchOn ?? 'locks',
          });
        }
        if ((entity as WallEntity).isPhasing) {
          phasingObjects.push({
            id: entity.id,
            polygon: obstaclePolygon,
            wallIds: obstacleWalls.map(w => w.id),
            startedAt: 0,
            cycleSeconds: Math.max(2, (entity as WallEntity).phaseCycleSeconds ?? 10),
            phase: "in",
            alpha: 1,
          });
        }

        // Breakable obstacles + stack graph (issue #38). Mirrors are handled by
        // the #37 path above and don't participate in break-stacks.
        if (!isMirror) {
          // A treasure chest is a breakable too, even if `breakable` is
          // omitted, and so is a brittle brick: both flags describe HOW it
          // breaks. The rule is entityIsDestructible's, not this line's, so
          // everything that asks the question gets the same answer.
          const isBreakable = entityIsDestructible(entity);
          obstacleEntities.push({
            id: entity.id, polygon: obstaclePolygon, breakable: isBreakable,
            brittle: (entity as WallEntity).brittle === true,
          });
          if (isBreakable) {
            const maxHits = integrity(entity.hitsToBreak ?? 3);
            const bomb = entityHasBomb(entity as WallEntity);
            const dest: DestructibleState = {
              id: entity.id,
              kind: 'breakable',
              hits: 0,
              maxHits,
              lastHitAt: 0,
              destroyed: false,
              obstaclePolygon,
              objective: !!entity.objective,
              brittle: !!entity.brittle,
              fenceStyle: !!entity.fence,
              chest: !!entity.chest,
              chestRewards: entity.chestRewards,
              // The brick types (physics/brickTypes.ts): regrows, hatches.
              ...(Number.isFinite(entity.regrow) && (entity.regrow as number) > 0 ? { regrowSeconds: entity.regrow } : {}),
              ...(entity.hatch ? { hatch: entity.hatch } : {}),
              // The hull round the bomb (lib/bombCore.ts). A one-hit box has no
              // hull to chip: its bomb shows from the start.
              ...(bomb ? { bomb: true, bombExposeAt: bombExposeAt(maxHits), bombExposed: bombExposeAt(maxHits) <= 0 } : {}),
            };
            destructibles.push(dest);
            if (entity.objective) objectivesTotal++;
            if (entity.reveals) {
              const r = entity.reveals;
              sealedAreas.push({ destructible: dest, poly: createRectPolygon(r.x, r.y, r.x + r.width, r.y + r.height) });
            }
          }
        }
      }
    }
  }

  // ── Ball placement helpers ─────────────────────────────────────────────

  const bounds   = polygonBounds(boardPolygon);
  const rWidth   = bounds.maxX - bounds.minX;
  const rHeight  = bounds.maxY - bounds.minY;
  const centroid = polygonCentroid(boardPolygon);

  // The fortress of a boss with a Core: the box round every breakable on the
  // map (isBallPositionValid keeps spawns out of it).
  const fortress = level.boss?.core
    ? destructibles
      .filter(d => d.kind === "breakable" && d.obstaclePolygon)
      .map(d => polygonBounds(d.obstaclePolygon!))
      .reduce<{ minX: number; minY: number; maxX: number; maxY: number } | null>((box, b) => box === null ? { ...b } : {
        minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY),
        maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY),
      }, null)
    : null;

  const isBallPositionValid = (pos: Vector2, radius: number): boolean => {
    const safeRadius = radius + 5;

    if (!pointInPolygon(pos, boardPolygon)) return false;

    const numPerimeterChecks = 16;
    for (let i = 0; i < numPerimeterChecks; i++) {
      const angle = (i / numPerimeterChecks) * Math.PI * 2;
      const p = { x: pos.x + Math.cos(angle) * safeRadius, y: pos.y + Math.sin(angle) * safeRadius };
      if (!pointInPolygon(p, boardPolygon)) return false;
    }

    // Never spawn inside a sealed (locked) area.
    for (const sealed of sealedAreas) {
      if (pointInPolygon(pos, sealed.poly)) return false;
    }

    for (const obstacle of obstaclePolygons) {
      if (pointInPolygon(pos, obstacle)) return false;

      for (let i = 0; i < numPerimeterChecks; i++) {
        const angle = (i / numPerimeterChecks) * Math.PI * 2;
        const p = { x: pos.x + Math.cos(angle) * safeRadius, y: pos.y + Math.sin(angle) * safeRadius };
        if (pointInPolygon(p, obstacle)) return false;
      }

      const obsBounds = polygonBounds(obstacle);
      if (pos.x + safeRadius > obsBounds.minX &&
          pos.x - safeRadius < obsBounds.maxX &&
          pos.y + safeRadius > obsBounds.minY &&
          pos.y - safeRadius < obsBounds.maxY) {
        for (let i = 0; i < obstacle.vertices.length; i++) {
          const v1 = obstacle.vertices[i];
          const v2 = obstacle.vertices[(i + 1) % obstacle.vertices.length];
          if (pointToSegmentDistance(pos, v1, v2) < safeRadius) return false;
        }
      }
    }

    if (pos.x - safeRadius < left  || pos.x + safeRadius > right ||
        pos.y - safeRadius < top   || pos.y + safeRadius > bottom) {
      return false;
    }

    // A Legacy System (BOSS_PLAN.md): never inside the fortress. Balls start
    // near the middle of the board and the fortress stands there, so a ball
    // began beside the Core on many deals, inside the Shell, with half the
    // fight already won. The box is every breakable's, the Core's Shell
    // included; the ground round it is the player's to start on.
    if (fortress &&
        pos.x + safeRadius > fortress.minX && pos.x - safeRadius < fortress.maxX &&
        pos.y + safeRadius > fortress.minY && pos.y - safeRadius < fortress.maxY) {
      return false;
    }

    return true;
  };

  const findValidSpawnPosition = (ballRadius: number): Vector2 => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const spawnRoll = runStream("spawnPosition");
      const spreadFactor = Math.min(0.8, 0.3 + (attempt / 300) * 0.5);
      const pos = {
        // Seeded: WHERE the balls start is most of what makes one deal
        // different from another, so it is the first thing a shared seed has
        // to pin down.
        x: centroid.x + (spawnRoll() - 0.5) * rWidth  * spreadFactor,
        y: centroid.y + (spawnRoll() - 0.5) * rHeight * spreadFactor,
      };
      if (isBallPositionValid(pos, ballRadius)) return pos;
    }

    // Grid search fallback
    const gridStep = ballRadius * 2;
    for (let x = left + ballRadius + 10; x < right - ballRadius - 10; x += gridStep) {
      for (let y = top + ballRadius + 10; y < bottom - ballRadius - 10; y += gridStep) {
        const pos = { x, y };
        if (isBallPositionValid(pos, ballRadius)) return pos;
      }
    }

    console.warn("Could not find valid spawn position for ball, using centroid as fallback");
    return { ...centroid };
  };

  // ── Create balls ───────────────────────────────────────────────────────
  // Issue #37: the game (not the map) decides which balls to use. The map only
  // supplies a maximum; the ball TYPES are chosen deterministically from those
  // eligible at this level. Speeds are flat (literal base-speed × the upgrade
  // multiplier) — no per-level scaling, no per-cut acceleration ramp.

  // Floor the low end so a slow-stacked run never spawns balls below
  // MIN_BALL_SPEED_FACTOR of normal (issue #42); >1 (Crunch Time and the like)
  // is unaffected.
  // The map's own tempo, multiplied OUTSIDE the upgrade floor: the floor stops a
  // stacked slow build halving a ball, and it should mean half of what THIS map
  // spawns at rather than half of some other map's speed.
  const levelSpeedScale = level.ballSpeedScale ?? 1;
  const speedScale = levelSpeedScale
    * effectiveBallSpeedFactor(activeModifiers.ballSpeedMultiplier, 1);
  const maxBalls   = level.maxBalls ?? level.balls?.length ?? 1;
  // Admin override (Playground): when `ballTypeIds` is provided, spawn exactly
  // those types — even an empty list, which means "no balls". Only when the
  // field is absent do we fall back to the normal deterministic selection.
  let selectedTypes: BallTypeDef[];
  // The tree (lib/roster.ts): the map brings no balls. The player's roster
  // spawns, every ball as the catalogue's red with its rungs on it, and the
  // map's maxBalls is a cap on the roster rather than a count of its own. An
  // authored ballTypeIds (the archive's launcher maps have one) is a count
  // of the map's own balls, so under the tree it is set aside like the rest;
  // the Playground's Balls picker reaches the board by leaving the tree.
  const treeRoster = getActiveRuleSet() === "tree"
    ? rosterForMap(getActiveRoster(), level.maxBalls)
    : null;
  if (treeRoster) {
    const red = getBallType("red");
    selectedTypes = red ? treeRoster.map(() => red) : [];
  } else if (level.ballTypeIds !== undefined) {
    selectedTypes = level.ballTypeIds.map(id => getBallType(id)).filter((t): t is BallTypeDef => !!t);
  } else {
    selectedTypes = selectBallTypesForMap(level.id, levelNumber, maxBalls);
  }
  /**
   * Load Balancer: the map's fastest ball TYPE, and only that one, is slowed.
   *
   * Picked by base speed rather than by whichever ball is quickest right now,
   * which would be a feedback loop - slow the leader, it stops being the
   * leader, it speeds back up, forever. Base speed belongs to the type, so the
   * target is settled the moment the map is dealt and stays settled.
   *
   * Ties go to the first, which is deterministic because selectBallTypesForMap
   * is. Two balls of the same type means the FIRST is the marked one; slowing
   * both would double an upgrade the card sells as singular.
   *
   * This is also why the line is gated behind Runtime Optimisation rather than
   * sold at level 1: level 1 spawns exactly one ball, so "the fastest" would be
   * "the only", and a 20% cut to it dwarfs Runtime Optimisation's flat 5%.
   * From level 2 there is a second ball and it becomes a real trade.
   */
  const slowPct = Math.max(0, activeModifiers.fastestBallSlowPercent ?? 0);
  let fastestIdx = -1;
  if (slowPct > 0 && selectedTypes.length > 0) {
    let best = -Infinity;
    selectedTypes.forEach((t, i) => {
      if (t.baseSpeed > best) { best = t.baseSpeed; fastestIdx = i; }
    });
  }
  /** The speed factor for ball `i`, with the Load Balancer cut if it is the one. */
  const scaleFor = (i: number): number => (
    i === fastestIdx
      // Floored the same way the global factor is: a stacked slow build must
      // not put a ball under half its normal speed (issue #42).
      ? levelSpeedScale
        * effectiveBallSpeedFactor(activeModifiers.ballSpeedMultiplier * (1 - slowPct / 100), 1)
      : speedScale
  );

  const spawnTime  = simNow();

  // Keep spawned balls from overlapping each other (findValidSpawnPosition only
  // avoids walls/obstacles, not other balls).
  const placed: Vector2[] = [];
  const findSpacedSpawn = (radius: number): Vector2 => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const p = findValidSpawnPosition(radius);
      if (placed.every(q => Math.hypot(p.x - q.x, p.y - q.y) > radius * 3)) {
        placed.push(p);
        return p;
      }
    }
    const p = findValidSpawnPosition(radius);
    placed.push(p);
    return p;
  };

  // A chain must never be born already snagged on an object (#70). The rope
  // drapes over solid obstacles, so if the straight tether between the two
  // balls crosses (or ends inside) any obstacle at creation the pair spawns
  // permanently stuck. This returns true only when that segment is clear of
  // every obstacle (mirrors are in obstaclePolygons too, so they're covered).
  const chainSegmentClear = (a: Vector2, b: Vector2): boolean => {
    for (const obstacle of obstaclePolygons) {
      const v = obstacle.vertices;
      for (let i = 0; i < v.length; i++) {
        if (lineSegmentIntersection(a, b, v[i], v[(i + 1) % v.length])) return false;
      }
      if (pointInPolygon(a, obstacle) || pointInPolygon(b, obstacle)) return false;
    }
    return true;
  };

  const ballRadius = BASE_BALL_RADIUS * activeModifiers.ballSizeMultiplier;
  // Big-ball gift (#64): from L11 each ball has a 5% chance to spawn enlarged
  // (~1.3x, harder to fence, worth a touch more on lock). Seeded per map so
  // Daily runs share it. Rolled BEFORE placement so the spacing uses its radius.
  const enlargeRng = getRunRng(`enlarge:${level.id}`);
  const balls: Ball[] = selectedTypes.map((type, i) => {
    const enlarged = levelNumber >= BIG_BALL_MIN_LEVEL && enlargeRng() < BIG_BALL_CHANCE;
    const r = enlarged ? ballRadius * BIG_BALL_RADIUS_SCALE : ballRadius;
    // An Autoscaler is born at its open-board size, so it is spaced at that size.
    const spacing = type.ability === "autoscale" ? r * (type.autoscaleMax ?? DEFAULT_AUTOSCALE_MAX) : r;
    const ball = createBall(type, findSpacedSpawn(spacing), scaleFor(i), r, `${type.id}-${i}`, spawnTime, 0);
    if (enlarged) {
      ball.enlarged = true;
      ball.lockMultiplier = ball.lockMultiplier + BIG_BALL_LOCK_BONUS;
    }
    // A roster ball wears its slot and its rungs (lib/roster.ts). Its id is
    // the slot's, so the same ball is the same ball on every map.
    if (treeRoster) {
      const mine = treeRoster[i];
      ball.id = `roster-${mine.slot}`;
      applyRungsAtSpawn(ball, mine, spawnTime);
    }
    return ball;
  });

  // The map's guest (GUEST_BALLS_PLAN.md): one ball of the named type, on top
  // of whatever the player brought, under every rule set. It wears no rungs
  // and counts against no cap: it is the map's, as the board is. Its id names
  // it, so the brief, the renderers and the tests can find it.
  const guestType = level.guest ? getBallType(level.guest) : undefined;
  if (guestType && guestType.guestOnly) {
    const guest = createBall(guestType, findSpacedSpawn(ballRadius), speedScale, ballRadius, `guest-${guestType.id}`, spawnTime, 0);
    balls.push(guest);
  }

  // Chains built this map (#64): the boss pair's fence-breaking chain (below)
  // and the yellow/purple gift chains (further down) both land here.
  const chains: ChainState[] = [];

  // Boss ball (issue #56, extended #64): a distinct big/fast antagonist. `count`
  // 2 spawns an interlinked PAIR (L20/L35); each must be trapped hp times to
  // defeat. It must be defeated (fenced into the area) to clear a boss map.
  let bossActive = false, bossHp = 0, bossMaxHp = 0;
  const bossBall = level.boss?.bossBall;
  if (bossBall) {
    const baseType = getBallType("red") ?? selectedTypes[0];
    if (baseType) {
      const hp = Math.max(1, Math.round(bossBall.hp ?? 3));
      const bossRadius = ballRadius * (bossBall.radiusScale ?? 2);
      const count = Math.max(1, Math.round(bossBall.count ?? 1));
      // Pre-pick spawn spots. For a chained pair, re-roll the second boss until
      // the straight tether to the first is clear of every obstacle (#70), so
      // the pair is never born already snagged on a pillar/mirror.
      const bossPositions: Vector2[] = [];
      const bossSpacing = bossBall.autoscale ? bossRadius * (bossBall.autoscaleMax ?? BOSS_AUTOSCALE_MAX) : bossRadius;
      for (let bi = 0; bi < count; bi++) bossPositions.push(findSpacedSpawn(bossSpacing));
      if (bossBall.chained && count >= 2) {
        for (let attempt = 0; attempt < 30 && !chainSegmentClear(bossPositions[0], bossPositions[1]); attempt++) {
          bossPositions[1] = findSpacedSpawn(bossRadius);
        }
      }
      const bosses: Ball[] = [];
      for (let bi = 0; bi < count; bi++) {
        const boss = createBall(
          baseType, bossPositions[bi], speedScale * (bossBall.speedScales?.[bi] ?? bossBall.speedScale ?? 1.2),
          bossRadius, count > 1 ? `boss-rc-${bi}` : "boss-rc", spawnTime, 0,
        );
        boss.isBoss = true;
        boss.bossHp = hp;
        boss.bossMaxHp = hp;
        boss.bossFullRadius = bossRadius; // shrinks toward a normal ball as HP drains
        boss.bossMinRadius = ballRadius;  // last-life size = an ordinary ball
        boss.color = bossBall.color ?? "#ff2d55";
        // An autoscaling boss (level 40) is born at its open-board size.
        if (bossBall.autoscale) {
          boss.ability = "autoscale";
          armAutoscaler(boss, bossBall.autoscaleMax ?? BOSS_AUTOSCALE_MAX);
        }
        balls.push(boss);
        bosses.push(boss);
      }
      // Interlinked pair: one fence-breaking chain between the two boss balls.
      if (bossBall.chained && bosses.length >= 2) {
        chains.push(makeChain(bosses[0], bosses[1], true));
      }
      bossActive = true; bossHp = hp; bossMaxHp = hp;
    }
  }
  // A Legacy System (BOSS_PLAN.md): the boss is a breakable, and its hits are
  // the nameplate's health. GameCanvas follows it as the Core is struck.
  const coreId = level.boss?.core;
  if (!bossBall && coreId) {
    const core = destructibles.find(d => d.id === coreId);
    if (core) {
      bossActive = true; bossHp = core.maxHits; bossMaxHp = core.maxHits;
    }
  }

  // Runtime Optimisation tier-3 option B: cripple ONE random ball each map. All
  // its speed fields scale (physics normalises toward baseSpeed, so scaling only
  // velocity would be undone).
  const slowFactor = activeModifiers.slowOneBallFactor;
  if (slowFactor > 0 && slowFactor < 1 && balls.length > 0) {
    // Seeded per map: which ball gets crippled changes how the map plays,
    // so a shared seed has to cripple the same one for both players.
    const victim = balls[Math.floor(getRunRng(`slowOne:${level.id}`)() * balls.length)];
    victim.speed *= slowFactor;
    victim.baseSpeed *= slowFactor;
    victim.topSpeed *= slowFactor;
    victim.minimumSpeed *= slowFactor;
    victim.velocity = { x: victim.velocity.x * slowFactor, y: victim.velocity.y * slowFactor };
    if (victim.speedReduction !== undefined) victim.speedReduction *= slowFactor;
    if (victim.speedRange) victim.speedRange = [victim.speedRange[0] * slowFactor, victim.speedRange[1] * slowFactor];
  }

  // Chained-ball gift (#64): from L21, each yellow/purple ball has a 5% chance
  // to be chained to another (any-colour) ball on the map. Ordinary chains only
  // tether + snag (they never break fences). Seeded per map, boss balls excluded.
  if (levelNumber >= CHAINED_MIN_LEVEL) {
    const chainRng = getRunRng(`chain:${level.id}`);
    const pool = balls.filter(b => !b.isBoss);
    const used = new Set<string>();
    for (const anchor of pool) {
      if (used.has(anchor.id) || !canAnchorChain(anchor.ability)) continue;
      if (chainRng() >= CHAINED_CHANCE) continue;
      // Only pair with a partner whose straight tether to the anchor is clear of
      // obstacles (#70): a chain born crossing a mirror/pillar snags forever.
      const partner = pool.find(
        b => b.id !== anchor.id && !used.has(b.id) && chainSegmentClear(anchor.position, b.position),
      );
      if (!partner) continue;
      used.add(anchor.id); used.add(partner.id);
      chains.push(makeChain(anchor, partner, false));
    }
  }

  // ── Space grid & initial region ───────────────────────────────────────

  const initGridSize = 15;
  const initBounds   = polygonBounds(boardPolygon);
  const initSamplePoints: Vector2[] = [];

  // A reserving box holds its interior off the board until it is satisfied, the
  // same way a sleeper's pocket is held until it is woken - so feeding the box
  // is how you get the space to clear, not an optional side quest that makes
  // the rest of the map easier.
  const sealedPolys = [...sealedAreas.map(s => s.poly), ...reservingBoxes.map(b => b.poly)];
  const insideSealed = (p: Vector2) => sealedPolys.some(poly => pointInPolygon(p, poly));

  for (let x = initBounds.minX + initGridSize / 2; x < initBounds.maxX; x += initGridSize) {
    for (let y = initBounds.minY + initGridSize / 2; y < initBounds.maxY; y += initGridSize) {
      const point = { x, y };
      if (!pointInPolygon(point, boardPolygon)) continue;
      if (insideSealed(point)) continue; // sealed areas aren't playable until opened
      let insideObstacle = false;
      for (const obstacle of obstaclePolygons) {
        if (pointInPolygon(point, obstacle)) { insideObstacle = true; break; }
      }
      if (!insideObstacle) initSamplePoints.push(point);
    }
  }

  // Sealed areas are carved out of the grid like obstacles (removed, and NOT
  // counted in initialActiveCount), so they read as locked until their gate
  // breaks and restores them.
  // A brittle brick is not sealed into the grid (BRICKS_PLAN.md): its cells
  // stay live ground, so a fence ending beside a brick row closes nothing and
  // a brick never stands in for a wall. The ball still cannot enter it; the
  // physics keeps the polygon. Fenced off with no ball beside it, its cells
  // are captured like any ground and the brick is buried (destructibles.ts).
  const brittlePolys = new Set(obstacleEntities.filter(o => o.brittle).map(o => o.polygon));
  const sealedObstacles = obstaclePolygons.filter(p => !brittlePolys.has(p));
  const spaceGrid   = createSpaceGrid(boardPolygon, sealedPolys.length ? [...sealedObstacles, ...sealedPolys] : sealedObstacles, initGridSize);
  // The obstacles a ball can pass, as ground the capture flood may cross
  // (spaceGrid.ts, GridLink): a room whose only way in is a membrane, a gate or
  // a portal is not unreachable while a ball can still go through.
  {
    const passable = new Map<Polygon, { id: string; polygon: Polygon; bearing?: readonly [number, number]; passTypes?: string[]; portal?: string }>();
    let k = 0;
    for (const [poly, rule] of obstacleRules) {
      passable.set(poly, {
        id: `pass-${k++}`, polygon: poly,
        ...(rule.oneWay ? { bearing: BEARING_VECTOR[rule.oneWay] } : {}),
        ...(rule.passTypes?.length ? { passTypes: rule.passTypes } : {}),
      });
    }
    for (const [poly, spec] of portals) {
      const prev = passable.get(poly);
      passable.set(poly, { ...(prev ?? { id: `pass-${k++}`, polygon: poly }), portal: spec.link });
    }
    if (passable.size) spaceGrid.links = buildGridLinks(spaceGrid, [...passable.values()]);
  }
  // The same for a reserving box, so satisfying it hands back exactly its own
  // interior and nothing else.
  for (const rb of reservingBoxes) {
    const box = deliveryBoxes.find(b => b.id === rb.id);
    if (!box) continue;
    const b = polygonBounds(rb.poly);
    const c0 = Math.max(0, Math.floor((b.minX - spaceGrid.originX) / spaceGrid.cellSize));
    const c1 = Math.min(spaceGrid.width - 1, Math.ceil((b.maxX - spaceGrid.originX) / spaceGrid.cellSize));
    const r0 = Math.max(0, Math.floor((b.minY - spaceGrid.originY) / spaceGrid.cellSize));
    const r1 = Math.min(spaceGrid.height - 1, Math.ceil((b.maxY - spaceGrid.originY) / spaceGrid.cellSize));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const idx = row * spaceGrid.width + col;
        if (spaceGrid.cells[idx] !== CellState.REMOVED) continue;
        const wx = spaceGrid.originX + col * spaceGrid.cellSize + spaceGrid.cellSize / 2;
        const wy = spaceGrid.originY + row * spaceGrid.cellSize + spaceGrid.cellSize / 2;
        if (pointInPolygon({ x: wx, y: wy }, rb.poly)) box.reservedCells.push(idx);
      }
    }
  }

  // Record each sealed area's grid cells so its gate can re-open exactly those.
  for (const sealed of sealedAreas) {
    const b = polygonBounds(sealed.poly);
    const cells: number[] = [];
    const c0 = Math.max(0, Math.floor((b.minX - spaceGrid.originX) / spaceGrid.cellSize));
    const c1 = Math.min(spaceGrid.width - 1, Math.ceil((b.maxX - spaceGrid.originX) / spaceGrid.cellSize));
    const r0 = Math.max(0, Math.floor((b.minY - spaceGrid.originY) / spaceGrid.cellSize));
    const r1 = Math.min(spaceGrid.height - 1, Math.ceil((b.maxY - spaceGrid.originY) / spaceGrid.cellSize));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const idx = row * spaceGrid.width + col;
        if (spaceGrid.cells[idx] !== CellState.REMOVED) continue;
        const wx = spaceGrid.originX + col * spaceGrid.cellSize + spaceGrid.cellSize / 2;
        const wy = spaceGrid.originY + row * spaceGrid.cellSize + spaceGrid.cellSize / 2;
        if (pointInPolygon({ x: wx, y: wy }, sealed.poly)) cells.push(idx);
      }
    }
    sealed.destructible.sealedCells = cells;
  }

  // Circuit dormant balls (#73): spawn one asleep per terminal at its authored
  // spot. A dormant ball anchors reachability (captureUnreachableCells), so it
  // HOLDS its region uncapturable until the player wires the terminal to boot it
  // (then traps it like a normal ball). No vault - the payoff IS the ball, and a
  // map can be entirely dormant (no live ball at start).
  let circuitRuntime: CircuitRuntime | null = null;
  if (circuit && circuit.terminals.length > 0) {
    const redType = getBallType("red");
    const terminals = circuit.terminals.map((t, i) => {
      const cfg = t.ball;
      const type = (cfg.typeId ? getBallType(cfg.typeId) : undefined) ?? selectedTypes[0] ?? redType!;
      const id = `dormant-${i}`;
      const ball = createBall(type, { x: cfg.x, y: cfg.y }, speedScale, ballRadius, id, spawnTime, 0);
      ball.state = "dormant";
      ball.speed = 0;
      ball.velocity = { x: 0, y: 0 };
      balls.push(ball);
      return { x: t.x, y: t.y, radius: circuit.radius, lit: false, ballId: id };
    });
    circuitRuntime = { terminals, announce: circuit.announce };
  }

  // Launcher barrels: the map's WHOLE roster loaded in, asleep.
  //
  // Not one ball in a cup with the rest already loose on the board. That made
  // the launch a curiosity happening in a corner of an otherwise ordinary map -
  // you pulled, one ball left, and the other two had been bouncing since the
  // first frame. Loading the roster is what makes the pull the map: nothing
  // moves at all until you fire, and then everything does.
  //
  // The balls already exist (they were spawned with the rest of the map above),
  // so they are MOVED into the barrel rather than created here. Creating extras
  // would leave the originals loose and quietly change the map's ball count,
  // which is the number every win condition and every payout is scaled against.
  //
  // Dormant for the same reason the circuit's sleepers are, and it is doing
  // more work here than it looks: a dormant ball anchors reachability, so the
  // region holding an unfired barrel cannot be captured. Without that a player
  // could fence the balls in before ever pulling the band and take the map
  // without making the wager.
  for (const spec of launcherSpecs) {
    // Bosses stay where they spawned: a boss map is about the boss arriving on
    // its own terms, and stuffing it down a barrel would let the player choose
    // its speed for the whole fight.
    const loaded = balls.filter(b => !b.isBoss && b.state !== "dormant");
    if (loaded.length === 0) continue;

    const dir = muzzleVector(spec.facing, spec.angle);
    const alongX = Math.abs(dir.x) > Math.abs(dir.y);
    const barrelLength = alongX ? spec.inner.width : spec.inner.height;
    const cx = spec.inner.x + spec.inner.width / 2;
    const cy = spec.inner.y + spec.inner.height / 2;

    // Stacked down the barrel, muzzle-end first, so a longer barrel visibly
    // holds more and the front ball is the one at the opening.
    //
    // The pad is a ball's radius plus the barrel's own wall: without it the
    // hindmost ball sits with its edge exactly on the inner face of the back
    // wall, which is cells the grid has already removed - "spawned in removed
    // space" in the init log, and a ball that starts life overlapping a solid.
    const endPad = ballRadius + BOX_WALL_THICKNESS;
    const usable = Math.max(0, barrelLength - 2 * endPad);
    const gap = loaded.length > 1 ? usable / (loaded.length - 1) : 0;
    loaded.forEach((ball, i) => {
      // +half the usable run is the muzzle end, so index 0 sits at the front.
      const offset = usable / 2 - i * gap;
      ball.position = { x: cx + dir.x * offset, y: cy + dir.y * offset };
      ball.state = "dormant";
      ball.speed = 0;
      ball.velocity = { x: 0, y: 0 };
    });

    launchers.push({
      id: spec.id,
      inner: spec.inner,
      facing: spec.facing,
      angle: spec.angle,
      ballIds: loaded.map(b => b.id),
      fired: false,
      armed: false,
      shell: spec.shell,
      dematerialized: false,
    });
  }

  const gridRegions = findGridRegions(spaceGrid);

  // Inflate the percentage baseline so the remaining% starts at targetRemaining
  // instead of 100 — the shrunk-away margin counts as captured space.
  if (targetRemaining < 100) {
    spaceGrid.initialActiveCount = Math.round(spaceGrid.activeCount * 100 / targetRemaining);
  }

  const initialEstimatedArea = spaceGrid.initialActiveCount * initGridSize * initGridSize;
  const initialRegionId      = generateRegionId();

  const regions: Region[] = [{
    id:            initialRegionId,
    polygon:       boardPolygon,
    samplePoints:  initSamplePoints,
    estimatedArea: initialEstimatedArea,
  }];

  // Assign all balls to initial region
  for (const ball of balls) {
    ball.regionId = initialRegionId;
    if (!isPositionActive(spaceGrid, ball.position)) {
      console.warn(`[INIT] Ball ${ball.id} spawned in removed space, repositioning...`);
    }
  }

  // ── Build movers ──────────────────────────────────────────────────────

  const movers: MoverState[] = [];
  for (const entity of allEntities) {
    if (entity.kind !== "mover") continue;
    const e = entity as LevelMoverEntity;
    const phase  = e.phase ?? 0;
    const offset = phase * e.range - e.range / 2;

    let homeX: number, homeY: number;
    let shapeProps: Pick<MoverState, 'radius' | 'width' | 'height'> = {};
    if (e.shape === "circle") {
      const ce = e as MoverCircleEntity;
      homeX = ce.cx;
      homeY = ce.cy;
      shapeProps = { radius: ce.radius };
    } else {
      const re = e as MoverRectEntity;
      homeX = re.x + re.width  / 2;
      homeY = re.y + re.height / 2;
      shapeProps = { width: re.width, height: re.height };
    }

    const mover: MoverState = {
      id:        e.id,
      shape:     e.shape,
      homeX,
      homeY,
      axis:      e.axis,
      range:     e.range,
      speed:     e.speed,
      offset,
      direction: 1,
      polygon:   { vertices: [] },
      ...shapeProps,
      ...(entityRise(e) !== undefined ? { rise: entityRise(e) } : {}),
    };
    // A bent mover carries its arc as an offset-from-home outline, computed
    // once here. See MoverState.bentOutline for why it cannot be per-step.
    if (hasBend(e)) {
      const straight = buildMoverPolygon({ ...mover, offset: 0, motion: "linear" }).vertices;
      const bent = bendOutline(straight, { bend: e.bend, bendAxis: e.bendAxis, curves: e.curves });
      mover.bentOutline = bent.map(v => ({ x: v.x - homeX, y: v.y - homeY }));
    }
    // ROTOR: turn the shuttle into a pivot. The pivot may sit OFF the shape,
    // which is the difference between a windmill spinning in place and an arm
    // sweeping a much larger circle - so the outline is taken relative to the
    // pivot, not to the shape's own centre.
    if (e.motion === "rotate") {
      mover.motion = "rotate";
      const pivotX = Number.isFinite(e.pivotX) ? (e.pivotX as number) : homeX;
      const pivotY = Number.isFinite(e.pivotY) ? (e.pivotY as number) : homeY;
      const base = buildRotorOutline({ ...mover, homeX, homeY });
      // Re-based onto the pivot: the shape keeps its authored position, and the
      // pivot decides what it swings around.
      mover.rotorOutline = base.map(p => ({
        x: p.x + homeX - pivotX,
        y: p.y + homeY - pivotY,
      }));
      mover.homeX = pivotX;
      mover.homeY = pivotY;
      mover.angle = ((e.startDegrees ?? 0) * Math.PI) / 180;
      if (Number.isFinite(e.sweepDegrees) && (e.sweepDegrees as number) > 0) {
        mover.halfSweep = ((e.sweepDegrees as number) * Math.PI) / 360;
      }
    }
    mover.polygon = buildMoverPolygon(mover);
    movers.push(mover);
    // Movers can be broken by the black ball (Phase 2).
    destructibles.push({
      id: e.id,
      kind: 'mover',
      hits: 0,
      maxHits: integrity(3),
      lastHitAt: 0,
      destroyed: false,
      moverId: mover.id,
    });
  }

  // Moving Pad (physics/movingPad.ts): the player's own bar, placed on the
  // lowest free row once everything else stands. Not a breakable.
  if ((activeModifiers.movingPads ?? 0) > 0) {
    const blockers: PadBox[] = obstaclePolygons.map(polygonBox);
    for (const m of movers) {
      const box = polygonBox(m.polygon);
      if (m.motion === "rotate") {
        const r = moverBoundRadius(m);
        blockers.push({ minX: m.homeX - r, minY: m.homeY - r, maxX: m.homeX + r, maxY: m.homeY + r });
      } else {
        const reach = m.range / 2;
        const dx = m.axis === "horizontal" ? reach : 0;
        const dy = m.axis === "vertical" ? reach : 0;
        blockers.push({ minX: box.minX - dx, minY: box.minY - dy, maxX: box.maxX + dx, maxY: box.maxY + dy });
      }
    }
    for (const b of balls) {
      blockers.push({ minX: b.position.x - b.radius, minY: b.position.y - b.radius, maxX: b.position.x + b.radius, maxY: b.position.y + b.radius });
    }
    const pad = placePad({ left, top, right, bottom }, blockers);
    if (pad) {
      movers.push(pad);
    }
  }

  // ── Stack / support graph (issue #38) ────────────────────────────────────
  // "Down" is the board bottom. Each obstacle rests on the obstacle directly
  // beneath it (its bottom edge meets that one's top edge with x-overlap) or on
  // the ground. When a support is removed, whatever rests on it topples.
  //
  // SHARDS TAKE NO PART, either as the thing resting or the thing holding up.
  // A shard's whole contract is one contact, one shard: the wall opens where a
  // ball hits it. Reported from play on level 9, where a ball clipping the
  // bottom of a column of five brought the other four down with it - and only
  // on two of the four deals, because "down" is the board bottom and rotation
  // does not turn it, so the same column dealt sideways was a row that stood.
  // Measured across the ladder that was levels 5, 6, 7, 9, 11-13 and 17 (up to
  // 32 hidden links on 17's brick wall), every one of them a rule the board
  // never showed. Runs of shards are authored 8 px apart, well inside the
  // 30 px tolerance below, so the graph read every run as a stack.
  //
  // NOR DOES ARCHITECTURE. A plain wall is the map, not a thing on it, and the
  // same tolerance read the side walls of a room as "resting on" its floor. So
  // on level 18 smashing the room's door brought its east wall down with it,
  // and on level 11 opening the curtain toppled the jamb that makes the pocket
  // behind it a pocket: the lock the map exists to sell stopped existing, again
  // on two deals of four. What is left is the rule #38 was written for, a
  // monolith or a chest stacked on another one.
  //
  // Every obstacle stays in stackObjects (Descope finds plain walls there); the
  // rule decides only who may rest on whom.
  const stacks = (o: { breakable: boolean; brittle: boolean }) => o.breakable && !o.brittle;
  const stackObjects: StackObject[] = [];
  {
    const SUPPORT_TOL = 30; // world units of slack for "resting on"
    const boxes = obstacleEntities.map(o => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const v of o.polygon.vertices) {
        if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
      }
      return { id: o.id, minX, minY, maxX, maxY };
    });
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      let supporterId: string | null = null;
      const onGround = Math.abs(bottom - a.maxY) <= SUPPORT_TOL;
      const aStacks = stacks(obstacleEntities[i]);
      if (!onGround) {
        let best = Infinity;
        for (let j = 0; j < boxes.length; j++) {
          if (i === j) continue;
          if (!aStacks || !stacks(obstacleEntities[j])) continue;
          const b = boxes[j];
          const xOverlap = a.minX < b.maxX && a.maxX > b.minX;
          if (!xOverlap) continue;
          const gap = b.minY - a.maxY; // b sits just below a when this ≈ 0
          if (gap >= -SUPPORT_TOL && gap <= SUPPORT_TOL && Math.abs(gap) < best) {
            best = Math.abs(gap);
            supporterId = b.id;
          }
        }
      }
      stackObjects.push({
        id: a.id,
        polygon: obstacleEntities[i].polygon,
        breakable: obstacleEntities[i].breakable,
        supporterId,
        toppled: false,
      });
    }
  }

  // ── Fastest ball ──────────────────────────────────────────────────────

  let fastestBallId: string | null = null;
  if (balls.length > 0) {
    let fastestSpeed = 0;
    fastestBallId = balls[0].id;
    for (const ball of balls) {
      const spd = vec2Length(ball.velocity);
      if (spd > fastestSpeed) { fastestSpeed = spd; fastestBallId = ball.id; }
    }
  }

  return {
    walls:               allWalls,
    obstaclePolygons,
    obstacleRules,
    deliveryBoxes,
    launchers,
    bouncers,
    obstacleRise,
    deformables,
    portals,
    cages,
    // Rotated here rather than at the consumer: a zone is a rect on the board
    // and has to turn with everything else on it.
    fenceZones: rotateFenceZones(level.fenceZones, mapRotation),
    // Authored in the standard orientation, so they turn with the obstacles
    // they were placed against.
    gravityWells: (level.gravityWells ?? []).map(w => rotateGravityWell(w, mapRotation)),
    // Kinds normalised on the way in, so a map or save authored with the old
    // var/let/const names plays as the two kinds that exist now.
    coloredAreas: (level.coloredAreas ?? [])
      .map(a => rotateColoredArea({ ...a, kind: normalizeAreaKind(a.kind) }, mapRotation)),
    pickupSpots: (level.pickupSpots ?? []).map(sp => rotatePoint(sp.x, sp.y, mapRotation)),
    bugSquashChance: Math.max(0, Math.min(100, activeModifiers.bugSquashChance ?? 0)),
    bugSquashSeconds: Math.max(0, activeModifiers.bugSquashSeconds ?? 0),
    bentFenceBends: Math.max(0, Math.round(activeModifiers.bentFenceBends ?? 0)),
    mirrorPolygons,
    boardPolygon,
    arenaPolygon,
    // Screen space, and only meaningful because a map that authors these
    // also pins `neverRotates` - see the field's own note on LevelConfig.
    boardEdges: level.boardEdges,
    // Weather is screen space too, and for the same reason: snow falls DOWN
    // the screen whichever of the four ways this map was dealt. Clamped here
    // as well as in the editor, because map.yml is hand-edited.
    weather: clampWeather(level.weather),
    originalArea:        initialEstimatedArea,
    basePlayableArea:    initialEstimatedArea,
    balls,
    movers,
    destructibles,
    stackObjects,
    objectivesTotal,
    initialSamplePoints: initSamplePoints,
    spaceGrid,
    gridRegions,
    regions,
    fastestBallId,
    bossActive,
    bossHp,
    bossMaxHp,
    chains,
    phasingObjects,
    mapRotation,
    circuit: circuitRuntime,
    charges,
    dataStream,
  };
}
