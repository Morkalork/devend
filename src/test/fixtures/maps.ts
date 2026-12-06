/**
 * The map sets a test can read, and the rule for choosing.
 *
 * The ladder was started over for the brick pivot (BRICKS_PLAN.md), so
 * `public/map.yml` is a handful of maps and almost every mechanic the engine
 * has is on no shipped map. The engine still has those mechanics, and their
 * tests need a board to run on. The archived maps are that board.
 *
 *   LADDER       what the game actually loads and a player actually plays
 *   ARCHIVE      the 45 maps before the pivot (public/maps-archive.yml): not
 *                played in a run, but served, and opened in the Playground
 *   RETIRED      maps 11-35 of an earlier rebuild, kept only as engine fixtures
 *   ENGINE_MAPS  the archive and the retired maps, archive first
 *
 * A test about a MECHANIC ("does a one-way wall hold a ball in") reads
 * ENGINE_MAPS or ARCHIVE: it is asking about physics, and physics does not
 * care which file the board came from. A test about how the archived ladder
 * was DESIGNED ("every act closes with a boss") reads ARCHIVE, and keeps those
 * maps sound for as long as they can be opened. A test about what a player is
 * dealt reads LADDER.
 *
 * ENGINE_MAPS deliberately leaves the new ladder out: its level numbers start
 * again at 1, and `byLevel(ENGINE_MAPS, 2)` has to keep meaning the map those
 * tests were written against.
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import type { LevelConfig, LevelData } from "@/types/level";

const HERE = dirname(fileURLToPath(import.meta.url));

function load(path: string): LevelConfig[] {
  const doc = yaml.load(readFileSync(path, "utf8")) as LevelData;
  return doc.levels as LevelConfig[];
}

/** The shipped ladder: what `useLevelManager` builds a run out of. */
export const LADDER: LevelConfig[] = load(resolve(HERE, "../../../public/map.yml"));

/** The 45 maps before the brick pivot: the Playground's archive, and the engine's test boards. */
export const ARCHIVE: LevelConfig[] = load(resolve(HERE, "../../../public/maps-archive.yml"));

/** Maps 11-35 before the rebuild. Not content, not playable, not a plan. */
export const RETIRED: LevelConfig[] = load(resolve(HERE, "retired-maps.yml"));

/** The highest level number the ladder currently reaches; it climbs as maps land. */
export const LADDER_END: number = Math.max(...LADDER.map(l => l.level ?? 0));

/** The highest level number in the archive. */
export const ARCHIVE_END: number = Math.max(...ARCHIVE.map(l => l.level ?? 0));

/** Every board an engine test may legitimately run against. */
export const ENGINE_MAPS: LevelConfig[] = [...ARCHIVE, ...RETIRED];

/** A map by its level number, from whichever set was passed. */
export function byLevel(levels: LevelConfig[], n: number): LevelConfig | undefined {
  return levels.find(l => l.level === n);
}

/** A map by id, or a thrown error naming the id - a silent undefined is worse. */
export function byId(levels: LevelConfig[], id: string): LevelConfig {
  const found = levels.find(l => l.id === id);
  if (!found) throw new Error(`no map "${id}" in this set (${levels.length} maps)`);
  return found;
}

/**
 * The nine-brick block: the brick ladder's map 2 as it first shipped (a 3x3
 * block of one-touch bricks in the middle of an open board, two balls), kept
 * as an engine fixture after the map was redesigned into the tutorial on
 * bricks and blocks. The brick RULES (brickHeldLock, brickBurial,
 * brickNeverAWall) were written against this board: a brick is a brick on any
 * map, and these tests ask about physics, not about what a player is dealt.
 */
export const BRICK_BLOCK: LevelConfig = {
  id: "brick-block",
  name: "Brick Block",
  level: 2,
  premise: "The one where nine bricks sit in the middle and thirty seconds is only enough if you fence the balls in around them.",
  sizeThreshold: 15,
  timeLimit: 30,
  expectedCuts: 4,
  points: 5,
  variety: 0,
  randomShapes: 0,
  maxBalls: 2,
  pickupChance: 0,
  win: { require: [{ kind: "smashed", count: 9, of: "shards" }] },
  entities: [352, 420, 488].flatMap((x, col) => [409, 439, 469].map((y, row) => ({
    id: `brick-${"abc"[row]}${col + 1}`, kind: "wall", shape: "rect", x, y, width: 60, height: 22, brittle: true,
  }))),
  balls: [],
} as unknown as LevelConfig;

/**
 * Four slabs, one in each quarter of an open board: the brick ladder's map 3
 * as it first shipped, kept as an engine fixture after the map was rebuilt
 * around alcoves. captureCracks.test was written against this board (a fence
 * drawn just under the top-left slab), and asks about the grid, not the map.
 */
export const SLAB_QUARTERS: LevelConfig = {
  id: "slab-quarters",
  name: "Slab Quarters",
  level: 3,
  premise: "The one where every slab takes three solid hits, so you break one and lock up, or break three.",
  sizeThreshold: 15,
  timeLimit: 45,
  expectedCuts: 4,
  points: 10,
  variety: 0,
  randomShapes: 0,
  maxBalls: 2,
  pickupChance: 0,
  win: {
    require: [{ kind: "smashed", count: 1, of: "monoliths" }, { kind: "locks", count: 1 }],
    alsoWinIf: [{ kind: "smashed", count: 3, of: "monoliths" }],
  },
  entities: [["nw", 180, 270], ["ne", 630, 270], ["sw", 180, 590], ["se", 630, 590]].map(([k, x, y]) => ({
    id: `slab-${k}`, kind: "wall", shape: "rect", x, y, width: 90, height: 40, breakable: true, hitsToBreak: 3,
  })),
  balls: [],
} as unknown as LevelConfig;
