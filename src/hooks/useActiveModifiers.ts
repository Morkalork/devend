import { useMemo } from 'react';
import { UpgradeConfig } from '@/types/upgrade';
import { conditionMet, type RunContext } from '@/lib/upgradeConditions';

/**
 * Central GameModifiers — the ONLY structure gameplay systems should read.
 * All modifier resolution happens here. No modifier logic elsewhere.
 */
export interface GameModifiers {
  // Multiplicative (cumulative product)
  ballSpeedMultiplier: number;
  ballSizeMultiplier: number;
  fenceGenerationSpeedMultiplier: number;
  scoreMultiplier: number;
  shopDiscountMultiplier: number; // scales upgrade-shop prices (<1 = cheaper)
  pushBonusMultiplier: number;    // scales push-your-luck chunk payouts

  // Additive (sum)
  instantFencesPerMap: number;
  additionalConcurrentFences: number;
  /**
   * One more of every tool a map's toolbox hands out (TOOLBOX_PLAN.md: the
   * tree's Contingency Budget). Whole numbers; a tool the map gives none of
   * stays at none (lib/toolbox.ts bonusCount).
   */
  toolboxExtraCount: number;
  /**
   * Bent fences (issue #66): how many CORNERS a drawn cut may keep.
   *
   * 0 is the game as it has always been - a swipe is a direction, and the fence
   * is that direction cast to the walls. Above 0 the drag's own shape is kept
   * (up to this many bends) and only the two loose ends are projected. A
   * loadout's effect (parked with the loadouts), since it widens what a cut
   * can do rather than tuning a number.
   */
  bentFenceBends: number;
  /**
   * Padded Estimate: extra fences added to each map's par before scoring.
   *
   * Par relief buys CONSISTENCY, not multiplier, which is what a per-map
   * overtime cap leaves room for. The under-par bonus caps at 4h and is close
   * to noise; the real value is slack before the over-par cliff, where one
   * fence over costs 40% of the map's base and three disable the space bonus
   * outright. Integer: see effectivePar in src/lib/par.ts.
   */
  parBonus: number;
  /**
   * Overdelivery: multiplies the under-par bonus, applied AFTER its own cap so
   * the ceiling actually moves.
   *
   * Deliberately NOT "forgive N fences over par", which was the first design:
   * forgiveness is arithmetically identical to raising par (used - (par + n)
   * equals (used - par) - n), so that fork was degenerate, with one option
   * strictly worse because it also lost the under-par bonus. This one is
   * opposed: par relief rescues a loose map, this pays for a tight one.
   */
  underParBonusMultiplier: number;
  extraLives: number;
  extraShopItems: number;
  shopRestockCount: number; // purchases per shop visit that refill their slot with a new offer
  // Additive (sum) - the store's ability slot (lib/abilityOffer.ts). Extra
  // ability RETAINERS offered beside the standing one, so 1 here means two
  // abilities to choose between rather than one to take or leave.
  extraAbilityOffers: number;
  // Additive (sum) - Open Source Contribution: >0 removes the ability slot from
  // the shelf and grants a random ability on every store visit instead. The
  // trade is control for certainty: nothing to choose, nothing to pay.
  freeAbilityPerStore: number;
  extraContinues: number;   // extra per-run revives beyond the base 1 (cert/upgrade grantable)
  extraCertificateHours: number;
  startingCapturePercent: number; // board starts with this % already captured (Equity Grant)

  // Additive (sum) — dynamic: applied per locked ball in-game
  microManagerPerLock: number;
  /**
   * Load Balancer: percent knocked off the speed of the map's FASTEST ball
   * type, and only that one. Additive across tiers (10 -> 15 -> 20).
   *
   * Chosen by base speed rather than by whichever ball happens to be quickest
   * this frame, which would be a feedback loop: slow the leader, it stops being
   * the leader, it speeds back up. Base speed is a property of the ball TYPE,
   * so the target is fixed for the whole map and the player can see who it is.
   */
  fastestBallSlowPercent: number;
  overtimePerLock: number;   // flat overtime hours added to the lock bonus per locked ball (Severance Package)
  overtimePerSuperiorLock: number; // extra flat overtime per SUPERIOR lock, on top of overtimePerLock (Severance Package: Equity Package)
  fenceSpeedPerLock: number; // fence-speed bonus per ball locked this map (0.04 = +4% per lock; Knowledge Transfer)
  // Additive (sum) — Frozen Assets: extra lock-bonus multiplier when a ball is
  // locked while frozen (1 = frozen locks pay double, 2 = triple; 0 = off)
  frozenLockBonus: number;
  /**
   * Additive (sum) — Free Fall: extra lock-bonus multiplier for a ball locked
   * UNDER GRAVITY (1 = double, 2 = triple; 0 = off).
   *
   * "Under gravity" means inside a live gravity well OR anywhere on a map
   * running the shifting-gravity mutator. Both, rather than wells alone,
   * because wells are authored onto a handful of maps and an upgrade that is
   * dead on nine maps in ten is a trap pick, which is the exact complaint this
   * family exists to avoid. Together they make "the gravity build" a real thing
   * a run can commit to, and they give the mutator a build to belong to.
   */
  gravityLockBonus: number;
  /**
   * Multiplicative — Free Fall (Escape Velocity): scales how hard gravity bends
   * your headings, wells and mutator alike. Below 1 you fly straighter.
   *
   * Genuinely two-sided, which is what makes it a fork rather than a downgrade:
   * a weaker pull is easier to survive and worse to aim with, and a well is a
   * tool as much as a hazard.
   */
  gravityBendMultiplier: number;
  // Additive (sum) — lock set bonus: every lock pass counts as this many balls
  // bigger for the simultaneous-trap multiplier (Chain Reaction)
  simultaneousLockBonus: number;
  // Additive (sum) — freeze set bonus: >0 = freeze taps have no re-freeze
  // cooldown after thawing (Absolute Zero)
  freezeNoCooldown: number;
  // Additive (sum) — Continuous Delivery: fence-speed bonus per fence already
  // completed this map (0.04 = +4% per fence; resets each map)
  fenceSpeedPerFence: number;
  // Additive (sum) — Warm Cache loadout (#60 follow-up): fence-speed bonus per
  // map already CLEARED this run (0.10 = +10% per cleared map). Unlike the
  // per-map ramps above, this accumulates across the run, so a run snowballs.
  // Translated into fenceGenerationSpeedMultiplier in useGameSession (capped).
  fenceSpeedPerMapCleared: number;
  // Additive (sum) — Clean Release: instant fences granted on the NEXT map
  // after finishing a map under par (folded per-map by useGameSession)
  underParInstantFence: number;
  // Additive (sum) — Definition of Done: locks demanded on EACH side of every
  // eligible map, appended to that map's own win (lib/winSpec resolveWinSpec).
  //
  // The only modifier in the game that changes what WINNING MEANS rather than
  // what a number is worth, which is why resolveWinSpec takes the run's rules
  // as a required argument: a gate checking a clause the "how to win" modal
  // never mentioned is the one bug this feature can have. Maps that cannot
  // carry it keep their own win untouched (see acceptsRunClause).
  winRequiresSplitLocks: number;
  // Additive (sum) — War Chest: ball-speed reduction per BANKED_SLOW_STEP_HOURS
  // of bank at map start, capped in useGameSession (0.02 = 2% per step)
  bankedSlowPerStep: number;
  // Additive (sum) — Stock Options capstone: raises the per-map overtime cap
  overtimeCapBonus: number;
  // Additive (sum) — Company Card capstone: >0 = the cheapest shop offer is free
  freeCheapestOffer: number;
  // Additive (sum) — Second Wind capstone: fence-hit shields granted per map
  wallShieldsPerMap: number;
  // Additive (sum) — Ghost Protocol capstone: growing fences ignore ball hits
  // during their first N milliseconds
  fenceGraceMs: number;
  // Additive (sum) — Deadline Extension: extra seconds PER BALL added to every
  // Ship Early window (2 = each window gains 2s x the map's ball count)
  shipEarlySecondsPerBall: number;
  // Additive (sum) — Hard Deadline rung / Hotfix In Prod: >0 = Scope Creep's grace window is
  // removed, so the first speed surge lands at second 0 of active play
  scopeCreepImmediate: number;
  // Additive (sum) — Runway (reworked Venture Capital): each value is a bank
  // threshold in hours; while totalScore is at/above it when a map starts, the
  // perk applies (see src/lib/treasury.ts). 0 = perk not owned.
  runwayInstantFenceAt: number;    // grants +1 instant fence per map
  runwayConcurrentFenceAt: number; // grants +1 concurrent fence
  runwayFreezeAt: number;          // grants a 2s tap-freeze
  // Additive (sum) — Budget Cycle: next-map boons per 60h spent in one shop
  // visit (max 3 chunks; see src/lib/treasury.ts)
  spendInstantFencePerChunk: number; // instant fences on the next map per chunk
  spendFenceSpeedPerChunk: number;   // fence-speed bonus on the next map per chunk (0.05 = +5%)
  spendCapturePerChunk: number;      // next-map board pre-capture per chunk (0.05 = +5%; Budget Cycle: Retained Earnings)
  spendChunkCapBonus: number;        // raises the per-visit chunk ceiling above MAX_SPEND_CHUNKS (Budget Cycle: Leveraged Buyout)
  // Additive (sum) — Code Review: percentage points added to the lock
  // threshold (base 10% of the win denominator), so slightly-too-big pockets
  // still lock their ball
  lockThresholdBonus: number;
  // Additive (sum) — Cold Boot: seconds every ball stays frozen at map start
  // (rides the Feature Freeze frozenUntil path; no re-freeze cooldown after)
  spawnFreezeSeconds: number;
  // Additive (sum) - Bug Squash: percent chance (5 + 3 + 4 = 12) that a ball
  // hitting a wall squashes flat against it and sticks, and for how many
  // seconds (2 + 1 + 0.5 = 3.5). A stuck ball rides the frozenUntil path.
  bugSquashChance: number;
  bugSquashSeconds: number;
  // Additive (sum) — Benefits Package: extra pickup-token spawn chance per
  // roll (0.03 = +3 percentage points). Deliberately vague in all player-facing
  // copy ("slightly more often"); only applies where pickups are enabled.
  pickupChanceBonus: number;
  // Additive (sum) - extra chance a brittle shard carries a bomb (lib/bombCore.ts),
  // on top of game-config.yml's shard_bombs.chance. Granted by Chaos
  // Engineering; also how Admin forces shard bombs to 100% (the Playground knob).
  shardBombChanceBonus: number;
  // Additive (sum) - Chaos Engineering's Game Day: every map with shards has
  // at least this many shard bombs, topped up after the chance has rolled
  // (lib/bombCore.ts assignShardBombs). 0 = no floor.
  shardBombsPerMap: number;
  // Additive (sum) — Total Compensation: each level enhances every pickup
  // payout (+1h on overtime/cap tokens, +1s on freeze charges, split balls
  // 5% slower per level; at level 3 the Fork splits a ball into THREE).
  pickupPayoutLevel: number;

  // Additive (sum) - Breaking Change: destructibles need this many fewer hits
  // to break. Applied to their authored integrity at level init, never below 1,
  // so a 3-hit crate at 2 comes apart on the first solid contact.
  destructibleHitsReduction: number;
  // Additive (sum) - Signing Bonus cert: overtime hours already banked when a
  // run starts. Spendable like any other hours, and counted in the run score
  // the ledger files, the same way the Head Start certs already skew a run by
  // beginning it further in.
  startingOvertime: number;
  // Additive (sum) - Corporate Card cert: how far the shop's lock requirement
  // is relaxed. 1 = it never asks for more than one lock, 2 = it never asks at
  // all. See the requirement in useGameSession.
  storeLockRelief: number;
  // Additive (sum) - Breaking Change / Write-Off: added to the per-smash
  // demolition multiplier (base 1.15), so 0.15 makes each smash compound at
  // 1.30 instead.
  breakMultiplierBonus: number;
  // Additive (sum) - Breaking Change / Blameless Postmortem: >0 waives the lock
  // multiplier a ball normally forfeits for destroying a mirror or a mover.
  smashKeepsLockMultiplier: number;

  // Multiplicative — scales the Ship Early payout
  shipEarlyBonusMultiplier: number;

  // Multiplicative — Tech Evangelist: scales the space-optimization bonus
  spaceBonusMultiplier: number;

  // Additive (sum) — SCRUM Master
  ballPathPredictionBounces: number; // how many bounces ahead to show
  ballPathPredictionBalls: number;   // how many balls to track (by speed desc; ≥100 = all)

  // Additive (sum) — Bus Factor loadout: >0 disables Push Your Luck (the map
  // banks straight through instead of prompting to push).
  disablePushYourLuck: number;
  // Additive (sum) — Feature Freeze: seconds a tapped ball stays frozen (0 = upgrade not owned)
  ballFreezeDuration: number;
  // Additive (sum) — Feature Freeze: tap-freezes allowed per map (refills each
  // map). 0 = upgrade not owned. Tiers: 1 (Junior/Senior), then the tier-3
  // choice sets 2 (option A) or keeps 1 (option B, longer duration instead).
  freezeUsesPerMap: number;
  // Additive (sum) — Runtime Optimisation tier-3 option B: speed multiplier
  // applied to ONE random ball, re-picked each map (0 = off, 0.5 = that ball
  // runs at half speed).
  slowOneBallFactor: number;
  // Additive (sum) — Cryo Protocol capstone: >0 = pickup tokens are frozen and
  // never expire (they sit on the board, iced over, until claimed or wasted).
  freezePickups: number;
  // Additive (sum) — Cascade Freeze: extra balls a single tap freezes beyond the tapped one
  ballFreezeCount: number;
  // Additive (sum) — Cron Job: seconds an auto-frozen ball stays frozen (0 = upgrade not owned).
  // The freeze fires automatically on a fixed interval (AUTO_FREEZE_INTERVAL_MS).
  autoFreezeDuration: number;

  // ── Control Freak: taking a moving object by the hand ─────────────────
  // A mover's position is one scalar on an authored rail, so these dials decide
  // what a player may do to that scalar and never where the object may go: the
  // rail is the same interval the automatic patrol already sweeps, which is why
  // none of this can put a mover through a wall. See moverControl.ts.
  //
  // Additive (sum) — Junior: >0 = a press holds a mover still (the brake).
  moverBrake: number;
  // Additive (sum) — Senior: drive-rate ceiling as a multiple of the mover's own
  // speed (0 = cannot drive it, 1 = up to exactly as fast as it patrols).
  moverDrive: number;
  // Additive (sum) — Moving Pad: >0 = every map gets the player's own pad, a
  // bar patrolling a free row near the bottom that balls bounce off. It never
  // costs a life on a growing fence. With moverDrive the player can drag it.
  movingPads: number;
  // Additive (sum) — Principal A: derails allowed per map, refilled each map
  // (0 = upgrade not owned). Held against its own end stop, the mover breaks.
  moverDerailPerMap: number;
  // Additive (sum) — Principal B: bumper snaps allowed per map, refilled each
  // map (0 = upgrade not owned). Pull it off rest, let go, it snaps back and
  // throws what it hits.
  moverBandPerMap: number;

  // ── Sprint Planning Specialisations (offers.yml; src/lib/offerPerks.ts) ──
  // One signature rule each, a rule the tag's upgrades do not sell.
  //
  // Additive (sum) — Reliability: balls move at OPENING_SLOW_FACTOR of their
  // speed for this many seconds of active play at the start of every map.
  openingSlowSeconds: number;
  // Additive (sum) — Platform: every fence starts this fraction of the way
  // built (0.12 = 12%). Capped below a whole fence.
  fenceHeadStart: number;
  // Additive (sum) — Procurement: percent of banked hours paid as interest on
  // arriving at every store, capped at STORE_INTEREST_CAP hours.
  shopInterestPercent: number;
  // Additive (sum) — Containment: seconds the nearest free ball is held still
  // after every lock.
  lockStunSeconds: number;
  /**
   * Permafrost (cards.yml): a ball that an Ice fence slows is also frozen for
   * this many seconds, with the usual re-freeze cooldown after it. The payoff
   * card for the Ice fence: it turns a slow into a lock window.
   */
  iceFreezeSeconds: number;
  /**
   * Thaw Cycle (cards.yml): every lock hands back this many Feature Freeze
   * taps, on this map. Freeze a ball, lock it, freeze the next.
   */
  freezeUsesPerLock: number;
  /**
   * Afterburner (cards.yml): a ball locked while moving at least
   * FAST_LOCK_FACTOR times its own base speed pays this much more lock bonus
   * (1 = double). The payoff for the Flare fence, which is what makes a ball
   * that fast.
   */
  fastLockBonus: number;
  /** Crash Barrier (cards.yml): extra Guardrail shields every map. */
  guardrailExtraShields: number;
  /** Tensioned Wire (cards.yml): extra touches a Tripwire survives before it breaks. */
  fenceExtraHits: number;
  /**
   * Hot Reload (cards.yml): extra throws a Redeploy fence has before it is
   * spent. The payoff for the Redeploy fence, which is thrown once by itself.
   */
  slingExtraThrows: number;
  // ── The verb cards (cards.yml; lib/physics/verbCards.ts). All additive. ──
  /** Breakpoint: freeze traps a map can set by tapping empty board. */
  breakpointsPerMap: number;
  /** Stash: times a map the ability button remembers the balls, for the next lost life to restore. */
  stashPerMap: number;
  /** Refactor: finished fences a map can delete by holding them. */
  refactorsPerMap: number;
  /** Merge Conflict: > 0 and two plain balls that collide fuse into one. */
  ballMerge: number;
  /** Rate Limiter: wall taps a map that make a stretch sticky for the next ball. */
  stickyTapsPerMap: number;
  // Additive (sum) — Cold Storage: balls (the fastest first) that start every
  // map frozen, for START_FROZEN_SECONDS.
  startFrozenBalls: number;
  // Additive (sum) — Growth: extra overtime per life the run is below
  // DESPERATION_BASE_LIVES at the start of a map (0.15 = +15% per life).
  scoreBonusPerMissingLife: number;
}

/**
 * Hard ceiling on the MicroManager per-lock speed reduction (issue #42
 * follow-up): a locked ball never slows the others by more than 1%, no matter
 * how the upgrade, certificate and loadout stack. Enforced once on the final
 * aggregated value so physics and every HUD readout see the same capped number.
 */
/**
 * Ceiling on total fence grace, in milliseconds.
 *
 * Deliberately below MINIMUM_WALL_TIME (350ms), which is the floor on how fast
 * any fence can build: grace at or above it means a fence that cannot be
 * broken. Raising this past 350 re-opens the "I can't lose" bug, so it is not a
 * tuning dial - it is a hard structural limit with a reason.
 */
export const MAX_FENCE_GRACE_MS = 250;

export const MAX_MICRO_MANAGER_PER_LOCK = 0.01;
/**
 * Ceiling on Load Balancer. The full ladder pays 20; anything beyond that is a
 * stacking accident rather than an intended build, and the fastest ball is the
 * one the danger frame and the path preview are both about - making it the
 * SLOWEST thing on the board would quietly invert the map's read.
 */
export const MAX_FASTEST_BALL_SLOW_PERCENT = 20;

/**
 * Ceiling on the pre-captured share of the board a map can start with.
 *
 * Onboarding and the Equity Grant certificate both grant this and share it: a
 * player who stacks both past this line would otherwise start a map more than
 * half already won, on every map, forever. Clamped HERE rather than at each
 * reader (initGame, the shop's modifier readout) so every consumer of
 * `startingCapturePercent` sees the same already-capped number - the same
 * reason MAX_FENCE_GRACE_MS lives beside its own clamp instead of at the one
 * call site it happened to be written for first.
 */
export const MAX_STARTING_CAPTURE_PERCENT = 40;

/**
 * A single named contributor to the merged GameModifiers — an owned upgrade,
 * certificate, activated achievement, Sprint Planning offer, tag set or capstone.
 * Its `modifiers` are that source's raw (pre-merge) contribution, so the HUD
 * can attribute each active modifier to what produced it.
 */
export interface ModifierSource {
  kind: 'upgrade' | 'certificate' | 'achievement' | 'offer' | 'tagSet' | 'capstone';
  id: string;
  name: string;
  modifiers: Record<string, number>;
}

// Keys that stack multiplicatively
export const MULTIPLICATIVE_KEYS: (keyof GameModifiers)[] = [
  'ballSpeedMultiplier',
  'ballSizeMultiplier',
  'fenceGenerationSpeedMultiplier',
  'scoreMultiplier',
  'shopDiscountMultiplier',
  'pushBonusMultiplier',
  'spaceBonusMultiplier',
  'shipEarlyBonusMultiplier',
  'underParBonusMultiplier',
  'gravityBendMultiplier',
];

/**
 * Merge two bonus maps (e.g., achievement bonuses + certificate bonuses).
 * Multiplicative keys are multiplied together; additive keys are summed.
 */
export function mergeBonuses(
  a?: Partial<Record<keyof GameModifiers, number>>,
  b?: Partial<Record<keyof GameModifiers, number>>,
): Partial<Record<keyof GameModifiers, number>> | undefined {
  if (!a && !b) return undefined;
  if (!a) return b;
  if (!b) return a;
  const result: Partial<Record<keyof GameModifiers, number>> = { ...a };
  for (const [key, value] of Object.entries(b)) {
    if (!Number.isFinite(value as number)) continue; // guard against bad YAML values
    const k = key as keyof GameModifiers;
    if (MULTIPLICATIVE_KEYS.includes(k)) {
      result[k] = ((result[k] as number) ?? 1) * (value as number);
    } else {
      result[k] = ((result[k] as number) ?? 0) + (value as number);
    }
  }
  return result;
}

/**
 * Exported so config tests can check YAML effect names against the keys this
 * pipeline actually reads: an unknown key is dropped silently on merge.
 */
export const DEFAULT_MODIFIERS: GameModifiers = {
  ballSpeedMultiplier: 1,
  ballSizeMultiplier: 1,
  fenceGenerationSpeedMultiplier: 1,
  scoreMultiplier: 1,
  shopDiscountMultiplier: 1,
  pushBonusMultiplier: 1,
  instantFencesPerMap: 0,
  additionalConcurrentFences: 0,
  toolboxExtraCount: 0,
  bentFenceBends: 0,
  parBonus: 0,
  underParBonusMultiplier: 1,
  extraLives: 0,
  extraShopItems: 0,
  shopRestockCount: 0,
  extraAbilityOffers: 0,
  freeAbilityPerStore: 0,
  extraContinues: 0,
  extraCertificateHours: 0,
  startingCapturePercent: 0,
  microManagerPerLock: 0,
  fastestBallSlowPercent: 0,
  overtimePerLock: 0,
  overtimePerSuperiorLock: 0,
  fenceSpeedPerLock: 0,
  frozenLockBonus: 0,
  gravityLockBonus: 0,
  gravityBendMultiplier: 1,
  simultaneousLockBonus: 0,
  freezeNoCooldown: 0,
  fenceSpeedPerFence: 0,
  fenceSpeedPerMapCleared: 0,
  underParInstantFence: 0,
  winRequiresSplitLocks: 0,
  bankedSlowPerStep: 0,
  overtimeCapBonus: 0,
  freeCheapestOffer: 0,
  wallShieldsPerMap: 0,
  fenceGraceMs: 0,
  shipEarlySecondsPerBall: 0,
  scopeCreepImmediate: 0,
  runwayInstantFenceAt: 0,
  runwayConcurrentFenceAt: 0,
  runwayFreezeAt: 0,
  spendInstantFencePerChunk: 0,
  spendFenceSpeedPerChunk: 0,
  spendCapturePerChunk: 0,
  spendChunkCapBonus: 0,
  lockThresholdBonus: 0,
  spawnFreezeSeconds: 0,
  bugSquashChance: 0,
  bugSquashSeconds: 0,
  pickupChanceBonus: 0,
  shardBombChanceBonus: 0,
  shardBombsPerMap: 0,
  pickupPayoutLevel: 0,
  destructibleHitsReduction: 0,
  startingOvertime: 0,
  storeLockRelief: 0,
  breakMultiplierBonus: 0,
  smashKeepsLockMultiplier: 0,
  shipEarlyBonusMultiplier: 1,
  spaceBonusMultiplier: 1,
  ballPathPredictionBounces: 0,
  ballPathPredictionBalls: 0,
  disablePushYourLuck: 0,
  ballFreezeDuration: 0,
  freezeUsesPerMap: 0,
  slowOneBallFactor: 0,
  freezePickups: 0,
  ballFreezeCount: 0,
  autoFreezeDuration: 0,
  moverBrake: 0,
  moverDrive: 0,
  movingPads: 0,
  moverDerailPerMap: 0,
  moverBandPerMap: 0,
  openingSlowSeconds: 0,
  fenceHeadStart: 0,
  shopInterestPercent: 0,
  lockStunSeconds: 0,
  iceFreezeSeconds: 0,
  freezeUsesPerLock: 0,
  fastLockBonus: 0,
  guardrailExtraShields: 0,
  fenceExtraHits: 0,
  slingExtraThrows: 0,
  breakpointsPerMap: 0,
  stashPerMap: 0,
  refactorsPerMap: 0,
  ballMerge: 0,
  stickyTapsPerMap: 0,
  startFrozenBalls: 0,
  scoreBonusPerMissingLife: 0,
};

/**
 * Aggregate modifiers from all owned upgrades plus optional extra bonuses
 * (e.g., from completed achievements). Multipliers multiply cumulatively;
 * flat values sum. Unknown modifier keys in YAML are silently ignored.
 */
export function computeGameModifiers(
  ownedUpgradeIds: string[],
  upgradeLookup: Map<string, UpgradeConfig>,
  extraBonuses?: Partial<Record<keyof GameModifiers, number>>,
  /**
   * The run as it stands, for upgrades that only pay in a situation. Omitted
   * (the Playground, previews) every condition reads as met, so a card shows
   * its real numbers rather than a column of zeroes.
   */
  context?: RunContext | null,
): GameModifiers {
  const result = { ...DEFAULT_MODIFIERS };

  // Cast once to an indexable record — all GameModifier values are numbers,
  // so this is provably safe. Avoids `as any` on every individual key access.
  const r = result as Record<keyof GameModifiers, number>;

  for (const id of ownedUpgradeIds) {
    const upgrade = upgradeLookup.get(id);
    if (!upgrade) continue;

    // A conditional upgrade contributes NOTHING while its condition is unmet.
    // Not a reduced amount: half an effect is unreadable, and the whole point
    // is that the player can tell whether the bet came in.
    if (!conditionMet(upgrade.condition, context)) continue;

    for (const [key, value] of Object.entries(upgrade.modifiers)) {
      if (!(key in result)) continue; // ignore unknown keys from YAML gracefully
      if (!Number.isFinite(value)) continue; // ignore non-numeric/NaN YAML values

      const k = key as keyof GameModifiers;
      if (MULTIPLICATIVE_KEYS.includes(k)) {
        r[k] *= value;
      } else {
        r[k] += value;
      }
    }
  }

  // Apply extra bonuses (e.g., from completed achievements or certificates)
  if (extraBonuses) {
    for (const [key, value] of Object.entries(extraBonuses)) {
      if (!(key in result)) continue;
      if (!Number.isFinite(value)) continue;
      const k = key as keyof GameModifiers;
      if (MULTIPLICATIVE_KEYS.includes(k)) {
        r[k] *= value;
      } else {
        r[k] += value;
      }
    }
  }

  /**
   * Cap the total fence grace, across every source, below the shortest possible
   * build.
   *
   * Ghost Protocol makes a growing fence completely intangible for its first
   * fenceGraceMs. Stacked to Principal it reached 1000ms - against a longest
   * cut of about 850ms and a MINIMUM_WALL_TIME floor of 350ms, which meant
   * every fence in the game finished before it could be hit. Junior and Senior
   * alone are 400ms, so short cuts were already untouchable by level 4.
   * Reported from play as "I can't seem to lose a fence", and it was not a
   * stacking-of-many-upgrades problem: this one family did it alone.
   *
   * 250ms leaves at least 100ms of exposure on the very shortest cut and
   * proportionally more on a long one, so grace stays a real advantage - it
   * covers the moment a fence is born, which is when it is most fragile - while
   * never covering a whole build. The cap is on the TOTAL rather than on the
   * upgrade, because the loadout and the ability grant it too and three sources
   * that are each fine can still add up to immunity.
   */
  result.fenceGraceMs = Math.min(result.fenceGraceMs, MAX_FENCE_GRACE_MS);

  // Cap the MicroManager per-lock reduction at 1% across all sources.
  result.microManagerPerLock = Math.min(result.microManagerPerLock, MAX_MICRO_MANAGER_PER_LOCK);
  result.fastestBallSlowPercent = Math.min(
    result.fastestBallSlowPercent, MAX_FASTEST_BALL_SLOW_PERCENT);

  // Onboarding and Equity Grant stack (they share the key), so this has to
  // cap the SUM, not either source alone. Also floors a negative extra bonus
  // at 0 rather than letting the board grow past 100% captured, which initGame
  // trusted callers to do for it before the clamp moved here.
  result.startingCapturePercent =
    Math.max(0, Math.min(result.startingCapturePercent, MAX_STARTING_CAPTURE_PERCENT));

  return result;
}

/**
 * React hook wrapper around computeGameModifiers.
 * Pass `extraBonuses` (e.g., from useAchievementManager.getBonusModifiers())
 * to include achievement bonuses in the computed result.
 */
export function useActiveModifiers(
  ownedUpgradeIds: string[],
  upgrades: UpgradeConfig[],
  extraBonuses?: Partial<Record<keyof GameModifiers, number>>,
  /** The run as it stands, for situational upgrades. See upgradeConditions. */
  context?: RunContext | null,
): GameModifiers {
  // Rebuilds only when YAML reloads — not on every upgrade purchase
  const upgradeLookup = useMemo(
    () => new Map(upgrades.map(u => [u.id, u])),
    [upgrades],
  );
  return useMemo(
    () => computeGameModifiers(ownedUpgradeIds, upgradeLookup, extraBonuses, context),
    [ownedUpgradeIds, upgradeLookup, extraBonuses, context],
  );
}
