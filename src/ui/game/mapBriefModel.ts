/**
 * The map brief in pictures (MAP_BRIEF_PLAN.md), apart from the drawing so it
 * can be tested without a canvas.
 *
 * A brief is three panels: DO THIS (the action the map wants, played as a
 * short loop), GOAL (what the win counts, with the map's numbers) and HOW (the
 * fence that gets you there). Nothing about losing is pictured. The action and
 * the how are the one thing a map says about itself (`brief:` in map.yml); the
 * goal is read off the win spec, and the counts off the board, so a retuned
 * map cannot outdate its own brief.
 */
import type { TFunction } from "i18next";
import type { BriefAction, BriefHow, LevelConfig, MapBrief } from "@/types/level";
import type { WinCondition, WinSpec } from "@/types/winSpec";
import { mutatorById } from "@/lib/mapMutators";

export const BRIEF_ACTIONS: readonly BriefAction[] = ["breakBrick", "breakSlab", "throughDoor", "bounceKick", "breakCore", "hitBomb", "lockBall", "lockBlast", "plowThrough", "layTrail", "regrowBrick", "throughOneWay", "hatchBall", "fallIn", "tipOver"];
export const BRIEF_HOWS: readonly BriefHow[] = ["fenceDown", "fenceBehindDoor", "shutInWithSlab", "fenceIn", "lockNook", "claimCleared"];

/** What a goal panel pictures. */
export type BriefGoalKind = "brick" | "slab" | "lock" | "claim" | "zone" | "other";

export interface BriefGoal {
  kind: BriefGoalKind;
  /** The number the panel shows large. */
  count: number;
  /** How many of that thing the board holds, when the goal counts things; the panel shows "count / total". */
  total?: number;
  /** A percentage goal ("claim"): the count is the percent cleared. */
  percent?: boolean;
  /** The condition this came from, for the words behind a hold. */
  condition: WinCondition;
}

type Ent = { kind?: string; brittle?: boolean; breakable?: boolean; chest?: boolean; bouncer?: boolean; bomb?: boolean; regrow?: number; hatch?: string; oneWay?: string };

const entities = (level: Pick<LevelConfig, "entities">): Ent[] => (level.entities ?? []) as unknown as Ent[];
const isShard = (e: Ent) => e.brittle === true;
const isMonolith = (e: Ent) => (e.breakable === true || e.chest === true) && e.brittle !== true;

/** How many breakables of the clause's class the board holds. */
export function breakablesOnBoard(level: Pick<LevelConfig, "entities">, of: "shards" | "monoliths" | "any" | undefined): number {
  const all = entities(level);
  if (of === "monoliths") {
    return all.filter(isMonolith).length;
  }
  if (of === "any") {
    return all.filter(e => isShard(e) || isMonolith(e)).length;
  }
  return all.filter(isShard).length;
}

/**
 * The goal panels, one per required clause, in the spec's order. Only
 * `require` is read: an alternative is a door the player may take, and the
 * brief shows the job, not every way round it.
 */
export function briefGoals(spec: WinSpec, level: Pick<LevelConfig, "entities">): BriefGoal[] {
  const out: BriefGoal[] = [];
  for (const c of spec.require) {
    switch (c.kind) {
      case "smashed": {
        const kind: BriefGoalKind = c.of === "monoliths" ? "slab" : "brick";
        out.push({ kind, count: c.count, total: breakablesOnBoard(level, c.of), condition: c });
        break;
      }
      case "locks":
      case "superiorLocks":
      case "lockType":
        out.push({ kind: "lock", count: c.count, condition: c });
        break;
      case "allLocked":
        out.push({ kind: "lock", count: 1, condition: c });
        break;
      case "space":
        out.push({ kind: "claim", count: Math.max(0, Math.round(100 - c.threshold)), percent: true, condition: c });
        break;
      case "area":
        out.push({ kind: "zone", count: c.count, condition: c });
        break;
      default:
        out.push({ kind: "other", count: "count" in c && typeof c.count === "number" ? c.count : 1, condition: c });
    }
  }
  return out;
}

/**
 * The map's brief: what it says, else what the board suggests. A boss is a
 * core to break; a bomb on the board is the thing to hit; a patrol in front of
 * bricks is a door; bumpers kick; slabs crack; bricks break; and a map with
 * none of those is about the lock.
 */
export function briefOf(level: Pick<LevelConfig, "brief" | "entities" | "boss" | "win" | "guest" | "gravityWells" | "mutator">): MapBrief {
  if (level.brief) {
    return level.brief;
  }
  const all = entities(level);
  const has = (p: (e: Ent) => boolean) => all.some(p);
  let action: BriefAction = "lockBall";
  // A guest is the map's statement, so its action comes first (GUEST_BALLS_PLAN.md).
  if (level.guest === "payload") {
    action = "lockBlast";
  } else if (level.guest === "plow") {
    action = "plowThrough";
  } else if (level.guest === "trailblazer") {
    action = "layTrail";
  } else if (level.boss) {
    action = "breakCore";
  // The brick types and the board's own machines come before the plain brick
  // (BRICKS_PLAN.md maps 13 to 16): each is the map's statement.
  } else if (has(e => typeof e.regrow === "number" && e.regrow > 0)) {
    action = "regrowBrick";
  } else if (has(e => typeof e.hatch === "string" && e.hatch !== "")) {
    action = "hatchBall";
  } else if (has(e => e.oneWay !== undefined) && has(e => isShard(e) || isMonolith(e))) {
    action = "throughOneWay";
  // A room that tips is the loudest thing on any board that has one.
  } else if (mutatorById(level.mutator)?.behavior === "gravity" && has(e => isShard(e) || isMonolith(e))) {
    action = "tipOver";
  } else if ((level.gravityWells?.length ?? 0) > 0 && has(e => isShard(e) || isMonolith(e))) {
    action = "fallIn";
  } else if (has(e => e.bomb === true && e.brittle === true)) {
    action = "hitBomb";
  } else if (has(e => e.kind === "mover") && has(e => isShard(e) || isMonolith(e))) {
    action = "throughDoor";
  } else if (has(e => e.bouncer === true)) {
    action = "bounceKick";
  } else if (has(isMonolith)) {
    action = "breakSlab";
  } else if (has(isShard)) {
    action = "breakBrick";
  }
  const how: BriefHow = action === "lockBall" ? "lockNook" : action === "throughDoor" ? "fenceBehindDoor" : action === "breakSlab" ? "shutInWithSlab" : action === "lockBlast" ? "fenceIn" : action === "regrowBrick" ? "claimCleared" : "fenceDown";
  return { action, how };
}

/** The sentence behind a hold on the DO THIS panel. */
export function actionText(t: TFunction, action: BriefAction): string {
  return t(`brief.action.${action}`) as string;
}

/** The sentence behind a hold on the HOW panel. */
export function howText(t: TFunction, how: BriefHow): string {
  return t(`brief.how.${how}`) as string;
}

/** The figure a goal panel shows large, and the small one after it. */
export function goalFigure(goal: BriefGoal): { big: string; small: string } {
  if (goal.percent) {
    return { big: `${goal.count}%`, small: "" };
  }
  if (goal.total != null && goal.total > 0) {
    return { big: String(goal.count), small: `/ ${goal.total}` };
  }
  return { big: String(goal.count), small: "" };
}

// ── The loops' timing, shared by the drawings and their tests ─────────────

/** Seconds one loop of each action takes. */
export const ACTION_PERIOD: Record<BriefAction, number> = {
  breakBrick: 2.6, breakSlab: 3.9, throughDoor: 3.2, bounceKick: 2.8, breakCore: 3.4, hitBomb: 3.0, lockBall: 6.0,
  lockBlast: 4.4, plowThrough: 3.4, layTrail: 4.2,
  regrowBrick: 4.6, throughOneWay: 4.0, hatchBall: 3.2, fallIn: 3.4, tipOver: 4.6,
};

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
/** Where a value is between `a` and `b` as a 0..1 fraction, clamped. */
export const phase = (u: number, a: number, b: number): number => clamp01((u - a) / (b - a));
export const easeInOut = (x: number): number => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
export const easeOut = (x: number): number => 1 - (1 - x) * (1 - x);
export const lerp = (a: number, b: number, x: number): number => a + (b - a) * x;

/** The loop's 0..1 position at `seconds` into it. */
export function loopPhase(action: BriefAction, seconds: number): number {
  const p = ACTION_PERIOD[action];
  return ((seconds % p) + p) % p / p;
}

/**
 * When, within a loop, the thing being hit takes its hits: the frames a test
 * reads to say the loop shows what its sentence says. In loop fractions.
 */
export const ACTION_HITS: Record<BriefAction, number[]> = {
  breakBrick: [0.42],
  breakSlab: [0.28, 0.58, 0.85],
  throughDoor: [0.62],
  bounceKick: [0.35, 0.6],
  breakCore: [0.45, 0.9],
  hitBomb: [0.45],
  // Two locks: the nook behind a lip, then a bare corner closed with two fences.
  lockBall: [0.36, 0.89],
  // The lock, then the blast when the fuse has run.
  lockBlast: [0.3, 0.72],
  // Three bricks in a row, each a little later than the last: it is slowing.
  plowThrough: [0.3, 0.5, 0.72],
  // The cut lands on the trail and the pocket above it is claimed.
  layTrail: [0.68],
  // The brick breaks, then grows back.
  regrowBrick: [0.3, 0.78],
  // Through the membrane, then the brick behind it.
  throughOneWay: [0.42, 0.74],
  // The brick breaks and the hatchling is born.
  hatchBall: [0.4],
  // The ball enters the well and bends down into the brick.
  fallIn: [0.72],
  // One landing on each side of the tip.
  tipOver: [0.22, 0.78],
};
