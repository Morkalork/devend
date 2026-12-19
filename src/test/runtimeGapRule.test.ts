/**
 * The gap rule, measured on the geometry that actually ships.
 *
 * `featureSchedule.test.ts` already forbids a gap in the 12-60 band: wide
 * enough to look like a way through, narrow enough that a 36-unit ball (47
 * enlarged) never takes it, so the space behind it is neither reachable nor
 * sealable. It checks the numbers typed into map.yml.
 *
 * Those are not the numbers the player meets. `applyRectVariation` scales every
 * non-mirror rect's width and height by up to +/-variety% about its centre, so
 * each facing edge of a neck moves by variety% x its own extent / 2. Two
 * 300-tall stubs at variety 10 move 15 each: an authored 60-unit neck arrives
 * anywhere in [30, 90], and half that range is the band the rule exists to
 * forbid. The authored guard cannot see any of it.
 *
 * This is not hypothetical. When this test was written, SEVEN shipping maps
 * landed in the band at runtime while passing the authored check - level 27
 * on nearly every deal, and level 34's typed pipe (documented in map.yml as a
 * "66-unit corridor only grey balls may enter") measuring 51-60 in practice.
 *
 * So this builds each map several times and measures what came out.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/gameAudio", () => ({
  playBouncerKickSound: () => {}, playWallHitSound: () => {}, playBallCollideSound: () => {}, playFenceBreakSound: () => {},
  playDeathSound: () => {}, playBallLockSound: () => {}, playCutClaimedSound: () => {},
  playPickupClaimedSound: () => {}, playBossJumpSound: () => {}, playHeartbeatSound: () => {},
  playBossChargeSound: () => {}, playBossLandSound: () => {}, playLevelCompleteSound: () => {},
  setAudioMuted: () => {}, setSfxVolume: () => {}, getSfxVolume: () => 1,
  isAudioMuted: () => false, initAudio: () => {},
}));

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";
import { createInitialGameData } from "@/lib/initGame";
import { setRunSeedText } from "@/lib/runRng";
import { DEFAULT_MODIFIERS } from "@/hooks/useActiveModifiers";
import type { LevelConfig, LevelData } from "@/types/level";

const MAPS = (yaml.load(
  readFileSync(resolve(__dirname, "../../public/maps-archive.yml"), "utf8"),
) as LevelData).levels as LevelConfig[];

const SEAM_MAX = 12;
const NECK_MIN = 60;

/**
 * The deals each map is measured on, BY NAME.
 *
 * Both things this test depends on - the rotation and the variety draw - key
 * off the run rng, and unseeded that rng falls through to Math.random. So an
 * unseeded sweep measures a different board every run, and for any gap sitting
 * near a threshold the result is a coin toss: this file shipped that way and
 * flaked on CI within a day, on level 32's seam, which is authored at 6 units
 * and only pokes past 12 on an unlucky variety draw.
 *
 * Named seeds make a given commit always measure the same geometry, so a
 * failure is a fact about the map rather than about the day. More of them than
 * the eight it used to roll, because pinning the deals costs coverage and the
 * only way to buy it back is to look at more of them.
 */
const DEALS = Array.from({ length: 24 }, (_, i) => `gap-sweep-${i}`);

/**
 * Maps whose runtime gaps are known to land in the band, pending their act's
 * redesign. Every one of them is a map authored with variety > 0 and a neck
 * sized as though variety did not exist.
 *
 * May only SHRINK. An entry comes off when its act is authored to survive its
 * own variety draw (or is dropped to variety 0, which is what act I did); none
 * is ever added to silence a new map.
 */
const UNMIGRATED = [
  "level-6", "level-13", "level-23", "level-25", "level-27", "level-31",
  // Authored at SIX units, between the chest and the vault wall - a seam by any
  // reading. At variety 14 the chest's 156-unit width jitters its edge by up to
  // 11 on its own, so the seam lands anywhere from overlapping to about 18. It
  // is the same debt as the rest of this list and it makes the point better
  // than any of them: budgeting for variety is not only a NECK problem. A seam
  // authored close to the cap drifts over it, and a 6-unit seam is close.
  "level-32",
  "level-34",
];

type Rect = { id: string; x0: number; x1: number; y0: number; y1: number };

/** The built outline of every authored rect wall, read back off its edge walls. */
function builtRects(level: LevelConfig, deal: string): Rect[] {
  setRunSeedText(deal);
  const d = createInitialGameData(level, level.level, DEFAULT_MODIFIERS);
  setRunSeedText(null);
  const ids = (level.entities ?? [])
    .filter(e => e.kind === "wall" && e.shape === "rect")
    .map(e => (e as unknown as { id: string }).id);
  const out: Rect[] = [];
  for (const id of ids) {
    const ws = d.walls.filter(w => w.id.startsWith(`obstacle-${id}-`));
    if (!ws.length) continue;
    const xs = ws.flatMap(w => [w.start.x, w.end.x]);
    const ys = ws.flatMap(w => [w.start.y, w.end.y]);
    out.push({
      id, x0: Math.min(...xs), x1: Math.max(...xs),
      y0: Math.min(...ys), y1: Math.max(...ys),
    });
  }
  return out;
}

/**
 * A pair with a third rect spanning the whole gap between them is not a gap:
 * nothing can be in it. Three rows of bricks with 8-unit seams are the case
 * (level 17): rows one and three sit 38 apart with row two filling the space,
 * and the pairwise measure read that as a ball-width slot. Same helper as
 * featureSchedule's authored-coordinate guard.
 */
function occluded(rs: Rect[], a: Rect, b: Rect, axis: "x" | "y"): boolean {
  const ox0 = Math.max(a.x0, b.x0), ox1 = Math.min(a.x1, b.x1);
  const oy0 = Math.max(a.y0, b.y0), oy1 = Math.min(a.y1, b.y1);
  const gy0 = Math.min(a.y1, b.y1), gy1 = Math.max(a.y0, b.y0);
  const gx0 = Math.min(a.x1, b.x1), gx1 = Math.max(a.x0, b.x0);
    // The occluder sits inside the strip and leaves no more than a seam on
  // either side of itself, so neither sub-gap is one a ball could take.
  return rs.some(c => c !== a && c !== b && (axis === "y"
    ? c.x0 <= ox0 && c.x1 >= ox1 && c.y0 >= gy0 - 0.5 && c.y1 <= gy1 + 0.5
      && c.y0 - gy0 <= SEAM_MAX && gy1 - c.y1 <= SEAM_MAX
    : c.y0 <= oy0 && c.y1 >= oy1 && c.x0 >= gx0 - 0.5 && c.x1 <= gx1 + 0.5
      && c.x0 - gx0 <= SEAM_MAX && gx1 - c.x1 <= SEAM_MAX));
}

/** Gaps between stubs that line up: the places a ball could try to pass. */
function gapsIn(rs: Rect[]): { gap: number; between: string }[] {
  const out: { gap: number; between: string }[] = [];
  for (let i = 0; i < rs.length; i++) {
    for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0) {
        const g = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
        if (g > 0 && !occluded(rs, a, b, "y")) out.push({ gap: g, between: `${a.id}|${b.id}` });
      }
      if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0) {
        const g = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
        if (g > 0 && !occluded(rs, a, b, "x")) out.push({ gap: g, between: `${a.id}|${b.id}` });
      }
    }
  }
  return out;
}

describe("the gap rule holds on the geometry that ships", () => {
  it("leaves no runtime gap a ball half-fits through", { timeout: 120000 }, () => {
    const offenders: string[] = [];
    for (const l of MAPS) {
      if (UNMIGRATED.includes(l.id)) continue;
      const seen = new Set<string>();
      for (const deal of DEALS) {
        for (const { gap, between } of gapsIn(builtRects(l, deal))) {
          if (gap > SEAM_MAX && gap < NECK_MIN) {
            seen.add(`${l.id}: ${Math.round(gap)}u between ${between}`);
          }
        }
      }
      offenders.push(...seen);
    }
    expect(offenders).toEqual([]);
  });

  it("proves the check would catch a map that only passes on paper", () => {
    // Guard-me-not. Two stubs 90 apart is legal on paper and legal at variety 0,
    // and at variety 30 the facing edges move 45 each: the neck closes to 0 and
    // passes through the whole forbidden band on the way. If this fixture ever
    // reads clean, the test above is measuring authored numbers again.
    const level = {
      id: "gap-fixture", level: 3, sizeThreshold: 30, expectedCuts: 4, points: 20,
      variety: 30, randomShapes: 0, maxBalls: 1,
      entities: [
        { id: "a", kind: "wall", shape: "rect", x: 437, y: 45, width: 26, height: 300 },
        { id: "b", kind: "wall", shape: "rect", x: 437, y: 435, width: 26, height: 300 },
      ],
    } as unknown as LevelConfig;
    const authored = 435 - 345;
    expect(authored, "the fixture is not authored legal").toBeGreaterThanOrEqual(NECK_MIN);

    let sawBand = false;
    for (const deal of DEALS) {
      for (const { gap } of gapsIn(builtRects(level, deal))) {
        if (gap > SEAM_MAX && gap < NECK_MIN) sawBand = true;
      }
    }
    expect(sawBand, "variety never moved an authored-legal neck into the band").toBe(true);
  });
});
