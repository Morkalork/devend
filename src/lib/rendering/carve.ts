/**
 * Scars cut out of a breakable's outline (physics/destructibles.ts records
 * them, one per wear step). Shared by the sleek 2D layer, which carves the
 * screen hull, and the 3D solids, which carve the slab they extrude, so both
 * renderers show the same wear. Pure.
 */
import type { ImpactDent } from "@/types/game";

type Pt = { x: number; y: number };
type W2S = (x: number, y: number) => Pt;

/**
 * How deep a single recorded hit bites into the hull, in world units.
 *
 * Bigger than the transient impact give (12) on purpose: that one is a wall
 * flexing and springing back, this one is material that is gone. If damage did
 * not read deeper than a bounce, the permanent thing would look like the
 * temporary one.
 */
export const CARVE_DEPTH = 16;
/** How far along the hull one bite is felt, in world units. */
export const CARVE_SIGMA = 26;

/**
 * Bite the recorded impact points OUT of an outline.
 *
 * The dents were drawn as radiating cracks and a small dark pit, which reads as
 * a mark ON the surface rather than material missing FROM it. A breakable that
 * has taken three of four hits should be visibly chewed at its silhouette, so
 * you can see how close it is to going without counting anything.
 *
 * Pulls the contour toward the object's centre with a Gaussian falloff, which
 * gives the rounded half-circle bite a ball would leave rather than a notch cut
 * with a knife. Depth rides the hit's own strength, so a graze scallops it and
 * a heavy strike takes a chunk.
 */
export function carveContour(pts: Pt[], w2s: W2S, dents?: ImpactDent[]): Pt[] {
  if (!dents || dents.length === 0) return pts;
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;

  // Screen units per world unit, so the bite is the same physical size at any
  // zoom. Taken from the transform rather than assumed.
  const o = w2s(0, 0), u = w2s(1, 0);
  const k = Math.hypot(u.x - o.x, u.y - o.y) || 1;

  return pts.map(p => {
    let depth = 0;
    for (const d of dents) {
      const hit = w2s(d.x, d.y);
      const dist = Math.hypot(p.x - hit.x, p.y - hit.y) / k;
      if (dist > CARVE_SIGMA * 2.5) continue;
      depth += CARVE_DEPTH * (d.s ?? 1) * Math.exp(-(dist * dist) / (2 * CARVE_SIGMA * CARVE_SIGMA));
    }
    if (depth <= 0.01) return p;
    // Never past the centre: a bite deep enough to cross the middle would fold
    // the polygon inside out and render as a bow tie.
    const toX = cx - p.x, toY = cy - p.y;
    const reach = Math.hypot(toX, toY) || 1;
    const move = Math.min(depth * k, reach * 0.45);
    return { x: p.x + (toX / reach) * move, y: p.y + (toY / reach) * move };
  });
}

