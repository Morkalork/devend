/** Sample maps for the brief in pictures (MapBrief) in the gallery: not components, so they live apart from modalSamples.tsx. */
import type { LevelConfig } from "@/types/level";
// ── Maps for the brief in pictures (MapBrief) ─────────────────────────────

/** Map 2's board: nine glass bricks, seven to win, thirty seconds. */
export const LADDER_SAMPLE_BRICKS: LevelConfig = {
  id: "level-2", name: "Unit Tests", level: 2, sizeThreshold: 15, expectedCuts: 4, points: 22, timeLimit: 30,
  premise: "The one where nine bricks sit in the middle and thirty seconds is only enough if you fence your ball in around them.",
  brief: { action: "breakBrick", how: "fenceDown" },
  win: { require: [{ kind: "smashed", count: 7, of: "shards" }] },
  entities: [352, 420, 488].flatMap(x => [409, 439, 469].map(y => ({ id: `b-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true }))),
} as unknown as LevelConfig;

/** Map 7's board: a patrolled door and a vault of nine bricks, six to win. */
export const LADDER_SAMPLE_DOOR: LevelConfig = {
  id: "level-7", name: "Race Condition", level: 7, sizeThreshold: 15, expectedCuts: 4, points: 40, timeLimit: 60,
  premise: "The one where a patrol slides across the only door to the vault, so you fence the ball in behind it or wait for the gap.",
  brief: { action: "throughDoor", how: "fenceBehindDoor" },
  win: { require: [{ kind: "smashed", count: 6, of: "shards" }] },
  entities: [
    { id: "jamb-top", kind: "wall", shape: "rect", x: 555, y: 45, width: 26, height: 290 },
    { id: "door", kind: "mover", shape: "rect", x: 555, y: 395, width: 26, height: 110, axis: "vertical", range: 120, speed: 80 },
    ...[620, 688, 756].flatMap(x => [409, 439, 469].map(y => ({ id: `v-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true }))),
  ],
} as unknown as LevelConfig;

/** Map 7's board dealing the Payload as its guest (GUEST_BALLS_PLAN.md). */
export const LADDER_SAMPLE_GUEST: LevelConfig = {
  ...LADDER_SAMPLE_DOOR, id: "level-guest-sample", name: "Hotfix", guest: "payload",
  brief: { action: "lockBall", how: "fenceIn" },
};

/** Map 2's board dealing the Plow as its guest. */
export const LADDER_SAMPLE_PLOW: LevelConfig = {
  ...LADDER_SAMPLE_BRICKS, id: "level-plow-sample", name: "Bulldozer", guest: "plow",
  brief: { action: "plowThrough", how: "fenceDown" },
};

/** Map 2's board dealing the Trailblazer as its guest. */
export const LADDER_SAMPLE_TRAIL: LevelConfig = {
  ...LADDER_SAMPLE_BRICKS, id: "level-trail-sample", name: "Tracer", guest: "trailblazer",
  brief: { action: "layTrail", how: "fenceDown" },
};

/** Map 2's board with a toolbox (TOOLBOX_PLAN.md): two standard fences, four Flares, a Freeze All. */
export const LADDER_SAMPLE_TOOLBOX: LevelConfig = {
  ...LADDER_SAMPLE_BRICKS, id: "level-toolbox-sample", name: "Toolbox",
  toolbox: [{ tool: "standard", count: 2 }, { tool: "flare", count: 4 }, { tool: "freezeAll", count: 1 }],
};
