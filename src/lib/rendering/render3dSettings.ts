/**
 * Which board renderer runs, and the 3D renderer's tuning knobs.
 *
 * Device preferences, persisted, and every one of them has an Admin control
 * (CLAUDE.md: a dev switch that only a URL or a console can reach is a switch
 * nobody flips). Nothing here imports three.js: the Admin screen reads these,
 * and it must not pull the 3D chunk in to draw a toggle.
 *
 * THE RENDERER. `three` (the default) is the 3D board: a three.js scene for the
 * floor, walls, objects, balls and lights, with the sleek Pixi renderer still
 * drawing the board's flat marks into it and its effects over it, on one shared
 * WebGL context (RENDER_3D_PLAN.md). `sleek` is the 2D renderer on its own, kept
 * as the fallback for a device the 3D one cannot start on, and as a switch for
 * comparing the two. Either one falls back to the emergency 2D board when
 * WebGL itself fails.
 *
 * Read at call time rather than cached at import, so a toggle in Admin takes
 * effect on the next board without a reload.
 */

import { gpuRenderer } from "./canvasCompat";

export type RendererChoice = "three" | "sleek";
export type QualityTier = "minimal" | "low" | "medium" | "high";
export type QualitySetting = QualityTier | "auto";

/**
 * A NEW key, on purpose. `devend:renderer` predates the 3D board: it held the
 * 2D renderers' own choice, so a device that had picked "sleek" back then read
 * as "switched to 2D" here and never saw the 3D board, with nothing saying
 * why. The 3D board is the default for everyone; only a choice made since it
 * shipped counts, and the old key is dropped the first time it is seen.
 */
export const RENDERER_KEY = "devend:board-renderer";
export const LEGACY_RENDERER_KEY = "devend:renderer";
export const QUALITY_KEY = "devend:render3d:quality";
export const FOV_KEY = "devend:render3d:fov";
export const HEIGHT_KEY = "devend:render3d:height";
export const LEAN_KEY = "devend:render3d:lean";
/** The cheapest tier `auto` has had to fall to on this device (see getLearnedLimit). */
export const LEARNED_KEY = "devend:render3d:learned";
/** The tier auto has EARNED on this device by holding a map comfortably (see autoStartTier). */
export const EARNED_KEY = "devend:render3d:earned";
/** The 2D board's learned pixels per CSS pixel, when it has had to drop (boardRatioLimit). */
export const BOARD_RATIO_KEY = "devend:render3d:boardRatio";
export const FRAME_CAP_KEY = "devend:frameCap";

export const QUALITY_SETTINGS: readonly QualitySetting[] = ["auto", "minimal", "low", "medium", "high"];

/** Cheapest first. */
export const TIER_ORDER: readonly QualityTier[] = ["minimal", "low", "medium", "high"];

/** The cheaper of two tiers. */
export function cheaperTier(a: QualityTier, b: QualityTier): QualityTier {
  return TIER_ORDER.indexOf(a) <= TIER_ORDER.indexOf(b) ? a : b;
}

/** Field of view across the board's height, degrees (floorCamera.ts). */
export const DEFAULT_FOV = 26;
export const FOV_RANGE: readonly [number, number] = [8, 50];

/**
 * How tall everything standing on the board is, as a multiple of the
 * authored heights (heights3d.ts). 1 is the slab height the 2D light model was
 * tuned around, and under real lights it throws shadows too short to read
 * from above: the lamp hangs over a ball, so a fence a typical distance away
 * casts only a few units. 1.4 is where a fence's shadow reads at a glance
 * without the frame's lean hiding the floor at the edges.
 */
export const DEFAULT_HEIGHT_SCALE = 1.4;
export const HEIGHT_RANGE: readonly [number, number] = [0.4, 2.5];

/**
 * The three-quarter view (floorCamera.leanProjection): how far everything
 * standing on the board leans back up the screen, in world units of screen
 * offset per unit of height. 0 is the camera looking straight down, where a
 * wall is its top and nothing else and the board reads as flat; at 0.6 a
 * wall shows its front face, a ball sits up off its shadow and the board reads
 * as a room seen from the near side. The floor itself never moves, so touch,
 * every overlay and the layout are the same at any lean.
 */
export const DEFAULT_LEAN = 0.6;
export const LEAN_RANGE: readonly [number, number] = [0, 1];

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode, embedded webview)
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the setting lasts as long as nothing re-reads it */
  }
}

/** The renderer the next board starts with. Anything unknown is the default. */
export function getRendererChoice(): RendererChoice {
  if (read(LEGACY_RENDERER_KEY) !== null) write(LEGACY_RENDERER_KEY, null);
  return read(RENDERER_KEY) === "sleek" ? "sleek" : "three";
}

export function setRendererChoice(choice: RendererChoice): void {
  // The default is stored as no key at all, so a total reset and a fresh
  // install agree on what "default" means.
  write(RENDERER_KEY, choice === "three" ? null : choice);
}

export function getQualitySetting(): QualitySetting {
  const v = read(QUALITY_KEY);
  return (QUALITY_SETTINGS as readonly string[]).includes(v ?? "") ? v as QualitySetting : "auto";
}

export function setQualitySetting(q: QualitySetting): void {
  write(QUALITY_KEY, q === "auto" ? null : q);
}

function readNumber(key: string, fallback: number, [lo, hi]: readonly [number, number]): number {
  const v = Number(read(key));
  return read(key) !== null && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

export function getFov(): number {
  return readNumber(FOV_KEY, DEFAULT_FOV, FOV_RANGE);
}

export function setFov(deg: number): void {
  const v = Math.min(FOV_RANGE[1], Math.max(FOV_RANGE[0], deg));
  write(FOV_KEY, v === DEFAULT_FOV ? null : String(v));
}

export function getHeightScale(): number {
  return readNumber(HEIGHT_KEY, DEFAULT_HEIGHT_SCALE, HEIGHT_RANGE);
}

export function setHeightScale(k: number): void {
  const v = Math.min(HEIGHT_RANGE[1], Math.max(HEIGHT_RANGE[0], k));
  write(HEIGHT_KEY, v === DEFAULT_HEIGHT_SCALE ? null : String(v));
}

export function getLean(): number {
  return readNumber(LEAN_KEY, DEFAULT_LEAN, LEAN_RANGE);
}

export function setLean(k: number): void {
  const v = Math.min(LEAN_RANGE[1], Math.max(LEAN_RANGE[0], k));
  write(LEAN_KEY, v === DEFAULT_LEAN ? null : String(v));
}

/**
 * The most frames a second the board draws: 60, 30, or 0 for "as fast as the
 * display refreshes".
 *
 * Uncapped was the only behaviour, and a 90 or 120Hz phone ran the whole
 * pipeline, shadows and all, 90-120 times a second for motion no slower than
 * at 60, and ran hot doing it. It also hid a struggling phone from the quality
 * governor, whose 21ms budget sits above a 120Hz frame. 60 by default; 30 is
 * there for a phone that runs warm, and off for comparing.
 */
export type FrameCap = 0 | 30 | 60;
export const FRAME_CAPS: readonly FrameCap[] = [60, 30, 0];
export const DEFAULT_FRAME_CAP: FrameCap = 60;

export function getFrameCap(): FrameCap {
  const v = Number(read(FRAME_CAP_KEY));
  return read(FRAME_CAP_KEY) !== null && (FRAME_CAPS as readonly number[]).includes(v) ? v as FrameCap : DEFAULT_FRAME_CAP;
}

export function setFrameCap(cap: FrameCap): void {
  write(FRAME_CAP_KEY, cap === DEFAULT_FRAME_CAP ? null : String(cap));
}

/**
 * The tier `auto` starts at, and the most it may climb to.
 *
 * A guess from what the device says about itself, refined by the renderer's
 * own frame timing (quality.ts): a board that runs over budget steps DOWN and
 * remembers it (getLearnedLimit); a board that runs comfortably under budget
 * for a while steps UP for the next map and remembers that too
 * (getEarnedTier), never past the ceiling here and never past what was
 * learned. So the guess only has to be SAFE, not right: a phone starts plain
 * and earns its shadows, where it used to start at "medium" and lag through
 * the first map of every install (a Samsung A33 did exactly that). Coarse
 * pointer (a touch screen) is the honest proxy for "a phone GPU at 2-3x DPR";
 * a desktop gets high and has nowhere to climb.
 */
export function autoTier(env: { coarsePointer: boolean; dpr: number; cores: number }): QualityTier {
  if (!env.coarsePointer) return "high";
  return "low";
}

/** The most `auto` may earn its way up to on this device. */
export function autoCeiling(env: { coarsePointer: boolean }): QualityTier {
  return env.coarsePointer ? "medium" : "high";
}

/** What the device says about itself, read once per board. */
export function deviceEnv(): { coarsePointer: boolean; dpr: number; cores: number; memoryGb: number | null } {
  return {
    coarsePointer: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
    dpr: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    cores: typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 0 : 0,
    memoryGb: deviceMemoryGb(),
  };
}

/** `navigator.deviceMemory` (Chromium: 0.25 to 8, rounded down), or null where the browser does not say. */
export function deviceMemoryGb(): number | null {
  const nav = typeof navigator !== "undefined" ? navigator as Navigator & { deviceMemory?: number } : null;
  return nav && typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory) ? nav.deviceMemory : null;
}

/** A phone reporting this much memory or less starts on the lean 2D board (lowMemoryDevice). */
export const LOW_MEMORY_GB = 2;

/**
 * A phone at the floor of the device lab's range: the Galaxy A13 (Mali-G52,
 * 2 GB) held 15 fps on the cheapest 3D tier and learned "2d" twenty-five
 * seconds into every nightly run, so its first map was measured on a board
 * it could not hold. A touch device that says it has LOW_MEMORY_GB or less
 * does not try: it starts on the 2D board, lean (DEVICE_LAB.md). A desktop
 * never, whatever it reports; a pinned quality or renderer always wins.
 */
export function lowMemoryDevice(env: { coarsePointer: boolean; memoryGb: number | null } = deviceEnv()): boolean {
  return env.coarsePointer && env.memoryGb !== null && env.memoryGb <= LOW_MEMORY_GB;
}

/**
 * GPUs the device lab has measured unable to hold the cheapest 3D tier: the
 * Galaxy A13's Mali-G52 (15 fps) and the Galaxy A53's Mali-G68 (7 to 15 fps on
 * every night measured; the Galaxy A33 has it too). Memory cannot tell them
 * apart: the A53 reports the same 4 GB as a Pixel 6a, which holds 3D at 60.
 * Swapping during the map worked and still cost a slow map: 3D at 10 fps, then
 * a stall while the 2D board started (DEVICE_LAB.md, 2026-12-27). Only measured
 * GPUs belong here; any other slow one is found by the governor.
 */
const SLOW_GPUS = /\bMali-G(52|68)\b/i;

export function slowGpu(renderer: string | null): boolean {
  return renderer !== null && SLOW_GPUS.test(renderer);
}

/** Why this phone starts on the lean 2D board without trying 3D, or null when it does try. */
export function skips3d(
  env: { coarsePointer: boolean; memoryGb: number | null } = deviceEnv(),
  gpu: () => string | null = gpuRenderer,
): "memory" | "gpu" | null {
  if (lowMemoryDevice(env)) {
    return "memory";
  }
  // The GPU's name costs a throwaway WebGL context (once), so a desktop is not asked.
  if (env.coarsePointer && slowGpu(gpu())) {
    return "gpu";
  }
  return null;
}

/**
 * The lean 2D board (SleekRenderer.lean): the 2D renderer with its light pass,
 * motes, face light and bounce light off, for a device that auto quality has
 * found cannot hold even the cheapest 3D tier, or that starts there for its
 * memory or its GPU (skips3d). The board a player can play on beats the one that looks best.
 */
export function isLeanBoard(): boolean {
  return getQualitySetting() === "auto" && (getLearnedLimit() === "2d" || skips3d() !== null);
}

/**
 * Admin's "play the next 3D board as a slow phone": the first window the
 * governor judges reads as badly slow, once, so the mid-map swap to 2D can be
 * watched on a phone that is not slow. Cleared when it is used.
 */
export const SIMULATE_SLOW_KEY = "devend:render3d:simulateSlow";
/** The median the simulated window reads as: the Galaxy A53's on "low". */
export const SIMULATED_SLOW_MS = 80;

export function isSlowSimulated(): boolean {
  return read(SIMULATE_SLOW_KEY) === "1";
}

export function setSlowSimulated(on: boolean): void {
  write(SIMULATE_SLOW_KEY, on ? "1" : null);
}

/**
 * What `auto` has learned this device can hold: the tier the frame-time
 * governor last stepped down to, or "2d" when even the cheapest 3D tier ran
 * slow. Null until it has had to step down at all.
 *
 * Remembered because the renderer is not: the board is torn down every time
 * the store opens, and a fresh renderer used to start again from the guess.
 * A phone that could not hold the guess (a Samsung A33 guesses "medium") lagged
 * through the opening of every single map, stepped down at its end, and forgot
 * it in the store. A device does not get faster between maps.
 */
export type LearnedLimit = QualityTier | "2d";

export function getLearnedLimit(): LearnedLimit | null {
  const v = read(LEARNED_KEY);
  return v === "2d" || (TIER_ORDER as readonly string[]).includes(v ?? "") ? v as LearnedLimit : null;
}

export function setLearnedLimit(limit: LearnedLimit | null): void {
  write(LEARNED_KEY, limit);
}

/** The tier auto has earned by holding a map comfortably, or null. Never a step above the ceiling. */
export function getEarnedTier(): QualityTier | null {
  const v = read(EARNED_KEY);
  return (TIER_ORDER as readonly string[]).includes(v ?? "") ? v as QualityTier : null;
}

export function setEarnedTier(tier: QualityTier | null): void {
  write(EARNED_KEY, tier);
}

/** The richer of two tiers. */
export function richerTier(a: QualityTier, b: QualityTier): QualityTier {
  return TIER_ORDER.indexOf(a) >= TIER_ORDER.indexOf(b) ? a : b;
}

/**
 * The tier `auto` starts a board at: the device's guess, raised to what it
 * has earned, never above what it has learned it cannot hold.
 */
export function autoStartTier(guess: QualityTier, learned: LearnedLimit | null, earned: QualityTier | null = null): QualityTier {
  const start = earned ? richerTier(guess, earned) : guess;
  if (learned === null) return start;
  if (learned === "2d") return "minimal";
  return cheaperTier(start, learned);
}

/**
 * The renderer the next board actually starts with: the player's (or Admin's)
 * choice, except that `auto` quality on a device that has learned it cannot
 * hold even the cheapest 3D tier gets the 2D board. Pinning a tier, or picking
 * 2D outright, always wins over what was learned.
 */
export function getBoardRenderer(): RendererChoice {
  const choice = getRendererChoice();
  if (choice === "three" && getQualitySetting() === "auto" && (getLearnedLimit() === "2d" || skips3d() !== null)) return "sleek";
  return choice;
}

/**
 * The tier the next 3D board runs at: the pinned one, or auto's guess for
 * this device held under what it has learned (ThreeRenderer reads it here).
 */
export function resolvedTier(): QualityTier {
  const q = getQualitySetting();
  if (q !== "auto") return q;
  return autoStartTier(autoTier(deviceEnv()), getLearnedLimit(), getEarnedTier());
}

/**
 * The most board-canvas pixels per CSS pixel. The 3D frame inside it already
 * draws at its tier's ratio (2 on medium); the canvas around it, where the
 * flat marks and effects are composited over that frame, drew at the screen's
 * native ratio whatever the tier, 2.6-3x on a phone, so the final composite
 * cost up to twice what the frame under it did. High keeps native.
 */
export function boardPixelRatioCap(): number {
  const tierCap = resolvedTier() === "high" ? 3 : 2;
  const learned = getBoardRatioLimit();
  return learned === null ? tierCap : Math.min(tierCap, learned);
}

/**
 * The 2D board's own resolution step (adaptiveDpr.nextBoardRatio): the
 * pixels per CSS pixel it learned it can hold, or null before it has had to
 * drop. The 3D board drops its frame's resolution mid-map when it runs slow;
 * the 2D board, where a phone lands when even the cheapest 3D tier was too
 * slow, had nothing cheaper left, so a Galaxy A13 sat at 15 fps on every map
 * of every nightly device-lab run. Remembered like the learned tier: a device
 * does not get faster between maps.
 */
export function getBoardRatioLimit(): number | null {
  const v = Number(read(BOARD_RATIO_KEY));
  return read(BOARD_RATIO_KEY) !== null && Number.isFinite(v) && v >= 1 ? v : null;
}

export function setBoardRatioLimit(ratio: number | null): void {
  write(BOARD_RATIO_KEY, ratio === null ? null : String(ratio));
}
