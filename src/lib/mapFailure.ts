/**
 * Why the map was lost, carried from the physics layer to the screen that has
 * to explain it.
 *
 * Every way of failing a map used to end in the same two frames: a red flash, a
 * shake, and either a remount or a generic GAME OVER. The reason existed only
 * as the branch that fired and was discarded on the way out, so the one moment
 * the player most needs to know what happened is the moment the game says
 * least. Running out of time was the worst of them - a life gone and the map
 * silently back at the start, with nothing on screen having named the clock.
 *
 * There are two halves to an honest answer, and the trigger alone is only the
 * first:
 *
 *   - WHAT ENDED IT. The clock, the fence budget, or a gate zone that no ball
 *     can reach any more.
 *   - WHAT WAS STILL MISSING. The requirements that were not met yet, each with
 *     how close it had come. "Out of time" tells a player the rule; "out of
 *     time, and you still needed 2 locks, you had 1" tells them the game.
 *
 * Pure and free of both LevelConfig and CanvasGameState: it takes the spec and
 * the snapshot the win check has already computed, so it cannot disagree with
 * the gate it is reporting on, and a test can build one in two lines.
 */
import type { TFunction } from "i18next";
import type { WinSpec, WinSnapshot, WinConditionProgress } from "@/types/winSpec";
import { evaluateWinCondition } from "@/lib/winSpec";

/** What ended the map. Every one of these costs a life. */
export type MapFailKind =
  /** The map deadline passed (mapTiming's limit, authored or the default ramp). */
  | "timeUp"
  /** The last fence in the map's budget completed without winning (WIP Limit). */
  | "outOfFences"
  /** The map's toolbox is empty with the map unwon (TOOLBOX_PLAN.md). */
  | "outOfTools"
  /** A gate Colored Area with no target ball left that could still reach it. */
  | "areaUnreachable"
  /** A ball sealed inside a launcher barrel before it had finished ejecting. */
  | "launcherPrematureLock"
  /**
   * A ball hit a fence while it was still growing.
   *
   * The commonest death in the game, and the one the old code argued needed no
   * sentence because the player watched it happen. That holds while the map
   * continues; it does not hold on the last life, where the run ends and the
   * results screen showed a bare GAME OVER.
   */
  | "ballHitFence"
  /**
   * A mover ran through a fence while it was still growing.
   *
   * Kept apart from ballHitFence because the lesson is different: a ball is
   * dodgeable and a patrolling mover is a timing window, and "your fence was
   * cut by a ball" would be a lie about which thing on the board killed you.
   */
  | "moverHitFence"
  /**
   * Every ball locked with the map's requirements still unmet.
   *
   * Sealing the last ball used to be a free win on 27 of the 35 maps: the
   * `allLocked` alternative shipped the map whatever the board looked like,
   * and even without it captureUnreachableCells writes off the whole board the
   * instant nothing is in play, so the space clause was met as a consequence.
   * Locking everything therefore beat any map whose win was only space, with
   * every object on it untouched.
   *
   * Nothing can change once no ball is in play - a slab cannot be smashed, a
   * zone cannot be entered - so an unmet requirement at that moment is final,
   * and saying so immediately is kinder than a board that quietly cannot be
   * finished. Same shape as areaUnreachable, which has always ended a gate map
   * whose zone became impossible.
   */
  | "lockedOut"
  /**
   * A breakable the map still needs was fenced off with no ball beside it.
   *
   * The counterpart to the lock refusal in smashReach: a pocket sealed WITH a
   * ball in it simply does not lock, so the slab stays winnable. Sealed with no
   * ball there is nothing to refuse for - the ground is claimed, no ball can
   * ever reach the slab again, and the smash clause can no longer be met.
   *
   * Its own kind rather than folded into areaUnreachable, though the shape is
   * identical, because the thing that became impossible is different and the
   * player needs to be told which: a zone you can no longer deliver to and a
   * slab you can no longer hit are different mistakes with different lessons.
   */
  | "objectiveBuried"
  /**
   * A requirement the map still needs was put out of reach by the board.
   *
   * The general form of the two above, for the clauses that never had a guard
   * of their own: a split side whose ground no ball can enter, a delivery box
   * sealed away, a terminal or a seam span buried under claimed space. See
   * physics/requirementReach.ts, which owns the question and explains why the
   * remaining clause kinds cannot be lost this way.
   *
   * Level 2 is why it exists. Its win wants a lock on each side of the midline,
   * closing the doorway with both balls on one side makes the other side
   * impossible forever, and levels 1-3 have no deadline - so the map neither
   * ended nor failed, and the only exit was to lock the last ball on the wrong
   * side on purpose.
   */
  | "requirementUnreachable"
  /**
   * A boss was trapped outside every gate box, so it is locked and unshipped
   * and can never be shipped. Its own kind because the lesson is exact: the
   * trap was right, the place was wrong (coloredAreas.bossTrappedOutside).
   */
  | "bossOutside";

/**
 * Every kind, as a runtime list.
 *
 * Built from an exhaustive Record so that adding a kind to the union without
 * adding it here is a COMPILE error, not a silent gap. The alternative - a
 * hand-written array - is what let `launcherPrematureLock` ship without ever
 * being checked for having words in the three locales.
 */
const ALL_FAIL_KINDS: Record<MapFailKind, true> = {
  timeUp: true,
  outOfFences: true,
  outOfTools: true,
  areaUnreachable: true,
  launcherPrematureLock: true,
  ballHitFence: true,
  moverHitFence: true,
  lockedOut: true,
  objectiveBuried: true,
  requirementUnreachable: true,
  bossOutside: true,
};

export const MAP_FAIL_KINDS = Object.keys(ALL_FAIL_KINDS) as MapFailKind[];

export interface MapFailure {
  kind: MapFailKind;
  /**
   * The requirements still unmet when it ended, each carrying `current` and
   * `target` so the explanation can be specific rather than a restatement of
   * the map's rules.
   *
   * Can legitimately be empty: a gate map whose zone became unreachable has
   * failed on a board property, not on a counter, so there may be nothing to
   * list beyond the kind. The UI must read an empty list as "the kind says it
   * all" and not as "no reason".
   */
  unmet: WinConditionProgress[];
  /**
   * Each Acceptance Criterion met, missed or unchecked (null) on the board as
   * the map failed, in winConditions' order. Attached on the way to the
   * screen (GameCanvas), where the board is at hand; the failed screen draws
   * the pre-map ticket with these marks.
   */
  criteriaMet?: (boolean | null)[];
}

/**
 * Build the failure from the same spec and snapshot the win check just read.
 *
 * Only `require` is considered. An unmet ALTERNATIVE is not a reason the map
 * was lost - it is a door the player chose not to take - and listing every
 * "or else" clause as a failure would bury the requirement that actually
 * stopped them.
 */
export function mapFailure(
  kind: MapFailKind, spec: WinSpec, snap: WinSnapshot,
): MapFailure {
  return {
    kind,
    unmet: spec.require
      .map(c => evaluateWinCondition(c, snap))
      .filter(p => !p.met),
  };
}

/** The headline: one short sentence naming what ended the map. */
export function failHeadline(t: TFunction, failure: MapFailure): string {
  return t(`mapFailure.${failure.kind}`) as string;
}

/**
 * One line per unmet requirement, in the map's own terms plus the numbers.
 *
 * Rendered from the condition and the progress ALONE, never from LevelConfig,
 * so the result screen can explain a failure it was handed without also having
 * to be handed the level it came from. `target` already carries everything the
 * level would have contributed (underPar's target is par plus its delta, worked
 * out when the snapshot was taken).
 */
export function failLines(t: TFunction, failure: MapFailure): string[] {
  return failure.unmet.map(p => {
    const c = p.condition;
    const v = { current: p.current, target: p.target };
    switch (c.kind) {
      case "space": return t("mapFailure.needSpace", v) as string;
      case "locks": return t("mapFailure.needLocks", v) as string;
      case "superiorLocks": return t("mapFailure.needSuperior", v) as string;
      case "area": return t("mapFailure.needArea", v) as string;
      case "lockType": return t("mapFailure.needLockType", { ...v, ball: c.ballType }) as string;
      // `current`/`target` are sides here, not balls - see evaluateWinCondition.
      case "splitLocks": return t("mapFailure.needSplitLocks", { ...v, each: c.count }) as string;
      case "boss": return t("mapFailure.needBoss") as string;
      case "allLocked": return t("mapFailure.needAllLocked") as string;
      // Named by class, because "you had 4 of 6" over a board of shards and
      // monoliths does not say which four were wanted.
      case "smashed": return t(
        c.of === "shards" ? "mapFailure.needSmashedShards"
          : c.of === "monoliths" ? "mapFailure.needSmashedMonoliths"
          : "mapFailure.needSmashed", v) as string;
      case "terminals": return t("mapFailure.needTerminals", v) as string;
      case "harvested": return t("mapFailure.needHarvested", v) as string;
      case "delivered": return t("mapFailure.needDelivered", v) as string;
      case "underPar": return t("mapFailure.needUnderPar", v) as string;
      case "speedClear": return t("mapFailure.needSpeed", v) as string;
    }
  });
}
