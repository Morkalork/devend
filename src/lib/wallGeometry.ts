// Wall Geometry System
// Provides utilities for wall-based game board representation
// All walls are identical in behavior and appearance

import { Vector2, Polygon, pointInPolygon, vec2Sub, vec2Add, vec2Scale, vec2Normalize, vec2Distance, vec2Dot, vec2Reflect, lineSegmentIntersection, pointToSegmentDistance } from "./polygon";
import type { ObstacleRule } from "./physics/obstacleRules";
import type { BouncerSpec } from "./physics/bouncer";
import type { PortalSpec } from "./physics/portal";
import type { DeformState } from "./physics/deformable";

export interface Wall {
  id: string;
  start: Vector2;
  end: Vector2;
  thickness: number;
  isMirror?: boolean;
  isObstacleBoundary?: boolean;
  /**
   * An edge of a brittle brick (BRICKS_PLAN.md). A ball bounces off it and
   * breaks it; a cut passes straight through it, and the capture grid never
   * sealed it, so a brick is NEVER a wall to fence against or to close a
   * pocket with. Only the player's fences and the map's solids are.
   */
  brittle?: boolean;
  /**
   * Pass rule for the obstacle this edge belongs to (one-way membrane, ball
   * gate). An obstacle lives in TWO collision systems - the polygon
   * penetration check and the unified wall model - and honouring the rule in
   * only one of them produces a membrane that lets balls through the middle
   * and bounces them off the edges. Set from the same object as the polygon's
   * entry, so the two cannot disagree.
   */
  passRule?: ObstacleRule;
  /**
   * The bouncer this wall is an edge of. The SAME object the polygon map holds,
   * for the reason passRule is: an obstacle lives in both collision systems, and
   * a kick honoured in only one gives a solid that fires from its face and is
   * inert at its edges.
   */
  bouncer?: BouncerSpec;
  /** Deformable this edge belongs to. Carried on the wall AND on the polygon
   *  for the usual reason: updateBall consults both, and a property honoured in
   *  only one gives a wall that dents at its face and is pristine at its edges. */
  deformable?: DeformState;
  /** The portal this wall is an edge of. Balls skip it; fences do not. */
  portal?: PortalSpec;
  /** ms timestamp when the fence segment was drawn; absent on board edges / obstacles */
  createdAt?: number;
  /**
   * A Trailblazer's trail (GUEST_BALLS_PLAN.md): the id of the ball that laid
   * it, which passes through it, and the sim ms it fades at. A piece that
   * borders claimed ground when its time is up hardens into an ordinary fence
   * instead (physics/trail.ts), and loses `trailUntil`.
   */
  trailOf?: string;
  trailUntil?: number;
  /** Cached `id.startsWith("board-")`, filled lazily by the physics hot loop. */
  isBoardEdge?: boolean;
  /** Cached segment AABB (endpoints only, uninflated), filled lazily by the physics hot loop. */
  aabbMinX?: number;
  aabbMinY?: number;
  aabbMaxX?: number;
  aabbMaxY?: number;
  // ── Fence durability (set on segments of fence types with a hit budget) ──
  /** Total ball hits this fence survives; undefined = indestructible. */
  maxHits?: number;
  /** Remaining hits before the fence breaks. */
  hitsLeft?: number;
  /** ms timestamp of the last damage tick (debounces grinding contacts). */
  lastDamageAt?: number;
  /** Grid cells this segment's rasterization removed — restored if it breaks. */
  rasterCells?: number[];
  // ── Black-ball fence fracture (issue #64) ──────────────────────────────────
  /** Hits taken from black balls / boss chains (0..3). At 3 the fence shatters. */
  blackHits?: number;
  /** ms timestamp of the last black-fracture tick (debounce, like lastDamageAt). */
  blackHitAt?: number;
  /**
   * The fence type this segment was drawn with (FENCE_TYPES_PLAN.md).
   *
   * Copied from the GrowingWall at completion, so every segment of one cut
   * carries the same type. Absent = standard, which is what every wall in every
   * save from before this feature reads as.
   *
   * On the WALL rather than looked up from the player's current selection,
   * because it has to outlive the selection: a fence is ice for the rest of the
   * map whatever the bar says afterwards.
   */
  fenceTypeId?: string;
  /**
   * Who drew it (lib/net/commands.ts). Solo play is all player 0; in a pair it
   * is what gives each player's standard fences their own colour so a pair can
   * see, at a glance, which half of the board is whose.
   */
  player?: import("@/lib/net/commands").PlayerId;
  /**
   * The cut this segment came from. Shared by every segment of one gesture.
   *
   * One cut is several walls whenever it bounces, and there are rules that are
   * about the FENCE rather than about a straight run of it - the Redeploy
   * throw is spent once per cut, not once per segment. Absent on board edges,
   * obstacle boundaries and anything from before this field existed.
   */
  cutId?: string;
  /**
   * A Redeploy fence that has already been thrown (slingFence.ts).
   *
   * One throw per cut. Recorded on the wall rather than counted somewhere else
   * because the fence is the thing that was spent, and a fence that breaks
   * takes its throw with it - which is correct, and would need remembering if
   * the count lived anywhere but here.
   */
  slingSpent?: boolean;
  /**
   * Throws this cut has made so far. One spends it, unless Hot Reload
   * (`game.slingExtraThrows`) gives the fence more; `slingSpent` is still the
   * one flag everything else reads.
   */
  slingThrows?: number;
}

/** Fences the player drew: not board edges, not obstacle boundaries. */
export function isPlayerFence(wall: Wall): boolean {
  return !(wall.isBoardEdge ?? wall.id.startsWith("board-")) && !wall.id.startsWith("obstacle-");
}

/** Black balls / boss chains crack a fence apart after this many hits (#64). */
export const FENCE_FRACTURE_HITS = 3;

export interface WallVertex {
  x: number;
  y: number;
  wallIds: string[]; // Walls that meet at this vertex
}

// Uniform wall thickness for the entire game (world units)
export const WALL_THICKNESS = 6;

// Wall rendering color (CRT green)
export const WALL_COLOR = "#00ff44";

/**
 * Creates walls from a polygon's edges
 */
export function createWallsFromPolygon(polygon: Polygon, idPrefix: string, isMirror?: boolean): Wall[] {
  const walls: Wall[] = [];
  const { vertices } = polygon;

  for (let i = 0; i < vertices.length; i++) {
    const j = (i + 1) % vertices.length;
    const wall: Wall = {
      id: `${idPrefix}-edge-${i}`,
      start: { ...vertices[i] },
      end: { ...vertices[j] },
      thickness: WALL_THICKNESS,
      isObstacleBoundary: !isMirror,
    };
    if (isMirror) wall.isMirror = true;
    walls.push(wall);
  }

  return walls;
}

/**
 * Find all wall intersection/termination points within region bounds
 */
export function findWallIntersections(walls: Wall[]): WallVertex[] {
  const vertices: WallVertex[] = [];
  const epsilon = 0.5;
  
  // Collect all wall endpoints
  for (const wall of walls) {
    addOrMergeVertex(vertices, wall.start, wall.id, epsilon);
    addOrMergeVertex(vertices, wall.end, wall.id, epsilon);
  }
  
  // Find intersections between walls
  for (let i = 0; i < walls.length; i++) {
    for (let j = i + 1; j < walls.length; j++) {
      const intersection = lineSegmentIntersection(
        walls[i].start, walls[i].end,
        walls[j].start, walls[j].end
      );
      
      if (intersection) {
        addOrMergeVertex(vertices, intersection, walls[i].id, epsilon);
        addOrMergeVertex(vertices, intersection, walls[j].id, epsilon);
      }
    }
  }
  
  return vertices;
}

function addOrMergeVertex(vertices: WallVertex[], point: Vector2, wallId: string, epsilon: number): void {
  for (const v of vertices) {
    if (vec2Distance({ x: v.x, y: v.y }, point) < epsilon) {
      if (!v.wallIds.includes(wallId)) {
        v.wallIds.push(wallId);
      }
      return;
    }
  }
  
  vertices.push({
    x: point.x,
    y: point.y,
    wallIds: [wallId],
  });
}

/**
 * Find the closest wall intersection from a point in a direction
 */
export function findWallTermination(
  origin: Vector2,
  direction: Vector2,
  walls: Wall[],
  excludeWallId?: string
): { point: Vector2; wallId: string; distance: number } | null {
  let closest: { point: Vector2; wallId: string; distance: number } | null = null;
  
  for (const wall of walls) {
    if (wall.id === excludeWallId) continue;
    
    // Cast ray in direction and check intersection with wall segment
    const rayEnd = {
      x: origin.x + direction.x * 10000,
      y: origin.y + direction.y * 10000,
    };
    
    const intersection = lineSegmentIntersection(origin, rayEnd, wall.start, wall.end);
    
    if (intersection) {
      const dist = vec2Distance(origin, intersection);
      if (dist > 0.1 && (!closest || dist < closest.distance)) {
        closest = {
          point: intersection,
          wallId: wall.id,
          distance: dist,
        };
      }
    }
  }
  
  return closest;
}

/**
 * Check if a point is "inside" the playable area defined by walls
 * Uses flood-fill style point classification
 */
export function isPointInPlayableArea(
  point: Vector2,
  samplePoints: Vector2[],
  gridSize: number
): boolean {
  // Check if point is close to any sample point
  const halfGrid = gridSize / 2;
  for (const sample of samplePoints) {
    if (
      point.x >= sample.x - halfGrid && point.x <= sample.x + halfGrid &&
      point.y >= sample.y - halfGrid && point.y <= sample.y + halfGrid
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Calculate distance from point to nearest wall
 */
export function distanceToNearestWall(point: Vector2, walls: Wall[]): number {
  let minDist = Infinity;
  
  for (const wall of walls) {
    const dist = pointToSegmentDistance(point, wall.start, wall.end);
    if (dist < minDist) {
      minDist = dist;
    }
  }
  
  return minDist;
}

/**
 * Check if a line segment intersects any wall
 */
export function lineIntersectsWalls(
  p1: Vector2,
  p2: Vector2,
  walls: Wall[],
  excludeWallIds: string[] = []
): boolean {
  for (const wall of walls) {
    if (excludeWallIds.includes(wall.id)) continue;
    
    if (lineSegmentIntersection(p1, p2, wall.start, wall.end)) {
      return true;
    }
    
    // Also check if line passes within wall thickness
    const midPoint = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const dist = pointToSegmentDistance(midPoint, wall.start, wall.end);
    
    if (dist < wall.thickness / 2) {
      // Check if we're crossing the wall
      const wallDir = vec2Normalize(vec2Sub(wall.end, wall.start));
      const perpDir = { x: -wallDir.y, y: wallDir.x };
      const proj1 = (p1.x - wall.start.x) * perpDir.x + (p1.y - wall.start.y) * perpDir.y;
      const proj2 = (p2.x - wall.start.x) * perpDir.x + (p2.y - wall.start.y) * perpDir.y;
      
      if ((proj1 > 0 && proj2 < 0) || (proj1 < 0 && proj2 > 0)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Cast a ray from origin in direction, reflecting off mirror walls up to maxBounces times.
 * Returns waypoints array [origin, bounce1, ..., finalHitPoint] and the final wall id.
 */
/** The walls a cut can land on: everything but a brittle brick's edges. */
export function cuttableWalls(walls: readonly Wall[]): Wall[] {
  return walls.filter(w => !w.brittle);
}

export function castRayWithReflections(
  origin: Vector2,
  direction: Vector2,
  walls: Wall[],
  maxBounces: number = 3
): { waypoints: Vector2[]; finalWallId: string } | null {
  const waypoints: Vector2[] = [{ ...origin }];
  let currentOrigin = { ...origin };
  let currentDir = { ...direction };
  let bounces = 0;

  for (;;) {
    const hit = findWallTermination(currentOrigin, currentDir, walls);
    if (!hit) return null;

    waypoints.push({ ...hit.point });

    // Find the wall we hit to check if it's a mirror
    const hitWall = walls.find(w => w.id === hit.wallId);
    if (!hitWall || !hitWall.isMirror || bounces >= maxBounces || hitWall.isObstacleBoundary) {
      // Terminal hit — return result
      return { waypoints, finalWallId: hit.wallId };
    }

    // Reflect off mirror
    bounces++;
    const wallDir = vec2Normalize(vec2Sub(hitWall.end, hitWall.start));
    const normal: Vector2 = { x: -wallDir.y, y: wallDir.x };

    // Ensure normal faces toward incoming ray (dot product with incoming dir should be negative)
    const dotCheck = vec2Dot(currentDir, normal);
    const effectiveNormal = dotCheck > 0 ? { x: -normal.x, y: -normal.y } : normal;

    currentDir = vec2Reflect(currentDir, effectiveNormal);
    // Nudge origin past mirror surface to avoid re-hitting the same wall
    currentOrigin = vec2Add(hit.point, vec2Scale(currentDir, 0.5));
  }
}
