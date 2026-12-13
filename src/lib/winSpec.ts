/**
 * Resolving and evaluating a map's win.
 *
 * The important function here is `resolveWinSpec`, and the important thing
 * about it is that it changes nothing. Every one of the 40 authored maps has
 * its win expressed today as an accident of which LevelConfig fields happen to
 * be set, and the runtime read them in a fixed order where a gate area or a
 * boss REPLACED the space clear rather than adding to it. Deriving a spec from
 * those same fields, and having the gate read the spec, means the model can be
 * introduced without re-tuning a single map. An authored `win:` block then
 * overrides the derivation for maps that want to say something new.
 *
 * The second reason it exists: the "How to win" modal used to read the same
 * five fields a second time and reach its own conclusion, so a map could tell
 * the player one thing and check another. Both now read one spec.
 */
import type { LevelConfig, ColoredArea, LevelEntity } from "@/types/level";
import type {
  WinCondition, WinConditionProgress, WinSnapshot, WinSpec,
} from "@/types/winSpec";
import type { WinReason } from "@/types/game";
import type { SplitAxis } from "@/types/winSpec";
import { rotateSplitLine, ROTATION_MIN_LEVEL, type MapRotation } from "@/lib/mapRotation";
import { gateAreas } from "@/lib/coloredAreas";
import {
  DEFAULT_SMASH_CLASS, destructibleClass, classesPresent, matchesSmashClass,
  type SmashClassFilter,
} from "@/lib/destructibleClass";
import { BOARD_WIDTH, BOARD_HEIGHT } from "@/lib/boardConstants";
import { ARENA_MARGIN } from "@/lib/gameConstants";

/** The one clause that names a PLACE, spelled out once. */
type SplitClause = Extract<WinCondition, { kind: "splitLocks" }>;

/** The alternative win every non-boss, non-gate map has always had. */
const ALL_LOCKED: WinCondition = { kind: "allLocked" };

/**
 * A level's win spec: the authored one if it has it, else derived from the
 * legacy fields exactly as the old chain read them.
 *
 * The derivation is the compatibility contract, so it is written to mirror the
 * old `if` order rather than to be tidy:
 *
 *   boss present      -> the boss is the SOLE win, space never applies
 *   gate area present -> the area is the SOLE win (no space clause at all)
 *   otherwise         -> clear to the threshold, and lock threadLockRequired,
 *                        with all-balls-locked as a standing alternative
 */
export function resolveWinSpec(level: LevelConfig, rules: RunWinRules): WinSpec {
  return withRunClauses(baseWinSpec(level), level, rules);
}

/**
 * The map's OWN win, before the run has any say in it.
 *
 * Split out so the authoring tools have something to check that is not coloured
 * by whoever happens to be playing: `winSpecProblems` flagging a map because a
 * loadout made it unwinnable would be blaming the wrong document.
 */
export function baseWinSpec(level: LevelConfig): WinSpec {
  if (level.win) {
    return {
      require: level.win.require ?? [],
      // An authored spec that says nothing about alternatives keeps none. A map
      // that wants the all-locked shortcut has to ask for it, or a gate the
      // author wrote could be walked around by locking everything.
      alsoWinIf: level.win.alsoWinIf ?? [],
      authored: true,
    };
  }

  // Boss maps are about the boss, not about grinding the board.
  //
  // BEFORE the gate check, and that ordering is the whole point. Every boss map
  // fences its boss into a var zone, so the gate branch below matched first and
  // every boss on the ladder won through `area count 1` - which counts ANY
  // target ball locked inside the zone, not the boss being beaten.
  //
  // On a single boss those are the same moment. On the CHAINED PAIRS (levels 20
  // and 35) they are not: `bossDefeated` waits for both to be shipped, and
  // checkBallWonState says so in as many words ("a single trap can't end the
  // map or pop its partner") - but the win check was never asking it. Trapping
  // one of the two ended the map with the other still loose.
  if (level.boss) {
    return { require: [{ kind: "boss" }], alsoWinIf: [], authored: false };
  }

  // A gate area is the sole win: locking a target inside ships the map whatever
  // space is left, and no other clause applies. Count 1 reproduces the old
  // boolean `coloredAreaSatisfied`.
  if (gateAreas(level.coloredAreas ?? []).length > 0) {
    return { require: [{ kind: "area", count: 1 }], alsoWinIf: [], authored: false };
  }

  const require: WinCondition[] = [{ kind: "space", threshold: level.sizeThreshold }];
  if ((level.threadLockRequired ?? 0) > 0) {
    require.push({ kind: "locks", count: level.threadLockRequired! });
  }
  return { require, alsoWinIf: [ALL_LOCKED], authored: false };
}

/**
 * The run-level rules that can change what a map's win ASKS FOR.
 *
 * Every other modifier in the game tunes a number: how fast a ball moves, what
 * a lock pays, how many fences you get. These change the objective itself, on
 * every map you play, which is a different kind of thing and is why they are
 * named here rather than read loosely off GameModifiers. Structural, so the
 * live modifiers can be passed straight in.
 */
export interface RunWinRules {
  /** Locks demanded on each side of every eligible map. 0 = the run adds none. */
  winRequiresSplitLocks: number;
  /** One more of every tool a toolbox map hands out (the tree's Contingency Budget); the ticket counts it. */
  toolboxExtraCount?: number;
}

/** For the authoring tools and anything asking what a MAP says on its own. */
export const NO_RUN_RULES: RunWinRules = { winRequiresSplitLocks: 0 };

/**
 * May a run clause be appended to this map's win?
 *
 * A clause the map did not author can make it unwinnable, and the map has no
 * way to say so. Three refusals, each of them a map the clause would break:
 *
 *   - A spec that is not a plain clear. A boss map's win is the boss and a gate
 *     map's is the zone, SOLE wins both, and bolting a requirement onto one
 *     turns a designed ending into a thing you must do twice. Only `space` and
 *     `locks` requirements qualify, which is exactly the shape that has room
 *     for another question.
 *   - Too few balls. Both sides have to be payable at once and the balls are
 *     never returned, so a map spawning fewer than two sides' worth can pay one
 *     side and then has nothing left.
 *   - A map that already asks it. Level 2 authored this clause itself, and
 *     appending a second copy would put the same requirement in the goal list
 *     twice and let a run rule quietly overrule the author's count.
 *
 * A map that refuses keeps its own win untouched. That IS the design: the card
 * says what it does to the maps it can, and the alternative - forcing every map
 * to comply - is a card that makes the boss maps impossible.
 */
export function acceptsRunClause(
  spec: WinSpec, level: LevelConfig, count: number,
): boolean {
  // `> 0` rather than `<= 0`, which is not the same test: an absent or
  // malformed value arrives here as undefined or NaN, and BOTH of those answer
  // false to `<= 0`. The first version let one through and appended a clause
  // asking for `undefined` locks a side, which no play can ever satisfy - a map
  // that simply never completes, with nothing on screen saying why.
  if (!(count > 0)) return false;
  if (spec.require.length === 0) return false;
  if (!spec.require.every(c => c.kind === "space" || c.kind === "locks")) return false;
  if (!((level.maxBalls ?? 1) >= count * 2)) return false;
  return true;
}

/** The map's win with whatever the run adds to it. */
function withRunClauses(
  spec: WinSpec, level: LevelConfig, rules: RunWinRules,
): WinSpec {
  const count = rules.winRequiresSplitLocks;
  if (!acceptsRunClause(spec, level, count)) return spec;
  return { ...spec, require: [...spec.require, { kind: "splitLocks", count }] };
}

/**
 * Where a `splitLocks` clause's dividing line sits, in world units.
 *
 * Defaulted rather than required so the common case stays a one-line clause:
 * the board's own centre on the chosen axis is where a map that divides itself
 * down the middle already puts its divider.
 */
export function splitLine(c: SplitClause): number {
  if (typeof c.at === "number") return c.at;
  return (c.axis === "horizontal" ? BOARD_HEIGHT : BOARD_WIDTH) / 2;
}

/** The clause's axis as authored, with the default filled in. */
export function splitAxis(c: SplitClause): SplitAxis {
  return c.axis === "horizontal" ? "horizontal" : "vertical";
}

/**
 * The clause's line as the DEALT board has it.
 *
 * A map from level 4 up is dealt in one of four rotations, and a clause that
 * names a place is written against the authored board. Two deals in four turn a
 * vertical divider into a horizontal one, so a clause read without this splits
 * left from right on a board divided top from bottom - a rule the player can
 * only learn by losing, and the reason this clause could previously ship only
 * on the maps that never turn.
 *
 * Everything that compares a LOCK POSITION or a GRID CELL to the line goes
 * through here, because both of those are in dealt coordinates. Authoring
 * checks (winSpecProblems, the builder's preview) keep reading `splitLine`
 * straight: they are asking what the map SAYS, not what one deal of it looks
 * like.
 */
export function dealtSplit(
  c: SplitClause, rotation: MapRotation,
): { axis: SplitAxis; at: number } {
  return rotateSplitLine(splitAxis(c), splitLine(c), rotation);
}

/**
 * The locks either side of a clause's line: [before, after].
 *
 * Exported because the runtime records positions and every reader of them has
 * to divide those points the same way. A second copy of "which side is this"
 * living in the HUD or the admin preview is how a goal row ends up disagreeing
 * with the gate it is reporting on.
 *
 * A point exactly ON the line counts as the far side. The choice matters less
 * than its being made once: a ball has a radius and a divider has a thickness,
 * so a lock landing on the centreline is a map with no real division rather
 * than a case to tune for.
 */
export function splitLockCounts(
  c: SplitClause,
  points: { x: number; y: number }[],
  rotation: MapRotation = 0,
): [number, number] {
  // The DEALT line, because the points are where locks actually landed on the
  // board the player is looking at. Defaulted to the standard orientation so
  // the authoring tools, which have no deal, still read the map's own words.
  const { axis, at: line } = dealtSplit(c, rotation);
  const along = (p: { x: number; y: number }) => (axis === "horizontal" ? p.y : p.x);
  let before = 0, after = 0;
  for (const p of points) {
    if (along(p) < line) before += 1;
    else after += 1;
  }
  return [before, after];
}

/**
 * Evaluate one clause against a snapshot.
 *
 * `limit` clauses (underPar, speedClear) are the awkward ones: they are met
 * until they are blown, so `met` is provisional and only means anything at the
 * moment the rest of the win lands. Reporting them as "complete" from second
 * zero would be a lie the HUD then has to walk back.
 */
export function evaluateWinCondition(
  condition: WinCondition, snap: WinSnapshot,
): WinConditionProgress {
  const accumulate = (current: number, target: number): WinConditionProgress =>
    ({ condition, current, target, met: current >= target, mode: "accumulate" });
  const limit = (current: number, target: number): WinConditionProgress =>
    ({ condition, current, target, met: current <= target, mode: "limit" });

  switch (condition.kind) {
    case "space":
      // Remaining percent counts DOWN to the threshold, so it is a limit.
      // Matches the HUD, which shows CLEAR at exactly the threshold: a
      // strictly-less check left the map unfinished on an exact landing.
      return limit(snap.remainingPercent, condition.threshold);
    case "locks":
      return accumulate(snap.lockedBalls, condition.count);
    case "superiorLocks":
      return accumulate(snap.superiorLocks, condition.count);
    case "area":
      return accumulate(snap.areaTargets, condition.count);
    case "lockType":
      return accumulate(snap.lockedByType[condition.ballType] ?? 0, condition.count);
    case "splitLocks": {
      // Counted in SIDES DONE, not in balls. `current` has to be a number the
      // player can watch move, and the balls they have locked is not it: with
      // count 1, two locks on one side is no closer to the win than one, so a
      // ball tally would show 2/2 on a map that cannot now be finished. Sides
      // is the honest measure and it reads directly - "1 of 2" after the first
      // pocket, whichever side it was in.
      const [near, far] = splitLockCounts(condition, snap.lockPoints, snap.mapRotation);
      const done = (near >= condition.count ? 1 : 0) + (far >= condition.count ? 1 : 0);
      return accumulate(done, 2);
    }
    case "boss":
      return accumulate(snap.bossDefeated ? 1 : 0, 1);
    case "allLocked":
      return accumulate(snap.allLocked ? 1 : 0, 1);
    case "delivered":
      return accumulate(snap.delivered, condition.count);
    case "smashed":
      // Indexed by the clause's own field, so a clause that names a class can
      // never be answered by the total. An omitted `of` reads "any", which is
      // what it meant before the split existed.
      return accumulate(snap.smashed[condition.of ?? DEFAULT_SMASH_CLASS], condition.count);
    case "terminals":
      return accumulate(snap.terminals, condition.count);
    case "harvested":
      return accumulate(snap.harvested, condition.count);
    case "underPar":
      // A map without par cannot be over it; authoring the clause on one is a
      // problem winSpecProblems names.
      return limit(snap.cuts, snap.par === null ? Number.POSITIVE_INFINITY : snap.par + condition.delta);
    case "speedClear":
      return limit(snap.activeSeconds, condition.seconds);
  }
}

/** Every clause of a spec, required ones first, for the HUD and the preview. */
export function evaluateWinSpec(spec: WinSpec, snap: WinSnapshot): WinConditionProgress[] {
  return [...spec.require, ...spec.alsoWinIf].map(c => evaluateWinCondition(c, snap));
}

/**
 * Is the map won?
 *
 * An empty `require` list would be won on the first frame, so it is treated as
 * unwinnable instead: a map with no stated win is an authoring mistake, and
 * completing instantly is a far more confusing way to report it than never
 * completing at all. The admin panel flags it outright.
 */
export function isWinMet(spec: WinSpec, snap: WinSnapshot): boolean {
  for (const c of spec.alsoWinIf) {
    if (evaluateWinCondition(c, snap).met) return true;
  }
  if (spec.require.length === 0) return false;
  return spec.require.every(c => evaluateWinCondition(c, snap).met);
}

/**
 * The alternative clause that ended the map, or null.
 *
 * Separate from isWinMet because the two answers are used differently: a win
 * reached through an ALTERNATIVE has to end the map outright, while the
 * ordinary requirements route through the push-your-luck prompt. Collapsing
 * them into one boolean is what made "every ball locked" open a prompt on a
 * board with nothing left to push with.
 */
export function metAlternative(spec: WinSpec, snap: WinSnapshot): WinCondition | null {
  for (const c of spec.alsoWinIf) {
    if (evaluateWinCondition(c, snap).met) return c;
  }
  return null;
}

/** Are all the REQUIRED clauses met? An empty list is never met (see isWinMet). */
export function requirementsMet(spec: WinSpec, snap: WinSnapshot): boolean {
  if (spec.require.length === 0) return false;
  return spec.require.every(c => evaluateWinCondition(c, snap).met);
}

/**
 * Which clause should be reported as the reason a map ended.
 *
 * The results screen and the highscore ledger both key off this, so it has to
 * name the clause that actually finished the map rather than the first one in
 * the list: an alternative win beat the requirements, and among requirements
 * the one that landed last is the one the player just did.
 */
export function winningCondition(spec: WinSpec, snap: WinSnapshot): WinCondition | null {
  for (const c of spec.alsoWinIf) {
    if (evaluateWinCondition(c, snap).met) return c;
  }
  if (spec.require.length === 0) return null;
  if (!spec.require.every(c => evaluateWinCondition(c, snap).met)) return null;
  // Among met requirements, the most specific one reads best as "why you won":
  // "boss beaten" beats "cleared to 12%" on a map that asked for both.
  const rank: Record<WinCondition["kind"], number> = {
    // A delivery ranks just under a gate zone: both are "you put a ball
    // somewhere specific", and that reads better as the reason you won than a
    // plain lock count does.
    // A smash ranks with the "you did a specific thing" group: on a map whose
    // win is "clear the board AND break the slab", the slab is the story.
    // splitLocks outranks a plain lock count and sits with lockType: both are
    // "you locked the RIGHT ball", which is the story of the map, where "you
    // locked two" is just the tally.
    boss: 0, area: 1, delivered: 2, smashed: 3, terminals: 4, harvested: 5,
    splitLocks: 6, lockType: 7, superiorLocks: 8, allLocked: 9, locks: 10,
    speedClear: 11, underPar: 12, space: 13,
  };
  return [...spec.require].sort((a, b) => rank[a.kind] - rank[b.kind])[0];
}

/**
 * Reasons this spec can never be met, for the admin panel.
 *
 * A `require` list makes an unwinnable map easy to author by accident, and the
 * failure is silent: the map simply never completes and the author assumes they
 * misplayed it. Same job as the mover path flagging a patrol that leaves the
 * board.
 */
export function winSpecProblems(spec: WinSpec, level: LevelConfig): string[] {
  const problems: string[] = [];
  const kinds = new Set(spec.require.map(c => c.kind));

  if (spec.require.length === 0) {
    problems.push("No required condition, so this map can never be won.");
  }

  const areaClause = spec.require.find(c => c.kind === "area");
  if (areaClause?.kind === "area") {
    const gates = gateAreas(level.coloredAreas ?? []).length;
    if (gates === 0) {
      problems.push("Asks for a Colored Area lock, but the map has no gate area.");
    }
    if (areaClause.count > (level.maxBalls ?? 1)) {
      problems.push(
        `Asks for ${areaClause.count} balls in the area, but the map spawns at most ${level.maxBalls ?? 1}.`);
    }
  }

  // A `limit` clause is met until it is BLOWN, so it reads as satisfied from
  // the first frame. As a requirement that is correct and the whole point; as
  // an ALTERNATIVE it wins the map on frame one, before a single cut, because
  // metAlternative only asks whether the clause is met. An author reaching for
  // "or finish under par for a bonus" gets a map that ends instantly, and
  // nothing else would say why.
  for (const c of spec.alsoWinIf) {
    if (c.kind === "underPar" || c.kind === "speedClear") {
      problems.push(
        `An "${c.kind}" alternative is met before the first cut, so this map would win instantly. Limits belong in require.`);
    }
  }

  if (kinds.has("boss") && !level.boss) {
    problems.push("Asks for a boss defeat, but the map has no boss.");
  }

  for (const c of spec.require) {
    if ((c.kind === "locks" || c.kind === "superiorLocks") && c.count > (level.maxBalls ?? 1)) {
      problems.push(
        `Asks for ${c.count} ${c.kind === "locks" ? "locks" : "superior locks"}, but the map spawns at most ${level.maxBalls ?? 1} balls.`);
    }
    if (c.kind === "splitLocks") {
      // Both sides have to be payable at once. The balls are never returned, so
      // a map that spawns fewer than two sides' worth can satisfy one side and
      // then has nothing left to satisfy the other with.
      if (c.count * 2 > (level.maxBalls ?? 1)) {
        problems.push(
          `Asks for ${c.count} locked on each side, needing ${c.count * 2} balls, but the map spawns at most ${level.maxBalls ?? 1}.`);
      }
      // A line outside the play area puts every lock on one side of it, so the
      // clause can never be met and the board gives no hint why. Silent in
      // exactly the way the mover-path guard exists to prevent.
      const span = c.axis === "horizontal" ? BOARD_HEIGHT : BOARD_WIDTH;
      const margin = Math.min(BOARD_WIDTH, BOARD_HEIGHT) * ARENA_MARGIN;
      const line = splitLine(c);
      if (line <= margin || line >= span - margin) {
        problems.push(
          `The ${splitAxis(c)} split at ${Math.round(line)} is outside the play area (${Math.round(margin)} to ${Math.round(span - margin)}), so every lock lands on the same side of it.`);
      }
      // A map that TURNS cannot be told which way it is divided.
      //
      // From level 4 up the board is dealt in one of four rotations, and two of
      // them turn a vertical divider into a horizontal one. dealtSplit turns
      // the line to match, so the clause is checked against the board the
      // player sees - but the WORDING cannot follow, because the "how to win"
      // sentence is written before any deal exists. "Lock a ball on each side"
      // is true of a board split either way; "top and bottom" is true of one
      // deal in two.
      //
      // So on a rotating map `horizontal` is not a second option, it is the
      // same option with a wrong caption: it only means "vertical in the other
      // two deals". Refusing it costs an author nothing and is the only way the
      // sentence can be right every time.
      if (c.axis === "horizontal" && (level.level ?? 0) >= ROTATION_MIN_LEVEL && !level.neverRotates) {
        problems.push(
          `A horizontal split needs a map that never turns: level ${level.level} is dealt in four rotations, `
          + `so "top and bottom" names the halves of one deal in two. Use the default vertical split, which reads "each side".`);
      }
    }
    if (c.kind === "lockType") {
      if (c.count > (level.maxBalls ?? 1)) {
        problems.push(
          `Asks for ${c.count} ${c.ballType} locks, but the map spawns at most ${level.maxBalls ?? 1} balls.`);
      }
      // A win that names a ball needs that ball to be THERE. Ball types are
      // otherwise picked from maxBalls and unlock levels, so left to the roll
      // the named ball may simply not spawn and the map is unwinnable through
      // no fault of the player.
      const roster = level.ballTypeIds;
      if (!roster) {
        problems.push(
          `Asks to lock a ${c.ballType}, but the roster is left to the roll: pin ballTypeIds or the ball may not spawn.`);
      } else if (!roster.includes(c.ballType)) {
        problems.push(
          `Asks to lock a ${c.ballType}, which is not in this map's pinned roster (${roster.join(", ")}).`);
      }
    }
    if (c.kind === "smashed") {
      // Breakables only, matching the clause: a map whose only destructibles
      // are mirrors and movers offers nothing to smash, and a win asking for
      // one would be unwinnable with no hint on the board as to why.
      // The same three flags initGame builds a breakable from: `chest` and
      // `brittle` each imply it, and a wall of glass bricks written without
      // `breakable: true` used to count as zero here and flag the map.
      // Narrowed to the wall entities, which are the only ones carrying these
      // flags; a mover is destructible scenery and never a smash objective.
      const all = (level.entities ?? [])
        .filter((e): e is Extract<LevelEntity, { kind: "wall" }> =>
          e.kind === "wall" && !!(e.breakable || e.chest || e.brittle));
      const of = c.of ?? DEFAULT_SMASH_CLASS;
      // Per CLASS, which is the point of the whole split. The old rule counted
      // the map's breakables into one number, so `smashed 5 of monoliths` on a
      // board of thirty shards and four monoliths passed a check that was
      // reading thirty-four.
      const matching = all.filter(e => matchesSmashClass({ brittle: !!e.brittle }, of));
      const noun = of === "any" ? "breakable" : of === "shards" ? "shard" : "monolith";
      const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;
      // The slack rule (MAP_DESIGN_GUIDELINES section 1), and STRICTLY: the map
      // needs more than it counts, not merely as many. A clause with no spare
      // makes every one of its objects load-bearing, so a single cut that
      // buries one ends the map - usually with no sign on screen.
      //
      // This check only ever refused a count ABOVE the available, which left
      // the zero-spare case legal, and the class split made that reachable in a
      // new way: `1 of monoliths` on a map holding exactly one monolith passed
      // everything. Asked as a design question about level 17 - "there are a
      // tonne of shards and one yellow monolith, would it not make sense to
      // have one monolith destroyed as an acceptance criteria" - and the sweep
      // answered it: 5 wins of 8 became 1, and five of the seven losses were
      // objectiveBuried. One object with no spare, sitting in the middle of the
      // wall the launcher is firing at.
      if (c.count >= matching.length) {
        problems.push(matching.length === 0
          ? `Asks for ${plural(c.count)} smashed, but the map has none.`
          : `Asks for ${plural(c.count)} smashed and the map has ${matching.length}, `
            + `leaving no spare. Every one becomes load-bearing, so a single cut `
            + `that buries one ends the map. Add one more, or ask for fewer.`);
      }
      // THE rule this whole change exists for. On a map holding both classes an
      // unsaid `of` means "any", and "any" on a mixed map is the bug that was
      // reported: six shards and one monolith, a clause asking for five, and no
      // reason to ever spend three drives on the monolith when one incidental
      // contact settles the same bill. It is an authoring fault and it is
      // catchable here, so it never has to be balanced around on the board.
      //
      // Only on a MIXED map. On a single-class map `any` and that class are the
      // same set, so an omitted `of` says nothing that could be misread, and
      // forcing every author to spell it out would be noise.
      const present = classesPresent(all.map(e => ({ brittle: !!e.brittle, kind: "breakable" as const })));
      if (of === "any" && present.size > 1) {
        problems.push(
          `Asks for ${c.count} smashed without saying of what, on a map holding both shards and monoliths. ` +
          `Say \`of: shards\` or \`of: monoliths\`, or split it into one clause each: counted together, ` +
          `the monoliths are never worth breaking.`);
      }
    }
    if (c.kind === "terminals") {
      const count = level.circuit?.terminals?.length ?? 0;
      if (c.count > count) {
        problems.push(
          `Asks for ${c.count} terminals lit, but the map has ${count}.`);
      }
    }
    if (c.kind === "harvested") {
      // Segments, not points: a path of N points has N-1 seams to run along.
      const segments = Math.max(0, (level.dataStream?.path?.length ?? 0) - 1);
      if (c.count > segments) {
        problems.push(
          `Asks for ${c.count} seams harvested, but the map's stream has ${segments}.`);
      }
    }
    if (c.kind === "delivered") {
      // The one clause of this family that had no check, found while giving the
      // runtime its stranding guard (physics/requirementReach.ts). Capacity
      // across every box, because a delivery counts wherever it landed.
      const capacity = (level.entities ?? [])
        .filter(e => e.kind === "box")
        .reduce((n, e) => n + ((e as { capacity?: number }).capacity ?? 0), 0);
      if (c.count > capacity) {
        problems.push(
          `Asks for ${c.count} delivered, but the map's boxes hold ${capacity}.`);
      }
    }
    if (c.kind === "underPar" && level.expectedCuts === undefined) {
      problems.push("An \"underPar\" clause needs a par, and this map has none (its toolbox is its budget).");
    } else if (c.kind === "underPar" && (level.expectedCuts ?? 0) + c.delta < 1) {
      problems.push("The cut budget this allows is less than one cut.");
    }
    if (c.kind === "speedClear" && c.seconds <= 0) {
      problems.push("The speed clear allows no time at all.");
    }
    if (c.kind === "space" && (c.threshold < 0 || c.threshold >= 100)) {
      problems.push("The space threshold is outside 0..99 percent.");
    }
    // The clear percentage is stated TWICE on an authored map - here and in
    // `sizeThreshold` - and the two are read by different screens. The win gate
    // and the Acceptance Criteria read this clause; the top bar's "X% to go",
    // the CLEAR state, the score preview and the door-draft screen all read
    // sizeThreshold. Let them drift and the map shows a finished progress bar
    // over a map that refuses to end, with nothing anywhere to say why.
    //
    // Refused rather than reconciled: which of the two the author meant is not
    // something this can know, and picking one would silently move a map's
    // difficulty.
    if (c.kind === "space" && c.threshold !== level.sizeThreshold) {
      problems.push(
        `The win asks to clear down to ${c.threshold}% but sizeThreshold says ${level.sizeThreshold}%. The HUD reads sizeThreshold and the win reads the clause, so they have to agree.`);
    }
  }

  // A premium far outside the range the economy is tuned for is almost always a
  // typo: a good map's whole earned pay is around 95h, so +500% is another four
  // maps' income for one win. The backstop would clamp it, silently.
  for (const c of [...spec.require, ...spec.alsoWinIf]) {
    const p = c.bonusPercent;
    if (p === undefined) continue;
    if (!Number.isFinite(p) || p < 0) problems.push(`A win premium on ${c.kind} is not a positive percent.`);
    else if (p > 200) problems.push(`A win premium of ${p}% on ${c.kind} is far past anything the economy is tuned for.`);
  }

  // Locking every ball leaves nothing to put in the zone or to grade superior.
  if (kinds.has("allLocked") && (kinds.has("area") || kinds.has("lockType"))) {
    problems.push("Requires every ball locked AND a specific ball locked somewhere; the second can never be checked after the first.");
  }

  return problems;
}

/**
 * Which WinReason to report on the results screen.
 *
 * WinReason predates the spec and several stored highscore records already use
 * its four values, so new condition kinds map onto the closest existing reason
 * rather than widening the type. The switch is exhaustive over WinConditionKind
 * on purpose: adding a kind without deciding how it is reported should fail to
 * compile, not silently report as a space clear.
 */
export function winReasonFor(spec: WinSpec, snap: WinSnapshot): WinReason {
  const winner = winningCondition(spec, snap);
  if (!winner) return "space";
  switch (winner.kind) {
    case "boss": return "boss";
    case "area": return "area";
    case "allLocked": return "allLocked";
    // Two endings that used to fall off this switch entirely and return
    // undefined, which the results screen and the highscore ledger both store.
    // `delivered` has been a legal clause the whole time; it was invisible only
    // because it was missing from WIN_CONDITION_KINDS, so the exhaustiveness
    // test never reached it.
    case "smashed": return "smashed";
    case "delivered": return "delivered";
    // Both read as "you operated the map's machine", which is the nearest of
    // the stored reasons and better than calling a wiring win a clear.
    case "terminals": return "wired";
    case "harvested": return "harvested";
    // A win earned by sealing balls reads as an all-locked ending: the map
    // finished because of what you trapped, not because the board ran out.
    case "locks":
    case "superiorLocks":
    case "splitLocks":
    case "lockType": return "allLocked";
    // These only ever gate a clear, never finish one on their own.
    case "space":
    case "underPar":
    case "speedClear": return "space";
  }
}

/**
 * The total win premium a finished map earned, in percent.
 *
 * Required clauses all pay, since the map cannot be won without them, so a
 * required premium is really a per-map difficulty price expressed on the clause
 * that causes the difficulty. That is the point: an author who adds "lock a
 * ball in the const zone" writes what it is worth in the same row and cannot
 * add a hard win and forget to price it.
 *
 * Alternative clauses pay only when they are the one that actually fired, which
 * is what lets a hard alternative route be worth taking rather than merely
 * possible. Only the FIRST met alternative counts, matching isWinMet: the map
 * ended on that clause and the others were never reached.
 *
 * Additive, not compounding, so a list of clauses can be totalled by eye.
 */
export function winBonusPercent(spec: WinSpec, snap: WinSnapshot): number {
  if (!isWinMet(spec, snap)) return 0;
  let percent = 0;
  const add = (c: WinCondition) => {
    const p = c.bonusPercent;
    if (Number.isFinite(p) && (p as number) > 0) percent += p as number;
  };

  for (const c of spec.alsoWinIf) {
    if (evaluateWinCondition(c, snap).met) {
      // An alternative ended the map on its own; the requirements were not the
      // reason it finished, so they do not collect.
      add(c);
      return percent;
    }
  }
  for (const c of spec.require) add(c);
  return percent;
}

/**
 * Make the map's areas gate the win, when a win condition has started asking
 * them to.
 *
 * An `area` clause reads a counter that is only ever incremented inside
 * `if (areaGate && ...)` in checkBallWonState, and `areaGate` is "this map has
 * at least one area without `required: false`". So asking for an area lock on a
 * map whose areas are all bonus pockets is not a hard win condition, it is an
 * impossible one - the clause can never be satisfied and the map is winnable
 * only through whatever alternative happens to be there. Level 5 shipped in
 * exactly that state: two bonus pockets, a required area clause, and a player
 * told to "lock a ball inside the area for a 1x payout" on a map where the
 * multiplier could not even be read (gateAreas was empty, so the copy fell back
 * to 1x while the board plainly showed x2 and x1.5).
 *
 * Setting the clause and setting the flag were two separate acts in two
 * different panels, so the editor let you do half of it. This makes the second
 * half follow from the first.
 *
 * ── Only when there is no gate at all ──────────────────────────────────────
 *
 * A map that already has one gate and one bonus pocket is a deliberate
 * arrangement: the gate is the target, the pocket is a reward. Promoting
 * everything there would flatten a real design decision, and the clause is
 * already satisfiable, so there is nothing to fix. This fires only on the
 * broken state, where nothing gates the win and the clause is dead.
 *
 * Both groups count. An `area` clause in `alsoWinIf` is just as dead as one in
 * `require` - it simply never fires - and winSpecProblems does not even look
 * there, so it would be the quieter of the two failures.
 */
export function areasGatingWin(
  areas: ColoredArea[],
  require: WinCondition[],
  alsoWinIf: WinCondition[],
): ColoredArea[] {
  const wantsArea = [...require, ...alsoWinIf].some(c => c.kind === "area");
  if (!wantsArea || areas.length === 0) return areas;
  if (gateAreas(areas).length > 0) return areas;

  // The key is DELETED rather than set to undefined. `required: undefined`
  // survives an object spread as a present key and js-yaml writes it out, so
  // the saved map would grow a `required: null` that reads as neither.
  return areas.map(a => {
    const next = { ...a };
    delete next.required;
    return next;
  });
}
