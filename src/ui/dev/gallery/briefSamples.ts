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

/** Map 13's board: two rows of regrowing bricks, eight down at once to win (BRICKS_PLAN.md maps 13 to 16). */
export const LADDER_SAMPLE_REGROW: LevelConfig = {
  id: "level-13", name: "Flaky Tests", level: 13, sizeThreshold: 15, points: 70, timeLimit: 60,
  premise: "The one where every brick you break grows back in twelve seconds, so you fence the cleared ground off before it does.",
  brief: { action: "regrowBrick", how: "claimCleared" },
  toolbox: [{ tool: "standard", count: 6 }, { tool: "tripwire", count: 2 }],
  win: { require: [{ kind: "smashed", count: 7, of: "shards" }] },
  entities: [165, 668].flatMap(y => [255, 321, 387, 453, 519, 585].map(x => ({ id: `r-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true, regrow: 12 }))),
} as unknown as LevelConfig;

/** Map 14's board: a membrane for a door, nine bricks in the vault, seven to win. */
export const LADDER_SAMPLE_ONEWAY: LevelConfig = {
  id: "level-14", name: "Read Only", level: 14, sizeThreshold: 15, points: 75, timeLimit: 60,
  premise: "The one where the vault's door only opens inward, so once your ball is in it stays with the bricks until they are gone.",
  brief: { action: "throughOneWay", how: "fenceDown" },
  toolbox: [{ tool: "standard", count: 5 }, { tool: "freezeAll", count: 1 }],
  win: { require: [{ kind: "smashed", count: 7, of: "shards" }] },
  entities: [
    { id: "jamb-top", kind: "wall", shape: "rect", x: 560, y: 45, width: 26, height: 345 },
    { id: "jamb-bottom", kind: "wall", shape: "rect", x: 560, y: 510, width: 26, height: 345 },
    { id: "membrane", kind: "wall", shape: "rect", x: 560, y: 390, width: 26, height: 120, oneWay: "right" },
    ...[630, 696, 762].flatMap(x => [420, 450, 480].map(y => ({ id: `v-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true }))),
  ],
} as unknown as LevelConfig;

/** Map 15's board: a block of sixteen, the four at its heart hatching a ball each. */
export const LADDER_SAMPLE_HATCH: LevelConfig = {
  id: "level-15", name: "Fork Bomb", level: 15, sizeThreshold: 15, points: 80, timeLimit: 30,
  premise: "The one where the bricks at the heart of the block hatch a ball each when they break, so the swarm that clears the board is the swarm that eats your fences.",
  brief: { action: "hatchBall", how: "fenceDown" },
  toolbox: [{ tool: "standard", count: 5 }, { tool: "guardrail", count: 2 }],
  win: { require: [{ kind: "smashed", count: 14, of: "shards" }] },
  entities: [321, 387, 453, 519].flatMap((x, c) => [394, 424, 454, 484].map((y, r) => ({
    id: `f-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true,
    ...((c === 1 || c === 2) && (r === 1 || r === 2) ? { hatch: "fork" } : {}),
  }))),
} as unknown as LevelConfig;

/** Map 16's board: a block of 36 in a room that tips a quarter every ten seconds, 22 to win. */
export const LADDER_SAMPLE_TIP: LevelConfig = {
  id: "level-16", name: "Memory Leak", level: 16, sizeThreshold: 15, points: 31, timeLimit: 60, neverRotates: true,
  premise: "The one where everything falls and the whole room tips a quarter every ten seconds, so the bricks you cannot reach now are the ones you land on next.",
  brief: { action: "tipOver", how: "fenceDown" },
  mutator: "tipping",
  toolbox: [{ tool: "standard", count: 4 }, { tool: "ice", count: 2 }],
  win: { require: [{ kind: "smashed", count: 22, of: "shards" }] },
  entities: [0, 1, 2, 3, 4, 5].flatMap(r => [0, 1, 2, 3, 4, 5].map(c => ({ id: `t-${r}-${c}`, kind: "wall", shape: "rect", x: 315 + 46 * c, y: 315 + 46 * r, width: 40, height: 40, brittle: true }))),
} as unknown as LevelConfig;

/** A gravity well over the lower half, twelve bricks along the bottom, ten to win (no ladder map now: the brief's well picture). */
export const LADDER_SAMPLE_WELL: LevelConfig = {
  id: "level-16", name: "Memory Leak", level: 16, sizeThreshold: 15, points: 85, timeLimit: 50, neverRotates: true,
  premise: "The one where the lower half pulls everything down into the bricks, so the ball keeps coming back to them and never leaves you a safe line.",
  brief: { action: "fallIn", how: "fenceDown" },
  toolbox: [{ tool: "standard", count: 4 }, { tool: "ice", count: 2 }],
  win: { require: [{ kind: "smashed", count: 10, of: "shards" }] },
  gravityWells: [{ x: 45, y: 450, width: 810, height: 405, turnRate: 3, pull: "down" }],
  entities: [321, 387, 453, 519].flatMap(x => [763, 793, 823].map(y => ({ id: `s-${x}-${y}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true }))),
} as unknown as LevelConfig;
