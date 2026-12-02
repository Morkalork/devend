/**
 * Admin-only run flags (persisted, same shape as the perf HUD / lock-debug
 * toggles): switches that change how a NORMAL run plays so a late map can be
 * reached and poked at, rather than debug overlays drawn on top of it.
 *
 * Anything in here makes a run unrepresentative, so a run that used one is
 * marked ledger-ineligible exactly like the `?level=` debug jump: highscores,
 * Employee of the Month and the Records screen must never learn from it.
 */

const INFINITE_LIVES_KEY = "devend:infiniteLives";
const LAUNCHER_HAND_ALWAYS_KEY = "devend:launcherHandAlways";
const FENCE_SLOTS_KEY = "devend:fenceSlots";

/** Lives handed out when the flag is on. Not truly infinite: a real number
 *  keeps every existing lives comparison (perfect-level, continues) working. */
export const DEV_LIVES = 999;

let infiniteLives: boolean | null = null;

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false; // storage blocked (private mode, embedded webview)
  }
}

export function isInfiniteLivesEnabled(): boolean {
  if (infiniteLives === null) infiniteLives = readFlag(INFINITE_LIVES_KEY);
  return infiniteLives;
}

export function setInfiniteLivesEnabled(on: boolean): void {
  infiniteLives = on;
  try {
    if (on) localStorage.setItem(INFINITE_LIVES_KEY, "1");
    else localStorage.removeItem(INFINITE_LIVES_KEY);
  } catch {
    /* storage blocked: the in-memory flag still holds for this session */
  }
}

let launcherHandAlways: boolean | null = null;

/** The launcher hand (lib/launcherHand.ts) on EVERY launcher map, not only a run's first. */
export function isLauncherHandAlwaysEnabled(): boolean {
  if (launcherHandAlways === null) launcherHandAlways = readFlag(LAUNCHER_HAND_ALWAYS_KEY);
  return launcherHandAlways;
}

export function setLauncherHandAlwaysEnabled(on: boolean): void {
  launcherHandAlways = on;
  try {
    if (on) localStorage.setItem(LAUNCHER_HAND_ALWAYS_KEY, "1");
    else localStorage.removeItem(LAUNCHER_HAND_ALWAYS_KEY);
  } catch {
    /* storage blocked: the in-memory flag still holds for this session */
  }
}

/**
 * The lives a run starts with, before certificate/loadout bonuses are added.
 * Reads the flag at call time (not at import) so toggling it in the Admin
 * panel takes effect on the very next run without a reload.
 */
export function baseStartingLives(normal: number): number {
  return isInfiniteLivesEnabled() ? DEV_LIVES : normal;
}

/**
 * Mutator forced by `?mutator=<id>`, or null for the normal roll.
 *
 * Map mutators are rolled per map from a weighted pool with a "no mutator"
 * bucket, and most are gated to a level band, so seeing a specific one takes
 * an unbounded number of reloads. That makes any mutator effectively untestable
 * by hand, which is how shifting gravity (issue #77) shipped without ever being
 * watched. This forces one onto every eligible map.
 *
 * Ledger-ineligible like every other flag in this file: a run playing a mutator
 * it was handed rather than dealt is not a representative run.
 */
export function parseMutatorParam(search: string): string | null {
  const raw = new URLSearchParams(search).get('mutator');
  const id = raw?.trim();
  return id ? id : null;
}

/** The forced mutator id from the live URL, or null. */
export function debugMutatorId(): string | null {
  try {
    return parseMutatorParam(window.location.search) ?? mutatorOverride;
  } catch {
    return mutatorOverride; // no window (SSR / test env without a location)
  }
}

/**
 * Force every bug that spawns to be one particular kind, via `?bug=<id>`.
 *
 * The pool is weighted and the interesting entries are the rare ones: Big Bang
 * Release sits at weight 1 and can end a map outright, so confirming it behaves
 * - that it seals what it can, refuses what it cannot, and that a map with a
 * smash clause outstanding fails honestly rather than hanging - would otherwise
 * mean playing until it happened. This pins the draw.
 *
 * It does NOT make bugs spawn on a map that has them switched off, and it does
 * not raise the spawn chance: it decides WHICH bug, not WHETHER. Pair it with
 * the Playground's own spawn button to get one immediately.
 *
 * Ledger-ineligible like every other flag in this file.
 */
export function parseBugParam(search: string): string | null {
  const raw = new URLSearchParams(search).get('bug');
  const id = raw?.trim();
  return id ? id : null;
}

/** The forced bug id from the live URL, or null. */
export function debugBugId(): string | null {
  try {
    return parseBugParam(window.location.search) ?? bugOverride;
  } catch {
    return bugOverride; // no window (SSR / test env without a location)
  }
}

/**
 * Force every sporadic board tilt to fire, via `?tilt=1`.
 *
 * A tilt is deliberately rare: 5-10% per progress tier, drawn per map, which
 * across a whole map lands near a one-in-three chance of a single turn. That is
 * the right feel and the wrong testability - confirming the feature works, or
 * that a map still reads after a quarter turn, can take a dozen runs and there
 * is no way to tell "did not fire" from "does not work".
 *
 * This pins the per-tier chance to 1, so the board turns at the first tier
 * crossed. It does NOT bypass the wells requirement: a tilt on a map with no
 * well is a rigid rotation that changes nothing, so forcing one there would
 * demonstrate nothing. Use it on a map that has a well.
 *
 * Ledger-ineligible like every other flag in this file.
 */
export function parseTiltParam(search: string): boolean {
  return new URLSearchParams(search).get('tilt') === '1';
}

/** Whether the live URL is forcing tilts. */
export function forcedTilts(): boolean {
  try {
    return parseTiltParam(window.location.search) || tiltsOverride;
  } catch {
    return tiltsOverride; // no window (SSR / test env without a location)
  }
}

// ── Session overrides for the URL flags ─────────────────────────────────────
// The three flags above were URL-only, which made them exactly as testable as
// they were discoverable: a tester had to know the parameter existed and hand
// edit the address bar. The Playground and the Admin screen now set them from
// a control instead. IN MEMORY, not localStorage: a forced mutator that quietly
// survived into next week's normal runs would be a worse bug than the one the
// flag exists to find, and the URL form is still there for a reload to carry.
// The URL wins when both are set, so a link someone shares means what it says.
let mutatorOverride: string | null = null;
let bugOverride: string | null = null;
let tiltsOverride = false;

/** Force a mutator onto every eligible map for this session (null clears). */
export function setDebugMutatorOverride(id: string | null): void {
  mutatorOverride = id && id.trim() ? id.trim() : null;
}
export function getDebugMutatorOverride(): string | null { return mutatorOverride; }

/** Force every bug that spawns to be this kind, for this session (null clears). */
export function setDebugBugOverride(id: string | null): void {
  bugOverride = id && id.trim() ? id.trim() : null;
}
export function getDebugBugOverride(): string | null { return bugOverride; }

/** Force every sporadic tilt to fire for this session. */
export function setForcedTiltsOverride(on: boolean): void { tiltsOverride = on; }
export function getForcedTiltsOverride(): boolean { return tiltsOverride; }

// ── Sprint Planning (SPRINT_PLANNING_PLAN.md) ───────────────────────────────
// In memory like the overrides above: a forced card that survived into next
// week's runs would hand out a jackpot nobody rolled. Set from the Admin
// screen. Each makes a run unrepresentative, so each is ledger-ineligible.
let sprintOfferOverride: string | null = null;
let jackpotOverride = false;
let sprintAlwaysOn = false;

/** Put this offer (offers.yml id) in its pool's slot on every deal, locked or not (null clears). */
export function setForcedSprintOffer(id: string | null): void {
  sprintOfferOverride = id && id.trim() ? id.trim() : null;
}
export function getForcedSprintOffer(): string | null { return sprintOfferOverride; }

/**
 * Deal the jackpot gamble every time. It is a 1-in-20 card at best, and "did
 * not come up" looks exactly like "does not work" from the outside.
 */
export function setForcedJackpot(on: boolean): void { jackpotOverride = on; }
export function getForcedJackpot(): boolean { return jackpotOverride; }

/**
 * Owe Tenure on the next run as if the last one had reached this level (null
 * clears). One-shot, like the reward itself: claiming the card clears it, so
 * a tester sees the second run go without it.
 */
let tenureDepthOverride: number | null = null;
export function setForcedTenureDepth(level: number | null): void {
  tenureDepthOverride = level !== null && level > 0 ? Math.round(level) : null;
}
export function getForcedTenureDepth(): number | null { return tenureDepthOverride; }

/** Show the draft before every run, even before Sprint Planning is unlocked. */
export function setSprintAlwaysOn(on: boolean): void { sprintAlwaysOn = on; }
export function isSprintAlwaysOn(): boolean { return sprintAlwaysOn; }

/**
 * Open every family of the ball tree (lib/treeDeal.ts) instead of the run's
 * deal, so a tester can buy any node without finishing families to reach it.
 */
let treeOpenAll = false;
export function setTreeOpenAll(on: boolean): void { treeOpenAll = on; }
export function isTreeOpenAll(): boolean { return treeOpenAll; }

/** Test seam: drop the memoised values so a test can flip the flag. */
export function resetDevFlagCache(): void {
  infiniteLives = null;
  mutatorOverride = null;
  bugOverride = null;
  tiltsOverride = false;
  sprintOfferOverride = null;
  jackpotOverride = false;
  sprintAlwaysOn = false;
}

/**
 * The fence types in the player's four swappable slots (FENCE_TYPES_PLAN.md).
 *
 * A dev flag for now, ON PURPOSE. Acquisition is step 7 of the plan and every
 * step before it has to be playable without it - wiring three economies into a
 * mechanic that is still growing is how a feature ends up half-landed. So the
 * roster comes from here until the store, the upgrade chains and the
 * certificate store take over, and then this stays as the way to test a
 * loadout without shopping for it.
 *
 * Stored as a comma-separated id list. Unknown ids are NOT filtered here: the
 * catalogue resolves them to the standard fence, and quietly dropping a typo
 * would make a mis-typed flag look like a flag that did nothing.
 */
export function devFenceSlots(): string[] {
  try {
    const raw = localStorage.getItem(FENCE_SLOTS_KEY);
    if (!raw) return [];
    return raw.split(",").map(s => s.trim()).filter(Boolean).slice(0, 4);
  } catch {
    return [];
  }
}

export function setDevFenceSlots(ids: string[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(FENCE_SLOTS_KEY);
    else localStorage.setItem(FENCE_SLOTS_KEY, ids.slice(0, 4).join(","));
  } catch {
    /* storage blocked: the bar simply shows the standard slot */
  }
}

// ── Pair Programming network switches ───────────────────────────────────────
// Both persisted, like infinite lives: a tester sets one, walks to a second
// phone, and expects it to still be set there after a reload. Neither touches
// a run's rules, so neither makes a run ledger-ineligible.

const FORCE_RELAY_KEY = "devend:forceRelay";
const NAP_SIM_KEY = "devend:simulateNap";

/**
 * Skip the direct link and pair through the server relay every time.
 *
 * The relay only takes over on a network that isolates its clients, and the
 * people testing this are mostly at home, where the direct link opens first
 * and the relay is never used. Without this, the path every cafe player takes
 * is the one path nobody at the desk would ever see. Only the HOST's setting
 * matters: the host picks the link and the guest follows it.
 */
export function isForceRelayEnabled(): boolean { return readFlag(FORCE_RELAY_KEY); }

export function setForceRelayEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(FORCE_RELAY_KEY, "1");
    else localStorage.removeItem(FORCE_RELAY_KEY);
  } catch {
    /* storage blocked: stays off */
  }
}

/** What the server-nap readout should pretend, or "off" for the real probe. */
export type SimulatedNap = "off" | "asleep" | "justWoke" | "unreachable";
export const SIMULATED_NAPS: SimulatedNap[] = ["off", "asleep", "justWoke", "unreachable"];

/**
 * Make the 2-Player screen's server readout show a given state.
 *
 * A real nap needs half an hour of nobody playing on an eco dyno, and "the
 * server cannot be reached" needs the server to be down; neither is something
 * a tester can summon to check the copy reads right. "asleep" holds the
 * readout on the waking state for as long as the screen is open.
 */
export function getSimulatedNap(): SimulatedNap {
  try {
    const raw = localStorage.getItem(NAP_SIM_KEY);
    return SIMULATED_NAPS.includes(raw as SimulatedNap) ? raw as SimulatedNap : "off";
  } catch {
    return "off";
  }
}

export function setSimulatedNap(state: SimulatedNap): void {
  try {
    if (state === "off") localStorage.removeItem(NAP_SIM_KEY);
    else localStorage.setItem(NAP_SIM_KEY, state);
  } catch {
    /* storage blocked: the real probe runs */
  }
}
