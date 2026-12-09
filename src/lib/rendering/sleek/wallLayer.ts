/**
 * Fences and board edges, lit by the one shared scope.
 *
 * A wall is drawn as three passes, in this order, and the order is the point:
 *
 *   1. CAST SHADOW  - a quad thrown up-and-left, away from the monitor. Every
 *      wall's offset comes from `shadowFor()` at its own midpoint, so shadows
 *      fan consistently across the board instead of each wall inventing one.
 *      (The old renderer drew a symmetric gradient on BOTH sides of every wall,
 *      which cancelled any sense of direction and is why the board read flat.)
 *   2. BODY         - the wall itself, dark core with the accent riding on it.
 *   3. RIM          - a hairline on the edge that faces the light. This is the
 *      cue that makes a fence read as a raised object rather than a painted
 *      stripe, and it costs one extra stroke.
 *
 * Straight axis-aligned fences are snapped to whole device pixels; diagonals are
 * left exact for the antialiaser. A fence drawn at 45 degrees must be ONE clean
 * edge, and quantising its endpoints is what breaks it into visible steps.
 */

import { simNow } from "@/lib/simClock";
import { trailLife } from "@/lib/physics/trail";
import { Container, Graphics } from "pixi.js";
import type { CanvasGameState } from "@/types/gameState";
import { WALL_THICKNESS, type Wall } from "@/lib/wallGeometry";
import { clipLineAgainstPolygons, type Vector2 } from "@/lib/polygon";
import { BOARD_FRAME_THICKNESS } from "@/lib/boardConstants";
import { visibleOutline, outwardEdges, headStartFenceSegments } from "@/lib/headStartStrip";
import { PALETTE, mix } from "./palette";
import { getFenceType, STANDARD_FENCE_ID } from "@/lib/fences";
import { ambientAt, contactFor, facing, shadowFor, type LightScope } from "./light";
import { getEffectsAtPoint, hasNearbyImpacts, N_NODES } from "@/lib/wallImpactEffects";

/** How thick the board's outer frame is, in world units. Defined beside the
 *  board layout (boardConstants) so the loading placeholder can match it. */
export const OUTER_WALL_THICKNESS = BOARD_FRAME_THICKNESS;

/**
 * Ambient occlusion along the base of a fence: how far out it reaches (as a
 * multiple of the fence's half-width) and how dark each step goes.
 *
 * THREE NESTED BANDS, not one, and CENTRED on the fence rather than thrown
 * away from the monitor. Both of those are corrections to the first version,
 * which was a single flat quad at contactFor's own offset - the same shape and
 * the same direction as the cast shadow it sat inside, only 1.5 world units
 * wider than the fence. On a six-unit fence that is a pixel and a half of
 * darkening hiding under a shadow, which is to say nothing at all.
 *
 * What a fence actually needs is not a contact patch (that shape belongs to
 * round objects, which is why balls and obstacles get one and read fine) but
 * the crease darkening where a wall meets a floor. That is symmetric - a
 * crease occludes the sky from both sides equally - so it must NOT be offset,
 * and it has to fall off over several units to read as a soften rather than as
 * a second thinner fence.
 *
 * Three steps is a gradient the shadow plane can actually draw: they bucket by
 * alpha the way every other shadow here does, so the whole board's occlusion
 * costs three fills rather than three per fence.
 */
const AO_STEPS: readonly [number, number][] = [[4.6, 0.20], [3.0, 0.32], [1.8, 0.48]];

/**
 * Overall strength, against `contactFor`'s own alpha.
 *
 * Well under 1. There are a lot of fences on a late board and every one of
 * them gets this, so it is the one darkening in the scene that can quietly add
 * up to a dingy board. It only has to seat the object, not describe it.
 */
const AO_STRENGTH = 1.6;
import { snapSegment, snapWidth, hairline, type Pt } from "./pixelGrid";
import { transformKey } from "./transformKey";

type W2S = (x: number, y: number) => Pt;

/**
 * Convex hull (monotone chain) of a small point set. Used to build a wall's
 * shadow silhouette from its quad plus the light-offset copy of that quad; at
 * 8 points the O(n log n) sort is irrelevant and the code stays obvious.
 */
function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((m, n) => (m.x - n.x) || (m.y - n.y));
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const build = (src: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const q of src) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...build(p), ...build([...p].reverse())];
}

/**
 * The partner's fence colour, for two-player (TWO_PLAYER_PLAN.md step 7).
 *
 * A warm amber against the board's cool accent: far enough round the wheel to
 * be told apart at a glance and in peripheral vision, which is where the other
 * player's half of the board mostly sits, and not a colour this game already
 * spends on a warning.
 */
const PARTNER_FENCE = 0xffb347;

export class WallLayer {
  readonly container = new Container();

  /**
   * Fence content lives in a scope masked to the board polygon MINUS the
   * obstacle footprints, and every fence segment is additionally clipped against
   * those obstacles before drawing.
   *
   * Both are needed and neither is decorative. A fence Wall is a full-length
   * line across whatever it spans; drawing it raw paints it straight through
   * obstacles and out over areas that should hide it, which showed up in play as
   * stray diagonal lines wandering across the board. The classic renderer does
   * exactly this clip + mask pair; skipping it was the bug.
   */
  /**
   * The board's outer wall: a band sitting just OUTSIDE the play area.
   *
   * Unmasked, and that is the entire reason it exists as its own scope. The
   * fence mask is the board polygon, so a board-edge wall is already half
   * clipped and its bulge - which pushes AWAY from the ball, i.e. outward - was
   * clipped away completely. Board edges were registering impacts nobody could
   * ever see, which is why the effect looked like a fences-only feature.
   *
   * Drawing the rim of the board as a real wall outside that mask fixes the
   * clipping and gives the board a frame at the same time.
   */
  /**
   * Exposed so the renderer can hang it OUTSIDE the board scope.
   *
   * There are two masks between a board-edge bulge and the screen, and escaping
   * one is not enough. The inner `fenceMask` is the board polygon minus the
   * obstacles; the outer `boardScope.mask` is the board polygon again, applied
   * to every layer at once. A frame drawn outside the play area is clipped
   * flat by the second one however carefully it dodges the first, which reads
   * exactly like the effect happening UNDERNEATH the wall: all you see is the
   * sliver that happens to fall inside the boundary.
   */
  readonly outer = new Container();
  private fenceScope = new Container();
  private fenceMask = new Graphics();
  private fenceMaskKey = "";
  /** Per-wall clipped sub-segments; walls are immutable, so cache on identity. */
  private clipCache = new WeakMap<Wall, { start: Vector2; end: Vector2 }[]>();

  /** The renderer's shared floor plane, set each frame in sync(). */
  private shadows!: Graphics;
  private bodies = new Graphics();
  private rims = new Graphics();
  private outerBodies = new Graphics();
  private outerRims = new Graphics();
  /** The fences still growing, redrawn every frame over the finished ones. */
  private growBodies = new Graphics();
  private growRims = new Graphics();

  /**
   * The finished fences and the frame are drawn once and kept while nothing
   * they depend on changes (staticKey): they used to be cleared and rebuilt,
   * and re-triangulated, every frame for walls that had not moved. Their
   * shadow runs are kept with them, since the shared floor plane they flush
   * into is cleared every frame.
   */
  private staticKey = "";
  private staticRuns = new Map<number, Pt[][]>();
  private wallTags = new WeakMap<Wall, number>();
  private nextWallTag = 1;

  constructor() {
    // Shadows first so every wall body sits on top of every shadow: a wall must
    // never be dimmed by its neighbour's shadow falling across it.
    // Shadows are NOT in the fence scope: they belong to the shared floor
    // plane, below everything that stands on the board.
    // Growing bodies sit with the bodies and under every rim, as when they
    // shared one Graphics.
    this.fenceScope.addChild(this.bodies, this.growBodies, this.rims, this.growRims);
    this.fenceScope.mask = this.fenceMask;
    this.outer.addChild(this.outerBodies, this.outerRims);
    // The mask must be a sibling in the display list, not a detached Graphics.
    this.container.addChild(this.fenceScope, this.fenceMask);
  }

  /**
   * Board polygon with the obstacle footprints cut out of it.
   *
   * A PHASED-OUT obstacle is not cut. Balls, fences and chains all pass through
   * one while it is out (phasing.ts), and updateBall and chain.ts both honour
   * that - but this mask did not, so a fence drawn across a phased-out pillar
   * was clipped into an invisible gap on the two maps that have them. The mask
   * has to agree with the collision it is standing in for.
   */
  private syncMask(game: CanvasGameState, w2s: W2S, scale: number): void {
    // Intangible right now: cutting these would punch a hole where a fence is
    // legally allowed to be drawn.
    const intangible = new Set(
      (game.phasingObjects ?? []).filter(p => p.phase === "out").map(p => p.polygon),
    );
    // The phase count is part of the key, or the mask would keep whatever it
    // cut on the frame a pillar last changed state and never catch up.
    // The transform belongs in the key as much as the counts do: this mask is
    // cut in SCREEN space, and on a gravity map the board turns underneath it
    // while the rect, the scale and both counts stay put. Stale, it clips every
    // fence against a board outline and a set of obstacle holes that have since
    // rotated away, which plays exactly like an invisible object breaking fence
    // generation. See transformKey.
    const key = `${Math.round(game.boardRect.left)}_${Math.round(game.boardRect.top)}_${Math.round(scale * 10000)}_${game.obstaclePolygons.length}_${game.obstacleVersion ?? 0}_${intangible.size}`
      + `_${transformKey(w2s)}`;
    if (key === this.fenceMaskKey) return;
    this.fenceMaskKey = key;

    const m = this.fenceMask;
    m.clear();
    if (game.boardPolygon && game.boardPolygon.vertices.length >= 3) {
      m.poly(game.boardPolygon.vertices.map(v => w2s(v.x, v.y))).fill({ color: 0xffffff });
    } else {
      const { left, top, width, height } = game.boardRect;
      m.rect(left, top, width, height).fill({ color: 0xffffff });
    }
    for (const poly of game.obstaclePolygons) {
      if (intangible.has(poly)) continue;
      m.poly(poly.vertices.map(v => w2s(v.x, v.y))).cut();
    }
  }

  sync(
    game: CanvasGameState,
    light: LightScope,
    shadows: Graphics,
    w2s: W2S,
    scale: number,
    /**
     * Px the light may move before the kept fences are relit. 0 (the 2D
     * board) relights on any move, since there their shadows swing with it.
     * Under the 3D board these marks only colour the surface texture, their
     * shadows are thrown away and the 3D scene does the real lighting, so a
     * lamp carried round the board need not redraw every fence every frame.
     */
    lightStep = 0,
  ): void {
    this.shadows = shadows;
    this.syncMask(game, w2s, scale);

    // A fence a ball has just hit bends for half a second (wallImpactEffects),
    // and a hit lands somewhere on most frames. So the split is per fence: the
    // ones bending right now are drawn live with the growing fences, and
    // every other finished fence stays in the kept drawing, which is redrawn
    // only when a fence starts or stops bending, or anything else it depends
    // on changes.
    const live = new Set<Wall>();
    for (const w of game.walls) {
      // A trail fades every frame, so it is drawn live for as long as it stands.
      if (isFence(w) && (hasNearbyImpacts(w.start, w.end) || w.trailUntil !== undefined)) live.add(w);
    }

    const key = this.staticKeyFor(game, light, w2s, scale, live, lightStep);
    if (key !== this.staticKey) {
      this.staticKey = key;
      this.drawStatic(game, light, w2s, scale, live);
      this.staticRuns = cloneRuns(this.shadowRuns);
    } else {
      this.shadowRuns = cloneRuns(this.staticRuns);
    }

    // The bending and the growing fences, into their own Graphics (drawSegment
    // and friends draw into this.bodies/this.rims, pointed there for the call).
    this.growBodies.clear();
    this.growRims.clear();
    const bodies = this.bodies, rims = this.rims;
    this.bodies = this.growBodies;
    this.rims = this.growRims;
    try {
      for (const w of live) this.drawFence(w, game, light, w2s, scale);
      for (const g of game.activeWalls) this.drawGrowing(g, light, w2s, scale);
    } finally {
      this.bodies = bodies;
      this.rims = rims;
    }

    this.flushShadows();
  }

  /**
   * Everything the kept drawing depends on: the transform and the light, the
   * obstacles the fences are clipped against, and which finished fences it
   * holds (every one not bending this frame).
   */
  private staticKeyFor(
    game: CanvasGameState, light: LightScope, w2s: W2S, scale: number, live: Set<Wall>, lightStep: number,
  ): string {
    const step = Math.max(1, lightStep);
    let walls = "";
    for (const w of game.walls) {
      if (live.has(w)) continue;
      let tag = this.wallTags.get(w);
      if (tag === undefined) { tag = this.nextWallTag++; this.wallTags.set(w, tag); }
      walls += `${tag},`;
    }
    const phasedOut = (game.phasingObjects ?? []).filter(p => p.phase === "out").length;
    return `${transformKey(w2s)}|${Math.round(scale * 10000)}|${Math.round(light.x / step)},${Math.round(light.y / step)}`
      + `|${light.level.toFixed(3)}|${Math.round(light.reach)}|${game.obstaclePolygons.length}|${game.obstacleVersion ?? 0}`
      + `|${phasedOut}|${game.boardPolygon?.vertices.length ?? 0}|${walls}`;
  }

  /** The finished fences and the board's frame, with their shadow runs. */
  private drawStatic(game: CanvasGameState, light: LightScope, w2s: W2S, scale: number, live: Set<Wall>): void {
    this.bodies.clear();
    this.rims.clear();
    this.outerBodies.clear();
    this.outerRims.clear();
    this.shadowRuns.clear();
    this.drawOuterWall(game, light, w2s, scale);

    for (const w of game.walls) {
      if (isFence(w) && !live.has(w)) this.drawFence(w, game, light, w2s, scale);
    }
  }

  /** One finished fence, split around any obstacle it passes through. */
  private drawFence(w: Wall, game: CanvasGameState, light: LightScope, w2s: W2S, scale: number): void {
    // A Trailblazer's trail fades out over its life (physics/trail.ts).
    const fade = w.trailUntil === undefined ? 1 : Math.max(0.12, trailLife(w, simNow()));
    // Split the wall around any obstacle it passes through, so no fence is
    // ever painted across a slab it should be interrupted by.
    for (const seg of this.clippedSegments(w, game)) {
      this.drawSegment(seg.start, seg.end, w.thickness, false, light, w2s, scale,
        false, this.tintOf(w.fenceTypeId, w.player), fade);
    }
  }

  /**
   * The board's frame, drawn from the board polygon pushed OUTWARD so its inner
   * face sits on the play boundary rather than straddling it.
   *
   * Thicker than a fence on purpose: this is the enclosure, and a frame the same
   * weight as the player's own marks reads as just another fence. It takes the
   * bulge and the hit flash like any other wall, which is what makes a ball
   * slamming into the edge of the board finally register.
   */
  private drawOuterWall(
    game: CanvasGameState, light: LightScope, w2s: W2S, scale: number,
  ): void {
    // The VISIBLE outline: on a trimmed board the frame stays on the full
    // arena and the head-start strip sits inside it (lib/headStartStrip.ts).
    const poly = visibleOutline(game);
    if (!poly || poly.vertices.length < 3) return;

    const bodies = this.bodies, rims = this.rims;
    // Borrow drawSegment by pointing it at the unmasked graphics for the frame.
    this.bodies = this.outerBodies;
    this.rims = this.outerRims;
    try {
      // Each EDGE offset along its own outward normal and extended half a
      // thickness at each end, so neighbouring edges mitre instead of leaving
      // a notch at every corner (outwardEdges says why not a radial push).
      for (const seg of outwardEdges(poly, OUTER_WALL_THICKNESS / 2)) {
        this.drawSegment(seg.start, seg.end, OUTER_WALL_THICKNESS, true, light, w2s, scale, true);
      }
      // ...and on a trimmed board, the trimmed edge as a standard fence: the
      // strip is ground on the far side of a fence, which is what captured
      // ground always is. Here rather than with the other fences because the
      // fence mask is the trimmed board, and this fence lies just outside it.
      for (const seg of headStartFenceSegments(game, WALL_THICKNESS)) {
        this.drawSegment(seg.start, seg.end, WALL_THICKNESS, false, light, w2s, scale, true);
      }
    } finally {
      this.bodies = bodies;
      this.rims = rims;
    }
  }

  /**
   * The colours a fence of this type is drawn in.
   *
   * `null` for the standard fence, and that is not an optimisation: it makes
   * the standard path the SAME expressions it has always been, so adding fence
   * types cannot quietly restyle the fence every player already knows. A test
   * pins that standard's authored colour is PALETTE.accent, which is what lets
   * this branch be a no-op rather than a coincidence.
   */
  private tintOf(fenceTypeId: string | undefined, player?: number): number | null {
    if (!fenceTypeId || fenceTypeId === STANDARD_FENCE_ID) {
      // The partner's STANDARD fences, and only those. A typed fence keeps its
      // type's colour: which type is on the board is the more useful fact, and
      // the type colours are already a vocabulary the player has learned. The
      // standard fence has no colour of its own to lose, so it is the one that
      // can carry whose it is.
      return player ? PARTNER_FENCE : null;
    }
    const hex = getFenceType(fenceTypeId).color.replace("#", "");
    const n = Number.parseInt(hex, 16);
    return Number.isFinite(n) ? n : null;
  }

  /** A wall's sub-segments with the obstacle footprints removed. */
  private clippedSegments(w: Wall, game: CanvasGameState): { start: Vector2; end: Vector2 }[] {
    if (game.obstaclePolygons.length === 0) return [{ start: w.start, end: w.end }];
    let segs = this.clipCache.get(w);
    if (!segs) {
      segs = clipLineAgainstPolygons(w.start, w.end, game.obstaclePolygons);
      this.clipCache.set(w, segs);
    }
    return segs;
  }

  /**
   * Wall shadows, as true silhouette extrusions collected per intensity bucket.
   *
   * Two earlier attempts failed and both failures are instructive:
   *
   *   PER-SEGMENT QUADS sheared apart at the joins, because a long fence is
   *   stored as many short segments and each computed its offset at its own
   *   midpoint - a visible sawtooth along every fence.
   *
   *   PER-SEGMENT STROKES fixed the joins but produced a comb of teeth whenever
   *   the light ran nearly PARALLEL to the fence (which is exactly what happens
   *   on a down-right diagonal, since the monitor is off the bottom-right). The
   *   offset then slides lengthwise instead of sideways, and each segment's
   *   round cap pokes out past its neighbour.
   *
   * The correct shadow of a thick segment is the convex hull of its quad and
   * that quad translated by the light offset. When the light is parallel to the
   * wall the hull collapses onto the wall itself and NO shadow shows - which is
   * physically right, and is what the two broken versions were fighting.
   *
   * Bucketing by alpha keeps the distance falloff while making each bucket one
   * fill, so overlapping neighbours never double-darken.
   */
  private shadowRuns = new Map<number, Pt[][]>();

  private addShadow(
    a: Pt, b: Pt, nx: number, ny: number, half: number,
    offX: number, offY: number, alpha: number,
  ): void {
    const quad: Pt[] = [
      { x: a.x + nx * half, y: a.y + ny * half },
      { x: b.x + nx * half, y: b.y + ny * half },
      { x: b.x - nx * half, y: b.y - ny * half },
      { x: a.x - nx * half, y: a.y - ny * half },
    ];
    const hull = convexHull([...quad, ...quad.map(p => ({ x: p.x + offX, y: p.y + offY }))]);
    if (hull.length < 3) return;
    const bucket = Math.round(alpha * 20) / 20;
    let run = this.shadowRuns.get(bucket);
    if (!run) { run = []; this.shadowRuns.set(bucket, run); }
    run.push(hull);
  }

  /**
   * One band of a wall's ambient occlusion: the wall's own quad, widened.
   *
   * Deliberately NOT routed through addShadow. That builds a convex hull of
   * eight points to sweep a quad along the light offset, which is the right
   * shape for a cast shadow thrown some distance and pure waste for a band
   * that is not thrown anywhere. Measured: hulling this too cost 11% of the
   * light frame on an 85-wall board; the plain quad is free.
   */
  private addContact(
    a: Pt, b: Pt, nx: number, ny: number, half: number, alpha: number,
  ): void {
    const quad: Pt[] = [
      { x: a.x + nx * half, y: a.y + ny * half },
      { x: b.x + nx * half, y: b.y + ny * half },
      { x: b.x - nx * half, y: b.y - ny * half },
      { x: a.x - nx * half, y: a.y - ny * half },
    ];
    const bucket = Math.round(alpha * 20) / 20;
    if (bucket <= 0) return;
    let run = this.shadowRuns.get(bucket);
    if (!run) { run = []; this.shadowRuns.set(bucket, run); }
    run.push(quad);
  }

  private flushShadows(): void {
    for (const [alpha, polys] of this.shadowRuns) {
      for (const poly of polys) this.shadows.poly(poly);
      this.shadows.fill({ color: PALETTE.shadow, alpha });
    }
  }

  /**
   * A fence still growing. Lit exactly like a finished one - it is the same
   * physical object mid-extension, and giving it a different treatment would
   * make completion look like a substitution.
   *
   * Drawn from the WAYPOINT paths rather than start/end points, so a cut
   * bouncing off a mirror renders every leg instead of one straight line
   * through the geometry.
   */
  private drawGrowing(
    wall: CanvasGameState["activeWalls"][number],
    light: LightScope,
    w2s: W2S,
    scale: number,
  ): void {
    const thickness = Math.max(1, wall.thickness * scale);
    // The cut shows what it will BE, from the first frame. A fence that only
    // took its colour on completion would make the slot bar something you
    // verify afterwards rather than something you steer with.
    const tint = this.tintOf(wall.fenceTypeId, wall.player);

    // Walk each direction's completed legs, then the partial one it is on.
    const legs: Array<[Pt, Pt]> = [];
    const collect = (waypoints: { x: number; y: number }[], segIndex: number, tip: { x: number; y: number }) => {
      for (let i = 0; i < Math.min(segIndex, waypoints.length - 1); i++) {
        legs.push([w2s(waypoints[i].x, waypoints[i].y), w2s(waypoints[i + 1].x, waypoints[i + 1].y)]);
      }
      const from = waypoints[Math.min(segIndex, waypoints.length - 1)];
      if (from) legs.push([w2s(from.x, from.y), w2s(tip.x, tip.y)]);
    };
    collect(wall.startWaypoints, wall.startSegmentIndex, wall.startPoint);
    collect(wall.endWaypoints, wall.endSegmentIndex, wall.endPoint);
    // Remember which legs are the LIVE ones. collect() pushes each direction's
    // finished legs and then its partial one, so the advancing tip is always the
    // end of the leg it pushed last.

    this.drawGrowTip(wall.startWaypoints, wall.startSegmentIndex, wall.startPoint, w2s, scale, thickness);
    this.drawGrowTip(wall.endWaypoints, wall.endSegmentIndex, wall.endPoint, w2s, scale, thickness);

    for (const [a0, b0] of legs) {
      const { a, b } = snapSegment(a0, b0, snapWidth(thickness));
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.5) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const cast = shadowFor(light, mx, my, thickness);
      this.addShadow(
        a, b, nx, ny, thickness / 2,
        cast.dx * cast.length, cast.dy * cast.length, cast.alpha,
      );
      // Seated the same way a finished fence is: a growing one is the same
      // object mid-extension and must not read as a different material.
      const contact = contactFor(light, mx, my, thickness);
      for (const [spread, step] of AO_STEPS) {
        this.addContact(a, b, nx, ny, (thickness / 2) * spread, contact.alpha * AO_STRENGTH * step);
      }
      const amb = ambientAt(light, (a.x + b.x) / 2, (a.y + b.y) / 2);
      this.bodies
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({
          width: snapWidth(thickness),
          color: mix(PALETTE.shadow, tint ?? PALETTE.accentDim, 0.55 + amb * 0.45),
          alpha: 1, cap: "butt",
        });
      this.bodies
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({
          width: Math.max(1, snapWidth(thickness * 0.3)),
          color: tint === null
            ? mix(PALETTE.accentDim, PALETTE.accent, 0.3 * amb)
            : mix(mix(PALETTE.shadow, tint, 0.5), tint, 0.55 + 0.35 * amb),
          alpha: 0.8, cap: "butt",
        });
    }

    // The growing TIPS stay bright, and are now the only emissive thing a fence
    // has. That is deliberate: the tip is live, in-progress, and the one moment
    // a cut genuinely is energy rather than material.
    //
    // Skipped until the tip has actually moved, for exactly the reason
    // drawGrowTip gives for skipping the head: both tips start ON the swipe
    // point, so drawing them unconditionally put two stacked bright dots on the
    // board the instant a cut was armed and before anything had grown. The head
    // refused to do that and this did it anyway, which made the refusal
    // pointless.
    for (const [waypoints, segIndex, tip] of [
      [wall.startWaypoints, wall.startSegmentIndex, wall.startPoint],
      [wall.endWaypoints, wall.endSegmentIndex, wall.endPoint],
    ] as const) {
      const from = waypoints[Math.min(segIndex, waypoints.length - 1)];
      if (!from) continue;
      const a = w2s(from.x, from.y);
      const p = w2s(tip.x, tip.y);
      if (Math.hypot(p.x - a.x, p.y - a.y) < 1) continue;
      this.rims
        .circle(p.x, p.y, thickness * 0.7)
        .fill({ color: PALETTE.accentGlow, alpha: 0.85 * light.level });
    }
  }

  /**
   * One wall segment, in the SAME material language as the board's furniture.
   *
   * A fence used to be drawn emissive: a flat dark core with a full-chroma neon
   * centreline riding on it, unaffected by the light. Next to obstacles that are
   * genuinely lit (ambient-tinted body, rim only on the face pointing at the
   * monitor) that read as two unrelated art styles on one board.
   *
   * Now a fence is a lit object like everything else - its body is tinted by the
   * ambient falloff, and it keeps only a narrow accent core so the player can
   * still find their own cuts. It reads as a thing standing on the board rather
   * than a glowing line painted over it.
   */
  /**
   * The screen points to stroke this segment through.
   *
   * Two, snapped to the pixel grid, whenever nothing has hit it: that is every
   * wall on every frame, so the bulge has to cost nothing at rest, and a
   * straight fence has to keep landing exactly on the grid or its edges soften.
   *
   * When a ball HAS struck nearby, the segment is sampled into N_NODES points
   * and each is displaced by the impact bulge. Sampled and displaced in WORLD
   * space, then transformed: the displacement direction is a world normal, so
   * adding it to screen coordinates would point the wrong way the moment the
   * board is tilted. Doing it before w2s makes the tilt handle it for free.
   *
   * Not snapped in that case, deliberately. Snapping a curve to whole pixels
   * quantises a 6-unit bulge into a visible staircase, and the bulge is worth
   * more than the crispness for the half second it lasts.
   */
  private segmentPoints(
    startW: Vector2, endW: Vector2, w2s: W2S, snapTo: number, rigid = false,
  ): { pts: Pt[]; bulged: boolean } {
    if (rigid || !hasNearbyImpacts(startW, endW)) {
      const { a, b } = snapSegment(w2s(startW.x, startW.y), w2s(endW.x, endW.y), snapTo);
      return { pts: [a, b], bulged: false };
    }
    const pts: Pt[] = [];
    for (let i = 0; i < N_NODES; i++) {
      const t = i / (N_NODES - 1);
      const wx = startW.x + (endW.x - startW.x) * t;
      const wy = startW.y + (endW.y - startW.y) * t;
      // scale 1: world units in, world units out.
      const e = getEffectsAtPoint({ x: wx, y: wy }, 1);
      pts.push(w2s(wx + e.dx, wy + e.dy));
    }
    return { pts, bulged: true };
  }

  /** Queue a polyline through `pts`. Two points is the ordinary straight wall. */
  private path(g: Graphics, pts: Pt[]): Graphics {
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    return g;
  }

  /**
   * The bright head of a fence as it extends.
   *
   * A growing fence and a finished one were drawn identically, so a cut in
   * progress read as a line that already existed rather than as something being
   * built. The head is the one part of the board the player is actually looking
   * at while they draw, and it was the least distinguished thing on it.
   *
   * Drawn AFTER the legs would put the halo over the body; drawn before, the
   * body's own core runs over the trail and the two merge into one bright
   * taper into the head, which is the read we want.
   */
  private drawGrowTip(
    waypoints: { x: number; y: number }[],
    segIndex: number,
    tipW: { x: number; y: number },
    w2s: W2S,
    scale: number,
    thickness: number,
  ): void {
    const from = waypoints[Math.min(segIndex, waypoints.length - 1)];
    if (!from) return;
    const a = w2s(from.x, from.y);
    const t = w2s(tipW.x, tipW.y);
    const dx = t.x - a.x, dy = t.y - a.y;
    const len = Math.hypot(dx, dy);
    // A tip that has not moved yet has no direction; drawing a head there would
    // put a bright dot on the board the instant a cut is armed, before anything
    // has actually grown.
    if (len < 1) return;
    const ux = dx / len, uy = dy / len;

    // The hot stretch behind the head: the fence is being EXTRUDED, and the
    // metal nearest the tip has not cooled yet.
    const trail = Math.min(len, 30 * scale);
    this.bodies
      .moveTo(t.x - ux * trail, t.y - uy * trail)
      .lineTo(t.x, t.y)
      .stroke({
        width: Math.max(1, thickness * 0.6),
        color: PALETTE.accent,
        alpha: 0.5,
        cap: "round",
      });

    // A halo around the head.
    //
    // The tip is the one thing on the board the player is actually watching
    // while a cut runs - it is the answer to "do I make it" - and it was a flat
    // 2px dot, dimmer than the ball it is racing. Two soft passes under the
    // core give it presence without another texture or a blur filter, the same
    // trick the board rim uses to stand in for a glow.
    //
    // Unsnapped on purpose: it is a circle, and pixelGrid's rule is that curves
    // are left at native resolution for MSAA to resolve.
    const head = Math.max(1.5, thickness * 0.55);
    this.bodies
      .circle(t.x, t.y, head * 3.4)
      .fill({ color: PALETTE.accent, alpha: 0.1 });
    this.bodies
      .circle(t.x, t.y, head * 1.9)
      .fill({ color: PALETTE.accent, alpha: 0.22 });
    this.bodies
      .circle(t.x, t.y, head)
      .fill({ color: PALETTE.accentGlow, alpha: 0.95 });

    // A leading spark, thrown ahead of the head along its own direction. It is
    // what makes the tip read as ADVANCING rather than as a dot that happens to
    // be somewhere new each frame.
    this.bodies
      .circle(t.x + ux * head * 1.6, t.y + uy * head * 1.6, head * 0.45)
      .fill({ color: PALETTE.accentGlow, alpha: 0.55 });
  }

  private drawSegment(
    startW: Vector2,
    endW: Vector2,
    worldThickness: number,
    isEdge: boolean,
    light: LightScope,
    w2s: W2S,
    scale: number,
    /**
     * Never deform, whatever lands on it. The board's frame is the enclosure
     * rather than something the player built: a fence giving under a ball reads
     * as material, and the wall the whole board sits inside doing the same reads
     * as the room being made of rubber. Fine for one hit and wonky over a
     * session, which is how it was reported.
     */
    rigid = false,
    /** The fence type's colour, or null for the standard fence. */
    tint: number | null = null,
    /** 1 for a fence; a fading trail's share of its life, down toward 0. */
    fade = 1,
  ): void {
    const thickness = Math.max(1, worldThickness * scale);
    const { pts, bulged } = this.segmentPoints(startW, endW, w2s, snapWidth(thickness), rigid);
    const a = pts[0];
    const b = pts[pts.length - 1];

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    // Unit normal. Which of the two faces is lit is decided per wall by the
    // light, not by winding order, so a fence drawn in either direction lights
    // identically.
    const nx = -dy / len;
    const ny = dx / len;
    const half = thickness / 2;

    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;

    // ── 1. Cast shadow, and the contact under the fence ────────────────────
    const cast = shadowFor(light, midX, midY, thickness);
    this.addShadow(a, b, nx, ny, half, cast.dx * cast.length, cast.dy * cast.length, cast.alpha * fade);
    // A cast shadow is DISPLACED from its caster; what makes an object read as
    // standing on a surface rather than floating over it is the tight dark
    // patch right at its base. Balls, obstacles, props and stack objects have
    // all called contactFor since the light model was built. Fences were the
    // one class of standing object that never did, which is most of why they
    // read as painted lines next to an obstacle's slab.
    const contact = contactFor(light, midX, midY, thickness);
    for (const [spread, step] of AO_STEPS) {
      this.addContact(a, b, nx, ny, half * spread, contact.alpha * AO_STRENGTH * step * fade);
    }

    // ── 2. Body ────────────────────────────────────────────────────────────
    // Lit like a slab: the same mix(shadow, material, ambient) the obstacles
    // use, so a fence and a wall are visibly made of the same stuff.
    const amb = ambientAt(light, midX, midY);
    // A tinted fence is lit exactly like an untinted one; only the material it
    // is made of changes. Half-way to shadow keeps a bright type (ice, flare)
    // from reading as a light source rather than as a thing standing in one.
    const material = isEdge
      ? PALETTE.edge
      : (tint === null ? PALETTE.accentDim : mix(PALETTE.shadow, tint, 0.5));
    this.path(this.bodies, pts)
      .stroke({
        width: snapWidth(thickness),
        color: mix(PALETTE.shadow, material, 0.55 + amb * 0.45),
        alpha: fade,
        // A bulged run is one bent line rather than a chain of butted stubs, so
        // its joins have to be round or every sample point shows as a notch.
        cap: bulged ? "round" : "butt",
        join: "round",
      });

    if (!isEdge) {
      // A narrow accent core - the player's own mark still needs to be findable
      // at a glance. Much dimmer and thinner than the old neon centreline, and
      // it now dims with the ambient like everything else rather than emitting.
      this.path(this.bodies, pts)
        .stroke({
          join: "round",
          cap: bulged ? "round" : "butt",
          width: Math.max(1, snapWidth(thickness * 0.3)),
          // Deliberately kept well short of full accent: this is a lit material
          // catching the monitor, not a neon tube. Blending most of the way to
          // PALETTE.accent (the first attempt) left it as hot as before and
          // still clashing with the furniture around it.
          color: tint === null
            ? mix(PALETTE.accentDim, PALETTE.accent, 0.3 * amb)
            : mix(material, tint, 0.55 + 0.35 * amb),
          alpha: 0.8 * fade,
        });
    }

    // ── 3. Rim on the lit face ─────────────────────────────────────────────
    // Test BOTH faces and light whichever actually points at the monitor.
    const litPos = facing(light, midX + nx, midY + ny, nx, ny);
    const litNeg = facing(light, midX - nx, midY - ny, -nx, -ny);
    const useNx = litPos >= litNeg ? nx : -nx;
    const useNy = litPos >= litNeg ? ny : -ny;
    const lit = Math.max(litPos, litNeg);
    if (lit <= 0.02) return;

    const rx = useNx * half;
    const ry = useNy * half;
    // Same 1px rim, same strength constant as the obstacles and mirrors use, so
    // every lit edge on the board is spoken in one voice.
    // The rim rides the same curve, offset along the chord normal. Using a
    // per-point normal would be more correct and is not worth it: the bulge
    // peaks at six world units, so the curve's own normals never diverge from
    // the chord's by enough to see.
    this.path(this.rims, pts.map(p => ({ x: p.x + rx, y: p.y + ry })))
      .stroke({
        width: hairline(),
        color: isEdge ? PALETTE.edge : PALETTE.accentGlow,
        alpha: Math.min(0.95, lit * 0.95 * light.level) * fade,
        cap: bulged ? "round" : "butt",
        join: "round",
      });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** A shallow copy of a set of shadow runs: new lists, the same point arrays. */
function cloneRuns(runs: Map<number, Pt[][]>): Map<number, Pt[][]> {
  const out = new Map<number, Pt[][]>();
  for (const [k, v] of runs) out.set(k, v.slice());
  return out;
}

/**
 * A wall this layer draws as a fence. Board edges are drawn by drawOuterWall,
 * outside the mask that was eating their bulge, and obstacle boundaries by the
 * entity layer with their bodies; drawing either here too would double their
 * rim and shadow.
 */
function isFence(w: Wall): boolean {
  return !(w.isBoardEdge ?? w.id.startsWith("board-")) && !w.isObstacleBoundary;
}
