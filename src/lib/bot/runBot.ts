/**
 * Play a map and report what broke.
 *
 * One run = one map, one seed, up to a frame budget. The bot cuts when it sees
 * somewhere safe, steps the real physics, and checks every invariant after
 * every frame. Everything is seeded, so a report can be replayed exactly.
 */
import { PHYSICS_STEP } from "@/lib/gameConstants";
import { WALL_THICKNESS } from "@/lib/wallGeometry";
import { setRunSeedText } from "@/lib/runRng";
import { createBotGame, stepBot, tryCut, plainModifiers, installClock, releaseClock } from "./headlessGame";
import { checkInvariants, checkTerminal, winNotShipped, type Violation } from "./invariants";
import { readWinSnapshot } from "@/lib/physics/applyCut";
import { resolveWinSpec, requirementsMet, metAlternative, evaluateWinCondition } from "@/lib/winSpec";
import { fireLauncher, fencesBlockedByLauncher } from "@/lib/physics/launcher";
import { bearingVector, LAUNCH_MIN_POWER, LAUNCH_MAX_POWER } from "@/lib/launcher";
import { planCut, planFreeze, seededRandom, pickToolFence, planToolboxAbility, ballNearBreakable } from "./policy";
import { fenceWouldLoseTheBricks } from "./lookBeforeFencing";
import { concurrentFenceLimit } from "@/lib/concurrentFences";
import { enqueueCommand } from "@/lib/net/commands";
import type { BugConfig } from "@/types/bugs";
import type { PickupConfig } from "@/types/pickups";
import { scoreBankedPush } from "@/lib/physics/bankPush";
import type { LevelConfig } from "@/types/level";
import type { CanvasGameState } from "@/types/gameState";
import { DEFAULT_SHARD_BOMB_CONFIG, type ShardBombConfig } from "@/lib/bombCore";
import type { GameModifiers } from "@/hooks/useActiveModifiers";
import type { MapFailKind } from "@/lib/mapFailure";
import { getMapTimeLimit } from "@/lib/mapTiming";
import { fencesLeft as toolboxFencesLeft } from "@/lib/toolbox";

export interface BotRunResult {
  levelId: string;
  levelNumber: number;
  seed: number;
  frames: number;
  cuts: number;
  locks: number;
  remainingPercent: number;
  won: boolean;
  lost: boolean;
  /** Why it lost, when the game said. Absent on a win or a plain timeout. */
  failKind?: MapFailKind;
  violations: Violation[];
  /** Bombs that went off, shard and box alike. */
  bombs: number;
  /** Lives the run lost without ending: a ball into a growing fence, mostly. */
  livesLost: number;
  /** Overtime the map paid on a win, 0 otherwise. */
  levelScore: number;
}

export interface BotRunOptions {
  /**
   * Hold the weather still. Omitted, a run plays the map the run seed would
   * deal a player, which is the whole point of a sweep; `null` forces a bare
   * board and an id pins one, for isolating a map from its conditions.
   */
  mutator?: string | null;
  /** Frames to play before giving up. 60/s of game time at PHYSICS_STEP. */
  maxFrames?: number;
  /** Frames between cut attempts, so fences have time to finish. */
  cutEvery?: number;
  modifiers?: GameModifiers;
  /**
   * The bombs' tuning (lib/bombCore.ts). Omitted, the shipped defaults, so a
   * run blows the holes and throws the balls a player's would; `null` plays the
   * map with every blast disarmed, for measuring what the bombs change.
   */
  bombs?: ShardBombConfig | null;
  /**
   * Bugs and power-up tokens (lib/bugs.ts). Omitted, off, as every sweep
   * before the upgrade sweep's second pass was played; the cards that act on
   * tokens need them on to be measured.
   */
  bugs?: BugConfig | null;
  /** Power-up tokens (createBotGame). Omitted, none. */
  pickups?: PickupConfig;
  /** Real lives (createBotGame). Omitted, the old bottomless three. */
  lives?: number;
  /** Draw every fence as this type (a card's `grantsFenceType`). */
  fenceTypeId?: string;
  /** Tap freezes when there are any (policy.ts planFreeze). Off by default. */
  useFreezes?: boolean;
}

/** Is there a freeze to spend: a Feature Freeze use, or a banked charge? */
function canFreeze(game: CanvasGameState, modifiers: GameModifiers): boolean {
  const featureFreeze = modifiers.ballFreezeDuration > 0 && (game.freezeUsesRemaining ?? 0) > 0;
  return featureFreeze || (game.freezeCharges ?? 0) > 0;
}

export function runBot(
  level: LevelConfig, levelNumber: number, seed: number, opts: BotRunOptions = {},
): BotRunResult {
  const maxFrames = opts.maxFrames ?? 3600;   // 30s of game time
  const cutEvery = opts.cutEvery ?? 45;

  // The map's own randomness (obstacle placement, ball types) keyed off the
  // same seed, so "seed 7 on level 12" is one reproducible situation rather
  // than a policy replayed against a different board every time.
  setRunSeedText(`bot-${seed}`);
  // The engine reads the sim clock; for the length of this run, that is
  // simulated time. Released in the finally below whatever happens, or every
  // later test in the file would inherit a frozen clock.
  installClock();
  const rng = seededRandom(seed);
  // A RUN plays the map the player gets, so the roll is asked for here by name.
  // createBotGame defaults to a bare board precisely so that the many tests
  // which deal a board without arming a run seed stay deterministic.
  const ctx = createBotGame(level, levelNumber, opts.modifiers ?? plainModifiers(), {
    mutator: "mutator" in opts ? opts.mutator : "roll",
    bombs: "bombs" in opts ? opts.bombs : DEFAULT_SHARD_BOMB_CONFIG,
    bugs: opts.bugs ?? undefined,
    lives: opts.lives,
    pickups: opts.pickups,
  });
  if (opts.fenceTypeId) {
    ctx.game.selectedFenceTypeId = opts.fenceTypeId;
  }

  // Fire any launcher before play starts. Without this a launcher map cannot be
  // won by a bot at all: the loaded ball stays dormant, a dormant ball holds its
  // region uncapturable, and every run would report "progress-stalled" for a
  // map that is perfectly fine.
  //
  // The POWER is drawn from the run's seeded rng rather than pinned at full, so
  // the playtest panel samples the whole wager across its seeds instead of only
  // ever reporting how the map plays at 3x. Straight down the cup's facing,
  // which is now the only line a shot can take anyway - the aim cone is gone
  // (lib/launcher.ts), so what the bot fires is what a player fires.
  for (const launcher of ctx.game.launchers ?? []) {
    const power = LAUNCH_MIN_POWER + rng() * (LAUNCH_MAX_POWER - LAUNCH_MIN_POWER);
    fireLauncher(ctx.game, launcher, {
      direction: bearingVector(launcher.facing), power,
    });
  }

  const violations: Violation[] = [];
  const seen = new Set<string>();
  const record = (vs: Violation[]) => {
    for (const v of vs) {
      // One line per RULE per run. A NaN position repeats every frame after it
      // appears, and a report of four thousand identical lines hides the other
      // three findings.
      if (seen.has(v.rule)) continue;
      seen.add(v.rule);
      violations.push(v);
    }
  };

  // Progress, not completion, is what separates a broken map from a slow bot.
  // STALL_FRAMES is 15s of game time: long enough that a fence crossing the
  // board and a ball wandering back through a gap both resolve inside it.
  const STALL_FRAMES = 1800;
  let bestRemaining = Infinity;
  let framesSinceProgress = 0;

  // "The map is won and nothing happened" - the report this harness had no way
  // to answer. Counted here rather than inside checkInvariants because it is
  // the only rule that needs to persist across frames: one frame of it is the
  // win landing, sixty of it is a stall. See winNotShipped.
  const spec = resolveWinSpec(level, opts.modifiers ?? plainModifiers());
  let framesWon = 0;

  // The toolbox (TOOLBOX_PLAN.md step 3): a map that hands out its fences by
  // count is played by count. The bot used to spend a budget of seven in
  // three seconds and lose by running out; now it cuts at its own pace but
  // holds the LAST fence back until nothing has moved for a while, since
  // spending it unwon ends the map where waiting lets the balls finish the
  // job. Spreading every fence over the clock was tried first and halved the
  // wins on map 2: the early fences are what make the room small enough for
  // the ball to do anything, and the bot's own pace is the right pace for
  // those.
  const toolbox = ctx.game.toolbox ?? null;
  const clockSeconds = getMapTimeLimit(level, levelNumber);
  // The specials (step 4): a fence tool is picked per cut by its rule
  // (pickToolFence), an ability tool fired when its trigger is on the board
  // (planToolboxAbility). `farFrames` is the Magnet's: how long no ball has
  // been near a breakable.
  let farFrames = 0;

  try {
  for (let f = 0; f < maxFrames; f++) {
    if (ctx.game.levelComplete || ctx.game.gameOver) break;

    // No cut while a barrel is still draining, which is the rule the input
    // layer enforces for a player (useGameInput's fence block). Without it the
    // bot could seal a ball the shot was still ejecting, and every launcher map
    // read a `launcherPrematureLock` loss on some seed that no player can
    // reach - level 11 on seed 7, level 17 on three of eight - and the sweep
    // was measuring the harness rather than the map.
    // The toolbox's abilities, by their triggers.
    if (toolbox !== null) {
      farFrames = ballNearBreakable(ctx.game) ? 0 : farFrames + 1;
      const tool = planToolboxAbility(ctx.game, toolbox, farFrames);
      if (tool) {
        enqueueCommand(ctx.game, { ...tool, player: 0 });
        farFrames = 0;
      }
    }
    // A freeze, before the cut: the ball about to break a growing fence.
    if (opts.useFreezes && canFreeze(ctx.game, ctx.modifiers)) {
      const target = planFreeze(ctx.game);
      if (target) {
        const featureFreeze = ctx.modifiers.ballFreezeDuration > 0 && (ctx.game.freezeUsesRemaining ?? 0) > 0;
        enqueueCommand(ctx.game, {
          kind: "freezeTap", player: 0, at: target.at, regionId: target.regionId,
          useCharge: !featureFreeze,
        });
      }
    }

    // As many fences at once as the build allows (concurrentFenceLimit, the
    // input layer's own rule). The bot used to wait for the board to be empty,
    // so Multithreading could never be measured.
    const fenceRoom = ctx.game.activeWalls.length < concurrentFenceLimit(ctx.game, ctx.modifiers);
    // Desperation rises while nothing is happening, so a bot pinned in a
    // nearly-cleared board eventually takes the cut a player would take
    // rather than standing still and calling the map broken.
    const desperation = Math.min(1, framesSinceProgress / 900);
    // Held until the clock's last fifth (or, unclocked, until nothing has
    // moved for the whole stall window): three seconds of no progress is not
    // a reason to end the map by hand.
    const lateEnough = clockSeconds
      ? ctx.game.activePlaySeconds >= clockSeconds * 0.8
      : desperation >= 1;
    const lastFenceHeld = toolbox !== null
      && toolboxFencesLeft(toolbox).reduce((n, t) => n + t.left, 0) <= 1
      && !lateEnough;
    if (f % cutEvery === 0 && fenceRoom && !lastFenceHeld && !fencesBlockedByLauncher(ctx.game)) {
      const areaClause = spec.require.find(c => c.kind === "area");
      const wantZone = !!areaClause
        && !evaluateWinCondition(areaClause, readWinSnapshot(ctx.game, level)).met;
      const plan = planCut(ctx.game, rng, desperation, wantZone, toolbox !== null);
      // Not a fence that walls off bricks the win still owes: the game lets
      // it land and the map is lost, and a player sees that coming.
      if (plan && !fenceWouldLoseTheBricks(ctx.game, spec, plan.origin, plan.direction, WALL_THICKNESS)) {
        if (toolbox !== null) {
          const clockFraction = clockSeconds ? 1 - ctx.game.activePlaySeconds / clockSeconds : null;
          ctx.game.selectedFenceTypeId = pickToolFence(ctx.game, toolbox, plan, clockFraction).id;
        }
        tryCut(ctx, plan.origin, plan.direction);
      }
    }

    stepBot(ctx, PHYSICS_STEP);
    record(checkInvariants(ctx.game));

    const snap = readWinSnapshot(ctx.game, level);
    const shipped = ctx.game.levelComplete || ctx.game.gameOver
      || ctx.game.pushMode !== "none" || ctx.game.pushPromptPending;
    framesWon = !shipped && (metAlternative(spec, snap) || requirementsMet(spec, snap))
      ? framesWon + 1 : 0;
    const unshipped = winNotShipped(framesWon > 0, framesWon);
    if (unshipped) record([unshipped]);

    // BANK a Push Your Luck offer the moment it appears.
    //
    // Without this the bot is not a cautious player, it is a player who walked
    // away from the machine: the prompt sets neither levelComplete nor
    // gameOver, so the loop keeps cutting into a map that has already been won
    // and every such run is reported as a stall or an outOfFences. That is not
    // a small distortion - it silently converted WINS into failures across
    // whole sweeps, and I twice read the result as a broken map before finding
    // the prompt underneath it. Level 14 goes 0/6 to 6/6 on this line alone.
    //
    // Banking rather than pushing on purpose: it is the choice with no further
    // decisions in it, so a sweep measures the MAP rather than a betting policy
    // nobody wrote. A bot that pushes is a separate experiment.
    if (ctx.game.pushMode === "prompt" || ctx.game.pushPromptPending) {
      ctx.game.pushPromptPending = false;
      ctx.game.pushMode = "none";
      ctx.game.levelComplete = true;
      // And scored, as the Bank button scores it. Without this a push-banked
      // win paid 0h, which blunted every pay reading the upgrade sweep took.
      ctx.game.completedLevelScore = scoreBankedPush(
        ctx.game, level, levelNumber, ctx.modifiers,
      ).levelScore;
      break;
    }

    // Half a percent, so grid rounding does not read as progress forever.
    if (ctx.events.remainingPercent < bestRemaining - 0.5) {
      bestRemaining = ctx.events.remainingPercent;
      framesSinceProgress = 0;
    } else {
      framesSinceProgress += 1;
    }
  }

  } finally {
    releaseClock();
  }

  record(checkTerminal(
    ctx.game, ctx.frames, ctx.events.cutsMade,
    ctx.events.levelComplete || ctx.game.levelComplete,
    ctx.events.gameOver || ctx.game.gameOver,
    framesSinceProgress >= STALL_FRAMES,
  ));
  setRunSeedText(null);

  return {
    levelId: level.id,
    levelNumber,
    seed,
    frames: ctx.frames,
    cuts: ctx.events.cutsMade,
    locks: ctx.events.locks,
    remainingPercent: ctx.events.remainingPercent,
    won: ctx.events.levelComplete || ctx.game.levelComplete,
    lost: ctx.events.gameOver || ctx.game.gameOver,
    // The state's own record first: the callback that carries the reason to the
    // screen fires behind a 700ms flash, and no timer runs here.
    failKind: ctx.game.failure?.kind ?? ctx.events.failKind,
    violations,
    bombs: ctx.events.bombs,
    livesLost: ctx.events.livesLost,
    levelScore: ctx.game.completedLevelScore ?? 0,
  };
}

/** Play many maps across many seeds. */
export function sweep(
  levels: { level: LevelConfig; number: number }[], seeds: number[], opts: BotRunOptions = {},
): BotRunResult[] {
  const out: BotRunResult[] = [];
  for (const { level, number } of levels) {
    for (const seed of seeds) out.push(runBot(level, number, seed, opts));
  }
  return out;
}
