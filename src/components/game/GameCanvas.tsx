import { engagementProgress } from '@/lib/scoreEngagement';
import { boardWinKey } from "@/lib/boardWinKey";
import { launcherHandSeen, markLauncherHandSeen } from "@/lib/launcherHand";
import { devFenceSlots } from "@/lib/devFlags";
import { resolveSelection } from "@/lib/fenceOwnership";
import { STANDARD_FENCE_ID } from "@/lib/fences";
import { nextFence, refillToolbox, resolveToolbox, toolLeft, type ToolboxTool } from "@/lib/toolbox";
import { failMapCostingALife } from "@/lib/physics/applyCut";
import { mapFailure } from "@/lib/mapFailure";
/**
 * GameCanvas — the playable game board.
 *
 * Bridges React and the imperative game world: all per-frame state lives in
 * a mutable CanvasGameState ref (src/types/gameState.ts), driven by a
 * fixed-timestep loop (src/hooks/useGameLoop.ts) and drawn by
 * src/lib/rendering/sleek/. React state here is only for UI-visible
 * values (lives, cut count, flashes).
 *
 * Subsystem entry points:
 *   - input:     src/hooks/useGameInput.ts (pointer → fence cuts)
 *   - physics:   src/lib/physics/* (ball movement, fence growth, cuts)
 *   - level init src/lib/initGame.ts (board, obstacles, balls, regions)
 *   - rendering: src/lib/rendering/sleek/SleekRenderer.ts
 */
import { useRef, useEffect, useState, useCallback, useMemo, useContext } from "react";
import { setActiveClock, useActiveSeconds } from "@/lib/activeClock";
import { useTranslation } from "react-i18next";
import { contentText } from "@/i18n/content";
import { Ball, GrowingWall, Vector2, GameResult, Region, LevelScoreData } from "@/types/game";
import { pendingLauncher, fireLauncher, type LauncherState } from "@/lib/physics/launcher";
import { launchAim, type LaunchAim } from "@/lib/launcher";
import { LaunchOverlay } from "@/ui/game/LaunchOverlay";
import type { MapFailure } from "@/lib/mapFailure";
import { LevelConfig } from "@/types/level";

import { GameModifiers } from "@/hooks/useActiveModifiers";
import { clearBallRenderCache } from "@/lib/ballRenderCache";
import { clearBallSphereCache } from "@/lib/ballSphereCache";
import { clearRainGlyphCache } from "@/lib/rendering/rainGlyphCache";
import { clearBallEffectsCache } from "@/lib/ballEffects";
import { renderFallbackBoard } from "@/lib/rendering/fallbackBoard";
import { clearPickupSpriteCache } from "@/lib/rendering/pickupSprites";
import { effectivePickupChance } from "@/lib/pickups";
import { assignShardBugs, effectiveBugChance, mapHasBugs, squashBugs } from "@/lib/physics/bugs";
import { authoredBugCarriers } from "@/lib/bugs";
import { getAbility } from "@/lib/abilities";
import { fireAbility, fireTargetedAbility, fireRubberBand } from "@/lib/abilityEffects";
import { RubberBandOverlay, type BandTarget } from "@/ui/game/RubberBandOverlay";
import type { BandShape } from "@/lib/rubberBand";
import { drawPerfOverlay, getFrameStats, recordSurface, isPerfHudEnabled, recordLoopHealth } from "@/lib/rendering/perfStats";
import { PerfOverlay } from "@/ui/game/PerfOverlay";
import { TouchTraceOverlay } from "@/ui/game/TouchTraceOverlay";
import { isTouchTraceEnabled } from "@/lib/touchTrace";
import { RenderContext, RainState } from "@/lib/rendering/types";
import { calculateScore, ensureScoringConfigLoaded, getShipEarlyPercent, DEFAULT_MAP_BASE_POINTS } from "@/lib/scoring";
import { raiseMessage, type GameMessage, type GameMessageId } from "@/lib/gameMessages";
import { readLockAxes } from "@/lib/lockCapacity";
import { isTimingExempt, getMapTimeLimit } from "@/lib/mapTiming";
import { tickRainbowSpawns } from "@/lib/physics/rainbowSpawner";
import { tickBossPhases, tickBossSpit, tickBossFenceWipe, followCoreHealth } from "@/lib/physics/bossPhases";
import { clearAllFences } from "@/lib/abilityEffects";
import { tickMapBeats, type BeatEffectLine } from "@/lib/physics/mapBeats";
import { resolveBoardEdges, type BoardEdgeSpecs } from "@/lib/physics/boardEdges";
import { PushYourLuckOverlay } from "@/ui/game/PushYourLuckOverlay";
import { BoardBoot } from "@/ui/game/BoardBoot";
import { GravityStinger } from "@/ui/game/GravityStinger";
import { ScoreDebrief } from "@/ui/game/ScoreDebrief";
import { BoardSizeReadout } from "@/ui/game/BoardSizeReadout";
import { buildScoreDebrief } from "@/lib/scoreDebrief";
import { assignShardBombs, authoredShardBombs, boxBlastArmed, effectiveShardBombChance, type ShardBombConfig } from "@/lib/bombCore";
import type { ScoreDebrief as ScoreDebriefData } from "@/types/debrief";
import type { BoardFrameCss } from "@/ui/game/overlayModel";
import { DeadlineFrame } from "@/ui/game/DeadlineFrame";
import { PairGuestGate } from "@/ui/game/PairGuestGate";
import type { BoardEntityHit } from "@/lib/boardEntityInfo";
import { LockExplainerModal } from "@/ui/game/LockExplainerModal";
import { BoardToasts } from "@/ui/game/BoardToasts";
import { CanvasLayer } from "@/ui/CanvasLayer";
import { UiFrame } from "@/ui/UiFrame";
import { PlayFrameContext, useScreenBox, windowBox } from "@/ui/screenBox";
import { InteractiveTutorialOverlay } from "@/ui/game/InteractiveTutorialOverlay";
import { circuitHintTarget, circuitHintGesture, type HintTerminal } from "@/lib/circuitHint";
import { TutorialStep } from "@/types/game";
import {
  Polygon,
  polygonArea,
  polygonCentroid,
} from "@/lib/polygon";
import {
  LockFlashState,
  DissolveTile,
  DissolveState,
} from "@/types/game";
import {
  LOCK_TOTAL_DURATION,
  BALL_WON_REGION_THRESHOLD,
  LEVEL_CLEAR_HOLD_MS,
  ARENA_MARGIN,
} from "@/lib/gameConstants";
import {
  generateRegionId,
  computeBallTrajectory,
} from "@/lib/gameUtils";
import { Wall, WALL_THICKNESS, isPlayerFence } from "@/lib/wallGeometry";
import { enqueueCommand, getLocalPlayer } from "@/lib/net/commands";
import { rotatePoint, rotateColoredArea, rotateGravityWell, type MapRotation } from "@/lib/mapRotation";
import { fileManualEntry } from "@/lib/manual";
import {
  registerWallImpact,
  clearWallImpacts,
  clearObstacleImpacts
} from "@/lib/wallImpactEffects";
import {
  REGION_SAMPLE_GRID_SIZE,
  validateAllBallOwnership,
  reassignBallsToRegions,
  paintCellRegionIds,
} from "@/lib/regionOwnership";
import {
  SpaceGrid,
  GridRegion,
  findGridRegions,
  getRemainingPercent,
  getRegionPercentage,
  removeRegion,
} from "@/lib/spaceGrid";
import { traceActiveContours, traceContours, snapContoursToWalls, ContourPoint } from "@/lib/rendering/regionContour";
import { maybeRampDpr, nextBoardRatio } from "@/lib/rendering/adaptiveDpr";
import { playFenceBreakSound, playDeathSound, playBallLockSound, playPickupClaimedSound, playBossLandSound } from "@/lib/gameAudio";
import { vibrateFenceComplete, vibrateFenceBreak } from "@/lib/gameHaptics";

import {
  BOARD_WIDTH,
  BOARD_HEIGHT,
  BoardRect,
  computeBoardRect,
  BOARD_FRAME_THICKNESS,
  screenToWorld,
  isPointInBoard,
  getDevicePixelRatio,
  nativeDevicePixelRatio,
} from "@/lib/boardConstants";
import { CanvasGameState } from "@/types/gameState";
import { PickupConfig, PickupState, PickupFeedback, PickupEffect, DEFAULT_PICKUP_CONFIG } from "@/types/pickups";
import { BugConfig, BugState, BugSplat, DEFAULT_BUG_CONFIG } from "@/types/bugs";
import { ScopeCreepConfig, DEFAULT_SCOPE_CREEP } from "@/lib/scopeCreep";
import { ActiveMapMutator } from "@/types/mapMutator";
import { normaliseGravity } from "@/lib/physics/gravity";
import { ActiveMapObjective } from "@/types/objective";
import { createInitialGameData } from "@/lib/initGame";
import { useGameInput } from "@/hooks/useGameInput";
import { createGameLoop, GameLoopCallbacks } from "@/hooks/useGameLoop";
import type { BoardRenderer } from "@/lib/rendering/boardRenderer";
import { boardPixelRatioCap, getBoardRenderer, getQualitySetting, setBoardRatioLimit, type RendererChoice } from "@/lib/rendering/render3dSettings";
import { recordQualityDrop, recordRendererStart } from "@/lib/rendering/rendererDiag";
import { recordZoomEvent } from "@/lib/zoomRecorder";
import { BUILD_SHA } from "@/lib/buildInfo";
import { GameCallbacks } from "@/lib/physics/gameCallbacks";
import { applyCutFn, settleBrickHeldLocksFn, checkSpaceWin, evaluateWinConditions, countBallsInPlay } from "@/lib/physics/applyCut";
import { updateFenceWallFn, clearFreeze } from "@/lib/physics/updateFenceWall";
import { processWallBreaksFn } from "@/lib/physics/breakFenceWall";
import { expireTrails } from "@/lib/physics/trail";
import { processDestroysFn } from "@/lib/physics/destructibles";
import { dematerializeArmedLaunchers } from "@/lib/physics/launcherShell";
import { pushBonusEarned } from "@/lib/pushLuck";
import { mapGoals, type Goal } from "@/lib/goalTracker";
import { holdFlagsOf, loopHoldReason, loopNeedsRestart, WATCHDOG_INTERVAL_MS } from "@/lib/loopWatchdog";
import { winHighlightRects } from "@/lib/winHighlight";
import { resolveWinSpec } from "@/lib/winSpec";
import { acceptanceMarks, readWinSnapshot } from "@/lib/physics/applyCut";
import type { WinConditionProgress } from "@/types/winSpec";
import { missedAreaShare } from "@/lib/coloredAreaShare";
import { scoreBankedPush } from "@/lib/physics/bankPush";
import { isArmedGuardrail } from "@/lib/physics/guardrailFence";
import { simNow } from "@/lib/simClock";
import { PendingResize } from "@/lib/boardResizeHold";
import { layoutInset, stackCoversBoard } from "@/lib/boardLayoutLatch";
import { measureBottomBars, BOTTOM_BARS_FALLBACK_PX } from "@/hooks/useBottomBarsHeight";
import { turnViewFor, type TurnView } from "@/lib/net/pairTurn";
import { splitClauseOf } from "@/lib/splitWarn";
import { visibleOutline } from "@/lib/headStartStrip";
import { sfxGate, BOMB_SOUND_GAP_MS, BREAK_SOUND_GAP_MS } from "@/lib/sfxGate";
import { isFullDebrief } from "@/ui/screens/debriefMode";
import { applyMapStartBoons, mapStartShields, mapStartFreezeUses } from "@/lib/physics/mapStartBoons";

// One board plays at a time, so one gate each: a bomb chain is a few booms and
// a blast's ring of bricks one crash, not a sound per bomb and per brick.
const bombSoundGate = sfxGate(BOMB_SOUND_GAP_MS);
const breakSoundGate = sfxGate(BREAK_SOUND_GAP_MS);

/**
 * Fences drawn by each player, off the board itself.
 *
 * Counted from the walls rather than kept as a running pair of counters,
 * because a counter and a board can disagree and the board is the thing the
 * players looked at. Undefined solo: a row that said "you 7, partner 0" on a
 * single-player card would be a worse answer than no row.
 */
function fencesByPlayer(
  game: CanvasGameState, isPair: boolean,
): [number, number] | undefined {
  if (!isPair) return undefined;
  const counts: [number, number] = [0, 0];
  for (const w of game.walls) {
    if (!isPlayerFence(w)) continue;
    counts[w.player === 1 ? 1 : 0] += 1;
  }
  return counts;
}

export interface GameStateInfo {
  cutsUsed: number;
  /** Completed fences (successful partitions) this map, for the fence-budget HUD. */
  completedCuts: number;
  spaceRemaining: number;
  lockedBalls: number;
  /** Superior (tight-pocket) locks this map, for the #55 objective HUD. */
  superiorLocks: number;
  /** Boss ball state (issue #56), for the boss banner + defeatBoss objective. */
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossDefeated: boolean;
  /** Feature Freeze tap-freezes left this map (for the HUD counter). */
  freezeUsesRemaining: number;
  /** Control Freak derails left this map (for the HUD counter). */
  moverDerailsRemaining: number;
  /** Control Freak bumper snaps left this map (for the HUD counter). */
  moverBandsRemaining: number;
  pushMode: "none" | "prompt" | "pushing";
  /** Current Scope Creep speed boost in percent (0 = not yet active). */
  creepPercent: number;
  /** Balls spawned on this map (scales the Ship Early windows). */
  ballCount: number;
  /** True once a power-up has appeared this map, for the one-time explainer (#59). */
  pickupPresent: boolean;
  onBankAndContinue?: () => void;
  /**
   * Hours a push has earned so far, for the exit button's readout. Computed
   * with the same pushBonusEarned the payout uses, so the number on the button
   * is the number that gets banked.
   */
  pushBonusSoFar: number;
  /**
   * The map's unusual win requirements with live progress, for the top-bar
   * chips and the board frame. Empty on an ordinary space-and-locks map.
   * Read through the same evaluator the win check uses, so a chip cannot claim
   * a requirement the gate disagrees with.
   */
  goals: Goal[];
  /**
   * Balls still in play. The top bar turns an outstanding gate into a warning
   * at one, because from there a lock strands the map and costs a life.
   */
  ballsInPlay: number;
  /** The one live feedback message, or null. See lib/gameMessages. */
  gameMessage?: GameMessage | null;
  /** Fire a chest-earned ability by id (Freeze All / Slow All / Clear Fences). */
  onUseAbility?: (abilityId: string) => void;
  /** Active time-based abilities, for the countdown bar (drain in active-play seconds). */
  abilityTimers?: AbilityTimer[];
  /** A targeted ability (Magnet) armed and awaiting a board tap; else null. */
  armedAbility?: string | null;
  /** The fence type the next cut will draw (FENCE_TYPES_PLAN.md). */
  selectedFenceTypeId?: string;
  /** The four swappable fence slots, standard excluded. */
  fenceSlotIds?: string[];
  /** Choose the fence type the next cut draws. */
  onSelectFenceType?: (fenceTypeId: string) => void;
  /** The Guardrail fence's shield has been spent on this map (guardrailFence.ts). */
  guardrailSpent?: boolean;
  /** The map's toolbox as it stands (TOOLBOX_PLAN.md), or null for a map without one. */
  toolbox?: ToolboxTool[] | null;
  /**
   * Whose turn it is, from this phone's side, in a pair (net/pairTurn.ts);
   * null in solo play. `seq` changes on every hand-over, so the screen can
   * mark the moment even when the view reads the same.
   */
  pairTurn?: { view: TurnView; seq: number } | null;
  /** Hand the board to the partner without drawing. */
  onPassTurn?: () => void;
}

/** A running time-based ability, for the countdown bar (#38). Wall-clock
 *  (performance.now) so the bar can drain to exactly zero the instant the
 *  effect ends, instead of lagging to the next whole-second cull tick. */
export interface AbilityTimer {
  kind: string;
  name: string;
  color: string;
  endMs: number;      // simNow() at which it expires
  durationMs: number; // total length, for the fill ratio
}

interface GameCanvasProps {
  level: LevelConfig;
  levelNumber: number;
  totalLevels: number;
  totalScore: number;
  lives: number;
  onLivesChange: (newLives: number) => void;
  /** A smashed chest granted one charge of an ability (issue #38): the session
   *  banks it run-wide so it persists into later maps. */
  onGrantAbility?: (abilityId: string) => void;
  /** Run-wide banked charges, mirrored onto the game so the chest roll can
   *  honour the slot cap from inside the physics step. */
  abilityCharges?: Record<string, number>;
  /** Distinct abilities holdable at once. */
  abilitySlots?: number;
  /** The fence types in the player's slots, from the run (FENCE_TYPES_PLAN.md). */
  fenceSlotIds?: string[];
  /** The player spent one ability charge (pressed the ability button). */
  onSpendAbility?: (abilityId: string) => void;
  /** Press-and-hold on a superior-lock star: open the lock explainer modal. */
  onRequestSuperiorInfo?: () => void;
  /** Press-and-hold on a board object: opens its explainer (owned by GameScreen
   *  so it can pause the map while it is open). */
  onRequestEntityInfo?: (hit: BoardEntityHit) => void;
  onGameEnd: (result: GameResult) => void;
  /** Out of time with lives to spare: the session should restart this level. */
  onMapTimedOut?: (failure: MapFailure) => void;
  onLevelComplete: (scoreData: LevelScoreData) => void;
  /** Fired the instant the map is won, so the shell can freeze the code background. */
  onMapComplete?: () => void;
  /** The first map of a run: the boot reveal plays its longer cut (BoardBoot). */
  runStartIntro?: boolean;
  onGameStateChange?: (state: GameStateInfo) => void;
  /**
   * The lockstep session, when a pair is playing this map
   * (TWO_PLAYER_PLAN.md step 4). Read fresh each frame; null is solo play and
   * changes nothing about the loop.
   */
  lockstep?: () => import("@/lib/net/lockstep").LockstepSession | null;
  /** True on the phone that is NOT the host of a pair run: it plays the board
   *  but answers none of the run's questions. */
  isPairGuest?: boolean;
  /** The host's name, for the card the guest sees while the host decides. */
  pairPartnerName?: string;
  tutorialMode?: boolean;
  tutorialStep?: TutorialStep;
  onTutorialCutSuccess?: () => void;
  /** Fired once per ball the instant it locks, with its ball-type id (drives the
   *  tutorial's "encountered ball types" tracking). Returns true iff this was
   *  the first-ever lock of that type (triggers the "Info Unlocked" flash). */
  onBallTypeLocked?: (typeId: string) => boolean;
  canvasOpacity?: number;
  fenceSpeedBase?: number;
  fenceSpeedMin?: number;
  fenceSpeedPerLevel?: number;
  /** Lock rule (from game-config.yml `lock:`). */
  moverFenceDragPerFence?: number;
  moverFenceDragFloor?: number;
  lockWinThresholdPercent?: number;
  lockMinRegionCells?: number;
  /** Scope Creep tuning (from game-config.yml `scope_creep:`). */
  scopeCreep?: ScopeCreepConfig;
  /** Per-map mutator (issue #54), rolled per map by GameScreen; null = vanilla. */
  mapMutator?: ActiveMapMutator | null;
  /** Per-map objective (issue #55), rolled per map by GameScreen; null = none. */
  objective?: ActiveMapObjective | null;
  /** Pickup tuning (from game-config.yml `pickups:`). */
  pickupConfig?: PickupConfig;
  /** Bug spawn/flight tuning (from game-config.yml `bugs:`). */
  bugConfig?: BugConfig;
  /** Shard bomb tuning from game-config.yml (lib/bombCore.ts); omitted = shard bombs off. */
  shardBombConfig?: ShardBombConfig;
  regionColor?: string;
  accentColor?: string;
  /**
   * The board may be revealed: nothing covers it (GameScreen holds this back
   * while an explainer card is up). Until it is true, and until the reveal it
   * starts has finished, the board stays behind its boot stand-in, held still.
   */
  revealReady?: boolean;
  /** Admin/Playground: the one-time lock explainer never opens. */
  noCards?: boolean;
  activeModifiers: GameModifiers;
  cumulativeLockedBalls?: number;
  parallaxTickRef?: React.MutableRefObject<((timestamp: number) => void) | null>;
  /** When true, freeze the game loop without ending the level. */
  paused?: boolean;
  /** Admin/Playground: draw a live speed label above each ball. */
  showBallSpeeds?: boolean;
  /** Admin/Playground: draw the frame-timing perf HUD (physics/render ms, FPS). */
  showPerfOverlay?: boolean;
  /** Whole seconds left on a timed map's clock, drawn round the board's frame; null when there is none. */
  deadlineSecondsLeft?: number | null;
  /** The timed map's limit in seconds, the length of the frame's drain. */
  deadlineLimit?: number | null;
  /** Admin/Playground: on clear, play the drain shimmer then freeze on the drained
   *  frame instead of completing the level (no overlay, no dissolve). */
  freezeOnComplete?: boolean;
  /** Fired once when the board first becomes visible: the run-intro assemble
   *  starts presenting its tiles, or the loop's first frame for a normal start.
   *  Lets the shell fade out its "Loading..." overlay. */
  onCanvasReady?: () => void;
  /**
   * The board's top edge, as a percentage of this canvas's height.
   *
   * Only this component knows it: the board is square and centred in a taller
   * frame, so how much gutter sits above it depends on the surface size. Sent
   * up so GameScreen can place the map-rule banner in the middle of that
   * gutter instead of guessing. Fires on resize, not per frame.
   */
  onBoardTopPct?: (pct: number) => void;
  /**
   * Height at the bottom of this surface the board must keep off, in CSS px.
   *
   * GameScreen pins a stack of bars there and MEASURES it (see
   * useBottomBarsHeight); the board is centred in what is left rather than in
   * the whole frame. Those bars take taps, so board drawn under them cannot be
   * cut at all - which is what issue #78 was.
   *
   * Null until the stack has been measured. The board then reads the stack
   * itself at layout time, rather than laying out against a guess and moving
   * once the real number lands (lib/boardLayoutLatch).
   */
  bottomInsetPx?: number | null;
}

/**
 * Start the rAF game loop. Always cancels the previously-stored handle first so
 * the four start sites (setup, resume, dissolve, push-mode) can never leave two
 * self-rescheduling loops running against the single shared game.animationId.
 */
function startGameLoop(game: CanvasGameState): void {
  if (!game.gameLoopFn) return;
  cancelAnimationFrame(game.animationId);
  game.animationId = requestAnimationFrame(game.gameLoopFn);
}

/** Stop the rAF game loop and clear the handle. */
function stopGameLoop(game: CanvasGameState): void {
  cancelAnimationFrame(game.animationId);
  game.animationId = 0;
}

// Countdown color bands -> time-pressure tiers, matching ShipEarlyBar's green ->
// red drain: tier 0 fresh (>66% left), 1 yellow, 2 orange, 3 red (<=15% left).
// Each downward crossing fires a crunch-style toast (i18n keys, index by tier).
const TIME_TIER_ANNOUNCE: readonly (string | null)[] = [null, 'game.timeTier1', 'game.timeTier2', 'game.timeTier3'];
function timeTierFor(remainingFraction: number): number {
  if (remainingFraction > 0.66) return 0;
  if (remainingFraction > 0.33) return 1;
  if (remainingFraction > 0.15) return 2;
  return 3;
}

/** How a re-layout was asked for. See lib/boardLayoutLatch. */
interface ResizeOpts {
  /** Only move the board if the bottom stack now covers it. */
  onlyIfCovered?: boolean;
}

/**
 * The drawn board - arena plus its outer frame - in CSS pixels inside the
 * canvas container, for the loading outline. Read off the outline the renderer
 * frames (visibleOutline), else the default arena.
 */
function frameInCss(rect: BoardRect, arena: { vertices: { x: number; y: number }[] } | null, dpr: number): BoardFrameCss {
  const margin = BOARD_WIDTH * ARENA_MARGIN;
  const xs = arena && arena.vertices.length > 0 ? arena.vertices.map(v => v.x) : [margin, BOARD_WIDTH - margin];
  const ys = arena && arena.vertices.length > 0 ? arena.vertices.map(v => v.y) : [margin, BOARD_HEIGHT - margin];
  const f = BOARD_FRAME_THICKNESS;
  const x0 = Math.min(...xs) - f, x1 = Math.max(...xs) + f;
  const y0 = Math.min(...ys) - f, y1 = Math.max(...ys) + f;
  return {
    left: (rect.left + x0 * rect.scale) / dpr,
    top: (rect.top + y0 * rect.scale) / dpr,
    width: ((x1 - x0) * rect.scale) / dpr,
    height: ((y1 - y0) * rect.scale) / dpr,
    frame: (f * rect.scale) / dpr,
  };
}

export function GameCanvas({
  level,
  levelNumber,
  totalLevels,
  totalScore,
  lives,
  lockstep,
  isPairGuest = false,
  pairPartnerName,
  onLivesChange,
  onGrantAbility,
  abilityCharges,
  abilitySlots,
  fenceSlotIds: fenceSlotIdsProp,
  onSpendAbility,
  onRequestSuperiorInfo,
  onRequestEntityInfo,
  onGameEnd,
  onMapTimedOut,
  onLevelComplete,
  onMapComplete,
  runStartIntro = false,
  onGameStateChange,
  tutorialMode = false,
  tutorialStep = "completed",
  onTutorialCutSuccess,
  onBallTypeLocked,
  canvasOpacity = 0.9,
  fenceSpeedBase = 1200,
  fenceSpeedMin = 750,
  fenceSpeedPerLevel = 50,
  moverFenceDragPerFence = 0.45,
  moverFenceDragFloor = 0.3,
  lockWinThresholdPercent = BALL_WON_REGION_THRESHOLD,
  lockMinRegionCells = 0,
  scopeCreep,
  mapMutator = null,
  objective = null,
  pickupConfig = DEFAULT_PICKUP_CONFIG,
  bugConfig = DEFAULT_BUG_CONFIG,
  shardBombConfig,
  regionColor: regionColorProp = "#1a3020",
  accentColor = "#00ff88",
  revealReady = true,
  noCards = false,
  activeModifiers,
  cumulativeLockedBalls = 0,
  parallaxTickRef,
  paused = false,
  showBallSpeeds = false,
  showPerfOverlay = false,
  deadlineSecondsLeft = null,
  deadlineLimit = null,
  freezeOnComplete = false,
  onCanvasReady,
  onBoardTopPct,
  bottomInsetPx = 0,
}: GameCanvasProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // The board is drawn by the sleek WebGL renderer. This flag flips to true
  // ONLY if its init fails (old WebView, blocklisted GPU); the state change
  // remounts the canvas element (key below) so the emergency 2D board gets a
  // fresh, contextless canvas — one that has had a WebGL context cannot hand
  // out a 2D one.
  const [useFallback2d, setUseFallback2d] = useState(false);
  // Which WebGL renderer this board starts with (render3dSettings.ts): the 3D
  // one unless Admin chose the 2D one. A 3D renderer that will not start drops
  // to the 2D one, and that one to the emergency board below.
  // The choice in Admin, or the 2D board on a device whose auto quality
  // learned it cannot hold even the cheapest 3D tier (render3dSettings).
  const [glKind, setGlKind] = useState<RendererChoice>(getBoardRenderer);
  // The map clock, for the 3D board's power drain (RenderContext.deadlineLimit).
  // Refs, because the render closure is built once per map.
  const deadlineSecondsLeftRef = useRef(deadlineSecondsLeft);
  deadlineSecondsLeftRef.current = deadlineSecondsLeft;
  const deadlineLimitRef = useRef(deadlineLimit);
  deadlineLimitRef.current = deadlineLimit;
  const pixiRef = useRef<BoardRenderer | null>(null);
  const pixiInitStartedRef = useRef(false);
  // The 3D renderer asked for the 2D board during a map (BoardRenderer.wants2d):
  // set as the switch is asked for, read by the board effect's re-run, which
  // must carry the map on rather than start it.
  const swappingTo2dRef = useRef(false);
  const pixiSizeRef = useRef<{ w: number; h: number } | null>(null);
  const startDissolveRef = useRef<((onComplete: () => void, tint?: string) => void) | null>(null);
  const deliverLevelCompleteRef = useRef<((d: LevelScoreData) => void) | null>(null);
  const onLevelCompleteRef = useRef(onLevelComplete);
  useEffect(() => { onLevelCompleteRef.current = onLevelComplete; }, [onLevelComplete]);
  const onMapCompleteRef = useRef(onMapComplete);
  useEffect(() => { onMapCompleteRef.current = onMapComplete; }, [onMapComplete]);
  const freezeOnCompleteRef = useRef(freezeOnComplete);
  useEffect(() => { freezeOnCompleteRef.current = freezeOnComplete; }, [freezeOnComplete]);
  // The end-of-map debrief on screen (ScoreDebrief): set when the map is won,
  // cleared as the board shatters or the map restarts.
  const [debriefView, setDebriefView] = useState<{ debrief: ScoreDebriefData; delayMs: number; hold: boolean } | null>(null);
  const showDebriefRef = useRef(() => {
    const game = gameRef.current;
    if (!game.debrief) return;
    // Held (no fade) under the ticket, which opens over the board with the
    // overlays still up; the full Debrief fades them as the board shatters.
    setDebriefView({ debrief: game.debrief, delayMs: Math.max(0, game.shimmerStart - simNow()), hold: game.shimmerFrozen || !isFullDebrief() });
  });
  const onGameEndRef = useRef(onGameEnd);
  useEffect(() => { onGameEndRef.current = onGameEnd; }, [onGameEnd]);
  const onMapTimedOutRef = useRef(onMapTimedOut);
  useEffect(() => { onMapTimedOutRef.current = onMapTimedOut; }, [onMapTimedOut]);
  const onBallTypeLockedRef = useRef(onBallTypeLocked);
  useEffect(() => { onBallTypeLockedRef.current = onBallTypeLocked; }, [onBallTypeLocked]);
  const onCanvasReadyRef = useRef(onCanvasReady);
  useEffect(() => { onCanvasReadyRef.current = onCanvasReady; }, [onCanvasReady]);
  const onBoardTopPctRef = useRef(onBoardTopPct);
  useEffect(() => { onBoardTopPctRef.current = onBoardTopPct; }, [onBoardTopPct]);
  // Live ref so toggling the speed-label overlay takes effect without restarting
  // the render loop (the rctx is rebuilt only per level).
  const showBallSpeedsRef = useRef(showBallSpeeds);
  useEffect(() => { showBallSpeedsRef.current = showBallSpeeds; }, [showBallSpeeds]);

  // The reserved bottom strip, and the resize that acts on it. Both live in
  // refs because the setup effect below builds the whole game - renderer, loop,
  // level - and re-running it every time a bar wraps would restart the map.
  const bottomInsetRef = useRef(bottomInsetPx);
  bottomInsetRef.current = bottomInsetPx;
  const resizeCanvasRef = useRef<((opts?: ResizeOpts) => void) | null>(null);
  // A change to the stack alone moves the board only if the stack now covers
  // it. Everything else about the stack settling is absorbed by the gap under
  // the board; see lib/boardLayoutLatch.
  useEffect(() => { resizeCanvasRef.current?.({ onlyIfCovered: true }); }, [bottomInsetPx]);
  // Read once per mount: flipped in the admin screen, which can only be reached
  // by leaving the game, so it cannot change mid-map.
  const [perfHudPersisted] = useState(isPerfHudEnabled);
  const [touchTraceOn] = useState(isTouchTraceEnabled);
  const showPerfOverlayRef = useRef(showPerfOverlay);
  useEffect(() => { showPerfOverlayRef.current = showPerfOverlay; }, [showPerfOverlay]);
  // Keep the lock-rule config live on the game state (initGame also seeds it),
  // so tuning game-config.yml applies without waiting for the next level init.
  // Code Review folds its bonus percentage points into the threshold here and
  // in initGame, so the engine and readouts share one effective value.
  useEffect(() => {
    gameRef.current.lockWinThresholdPercent = lockWinThresholdPercent + activeModifiers.lockThresholdBonus;
    gameRef.current.lockBaseThresholdPercent = lockWinThresholdPercent;
    gameRef.current.lockMinRegionCells = lockMinRegionCells;
    gameRef.current.moverFenceDragPerFence = moverFenceDragPerFence;
    gameRef.current.moverFenceDragFloor = moverFenceDragFloor;
  }, [lockWinThresholdPercent, lockMinRegionCells, activeModifiers.lockThresholdBonus,
      moverFenceDragPerFence, moverFenceDragFloor]);
  // Same live-config treatment for the Scope Creep tuning.
  // Mirror the banked ability charges onto the game so the chest roll can honour
  // the slot cap. Live rather than set once at map init, because a chest smashed
  // mid-map changes what is held and the very next chest must see it.
  useEffect(() => {
    gameRef.current.heldAbilityIds = Object.entries(abilityCharges ?? {})
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([id]) => id);
    gameRef.current.abilitySlots = abilitySlots;
  }, [abilityCharges, abilitySlots]);

  useEffect(() => {
    if (scopeCreep) gameRef.current.creepConfig = scopeCreep;
  }, [scopeCreep]);
  // Per-map mutator: keep the live game in sync with the roll (also set at init
  // and per-map reset). Changing map remounts/rerolls, so this is belt-and-braces.
  useEffect(() => {
    gameRef.current.mapMutator = mapMutator ?? null;
    gameRef.current.gravityConfig = mapMutator?.behavior === "gravity"
      ? normaliseGravity(mapMutator.gravity) : null;
    gameRef.current.boardEdges = resolveBoardEdges(level.boardEdges, mapMutator?.behavior === "gravity");
  }, [mapMutator, level.boardEdges]);
  // The map's authored light. Lives on the game state rather than being read
  // from the level inside the renderer, so the renderer keeps taking one object
  // and nothing has to thread a LevelConfig down through the layers.
  useEffect(() => {
    gameRef.current.mapLight = level.light;
  }, [level]);
  // Same live-sync for the per-map objective (issue #55).
  useEffect(() => {
    gameRef.current.objective = objective ?? null;
  }, [objective]);
  // Pickup tuning arrives async (game-config.yml fetch) — reseed the live game
  // instead of putting it in the init effect's deps (that would restart the
  // level when the config lands). Same chance/gate derivation as initGame.
  useEffect(() => {
    const game = gameRef.current;
    if (!game.spaceGrid) return; // not initialised yet — initGame will seed it
    const chance = effectivePickupChance(pickupConfig, levelNumber, level.pickupChance, activeModifiers.pickupChanceBonus);
    game.pickupConfig = chance > 0 ? { ...pickupConfig, spawnChance: chance } : null;
  }, [pickupConfig, level, levelNumber, activeModifiers.pickupChanceBonus]);
  /**
   * The latest bug tuning, for the per-map init block to read.
   *
   * The init effect deliberately does NOT list `bugConfig` in its deps - doing
   * so would restart the level the moment game-config.yml landed - and the
   * price of that is a closure holding whatever the prop was when the effect
   * was last created. On a map mounted before the fetch resolved, that is
   * DEFAULT_BUG_CONFIG, and it wins: React runs the sync effect below first and
   * the init block second, so the stale copy overwrites the fresh one.
   *
   * Harmless today only because every default happens to equal the shipped
   * YAML. Tune `speed` or `lifetime_seconds` in game-config.yml and the first
   * map of a session would silently ignore it, which is the kind of bug that
   * gets diagnosed as "the YAML does nothing".
   */
  const bugConfigRef = useRef(bugConfig);
  useEffect(() => { bugConfigRef.current = bugConfig; }, [bugConfig]);
  // Read when a map is dealt, like the bug config, never as an init dep.
  const shardBombConfigRef = useRef(shardBombConfig);
  useEffect(() => { shardBombConfigRef.current = shardBombConfig; }, [shardBombConfig]);

  // Bug tuning arrives on the same async config fetch, and is reseeded the same
  // way and for the same reason: putting it in the init effect's deps would
  // restart the level the moment game-config.yml landed.
  useEffect(() => {
    const game = gameRef.current;
    if (!game.spaceGrid) return;
    // Only the RELEASED bug's tuning (lifetime, speed) can be reseeded live:
    // which shards carry one was settled when the map was dealt, and changing
    // it mid-map would put a bug into a brick the player has already read.
    game.bugConfig = mapHasBugs(
      effectiveBugChance(bugConfig, levelNumber, level.bugChance), authoredBugCarriers(level),
    ) ? bugConfig : null;
    game.bugChanceOverride = level.bugChance;
  }, [bugConfig, level, levelNumber]);

  /**
   * The cup still holding its ball, mirrored into React so the overlay can
   * mount. Null on every map without a launcher.
   *
   * While this is set the board is HELD: the aim happens on a frozen map, so
   * the Tempo clock is not running while the player lines up a shot and the
   * other balls are not free to wander into a position the preview never
   * predicted. That is the same treatment the explainer modals get, and it is
   * why the launch is a decision rather than a race.
   */
  const [pendingLaunch, setPendingLaunch] = useState<LauncherState | null>(null);

  // False until the board's boot reveal has finished (BoardBoot): the map is
  // held still until then, and the overlays that point at the board (the
  // tutorial hand, the launcher, the rubber band, the circuit hint) wait for it.
  const [revealed, setRevealed] = useState(false);
  const handleRevealed = useCallback(() => setRevealed(true), []);
  // A full-map gravity map opens with "FULL GRAVITY!" over the board
  // (GravityStinger) once the reveal is done, and the map is held under it.
  const fullGravity = mapMutator?.behavior === "gravity";
  const [stinger, setStinger] = useState(false);
  useEffect(() => {
    if (revealed && fullGravity) setStinger(true);
  }, [revealed, fullGravity]);
  const handleStingerDone = useCallback(() => setStinger(false), []);

  useEffect(() => {
    const game = gameRef.current;
    // Mirror onto the ref FIRST (before any early return): the loop body reads
    // game.paused to self-halt, which covers a loop started after this effect
    // has already run for the initial mount.
    // A loaded cup holds the board exactly as a modal does. Folded in here
    // rather than bolted on at the call site so there is ONE expression that
    // decides whether the map is running. The boot reveal holds it too, until
    // the scan line has left the board live (BoardBoot).
    game.bootHold = !revealed || stinger;
    game.paused = paused || !!pendingLaunch || !revealed || stinger;
    if (!game.gameLoopFn || game.gameOver || game.levelComplete) return;
    if (game.paused) {
      // A LAUNCHER hold keeps the loop turning; a modal stops it dead.
      //
      // Both hold physics - the loop's own `paused` guard returns before the
      // step either way - but they differ in what the player is looking at. A
      // modal covers the board, so there is nothing to draw. The launcher does
      // not: the board IS the thing being aimed at, and stopping the loop here
      // stopped it before the map's first paint, leaving the band, the aim cone
      // and the loaded balls hanging over the page background with no board
      // underneath them.
      // The boot hold keeps drawing too: the reveal uncovers the board's
      // first frame, which has to have been drawn.
      if ((pendingLaunch || !revealed || stinger) && !paused) startGameLoop(game);
      else stopGameLoop(game);
      // Drop any in-progress swipe so a drag can't resume mid-gesture
      game.swipeStart = null;
      game.swipeRegionId = null;
      game.currentSwipePos = null;
      game.swipePointerId = null;
      // ... and any half-drawn Redeploy pull, for the same reason: a throw
      // resumed across a pause would be aimed at a board that has moved.
      game.slingDrag = null;
    } else {
      game.lastTime = 0; // reset to avoid a dt spike on the first resumed frame
      startGameLoop(game);
    }
  }, [paused, pendingLaunch, revealed, stinger]);

  /**
   * Watchdog: the loop is not allowed to stay dead.
   *
   * The effect above is one of several places that must call startGameLoop
   * again after the loop parked itself, and it is not the only one - a push
   * prompt, a game over and a finished level each park the loop and each hand
   * the obligation to restart it to different code. Miss any one and the board
   * freezes on its last painted frame with nothing on screen to say why, which
   * is what "the map just does nothing and I end up stuck with no post map
   * menu" looks like from the player's side.
   *
   * So: if the loop body has not run for a second and NOTHING says it should be
   * held, start it. The predicate asks the same questions the loop's own guards
   * do, so it cannot restart a hold that is still meant to be in force. A net,
   * not a diagnosis - loopRestarts counts them so a stall can be reported as
   * one rather than staying invisible. See lib/loopWatchdog.
   */
  useEffect(() => {
    const game = gameRef.current;
    // When the CURRENT hold reason began, so the HUD can report its age. A
    // frozen board turned out to be a loop running perfectly with its sim clock
    // stopped, where "time since the last frame" reads a healthy 16ms and the
    // hold's age is the only number that says anything.
    let heldReason: string | null = null;
    let heldSince = 0;
    const id = window.setInterval(() => {
      const flags = holdFlagsOf(game);
      const now = performance.now();
      const reason = loopHoldReason(flags);
      if (reason !== heldReason) { heldReason = reason; heldSince = now; }
      // Reported whether or not anything is wrong, and BEFORE the returns
      // below: the whole point is that a screenshot of a stalled board can say
      // what the loop was doing. See recordLoopHealth.
      recordLoopHealth(
        reason,
        reason === null ? 0 : now - heldSince,
        game.loopFrameAt === 0 ? 0 : now - game.loopFrameAt,
        game.loopRestarts,
      );
      // A hidden tab has no rAF at all, so every loop looks dead. Restarting
      // there would count a restart per tick for as long as the phone is in
      // someone's pocket; the visibility change starts it again anyway.
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!loopNeedsRestart(flags, game.loopFrameAt, now)) return;
      game.loopRestarts++;
      if (import.meta.env.DEV) {
        console.warn(`[loop] restarted a dead game loop (${game.loopRestarts} this session)`);
      }
      startGameLoop(game);
    }, WATCHDOG_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, []);

  // The armed cup is published by the effect that BUILDS the map, further down,
  // and deliberately not by an effect of its own here.
  //
  // It used to be its own effect keyed on [level.id, levelNumber], and that
  // could only ever work by accident. Both effects go dirty on the same level
  // change and React runs them in declaration order, so this one ran FIRST and
  // read `gameRef.current.launchers` from the map the player had just left.
  // Coming into level 11 off level 10 - which has no launcher - it read
  // undefined, set null, and never ran again; the board was then rebuilt with a
  // barrel that nothing had told React about, so the overlay never mounted and
  // the balls stayed asleep with no band to pull.
  //
  // It looked fine on a ?level=11 debug jump, because that changes the level
  // prop a second time and the re-run happens to read a populated ref. That is
  // the worst possible failure shape: working exactly where it is tested and
  // broken exactly where it is played.

  const [remainingPercent, setRemainingPercent] = useState(100);
  const [cutCount, setCutCount] = useState(0);
  const [completedCuts, setCompletedCuts] = useState(0);
  // The toolbox as the row draws it: a copy taken whenever the sim spends it.
  const [toolboxSnapshot, setToolboxSnapshot] = useState<ToolboxTool[] | null>(null);
  const syncToolbox = useCallback(() => {
    const g = gameRef.current;
    setToolboxSnapshot(g.toolbox ? g.toolbox.map(t => ({ ...t })) : null);
    if (g.toolbox && g.selectedFenceTypeId) setSelectedFenceTypeId(g.selectedFenceTypeId);
  }, []);
  /** Out of tools with the map unwon: the same loss as the last budgeted fence (applyCut). */
  const toolboxFailRef = useRef<(() => void) | null>(null);
  const [wallShieldCount, setWallShieldCount] = useState(0);
  // The Guardrail's per-map shield, for the slot bar: lit until it is spent.
  const [guardrailSpent, setGuardrailSpent] = useState(false);
  // Repaint hook exposed for the ability bar's Clear All Fences (which fires
  // synchronously on a button press, outside the game loop's callbacks).
  const repaintRegionCanvasRef = useRef<() => void>(() => {});
  // Short lockout so a rapid double-press can't fire an ability twice off one
  // charge before React re-renders and disables the button.
  const abilityLockoutRef = useRef(0);
  // Latest targeted-ability tap handler, read by the input hook (which is wired
  // once, before the handler is defined below).
  const handleAbilityTargetRef = useRef<((id: string | null, pos: { x: number; y: number } | null) => void) | null>(null);
  // Superior-lock-star hold handler (opens the explainer), read by the input hook.
  const handleSuperiorInfoRef = useRef<(() => void) | null>(null);
  const handleEntityInfoRef = useRef<((hit: BoardEntityHit) => void) | null>(null);
  // Chest loot-gem tap handler (collects the reward), read by the input hook.
  const handleLootCollectRef = useRef<((rewardId: string) => void) | null>(null);
  // White ball tapped away (#57): pop + ball-count sync, read by the input hook.
  const handleTapRemoveRef = useRef<((info: { x: number; y: number; color: string }) => void) | null>(null);
  // Running time-based abilities, surfaced to the countdown bar. Only changes
  // when an ability fires or expires (not per frame), so no render churn.
  const [abilityTimers, setAbilityTimers] = useState<AbilityTimer[]>([]);
  // A targeted ability (Magnet) armed and waiting for a board tap. Mirrored onto
  // the game ref so the input handler can consume the next tap as the target.
  const [armedAbility, setArmedAbility] = useState<string | null>(null);
  useEffect(() => { gameRef.current.armedAbility = armedAbility; }, [armedAbility]);
  // A fading icon shown at the board centre when a (non-targeted) ability fires.
  const [abilityIconFx, setAbilityIconFx] = useState<{ key: number; kind: string; color: string; xPct: number; yPct: number } | null>(null);
  const abilityIconTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (abilityIconTimer.current) clearTimeout(abilityIconTimer.current); }, []);
  // Treasure-chest reward toast: a brief rising label naming what a smashed
  // chest gave. Keyed so re-triggering restarts the CSS animation.
  const [chestToast, setChestToast] = useState<{ key: number; label: string; color: string } | null>(null);
  const chestToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (chestToastTimer.current) clearTimeout(chestToastTimer.current); }, []);
  // Map-beat telegraph banner (MAP_DESIGN_GUIDELINES.md Turn): a warning shown ahead of a
  // beat firing so the player is not ambushed. `announce` is an i18n key.
  const [beatBanner, setBeatBanner] = useState<
    { key: number; announce: string; effects?: BeatEffectLine[] } | null
  >(null);
  const beatBannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current); }, []);
  // Highest time-pressure tier reached this map (0 fresh .. 3 final), so each
  // downward crossing of a countdown color band toasts exactly once (#timeTier).
  const lastTimeTierRef = useRef(0);
  const [displayLives, setDisplayLives] = useState(lives);
  const [screenFlash, setScreenFlash] = useState<"none" | "red">("none");
  const [isRecovering, setIsRecovering] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  // Boss ball HUD mirror (issue #56): updated on init and on every boss hit/defeat.
  const [bossHud, setBossHud] = useState({ active: false, hp: 0, maxHp: 0, defeated: false });
  const [isPlayerDragging, setIsPlayerDragging] = useState(false);
  // Resizes that arrived mid-cut and are owed once the board is idle again.
  const pendingResizeRef = useRef(new PendingResize());

  /**
   * Apply a resize that arrived mid-cut, now the cut is over.
   *
   * Keyed on the drag ending rather than polled, so the board snaps to the
   * layout at the first idle moment instead of staying stale until the next
   * time the window happens to change. `claim` clears as it reports, so the
   * releases that deferred nothing - almost all of them - do no work.
   *
   * Growing walls are the other half of "idle" and they are NOT covered here:
   * a fence released and still extending keeps the hold, and the resize lands
   * on the following release. One cut late is the worst case, and it beats
   * moving the board out from under a fence in flight.
   */
  useEffect(() => {
    if (isPlayerDragging) return;
    if (pendingResizeRef.current.claim()) resizeCanvasRef.current?.();
  }, [isPlayerDragging]);

  /**
   * The circuit nudge: after a while on a map with an unlit terminal, draw the
   * gesture that lights one instead of leaving the player to guess.
   *
   * Polled rather than driven from the physics loop. The decision changes at
   * most twice a map - once when the delay elapses, once when a terminal
   * lights - so putting it on the 120Hz path to be recomputed and discarded
   * thousands of times would be all cost and no benefit. Half a second is far
   * below the threshold at which a hint appearing feels late.
   */
  const [circuitHint, setCircuitHint] = useState<HintTerminal | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => {
      const game = gameRef.current;
      const next = circuitHintTarget({
        terminals: game?.circuit?.terminals,
        activePlaySeconds: game?.activePlaySeconds ?? 0,
        paused: !!game?.paused,
        levelEnded: !!game?.levelComplete || !!game?.gameOver,
        isDragging: isPlayerDragging,
      });
      // Compare by identity of the terminal's position, not by object: the
      // runtime terminal is mutated in place when it lights, so a reference
      // check would never see the change.
      setCircuitHint(prev =>
        (prev?.x === next?.x && prev?.y === next?.y) ? prev : next);
    }, 500);
    return () => window.clearInterval(id);
  }, [isPlayerDragging]);
  const [canvasOffsetTop, setCanvasOffsetTop] = useState(0);
  const [canvasOffsetLeft, setCanvasOffsetLeft] = useState(0);
  // CSS (layout) size of the canvas, used to position the tutorial overlay.
  // NOTE: game.screenSize is in physical pixels (×devicePixelRatio); the overlay
  // lives in CSS-pixel/viewport space, so it must use these instead.
  const [canvasCssWidth, setCanvasCssWidth] = useState(0);
  /**
   * The container's top-left and size on screen, in CSS px. The board's
   * overlays are drawn on the interface canvas (CANVAS_UI_PLAN.md), which
   * covers the whole screen, so they are positioned from here rather than
   * inside this container.
   */
  const containerBox = useScreenBox(containerRef);
  // The play pane (GameScreen), which frames the prompts that halt the map.
  const playFrame = useContext(PlayFrameContext);
  const [canvasCssHeight, setCanvasCssHeight] = useState(0);
  const [tutorialCutMade, setTutorialCutMade] = useState(false);
  const [debugInfo, setDebugInfo] = useState({ boardWidth: 0, boardHeight: 0, scale: 0, boardTopPct: 5 });
  // Where the board will be drawn, in CSS pixels inside the container: the
  // arena's bounds plus the outer frame, from the same boardRect the renderer
  // draws with. Feeds the loading outline, which must land on the board exactly.
  const [boardFrameCss, setBoardFrameCss] = useState<BoardFrameCss | null>(null);
  const [lockedBallsCount, setLockedBallsCount] = useState(0);
  // Did the player lock ANY ball this map? Set true whenever a lock fires
  // (setLockedBallsCount is only called on a lock), reset per map. Drives the
  // one-time "how locks work" explainer shown before the first zero-lock prompt.
  const madeLockThisMapRef = useRef(false);
  const [lockExplainerOpen, setLockExplainerOpen] = useState(false);
  // Feature Freeze tap-freezes left this map, mirrored from game.freezeUsesRemaining
  // for the HUD counter (updated on map init and on each freeze spent).
  const [freezeUsesRemaining, setFreezeUsesRemaining] = useState(0);
  // Control Freak rations, mirrored from the game for the HUD the same way.
  const [moverDerailsRemaining, setMoverDerailsRemaining] = useState(0);
  const [moverBandsRemaining, setMoverBandsRemaining] = useState(0);
  const [bonusPulseKey, setBonusPulseKey] = useState(0);
  // Scope Creep: current speed boost in percent, stepped by onCreepStep (~4x/level).
  const [creepPercent, setCreepPercent] = useState(0);
  // Active-play clock mirrored to React at 1Hz (Ship Early countdown bar).
  // Balls spawned this map; scales the Ship Early windows (15s per ball).
  const [ballCount, setBallCount] = useState(1);
  // True once a power-up has appeared on the board this map (#59): drives the
  // one-time "Power-Ups" explainer. Latches on (the intro only needs one shot)
  // and resets on map init.
  const [pickupPresent, setPickupPresent] = useState(false);

  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gameInitializedRef = useRef(false);
  const initializedLevelRef = useRef<string | null>(null);

  const livesRef = useRef(lives);
  useEffect(() => {
    livesRef.current = lives;
    setDisplayLives(lives);
  }, [lives]);

  // Banked overtime, mirrored for the overtimePercent pickup (#52).
  const totalScoreRef = useRef(totalScore);
  useEffect(() => { totalScoreRef.current = totalScore; }, [totalScore]);

  const [pushMode, setPushMode] = useState<"none" | "prompt" | "pushing">("none");
  /**
   * The single feedback slot. One message at a time by construction: raising a
   * new one replaces whatever was there, and repeating the same one refreshes
   * its clock rather than queueing a second copy of the same sentence.
   */
  const [gameMessage, setGameMessage] = useState<GameMessage | null>(null);
  const raiseGameMessage = useCallback((id: GameMessageId) => {
    setGameMessage(current => raiseMessage(current, id, Date.now()));
  }, []);
  const onMessageRef = useRef<((id: GameMessageId) => void) | null>(null);
  onMessageRef.current = raiseGameMessage;

  /**
   * The live modifier set, for the command layer.
   *
   * The loop is built once per map but modifiers change inside one (an ability
   * fires, a pickup is claimed), and a command applied three frames later must
   * see the set that is current then, not the one the loop closed over.
   */
  const activeModifiersRef = useRef(activeModifiers);
  activeModifiersRef.current = activeModifiers;

  /**
   * The pair's lockstep session, behind a ref.
   *
   * The loop is built once per map and has to read the session FRESH each
   * frame anyway (it changes when a pair connects, drops, or the players carry
   * on alone). Going through a ref says that, and keeps the accessor's
   * identity out of the loop's dependency list, where a new one every render
   * would rebuild the loop mid-map.
   */
  const lockstepRef = useRef(lockstep);
  lockstepRef.current = lockstep;

  /** The level accent, for the shatter an ability's cleared fences leave. */
  const accentColorRef = useRef(accentColor);
  accentColorRef.current = accentColor;

  /** Set below; held in a ref so the loop's deps can reach it without the
   *  callback's identity rebuilding the loop mid-map. */
  const abilityFiredRef = useRef<((abilityId: string) => void) | null>(null);
  const [clearedPercent, setClearedPercent] = useState<number | null>(null);

  const gameRef = useRef<CanvasGameState>({
    spaceGrid: null as SpaceGrid | null,
    gridRegions: [] as GridRegion[],
    regions: [] as Region[],
    walls: [] as Wall[],
    obstaclePolygons: [] as Polygon[],
    obstacleRules: new Map() as import('@/lib/physics/obstacleRules').ObstacleRuleMap,
    deliveryBoxes: [] as import('@/lib/physics/deliveryBox').DeliveryBoxState[],
    fenceZones: [] as import('@/lib/physics/fenceZones').FenceZone[],
    mirrorPolygons: [] as Polygon[],
    boardPolygon: null as Polygon | null,
    boardEdges: undefined as BoardEdgeSpecs | undefined,
    weather: undefined as { x: number; y: number } | undefined,
    originalArea: 0,
    basePlayableArea: 0,
    balls: [],
    movers: [],
    activeWalls: [] as GrowingWall[],
    gameOver: false,
    levelComplete: false,
    paused: false,
    swipeStart: null as Vector2 | null,
    swipeRegionId: null as string | null,
    currentSwipePos: null as Vector2 | null,
    swipePath: [] as Vector2[],
    swipePointerId: null as number | null,
    swipeTrail: null as { start: Vector2; end: Vector2; createdAt: number } | null,
    lastTime: 0,
    accumulator: 0,
    animationId: 0,
    lastAutoFreezeAt: 0,
    activePlaySeconds: 0,
    clearedActiveSeconds: null as number | null,
    creepFactor: 1,
    lastCreepPct: -1,
    creepConfig: DEFAULT_SCOPE_CREEP,
    mapMutator: mapMutator ?? null,
    // Normalised once per map rather than per frame; a malformed authored block
    // yields null, which simply disables gravity instead of half-applying it.
    gravityConfig: mapMutator?.behavior === "gravity" ? normaliseGravity(mapMutator.gravity) : null,
    objective: objective ?? null,
    bossFiredPhases: [],
    firedBeats: [],
    warnedBeats: [],
    pendingBeats: [],
    beatSpeedMult: 1,
    coloredAreas: [],
    coloredAreaSatisfied: false,
    circuit: null,
    charges: [],
    dataStream: null,
    bossActive: false,
    bossHp: 0,
    bossMaxHp: 0,
    bossDefeated: false,
    bossMinionCount: 0,
    chains: [],
    phasingObjects: [],
    screenSize: { width: 0, height: 0 },
    boardRect: { left: 0, top: 0, width: 0, height: 0, scale: 1 } as BoardRect,
    backgroundColor: "#0a1a10",
    regionColor: "#1a3020",
    wallCount: 0,
    completedCuts: 0,
    wallShieldsRemaining: 0,
    fastestBallId: null as string | null,
    pushMode: "none" as "none" | "prompt" | "pushing",
    pushPromptPending: false,
    bestRemainingPercent: 100,
    pushStartPercent: 100,
    levelClearedTime: 0,
    shimmerStart: 0,
    shimmerFrozen: false,
    gameLoopFn: null as ((timestamp: number) => void) | null,
    loopFrameAt: 0,
    loopRestarts: 0,
    isRecovering: false,
    recoveryEndTime: 0,
    initialSamplePoints: [] as Vector2[],
    frozenBallId: null as string | null,
    frozenBallReleaseAt: null as number | null,
    frozenBallVelocity: null as Vector2 | null,
    frozenBallPosition: null as Vector2 | null,
    lockedBallsCount: 0,
    mapBasePoints: DEFAULT_MAP_BASE_POINTS,
    lockBonus: 0,
    lockPayouts: {},
    debrief: null,
    shardBombBlast: null,
    boxBombBlast: null,
    lockDeliveryBonus: 0,
    coloredAreaTargets: 0,
    lockedByType: {},
    lockPoints: [],
    // Replaced per map by the level effect below, from initGame's own deal.
    mapRotation: 0 as MapRotation,
    superiorLockCount: 0,
    superiorLockBonus: 0,
    zoneLockCount: 0,
    zoneLockBonus: 0,
    multiLockBonus: 0,
    multiLockBest: 1,
    moneyMultiplier: 1,
    ballSpeedScale: 1,
    assimilations: new Map<string, LockFlashState>(),
    dissolve: null as DissolveState | null,
    bonusCutCells: new Set<string>(),
    lockWinThresholdPercent: BALL_WON_REGION_THRESHOLD,
    lockBaseThresholdPercent: BALL_WON_REGION_THRESHOLD,
    lockMinRegionCells: 0,
    moverFriction: [],
    moverFenceDragPerFence: 0.45,
    moverFenceDragFloor: 0.3,
    pendingWallBreaks: [] as Wall[],
    destructibles: [] as import("@/types/game").DestructibleState[],
    pendingDestroys: [] as import("@/types/game").DestructibleState[],
    objectDebris: [] as import("@/types/game").ObjectDebrisState[],
    shellShatters: [] as import("@/types/game").ShellShatterState[],
    rubble: [] as import("@/types/game").RubbleChunk[],
    stackObjects: [] as import("@/types/game").StackObject[],
    fallingObjects: [] as import("@/types/game").FallingObject[],
    objectivesTotal: 0,
    objectivesBroken: 0,
    breakBonus: 0,
    breakMultiplier: 1,
    lastDudAt: 0,
    chestLoot: [] as import("@/types/game").ChestLoot[],
    chestRewardsLog: [] as string[],
    claimFlashes: [] as { contours: import('@/lib/polygon').Vector2[][]; startTime: number }[],
    slowAreas: [] as import('@/types/game').SlowArea[],
    abilitySlowUntil: 0,
    abilitySlowMult: 1,
    abilityFenceRushUntil: 0,
    abilityFenceRushMult: 1,
    abilityFenceShieldUntil: 0,
    abilityFx: [] as import("@/types/game").AbilityFx[],
    pickups: [] as PickupState[],
    pickupConfig: null as PickupConfig | null,
    pickupSpots: [] as Vector2[],
    lastPickupRollAt: 0,
    pickupRollContext: 'pickups',
    pickupRollIndex: 0,
    bugs: [] as BugState[],
    bugConfig: null as BugConfig | null,
    bugSplats: [] as BugSplat[],
    lastBugRollAt: 0,
    bugRollContext: 'bugs',
    bugRollIndex: 0,
    pickupOvertime: 0,
    pickupCapBonus: 0,
    freezeCharges: 0,
    freezeChargeSeconds: 0,
    freeShopItems: 0,
    pickupsClaimedLog: [] as { effect: PickupEffect; value: number }[],
    freezeUsesRemaining: 0,
    moverDerailsRemaining: 0,
    moverBandsRemaining: 0,
    freezePickups: false,
    bugSquashChance: 0,
    bentFenceBends: 0,
    bugSquashSeconds: 0,
    pickupFeedback: [] as PickupFeedback[],
  });

  useGameInput(canvasRef, gameRef, activeModifiers, setCutCount, setIsPlayerDragging, setFreezeUsesRemaining, handleAbilityTargetRef, handleSuperiorInfoRef, handleTapRemoveRef, handleEntityInfoRef, onMessageRef);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (initializedLevelRef.current !== level.id) {
      gameInitializedRef.current = false;
      initializedLevelRef.current = level.id;
      // A refusal from the previous map explains nothing about this one.
      setGameMessage(null);
    }

    const game = gameRef.current;
    game.regionColor = regionColorProp;
    const swappingTo2d = swappingTo2dRef.current;
    swappingTo2dRef.current = false;
    if (swappingTo2d) {
      // Torn down here and not where the switch was asked for: Pixi takes its
      // canvas out of the page as it goes, and React has to have done so first.
      try { pixiRef.current?.destroy(); } catch { /* going away regardless */ }
      pixiRef.current = null;
      pixiInitStartedRef.current = false;
      // A finger that came down between the request and here did so on the
      // canvas that is gone, and its lift will never arrive.
      game.swipeStart = null;
      game.swipeRegionId = null;
      game.currentSwipePos = null;
      game.swipePointerId = null;
      game.slingDrag = null;
    } else {
      // Second Wind capstone: N fence-hit shields granted fresh every map.
      game.wallShieldsRemaining = mapStartShields(activeModifiers);
      setWallShieldCount(game.wallShieldsRemaining);
    }

    // Two WebGL renderers: the 3D one (rendering/three, the default) and the
    // sleek 2D one it is built on, chosen in Admin and the step down when the
    // 3D one will not start. `useFallback2d` is set ONLY when WebGL itself
    // fails (old WebView, blocklisted GPU), and swaps in the emergency 2D board
    // so the player gets something legible rather than a black rectangle. It
    // is not a user-selectable alternative.
    const ctx = useFallback2d ? canvas.getContext("2d") : null;
    if (useFallback2d && !ctx) return;
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }

    // Created once per component mount (async chunk); level-effect re-runs share
    // the instance.
    if (!useFallback2d && !pixiInitStartedRef.current) {
      pixiInitStartedRef.current = true;
      const fallback = (err: unknown) => {
        try { pixiRef.current?.destroy(); } catch { /* half-initialized app */ }
        pixiRef.current = null;
        pixiInitStartedRef.current = false;
        // Both steps remount the canvas element (see its key): a canvas that
        // has had one context cannot be trusted to hand out a clean other one.
        if (glKind === "three") {
          console.warn("[renderer] 3D init failed, using the 2D renderer:", err);
          // Silent for the player, recorded for Admin (rendererDiag.ts).
          recordRendererStart("failed", err, BUILD_SHA);
          setGlKind("sleek");
          return;
        }
        console.warn("[renderer] WebGL init failed, using the emergency 2D board:", err);
        setUseFallback2d(true);
      };
      const load: Promise<() => BoardRenderer> = glKind === "three"
        ? import("@/lib/rendering/three/ThreeRenderer").then(m => () => new m.ThreeRenderer())
        : import("@/lib/rendering/sleek/SleekRenderer").then(m => () => new m.SleekRenderer());
      load.then(make => {
        if (pixiRef.current) return;
        const renderer = make();
        pixiRef.current = renderer;
        const size = pixiSizeRef.current ?? { w: canvas.width || 1, h: canvas.height || 1 };
        renderer.init(canvas, size.w, size.h).then(() => {
          if (glKind === "three") recordRendererStart("ok", undefined, BUILD_SHA);
          const latest = pixiSizeRef.current;
          if (latest && (latest.w !== size.w || latest.h !== size.h)) {
            renderer.resize(latest.w, latest.h);
          }
        }).catch(fallback);
      }).catch(fallback);
    }

    // ── Blur canvas (legacy — now unused, kept for canvas element compatibility) ──
    let removedSamples: Vector2[] = [];
    let removedSamplesSet: Set<string> = new Set();

    const collectAndDrawRemovedSamples = () => {
      const activeSet = new Set<string>();
      for (const r of game.regions) {
        for (const s of (r.samplePoints ?? [])) activeSet.add(`${s.x},${s.y}`);
      }
      const newSamples: Vector2[] = [];
      for (const s of game.initialSamplePoints) {
        const key = `${s.x},${s.y}`;
        if (!activeSet.has(key) && !removedSamplesSet.has(key)) {
          newSamples.push(s);
          removedSamplesSet.add(key);
        }
      }
      if (newSamples.length > 0) removedSamples.push(...newSamples);
    };

    // ── Region / board-grid offscreen canvases ───────────────────────────────
    // The board grid and region fills used to be painted here into two
    // full-screen OffscreenCanvases and handed to the renderer as textures.
    // The sleek renderer draws the board from the space grid instead and never
    // read either one, so this was rasterising two native-DPR surfaces (2.3Mpx
    // each on a phone) on every cut and throwing both away.
    //
    // The one part that mattered is the signal: markStaticDirty tells the
    // renderer the board shape changed, which is what gates its contour trace.
    const repaintRegionCanvas = () => {
      pixiRef.current?.markStaticDirty();
    };
    repaintRegionCanvasRef.current = repaintRegionCanvas;

    const paintOverlayCanvas = () => {
      const oc = overlayCanvasRef.current;
      if (!oc) return;
      const { width: w, height: h } = canvas;
      oc.width = w; oc.height = h;
      // Do NOT set oc.style.width/height — the canvas is `absolute inset-0` and
      // fills its container at CSS pixel size. Setting it to canvas.width (physical
      // pixels) would make it 2× too large on HiDPI screens, causing blur + overflow.
      const oCtx = oc.getContext('2d');
      if (!oCtx) return;
      oCtx.clearRect(0, 0, w, h);
      const tile = new OffscreenCanvas(3, 3);
      const tCtx = tile.getContext('2d')!;
      tCtx.clearRect(0, 0, 3, 3);
      tCtx.fillStyle = 'rgba(0,0,0,0.08)';
      tCtx.beginPath(); tCtx.arc(1.5, 1.5, 0.6, 0, Math.PI * 2); tCtx.fill();
      const pattern = oCtx.createPattern(tile, 'repeat')!;
      oCtx.fillStyle = pattern;
      oCtx.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      const vign = oCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.72);
      vign.addColorStop(0, 'rgba(0,0,0,0)');
      vign.addColorStop(1, 'rgba(0,0,0,0.22)');
      oCtx.fillStyle = vign;
      oCtx.fillRect(0, 0, w, h);
    };

    const rainState: RainState = { particles: [], lastTime: 0 };

    const initGame = () => {
      game.assimilations.clear();
      game.bonusCutCells.clear();
      game.lockWinThresholdPercent = lockWinThresholdPercent + activeModifiers.lockThresholdBonus;
      game.lockBaseThresholdPercent = lockWinThresholdPercent;
      game.lockMinRegionCells = lockMinRegionCells;
      game.moverFenceDragPerFence = moverFenceDragPerFence;
      game.moverFenceDragFloor = moverFenceDragFloor;
      game.pendingWallBreaks = [];
      game.pendingDestroys = [];
      game.objectDebris = [];
      game.shellShatters = [];
      game.rubble = [];
      game.fallingObjects = [];
      game.objectivesBroken = 0;
      game.breakBonus = 0;
      // This map's overtime scale, for sizing overtime pickups proportionately (#68).
      game.mapBasePoints = level.points ?? DEFAULT_MAP_BASE_POINTS;
      game.breakMultiplier = 1;
      game.lastDudAt = 0;
      game.chestLoot = [];
      game.ballPops = [];
      game.chestRewardsLog = [];
      // Slow Areas are per-MAP, not per-run: a zone you paid to place is a
      // decision about this board, and carrying it to the next one would hand
      // over a board the player never read.
      game.slowAreas = [];
      game.abilitySlowUntil = 0;
      game.abilitySlowMult = 1;
      game.abilityFenceRushUntil = 0;
      game.abilityFenceRushMult = 1;
      game.abilityFenceShieldUntil = 0;
      game.claimFlashes = [];
      game.abilityFx = [];
      game.moneyMultiplier = 1;
      game.ballSpeedScale = activeModifiers.ballSpeedMultiplier;
      // Pickups: fresh token state each map. A map-level pickupChance override
      // both replaces the global chance AND bypasses the start_level gate (so a
      // teaching map can guarantee a token, or a set-piece can suppress them).
      game.pickups = [];
      game.pickupFeedback = [];
      game.pickupLockMarkers = [];
      game.lastPickupRollAt = 0;
      // Seeded (daily) runs: key spawn rolls by map so every player's roll N
      // draws identically (see updatePickups).
      game.pickupRollContext = `pickups:${level.id}`;
      game.pickupRollIndex = 0;
      // Bugs: fresh board furniture each map, on the same rules as the tokens
      // above. A bug surviving a map boundary would be a power-up hovering over
      // a board it was never placed on, and its effect would land on a ball
      // that did not exist when it spawned.
      game.bugs = [];
      // No lock is waiting on a brick on a fresh board.
      game.brickHeldLocks = false;
      game.brickLockRecheckDue = false;
      game.bugSplats = [];
      game.lastBugRollAt = 0;
      game.bugRollContext = `bugs:${level.id}`;
      game.bugRollIndex = 0;
      game.bugsSquashedLog = [];
      game.bugChanceOverride = level.bugChance;
      game.pickupOvertime = 0;
      game.pickupCapBonus = 0;
      game.freezeCharges = 0;
      game.freezeChargeSeconds = 0;
      game.freeShopItems = 0;
      game.pickupsClaimedLog = [];
      // Feature Freeze tap-freezes refill to the owned per-map allowance.
      game.freezeUsesRemaining = mapStartFreezeUses(activeModifiers);
      setFreezeUsesRemaining(game.freezeUsesRemaining);
      // Control Freak rations, refilled per map exactly as the freeze is.
      game.moverDerailsRemaining = Math.max(0, Math.round(activeModifiers.moverDerailPerMap));
      game.moverBandsRemaining   = Math.max(0, Math.round(activeModifiers.moverBandPerMap));
      setMoverDerailsRemaining(game.moverDerailsRemaining);
      setMoverBandsRemaining(game.moverBandsRemaining);
      // A grab cannot survive the map it was made on: the mover it names is
      // gone, and a drag left pointing at a dead id would swallow the first
      // pointerup of the next map.
      game.moverDrag = null;
      // ...and so does the Guardrail fence's shield, which is per MAP. Reset in
      // this block for the reason its own comment gives: a field this block
      // forgets is a field that is never set at all, and a shield that stayed
      // spent would give map two a Guardrail that forgives nothing.
      game.guardrailShieldsUsed = 0;
      game.guardrailFlash = null;
      setGuardrailSpent(false);
      // Qualified overtime is per MAP like every other bank here; carrying it
      // over would pay map two for a seal made on map one.
      game.qualifiedOvertime = 0;
      game.qualifiedLockCount = 0;
      // Cryo Protocol: freeze pickup tokens so they never expire this run.
      game.freezePickups = activeModifiers.freezePickups > 0;
      // Free Fall (Escape Velocity): soften how hard wells and gravity maps
      // bend your headings.
      game.gravityBendMultiplier = activeModifiers.gravityBendMultiplier;
      {
        const chance = effectivePickupChance(pickupConfig, levelNumber, level.pickupChance, activeModifiers.pickupChanceBonus);
        game.pickupConfig = chance > 0 ? { ...pickupConfig, spawnChance: chance } : null;
      }
      {
        // Through the ref, not the closure: see bugConfigRef.
        const cfg = bugConfigRef.current;
        const chance = effectiveBugChance(cfg, levelNumber, level.bugChance);
        game.bugConfig = mapHasBugs(chance, authoredBugCarriers(level)) ? cfg : null;
        game.bugCarryChance = chance;
      }
      const data = createInitialGameData(level, levelNumber, activeModifiers);
      // Pickup anchors, colored areas and gravity wells, all authored in the
      // standard orientation and rotated into this deal's frame. Built by
      // createInitialGameData rather than here: while this was the only place
      // that made them, they existed in the browser and nowhere else, so every
      // bot sweep measured a board with no wells, no gate pockets and no
      // curated token spots. See InitialGameData.
      game.pickupSpots = data.pickupSpots;
      game.coloredAreas = data.coloredAreas;
      game.gravityWells = data.gravityWells;
      // The deal itself, for the one thing initGame cannot rotate on the way
      // past: a win clause that names a PLACE is authored text, not geometry.
      // See dealtSplit.
      game.mapRotation = data.mapRotation;
      // Bug Squash. Copied like everything else in this block: updateBall reads
      // them off the game (it is never handed modifiers), and the harness gets
      // the same two numbers from the same builder.
      game.bugSquashChance = data.bugSquashChance;
      game.bentFenceBends = data.bentFenceBends;
      game.bugSquashSeconds = data.bugSquashSeconds;
      // File the well explainer the first time a map actually has one. Filed
      // rather than shown: a well is visible, quiet and never instantly fatal,
      // so it does not earn an interruption (see manual.ts on what does).
      if (game.gravityWells.length > 0) fileManualEntry('gravityWell');
      game.coloredAreaSatisfied = false;
      // One-way membranes and ball-type gates, keyed by polygon identity, and
      // the fence-speed ground - both already rotated in initGame.
      game.obstacleRules = data.obstacleRules;
      // Pop bumpers, and their per-frame flash queue. Copied here for the same
      // reason everything else in this block is: a field this block forgets is
      // a field that is never set at all, which is exactly how the launcher
      // shipped inert. launcherWiring.test.ts now fails if a field initGame
      // returns is never read here.
      game.bouncers = data.bouncers;
      game.obstacleRise = data.obstacleRise;
      game.deformables = data.deformables;
      game.portals = data.portals;
      game.cages = data.cages;
      game.bouncerFlashes = [];
      game.bouncerOvertime = 0;
      game.deliveryBoxes = data.deliveryBoxes;
      game.fenceZones = data.fenceZones;
      // "Wire the Integration" circuit (already rotated + sealed in initGame).
      game.circuit = data.circuit;
      // The launcher barrels, and the whole reason the plunger appears at all.
      //
      // This assignment was missing, and the failure was total but silent:
      // `game.launchers` stayed undefined, so `pendingLauncher` always answered
      // null, the LaunchOverlay never mounted, and a launcher map opened with
      // its balls asleep and nothing on screen to wake them. No error, no
      // warning - just a map that could not be started or lost, because the
      // dormant balls also hold their region uncapturable.
      //
      // It is the exact failure this block's own comment warns about: gameRef
      // is built once and mutated per map, so a field this block forgets is a
      // field that is never set at all.
      game.launchers = data.launchers ?? [];
      // Publish the armed cup from the SAME place it is built, so no ordering
      // between effects can put the two out of step. See the note above where
      // this used to live in an effect of its own.
      setPendingLaunch(pendingLauncher(game));
      // "Deploy Charge" fuses (already rotated in initGame).
      game.charges = data.charges ?? [];
      // "Data Stream" seam (already rotated in initGame).
      game.dataStream = data.dataStream ?? null;
      game.walls              = data.walls;
      game.movers             = data.movers;
      game.obstaclePolygons   = data.obstaclePolygons;
      game.mirrorPolygons     = data.mirrorPolygons;
      game.boardPolygon       = data.boardPolygon;
      game.arenaPolygon       = data.arenaPolygon ?? null;
      // The four outer walls' behaviour, from the level. Copied here like every
      // other built field: initGame returning it is not the same as the running
      // game having it, and a live floor that never reached the game would be a
      // map whose whole premise silently did nothing.
      // A full-gravity map gets a bouncer on every side it did not author.
      game.boardEdges         = resolveBoardEdges(data.boardEdges, mapMutator?.behavior === "gravity");
      game.weather            = data.weather;
      game.originalArea       = data.originalArea;
      game.basePlayableArea   = data.basePlayableArea;
      game.balls              = data.balls;
      game.destructibles      = data.destructibles;
      // Which shards are carrying a bug, decided once, now that the map's
      // destructibles exist. Before the first frame on purpose: a carrier is
      // DRAWN as one, so it has to be settled before anything is drawn.
      if (game.bugConfig) {
        assignShardBugs(
          game.destructibles,
          game.bugCarryChance ?? 0,
          bugConfigRef.current.maxPerMap,
          authoredBugCarriers(level),
        );
      }
      // Which shards carry a bomb (lib/bombCore.ts), after the bugs: a shard
      // already holding a bug is skipped. Before the first frame for the same
      // reason: a bomb shard is drawn as one.
      // The map's toolbox (lib/toolbox.ts): its counts, and the fence the
      // first cut draws, which is the first fence tool the map hands out.
      {
        game.toolbox = resolveToolbox(level, activeModifiers.toolboxExtraCount);
        if (game.toolbox) {
          const first = nextFence(game.toolbox, undefined) ?? STANDARD_FENCE_ID;
          game.selectedFenceTypeId = first;
          setSelectedFenceTypeId(first);
        }
        setToolboxSnapshot(game.toolbox ? game.toolbox.map(t => ({ ...t })) : null);
      }
      {
        const cfg = shardBombConfigRef.current;
        game.shardBombBlast = cfg ? { radius: cfg.blastRadius, damage: cfg.blastDamage, ballBoost: cfg.ballBoost } : null;
        game.boxBombBlast = cfg && boxBlastArmed(cfg, levelNumber, level.boxBombBlast) ? { ...cfg.box } : null;
        game.bombBoostSeconds = cfg?.boostSeconds ?? 0;
        const chance = cfg
          ? effectiveShardBombChance(cfg, levelNumber, level.shardBombChance, activeModifiers.shardBombChanceBonus ?? 0)
          : 0;
        assignShardBombs(game.destructibles, chance, authoredShardBombs(level), activeModifiers.shardBombsPerMap ?? 0);
      }
      game.stackObjects       = data.stackObjects;
      // What the win actually needs, for the map-open announcement. Computed
      // here because it reads destructibles, coloredAreas and deliveryBoxes,
      // which are all in place by now.
      game.winHighlights = winHighlightRects(resolveWinSpec(level, activeModifiers), game);
      // The clause the board's side tint answers to (lib/splitWarn.ts).
      game.splitClause = splitClauseOf(resolveWinSpec(level, activeModifiers));
      game.objectivesTotal    = data.objectivesTotal;
      game.initialSamplePoints = data.initialSamplePoints;
      game.spaceGrid          = data.spaceGrid;
      game.gridRegions        = data.gridRegions;
      game.regions            = data.regions;
      if (game.spaceGrid) paintCellRegionIds(game.spaceGrid, game.regions);
      game.fastestBallId      = data.fastestBallId;
      // Boss ball (issue #56): seed the fight/HUD state from the freshly built map.
      game.bossActive         = data.bossActive;
      game.bossHp             = data.bossHp;
      game.bossMaxHp          = data.bossMaxHp;
      game.bossDefeated       = false;
      game.bossMinionCount    = 0;
      // Chains + phasing (#64): built at init, reset per map.
      game.chains             = data.chains ?? [];
      game.phasingObjects     = data.phasingObjects ?? [];
      setBossHud({ active: data.bossActive, hp: data.bossHp, maxHp: data.bossMaxHp, defeated: false });
      // Cold Boot, Cold Storage and Reliability (lib/physics/mapStartBoons.ts,
      // shared with the headless bot).
      applyMapStartBoons(game, activeModifiers);
      removedSamples = [];
      removedSamplesSet = new Set();
      repaintRegionCanvas();
      game.activeWalls = [];
      // The post-break freeze does NOT belong to the next map.
      //
      // gameRef is built once and mutated per map, so anything this block
      // forgets survives the transition. A freeze that did was the worst kind
      // of leftover: `frozenBallId` holds a `${type.id}-${index}` id, which is
      // only unique within one map, so the new map's ball of the same name was
      // skipped by updateBall and by collisions for the whole level - a ball
      // standing still in mid-air from the opening frame - or teleported to the
      // previous map's coordinates when the pending shake timer fired.
      clearFreeze(game);
      // Same reasoning: a map must not open inside the previous map's recovery
      // window, unable to cut.
      game.isRecovering = false;
      game.recoveryEndTime = 0;
      setIsRecovering(false);
      game.gameOver = false;
      game.levelComplete = false;
      game.pushPromptPending = false;
      // pushMode with them, and React's mirror of it below.
      //
      // It was the one flag in this block's family that survived a map. Every
      // route OUT of a push clears it - triggerLevelComplete and Bank &
      // Continue both do - but every route that does NOT complete the map
      // leaves it set: a life lost to the clock, a buried objective or a
      // lock-out while the prompt was open or the push was running. The next
      // attempt then opened with the previous map's push still in force, and
      // "prompt" is the worst of the two to inherit, because the loop's own
      // guard returns on it WITHOUT rescheduling - a board frozen on its first
      // frame with no modal over it and no way back.
      game.pushMode = "none";
      setPushMode("none");
      game.loopFrameAt = 0;
      game.shimmerStart = 0;
      game.shimmerFrozen = false;
      game.debrief = null;
      game.lockPayouts = {};
      setDebriefView(null);
      game.swipeStart = null;
      game.swipeRegionId = null;
      game.currentSwipePos = null;
      game.swipePointerId = null;
      game.slingDrag = null;
      game.lastTime = 0;
      game.accumulator = 0;
      game.lastAutoFreezeAt = 0; // Cron Job: restart the auto-freeze clock each map
      // Time factor: fresh active-play clock and Scope Creep state each map.
      game.activePlaySeconds = 0;
      game.clearedActiveSeconds = null;
      game.creepFactor = 1;
      game.lastCreepPct = -1;
      game.creepConfig = scopeCreep ?? DEFAULT_SCOPE_CREEP;
      game.mapMutator = mapMutator ?? null;
      game.gravityConfig = mapMutator?.behavior === "gravity"
        ? normaliseGravity(mapMutator.gravity) : null;
      game.objective = objective ?? null;
      game.bossFiredPhases = [];
      game.firedBeats = [];
      game.warnedBeats = [];
      game.pendingBeats = [];
      game.beatNextAt = {};
      game.pendingRollbacks = [];
      game.beatSpeedMult = 1;
      setBeatBanner(null);
      lastTimeTierRef.current = 0; // fresh map: re-arm the time-tier toasts
      setPickupPresent(false);
      setCreepPercent(0);
      setActiveClock(0);
      setAbilityTimers([]);
      setArmedAbility(null);
      game.armedAbility = null;
      game.magnetMarker = undefined;
      setAbilityIconFx(null);
      setBallCount(game.balls.length || 1);
      game.wallCount = 0;
      game.completedCuts = 0;
      setCompletedCuts(0);
      // A fresh map refills the toolbox (TOOLBOX_PLAN.md: a lost life is a fresh map).
      if (game.toolbox) {
        game.toolbox = refillToolbox(game.toolbox);
        game.selectedFenceTypeId = nextFence(game.toolbox, undefined) ?? STANDARD_FENCE_ID;
        setSelectedFenceTypeId(game.selectedFenceTypeId);
        setToolboxSnapshot(game.toolbox.map(t => ({ ...t })));
      }
      madeLockThisMapRef.current = false; // fresh map: no locks yet (#zero-lock explainer)
      clearWallImpacts();
      clearObstacleImpacts();
      setCutCount(0);
      // Not always 100: startingCapturePercent (Equity Grant) starts the run lower
      setRemainingPercent(game.spaceGrid ? Math.round(getRemainingPercent(game.spaceGrid)) : 100);
      rainState.particles = [];
      rainState.lastTime = 0;
    };

    const resizeCanvas = (opts?: ResizeOpts) => {
      // The latch: once a map is laid out, the stack growing or settling is not
      // a reason to move the board unless it would now cover it. This is what
      // keeps the board exactly where it first appeared.
      if (opts?.onlyIfCovered && game.boardRect.width > 0) {
        const dprNow = !useFallback2d ? Math.min(nativeDevicePixelRatio(), 3) : getDevicePixelRatio();
        const inset = layoutInset(measureBottomBars(), bottomInsetRef.current ?? null, BOTTOM_BARS_FALLBACK_PX);
        if (!stackCoversBoard(game.boardRect, game.screenSize.height, inset * dprNow)) return;
      }
      // Not while a fence is being drawn. `100dvh` moves when the mobile URL
      // bar does, and a drag begun beside the board is the scroll gesture that
      // collapses it - so the board was being re-laid out under the finger,
      // which is the "gameboard zooming out" that kept being reported. Held to
      // the last reading taken at rest and applied the moment the board is
      // idle. See lib/boardResizeHold for the whole chain.
      if (!pendingResizeRef.current.offer({
        dragging: game.swipeStart !== null,
        growingWalls: game.activeWalls?.length ?? 0,
      })) return;
      const { width, height } = container.getBoundingClientRect();
      // Native device resolution (3x sanity cap saturates any panel); the
      // emergency 2D board keeps the capped + adaptive DPR.
      // nativeDevicePixelRatio, not window.devicePixelRatio: on iOS the latter
      // moves with the page zoom, so a resize during a pinch would rebuild the
      // backing store and every scale-keyed bake around the gesture.
      // Native up to the tier's cap (boardPixelRatioCap): 2 below high.
      const dpr = !useFallback2d ? Math.min(nativeDevicePixelRatio(), boardPixelRatioCap()) : getDevicePixelRatio();
      const physW = Math.round(width * dpr);
      const physH = Math.round(height * dpr);
      pixiSizeRef.current = { w: physW, h: physH };
      recordSurface(physW, physH); // so the perf HUD can report pixels, not just ms
      if (!useFallback2d && pixiRef.current?.isReady) {
        // The WebGL renderer manages canvas.width/height itself.
        pixiRef.current.resize(physW, physH);
      } else {
        canvas.width = physW; canvas.height = physH;
      }
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
      game.screenSize = { width: physW, height: physH };
      // The inset is in CSS pixels; computeBoardRect works in physical ones.
      // Read off the stack NOW, not the prop alone: on a map's first layout
      // the prop is still the measuring hook's first-commit guess.
      const insetCss = layoutInset(measureBottomBars(), bottomInsetRef.current ?? null, BOTTOM_BARS_FALLBACK_PX);
      game.boardRect = computeBoardRect(physW, physH, insetCss * dpr);
      recordZoomEvent("board",
        `${Math.round(width)}x${Math.round(height)}css board ${Math.round(game.boardRect.width)}px scale ${game.boardRect.scale.toFixed(3)}`);
      clearBallRenderCache();
      clearBallSphereCache();
      clearRainGlyphCache();
      clearBallEffectsCache();
      clearPickupSpriteCache(); // token bakes are scale-keyed
      repaintRegionCanvas();
      paintOverlayCanvas();
      setDebugInfo({
        boardWidth: Math.round(game.boardRect.width),
        boardHeight: Math.round(game.boardRect.height),
        scale: Math.round(game.boardRect.scale * 1000) / 1000,
        // The board's top edge as a % of the container height (dpr cancels out).
        // Top-anchored toasts use this to sit ABOVE the board, never over it.
        boardTopPct: physH > 0 ? (game.boardRect.top / physH) * 100 : 5,
      });
      onBoardTopPctRef.current?.(physH > 0 ? (game.boardRect.top / physH) * 100 : 5);
      if (!gameInitializedRef.current) {
        gameInitializedRef.current = true;
        initGame();
      }
      setBoardFrameCss(frameInCss(game.boardRect, visibleOutline(game), dpr));
    };

    const rctx: RenderContext = {
      accentColor, activeModifiers, rain: rainState,
      spaceThreshold: level.sizeThreshold, showBallSpeeds: showBallSpeedsRef.current,
      infoUnlockedLabel: t('game.infoUnlocked'),
      pickupLabels: {
        fork: t('game.pickupFork'),
        capRaise: t('game.pickupCapRaise'),
        freezeCharge: t('game.pickupFreeze'),
        freeShopItem: t('game.pickupFreeShopItem'),
        extraLife: t('game.pickupExtraLife'),
        rainbowConvert: t('game.pickupRainbow'),
      },
    };
    // One-shot "board is now visible" signal: the boot reveal starts on it
    // (BoardBoot, through GameScreen).
    let readySignaled = false;
    const signalCanvasReady = () => {
      if (readySignaled) return;
      readySignaled = true;
      onCanvasReadyRef.current?.();
    };

    const render = () => {
      rctx.showBallSpeeds = showBallSpeedsRef.current;
      rctx.showPerfOverlay = showPerfOverlayRef.current;
      rctx.deadlineLimit = deadlineSecondsLeftRef.current != null ? deadlineLimitRef.current : null;
      if (!ctx) {
        // Pixi path — a no-op until the async init lands (a few skipped frames).
        pixiRef.current?.render(game, rctx);
        return;
      }
      renderFallbackBoard(ctx, game, rctx);
      // Perf HUD on top of the emergency board. Its cost counts toward the
      // measured render ms.
      if (showPerfOverlayRef.current) drawPerfOverlay(ctx, game);
    };

    const buildDissolveTiles = (W: number, H: number): DissolveTile[] => {
      const TILE = 28;
      const cols = Math.ceil(W / TILE), rows = Math.ceil(H / TILE);
      const tiles: DissolveTile[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = c * TILE + TILE / 2, cy = r * TILE + TILE / 2;
          const dx = cx - W / 2, dy = cy - H / 2;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const speed = 120 + Math.random() * 360;
          tiles.push({
            sx: c * TILE, sy: r * TILE,
            sw: Math.min(TILE, W - c * TILE), sh: Math.min(TILE, H - r * TILE),
            cx, cy,
            vx: (dx / dist) * speed * 0.4 + (Math.random() - 0.5) * 120,
            vy: (dy / dist) * speed * 0.15 + Math.random() * 80 - 20,
            rotSpeed: (Math.random() - 0.5) * 8,
            delay: Math.random() * 0.6,
          });
        }
      }
      return tiles;
    };

    const startDissolve = (onComplete: () => void, tint?: string) => {
      const W = canvas.width, H = canvas.height;
      const captured = document.createElement('canvas');
      captured.width = W; captured.height = H;
      if (!useFallback2d) {
        // GPU-side snapshot: drawImage(webglCanvas) is a synchronous full-frame
        // readback — a visible hitch right when the shatter should start.
        pixiRef.current?.captureForDissolve(tint);
      } else {
        const cctx = captured.getContext('2d')!;
        cctx.drawImage(canvas, 0, 0);
        if (tint) { cctx.fillStyle = tint; cctx.fillRect(0, 0, W, H); }
      }
      game.dissolve = { captured, tiles: buildDissolveTiles(W, H), startTime: simNow(), onComplete };
      setDebriefView(null);
      startGameLoop(game);
    };
    startDissolveRef.current = startDissolve;

    // Every map won reaches the Debrief through here, whichever path won it
    // (a cut, a lock, Bank & Continue, a failed push), so the marks are
    // attached here when the path that won it did not already.
    const deliverLevelComplete = (d: LevelScoreData) => onLevelCompleteRef.current(d.criteriaMet ? d : {
      ...d, criteriaMet: acceptanceMarks(game, level, levelNumber, activeModifiers),
    });
    deliverLevelCompleteRef.current = deliverLevelComplete;
    const markFailure = (failure: MapFailure): MapFailure => ({
      ...failure, criteriaMet: acceptanceMarks(game, level, levelNumber, activeModifiers, failure.kind),
    });

    // Build callbacks object for extracted physics functions
    const callbacks: GameCallbacks = {
      // Called only when a ball locks: mirror the count AND flag that a lock
      // happened this map (for the zero-lock explainer).
      setLockedBallsCount: (n: number) => {
        setLockedBallsCount(n);
        madeLockThisMapRef.current = true;
        // Thaw Cycle hands freeze taps back on a lock; keep the HUD's count in step.
        setFreezeUsesRemaining(gameRef.current.freezeUsesRemaining ?? 0);
      },
      onBossState: (hp: number, maxHp: number, defeated: boolean) => setBossHud({ active: !defeated, hp, maxHp, defeated }),
      setRemainingPercent,
      setTutorialCutMade,
      setPushMode,
      setClearedPercent,
      setScreenFlash,
      setIsShaking,
      setIsRecovering,
      setWallShieldCount,
      setCompletedCuts,
      onToolboxChanged: syncToolbox,
      setDisplayLives,
      onLevelComplete: d => deliverLevelComplete(d),
      // The ticket opens over the finished board (Admin's Full debrief shatters it).
      keepBoardAtEnd: () => !isFullDebrief(),
      onMapComplete: () => { showDebriefRef.current(); onMapCompleteRef.current?.(); },
      freezeOnComplete: () => freezeOnCompleteRef.current,
      // A loss carries the Acceptance Criteria marked on the board as it
      // failed, so the failed screen can draw the pre-map ticket filled in.
      onGameEnd: r => onGameEndRef.current(r.failure ? { ...r, failure: markFailure(r.failure) } : r),
      onLivesChange,
      onMapTimedOut: (failure: MapFailure) => onMapTimedOutRef.current?.(markFailure(failure)),
      onGameMessage: (id: GameMessageId) => {
        // The one message that is also state: the slot bar's shield goes out.
        // Out only once the LAST shield is spent: Crash Barrier gives a map more than one.
        if (id === "guardrailCaught") setGuardrailSpent(!isArmedGuardrail(gameRef.current, "guardrail"));
        onMessageRef.current?.(id);
      },
      onTutorialCutSuccess,
      onBallTypeLocked: id => onBallTypeLockedRef.current?.(id) ?? false,
      // Fork pickup split a ball: rescale the Ship Early countdown windows.
      onBallCountChanged: setBallCount,
      // A circuit completed and its vault opened: flash the telegraph banner.
      onCircuitComplete: (announce?: string) => {
        if (!announce) return;
        setBeatBanner({ key: simNow(), announce });
        if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
        beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 2200);
      },
      // A Deploy Charge fuse was armed by a routed fence: flash the wind-up cue.
      onChargeArmed: () => {
        setBeatBanner({ key: simNow(), announce: "game.chargeArmed" });
        if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
        beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 1600);
      },
      // A Data Stream span was harvested by a fence running along it.
      onStreamHarvested: (_hours, announce) => {
        setBeatBanner({ key: simNow(), announce: announce ?? "game.streamHarvested" });
        if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
        beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 1600);
      },
      getLives: () => livesRef.current,
      setLivesRef: n => { livesRef.current = n; },
      getBankedOvertime: () => totalScoreRef.current,
      flashTimeoutRef,
      shakeTimeoutRef,
      repaintRegionCanvas,
      collectAndDrawRemovedSamples,
      render,
      startDissolve,
    };

    const applyCut = (wall: GrowingWall) => {
      vibrateFenceComplete();
      applyCutFn(wall, game, level, levelNumber, activeModifiers, tutorialMode, tutorialCutMade, cumulativeLockedBalls, callbacks);
    };

    const updateWall = (dt: number) => {
      // Grow every concurrent fence. A snapshot, because a ball/mover hit clears
      // all active walls (a failed cut) and flips recovery - stop there.
      for (const wall of [...game.activeWalls]) {
        if (wall.isComplete) continue;
        updateFenceWallFn(dt, game, level, levelNumber, activeModifiers, fenceSpeedBase, fenceSpeedMin, fenceSpeedPerLevel, callbacks, wall);
        if (game.isRecovering || game.gameOver || game.levelComplete) break;
      }
    };

    // Resolved once: the spec is a property of the level, and re-deriving it
    // every frame to get the same answer is work the loop does not need.
    const winSpec = resolveWinSpec(level, activeModifiers);

    // The board the per-frame win check last saw (checkWinCondition below).
    toolboxFailRef.current = () => {
      const g = gameRef.current;
      failMapCostingALife(g, level, levelNumber, activeModifiersRef.current, callbacks,
        mapFailure("outOfTools", resolveWinSpec(level, activeModifiersRef.current), readWinSnapshot(g, level)));
    };
    const winKeyRef = { current: "" };
    const gameLoopCallbacks: GameLoopCallbacks = {
      updateWall: (dt: number) => updateWall(dt),
      applyCut: (wall) => applyCut(wall),
      render,
      // Everything a player command needs to reach React. Rebuilt per frame so
      // it always carries the CURRENT modifiers rather than the ones the loop
      // was constructed with.
      lockstep: () => lockstepRef.current?.() ?? null,
      levelNumber,
      commandDeps: () => ({
        modifiers: activeModifiersRef.current,
        setCutCount,
        setFreezeUsesRemaining,
        onMessage: (id) => onMessageRef.current?.(id),
        clearFences: {
          repaintRegionCanvas: () => repaintRegionCanvasRef.current(),
          setRemainingPercent,
          fenceColor: accentColorRef.current,
        },
        onAbilityFired: (abilityId) => abilityFiredRef.current?.(abilityId),
        onToolboxChanged: syncToolbox,
        onToolboxExhausted: () => toolboxFailRef.current?.(),
        onTapRemove: (info) => handleTapRemoveRef.current?.(info),
        vibrate: (pattern) => { if (navigator.vibrate) navigator.vibrate(pattern); },
      }),
      // A Deploy Charge detonated its slab: flash the payoff banner.
      onChargeBlown: (announce?: string) => {
        setBeatBanner({ key: simNow(), announce: announce ?? "game.chargeBlown" });
        if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
        beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 2200);
      },
      processWallBreaks: () =>
        processWallBreaksFn(game, {
          repaintRegionCanvas,
          setRemainingPercent,
          onFenceBroke: () => { playFenceBreakSound(); vibrateFenceBreak(); },
        }),
      expireTrails: () => expireTrails(game, simNow(), { repaintRegionCanvas, setRemainingPercent }),
      // A regrown brick is back in the static layer (physics/brickTypes.ts).
      onBrickRegrown: repaintRegionCanvas,
      settleLaunchers: () =>
        dematerializeArmedLaunchers(game, { repaintRegionCanvas, setRemainingPercent }, simNow()),
      squashBugs: () => {
        squashBugs(game, {
          modifiers: activeModifiers,
          cumulativeLockedBalls,
          spec: winSpec,
          callbacks,
        });
        // Auto Merge and Big Bang Release close real pockets and lock real balls,
        // so the board's captured space and its win state both moved without a
        // cut being drawn. Same two follow-ups a destroy needs, for the same
        // reason: the paint is stale and the map can be over.
        if (game.bugSplats && game.bugSplats.length > 0) {
          repaintRegionCanvas();
          setRemainingPercent(game.spaceGrid ? Math.round(getRemainingPercent(game.spaceGrid)) : 100);
          checkSpaceWin(game, level, callbacks, levelNumber, activeModifiers);
        }
      },
      processDestroys: () => {
        processDestroysFn(game, {
          repaintRegionCanvas,
          setRemainingPercent,
          onObjectDestroyed: () => { if (breakSoundGate()) { playFenceBreakSound(); vibrateFenceBreak(); } },
          // Smashing the chest IS the interaction, so the reward lands here. The
          // gem it drops is a receipt showing what came out of it.
          onChestReward: (rewardId) => handleLootCollectRef.current?.(rewardId),
          // A box going up by its bomb (lib/bombCore.ts): a boom and a jolt, so
          // it lands as an explosion rather than one more break.
          onBombDetonated: () => {
            if (bombSoundGate()) playBossLandSound();
            if (shakeTimeoutRef.current) clearTimeout(shakeTimeoutRef.current);
            setIsShaking(true);
            shakeTimeoutRef.current = setTimeout(() => { setIsShaking(false); shakeTimeoutRef.current = null; }, 260);
          },
          // A Payload going off (physics/payload.ts): the bomb's noise and shake.
          onBlast: () => {
            if (bombSoundGate()) playBossLandSound();
            if (shakeTimeoutRef.current) clearTimeout(shakeTimeoutRef.current);
            setIsShaking(true);
            shakeTimeoutRef.current = setTimeout(() => { setIsShaking(false); shakeTimeoutRef.current = null; }, 260);
          },
        }, levelNumber, activeModifiers);
        // A pocket that held a ball and a brick could not lock; if that was its
        // last brick, it locks now, without waiting for the next fence.
        settleBrickHeldLocksFn(game, level, levelNumber, activeModifiers, cumulativeLockedBalls, callbacks);
        // A destroy can capture pocket cells (destroy-recapture) and take the
        // remaining space past the goal with no fence involved — run the same
        // win check a completed cut runs, or the map shows CLEAR but never ends.
        checkSpaceWin(game, level, callbacks, levelNumber, activeModifiers);
      },
      // Per-frame safety net (see useGameLoop): guarantees a cleared map always
      // finishes even if the space reached the goal by a path that didn't run
      // the win check, so the top bar can never stall showing CLEAR.
      checkWinCondition: () => {
        // A Legacy System's Core is the boss's health (bossPhases.ts).
        const core = followCoreHealth(game, level);
        if (core) setBossHud({ active: core.hp > 0, hp: core.hp, maxHp: core.maxHp, defeated: core.hp === 0 });
        // Only when the BOARD changed since the last frame. The evaluation
        // below reads the whole board (reachability floods for an area or a
        // smash clause, a strike ring per brick for the markers), and it was
        // run every frame on a board that changes only on a cut, a break, a
        // lock or a ball crossing a portal. Everything it can read is in this
        // key; the clock is the one input that moves on its own, so the time
        // limit is checked every frame regardless (evaluateWinConditions does
        // that first). Reported as unattributed frame time on level 17.
        const key = boardWinKey(game);
        const timeLimit = getMapTimeLimit(level, levelNumber);
        const outOfTime = timeLimit != null && game.activePlaySeconds >= timeLimit;
        if (key === winKeyRef.current && !outOfTime) return null;
        winKeyRef.current = key;
        // Refresh what the board is still pointing at. The set is what the win
        // REQUIRES and has not got yet, so it has to shrink as the map is
        // played: a marker breathing over a slab that is already rubble is
        // worse than no marker, because it is an instruction to do something
        // already done. Recomputed from one place rather than poked at by each
        // path that can satisfy a clause - a smash, a lock, a lit terminal, a
        // harvested seam - because one of those forgetting is a marker that
        // never goes out.
        game.winHighlights = winHighlightRects(winSpec, game);
        return evaluateWinConditions(game, level, levelNumber, activeModifiers, callbacks);
      },
      spawnTimedBalls: () => {
        tickRainbowSpawns(game, levelNumber);
        tickBossPhases(game, level, levelNumber);
        tickBossSpit(game, level);
        // Boss fence-wipe attack (#64): telegraphs, then clears every fence.
        tickBossFenceWipe(game, level, () =>
          clearAllFences(game, { repaintRegionCanvas, setRemainingPercent, fenceColor: "#ff5b5b" }),
        );
        tickMapBeats(game, level, levelNumber, (announce, effects) => {
          setBeatBanner({ key: simNow(), announce, effects });
          if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
          // Outlasts the beat's lead, so the banner is still up when the effect
          // it described actually lands.
          beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 3000);
        });
      },
      onCreepStep: setCreepPercent,
      onActiveSecond: (s: number) => {
        setActiveClock(s);
        // Latch "a power-up appeared" for the one-time explainer (#59). Setting
        // the same `true` again is a no-op, so this is cheap at 1Hz.
        if (game.pickups && game.pickups.length > 0) setPickupPresent(true);
        // Time-tier toast (#timeTier): each time the countdown drops into a
        // lower color band, flash the same crunch-style banner to add pressure.
        const tl = getMapTimeLimit(level, levelNumber);
        if (tl == null) return;
        const tier = timeTierFor(Math.max(0, 1 - s / tl));
        if (tier > lastTimeTierRef.current) {
          lastTimeTierRef.current = tier;
          const announce = TIME_TIER_ANNOUNCE[tier];
          if (announce) {
            setBeatBanner({ key: simNow(), announce });
            if (beatBannerTimer.current) clearTimeout(beatBannerTimer.current);
            beatBannerTimer.current = setTimeout(() => setBeatBanner(null), 2200);
          }
        }
      },
      // Deferred push prompt: the loop already set game.pushMode; mirror it
      // into React so the modal mounts.
      onPushPrompt: () => setPushMode("prompt"),
      renderEmpty: () => pixiRef.current?.presentEmpty(),
    };
    const gameLoop = createGameLoop(game, canvas, ctx, parallaxTickRef, gameLoopCallbacks, activeModifiers.autoFreezeDuration, activeModifiers.freezeNoCooldown);
    game.gameLoopFn = gameLoop;

    resizeCanvas();
    resizeCanvasRef.current = resizeCanvas;
    // A real viewport change is a full re-layout (held while a fence is in
    // flight). Wrapped so the event is never read as resize options.
    const onWindowResize = () => resizeCanvas();
    window.addEventListener("resize", onWindowResize);
    // The board's container can change WIDTH without the window resizing: the
    // Playground's settings sidebar mounts once its level has loaded, which can
    // be after this map was laid out, and takes 320px from the game pane. The
    // board stayed laid out for the old width while everything around it
    // re-centred (reported from the Playground as the board drawn off to one
    // side, its flat marks and 3D walls apart). A width change is a real
    // change of the space the board has, so it is a full re-layout, held
    // while a fence is in flight like any other.
    //
    // HEIGHT alone is not: the bar stack under the board grows and settles in
    // a map's first moments, and the latch (lib/boardLayoutLatch) owns that.
    // A dev build still says so loudly when the height moves with the
    // viewport unchanged.
    let containerWatch: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      let seen: { w: number; h: number; vw: number; vh: number } | null = null;
      containerWatch = new ResizeObserver(() => {
        const { width: w, height: h } = container.getBoundingClientRect();
        const now = { w, h, vw: window.innerWidth, vh: window.innerHeight };
        const prev = seen;
        seen = now;
        if (!prev) {
          return;
        }
        if (Math.abs(prev.w - w) >= 1) {
          resizeCanvas();
          return;
        }
        if (process.env.NODE_ENV === "development" && prev.vw === now.vw && prev.vh === now.vh && prev.h !== h) {
          console.warn(
            `[board] the board's container went from ${prev.w}x${prev.h} to ${w}x${h} with the viewport unchanged, `
            + "so the board just moved on screen. Something around it changed height after layout: "
            + "give it a fixed height from its first frame (lib/boardLayoutLatch).",
          );
        }
      });
      containerWatch.observe(container);
    }
    let disposed = false;
    // The loop draws under the boot hold from the start (physics is held until
    // the reveal ends). The board is visible on the renderer's first frame,
    // which on a fresh mount is not this one - the WebGL chunk and its init
    // are still landing - so ready waits for the renderer. The 2D path draws
    // synchronously, so it is ready at once.
    // A swap mid-map is the exception: the balls are in play, so the loop
    // waits for a board that can show them.
    if (!swappingTo2d) {
      startGameLoop(game);
    }
    const signalWhenDrawn = () => {
      if (disposed) return;
      if (ctx || pixiRef.current?.isReady) {
        if (swappingTo2d && loopHoldReason(holdFlagsOf(game)) === null) {
          game.lastTime = 0; // the wait is not time the balls moved
          startGameLoop(game);
        }
        signalCanvasReady();
        return;
      }
      requestAnimationFrame(signalWhenDrawn);
    };
    signalWhenDrawn();

    // Once the level has run long enough for the perf window to fill, try (once)
    // to ramp the render resolution up if the device has frame-time headroom.
    // Poll for a few seconds while the window fills, then give up. resizeCanvas
    // re-applies the raised DPR ceiling. Pixi already renders at native DPR, so
    // the ramp (whose cost model is 2D-fill-bound) is skipped entirely there.
    let dprRampInterval: number | undefined;
    // The 2D board's resolution step (adaptiveDpr.nextBoardRatio): where a
    // phone lands when even the cheapest 3D tier ran slow, so it is the last
    // thing that can still get cheaper. Auto quality only; a pinned choice is
    // the player's. One step at most per full window of frames.
    let boardRatioInterval: number | undefined;
    if (!useFallback2d && getBoardRenderer() === "sleek" && getQualitySetting() === "auto") {
      let lastStepAt = performance.now();
      boardRatioInterval = window.setInterval(() => {
        const s = getFrameStats();
        // A full window since the last step, so it judges the new resolution.
        if (performance.now() - lastStepAt < (s.frameAvg || 16) * s.frameSamples) {
          return;
        }
        const current = boardPixelRatioCap();
        const next = nextBoardRatio(Math.min(current, nativeDevicePixelRatio()), s.frameAvg, s.frameSamples);
        if (next === null) {
          return;
        }
        setBoardRatioLimit(next);
        recordQualityDrop("2d", "res", s.frameAvg);
        lastStepAt = performance.now();
        resizeCanvas();
      }, 1000);
    }
    // The 3D board found this phone cannot hold it: the 2D one takes over
    // during the map, at the first moment nothing is in flight. The switch
    // re-runs this effect, whose cleanup cancels the strike and game-over
    // timers, so never while one is pending; nor under a finger or a fence.
    let swapInterval: number | undefined;
    if (!useFallback2d && glKind === "three") {
      swapInterval = window.setInterval(() => {
        if (!pixiRef.current?.wants2d) {
          return;
        }
        const busy = loopHoldReason(holdFlagsOf(game)) !== null || game.isRecovering || !!game.dissolve
          || game.swipeStart !== null || game.activeWalls.length > 0
          || flashTimeoutRef.current !== null || shakeTimeoutRef.current !== null;
        if (busy) {
          return;
        }
        window.clearInterval(swapInterval);
        swappingTo2dRef.current = true;
        setGlKind("sleek");
      }, 100);
    }
    if (useFallback2d) {
      let dprRampChecks = 0;
      dprRampInterval = window.setInterval(() => {
        dprRampChecks++;
        if (maybeRampDpr(() => resizeCanvas()) || dprRampChecks >= 8) {
          window.clearInterval(dprRampInterval);
        }
      }, 1000);
    }

    return () => {
      disposed = true;
      resizeCanvasRef.current = null;
      window.removeEventListener("resize", onWindowResize);
      containerWatch?.disconnect();
      if (dprRampInterval !== undefined) window.clearInterval(dprRampInterval);
      if (boardRatioInterval !== undefined) window.clearInterval(boardRatioInterval);
      if (swapInterval !== undefined) window.clearInterval(swapInterval);
      stopGameLoop(game);
      // Cancel any pending flash/shake/game-over timeouts so they can't fire a
      // React setter (or onGameEnd, via the 1s game-over timeout) after unmount
      // when the canvas is torn down mid-animation (Main Menu, Continue-remount).
      if (flashTimeoutRef.current) { clearTimeout(flashTimeoutRef.current); flashTimeoutRef.current = null; }
      if (shakeTimeoutRef.current) { clearTimeout(shakeTimeoutRef.current); shakeTimeoutRef.current = null; }
      clearBallRenderCache();
      clearBallSphereCache();
      clearRainGlyphCache();
      clearBallEffectsCache();
      clearPickupSpriteCache();
    };
  }, [level, levelNumber, activeModifiers, useFallback2d, glKind]);

  // The renderer survives level changes (the effect above re-runs per
  // level); the GPU context is torn down only when the component unmounts.
  useEffect(() => () => {
    pixiRef.current?.destroy();
    pixiRef.current = null;
    pixiInitStartedRef.current = false;
  }, []);

  const handleBankAndContinue = useCallback(() => {
    const game = gameRef.current;
    // Locking the last ball mid-push completes the level via the per-frame win
    // check while the Bank button is still on screen; a tap then must not queue
    // a SECOND dissolve -> onLevelComplete pipeline (the duplicate resurrected
    // the level-complete overlay over the next screen and could re-run the
    // assignment phase - seen in the wild as two Promotion drafts in a row).
    if (game.levelComplete) return;
    game.levelComplete = true;
    game.levelCompleteTime = simNow(); // anchors the space bar fade-out
    // Clear the prompt so the loop reaches its levelComplete branch (it bails
    // early while pushMode is "prompt") and the prompt overlay is dismissed,
    // revealing the board for the shimmer.
    game.pushMode = "none";
    setPushMode("none");
    // Same celebratory shimmer as a normal clear before the overlay mounts.
    // The push-your-luck prompt halted the rAF loop (it returns without
    // rescheduling), so restart it here or the shimmer window renders no frames.
    game.shimmerStart = simNow();
    game.shimmerFrozen = freezeOnCompleteRef.current;
    // Scored in lib/physics/bankPush.ts, which the headless bot banks through too.
    const { levelScore, breakdown, shipEarlyBonus, pushBonus } = scoreBankedPush(
      game, level, levelNumber, activeModifiers,
    );

    // The same debrief as applyCut's (lib/scoreDebrief.ts), then the beat,
    // the shatter, and the completion overlay.
    game.debrief = buildScoreDebrief(game, {
      underParBonus: breakdown.underParBonus,
      fencesUsed: game.wallCount,
      par: level.expectedCuts ?? null,
      spaceBonus: breakdown.spaceBonus,
      remainingPercent: game.bestRemainingPercent,
      thresholdPercent: level.sizeThreshold,
      shipEarlyBonus,
      winBonus: 0,
      objectiveBonus: 0,
      hazardPay: 0,
      pushBonus,
    });
    showDebriefRef.current();
    onMapCompleteRef.current?.(); // freeze the background code for the "dead" beat
    startGameLoop(game);
    // Dev/playground freeze: hold the debriefed board, no overlay.
    if (game.shimmerFrozen) return;
    setTimeout(() => {
      const deliver = () => {
        deliverLevelCompleteRef.current?.({
          levelNumber, levelId: level.id, levelName: level.name, levelPremise: level.premise, cutCount: game.wallCount,
          // Who drew what, for a pair. Counted off the fences themselves so
          // it cannot drift from the board; undefined solo, which hides the
          // row rather than showing everything under one name.
          fencesByPlayer: fencesByPlayer(game, !!lockstepRef.current?.()),
          expectedCuts: level.expectedCuts ?? null, basePoints: level.points,
          zoneShareWithheld: breakdown.zoneShareWithheld ?? 0,
          multipliedBase: breakdown.multipliedBase,
          mapCeiling: breakdown.mapCeiling,
          // Everything paid outside the map's lanes, so the overlay can show
          // where the payout came from instead of only announcing it (#79).
          capBonus: activeModifiers.overtimeCapBonus + game.pickupCapBonus,
          qualifiedOvertime: game.qualifiedOvertime ?? 0,
          levelScore,
          remainingPercent: game.bestRemainingPercent, overcutBonus: 0,
          thresholdPercent: level.sizeThreshold, pushBonus,
          // Reached only by banking the Push Your Luck prompt, and the prompt
          // only ever opens on a space clear.
          winReason: 'space' as const,
          underParBonus: breakdown.underParBonus, spaceBonus: breakdown.spaceBonus,
          spaceBonusRaw: breakdown.spaceBonusRaw, performanceMultiplier: breakdown.performanceMultiplier,
          fencesUnderPar: breakdown.fencesUnderPar, fencesOverPar: breakdown.fencesOverPar,
          extraPercent: breakdown.extraPercent, axes: breakdown.axes, lockBonus: game.lockBonus,
          lockedBallsCount: game.lockedBallsCount,
          superiorLockCount: game.superiorLockCount, superiorLockBonus: game.superiorLockBonus,
          zoneLockCount: game.zoneLockCount, zoneLockBonus: game.zoneLockBonus,
          multiLockBonus: game.multiLockBonus, multiLockBest: game.multiLockBest,
          shipEarlyBonus, clearTimeSeconds: game.clearedActiveSeconds ?? undefined,
          breakBonus: game.breakBonus, breakMultiplier: game.breakMultiplier,
          bouncerOvertime: game.bouncerOvertime ?? 0,
          pickupBonus: game.pickupOvertime || undefined,
          pickupsClaimed: game.pickupsClaimedLog.length > 0 ? [...game.pickupsClaimedLog] : undefined,
          chestRewards: (game.chestRewardsLog && game.chestRewardsLog.length > 0) ? [...game.chestRewardsLog] : undefined,
          freeShopItemsEarned: game.freeShopItems || undefined,
        });
      };
      // As triggerLevelComplete: the ticket opens over the board, so it stays.
      if (!isFullDebrief()) deliver();
      else startDissolveRef.current?.(deliver);
    }, 150 + game.debrief.durationMs + LEVEL_CLEAR_HOLD_MS);
  }, [level, levelNumber, activeModifiers]);

  /**
   * The fence slots (FENCE_TYPES_PLAN.md).
   *
   * Run-scoped state held HERE rather than in the session, for step 2: the
   * acquisition wiring is step 7, and until then the roster is whatever a dev
   * flag hands over. Keeping it local means nothing about the run/session
   * layer has to change for the bar to be real, and step 7 lifts it without
   * having to unpick a shape guessed at now.
   *
   * Mirrored onto the game state on every change, because the physics reads it
   * (the cut records its type at swipe time) and the physics has no React.
   */
  const [selectedFenceTypeId, setSelectedFenceTypeId] = useState<string>(STANDARD_FENCE_ID);
  // The roster comes from the run now (certificates, upgrades, then the dev
  // flag), not from the dev flag alone. Falls back to the flag when the prop is
  // absent, which is what keeps the map builder's playtest and the tests able
  // to drive the bar without a session behind them.
  const fenceSlotIds = useMemo(
    () => (fenceSlotIdsProp && fenceSlotIdsProp.length > 0 ? fenceSlotIdsProp : devFenceSlots()),
    [fenceSlotIdsProp],
  );

  // Whose turn it is, mirrored from the sim for the screen. Polled rather
  // than pushed: the turn changes inside the tick loop, three different ways
  // (a fence finishing, a pass, a map start), and a tenth of a second is well
  // inside how fast a player notices a hand-over.
  const [pairTurn, setPairTurn] = useState<{ view: TurnView; seq: number } | null>(null);
  useEffect(() => {
    const read = () => {
      const turn = gameRef.current?.pairTurn;
      const next = turn ? { view: turnViewFor(turn, getLocalPlayer()), seq: turn.seq } : null;
      setPairTurn(prev => {
        if (prev?.view === next?.view && prev?.seq === next?.seq) return prev;
        // The board is this player's again: a buzz, for the one who looked away.
        if (next?.view === "yours" && prev?.seq !== next.seq && navigator.vibrate) navigator.vibrate([30, 40, 30]);
        return next;
      });
    };
    read();
    const timer = setInterval(read, 100);
    return () => clearInterval(timer);
  }, []);

  const handlePassTurn = useCallback(() => {
    enqueueCommand(gameRef.current, { kind: "passTurn", player: getLocalPlayer() });
  }, []);

  const handleSelectFenceType = useCallback((fenceTypeId: string) => {
    // A toolbox map's fences are the map's (lib/toolbox.ts): any fence tool
    // with something left, and none other.
    const tb = gameRef.current.toolbox;
    if (tb) {
      if (toolLeft(tb, fenceTypeId) <= 0) return;
      setSelectedFenceTypeId(fenceTypeId);
      gameRef.current.selectedFenceTypeId = fenceTypeId;
      return;
    }
    // Refuse a type that is not actually in a slot. The bar cannot produce one,
    // but a stale save or a dev flag can, and a selection the player cannot see
    // would draw fences they never chose.
    const next = resolveSelection(fenceTypeId, fenceSlotIds);
    setSelectedFenceTypeId(next);
    gameRef.current.selectedFenceTypeId = next;
  }, [fenceSlotIds]);

  // A roster change can take the selected type away - the run ends, a save
  // loads, a dev flag is edited. Fall back rather than leave the player drawing
  // with a fence no button on the bar is lit for.
  useEffect(() => {
    if (gameRef.current.toolbox) return;
    setSelectedFenceTypeId(prev => resolveSelection(prev, fenceSlotIds));
  }, [fenceSlotIds]);

  useEffect(() => {
    gameRef.current.selectedFenceTypeId = selectedFenceTypeId;
    gameRef.current.fenceSlotIds = fenceSlotIds;
  }, [selectedFenceTypeId, fenceSlotIds]);

  // Ability bar (#38): fire the pressed ability on the live game and spend one
  // banked charge in the session. The button is disabled at 0 charges; the
  // lockout guards a rapid double-press from firing twice off one charge.
  const handleUseAbility = useCallback((abilityId: string) => {
    const now = simNow();
    if (now - abilityLockoutRef.current < 250) return;
    const game = gameRef.current;
    // A spectator's ability would be refused where it applies (pairTurn.ts);
    // saying so here keeps the button from looking broken.
    if (game.pairTurn && game.pairTurn.player !== getLocalPlayer()) {
      onMessageRef.current?.("partnersTurn");
      return;
    }
    // Targeted abilities (Magnet) arm on tap and wait for a board tap; re-tapping
    // the armed ability cancels. The charge is spent when the target is picked.
    if (getAbility(abilityId)?.targeted) {
      setArmedAbility(prev => (prev === abilityId ? null : abilityId));
      return;
    }
    // Sent, not fired. The effect lands when the command applies, on BOTH
    // devices, which is what stops an ability from moving one board and not
    // the other. The lockout stays here: a double-press is a refusal, and
    // refusals belong where the finger is.
    abilityLockoutRef.current = now;
    enqueueCommand(game, { kind: "ability", player: getLocalPlayer(), abilityId });
  }, []);

  /**
   * An ability actually fired, on either player's command.
   *
   * Both devices run this, so both spend the charge from their mirror of the
   * run and both show the burst. A magnet that flashed only on the phone that
   * pressed it would, to the other player, look like their balls moving for no
   * reason.
   */
  const handleAbilityFired = useCallback((abilityId: string) => {
    const game = gameRef.current;
    const now = simNow();
    // A toolbox ability is the map's, spent by the command (net/commands.ts),
    // never from the run's bank.
    if (!game.toolbox?.some(t => t.id === abilityId)) {
      onSpendAbility?.(abilityId);
    }
    const def = getAbility(abilityId);
    // Icon burst at the board centre so each ability reads at a glance.
    if (def) {
      const br = game.boardRect, ss = game.screenSize;
      const xPct = ss.width ? ((br.left + br.width / 2) / ss.width) * 100 : 50;
      const yPct = ss.height ? ((br.top + br.height / 2) / ss.height) * 100 : 50;
      setAbilityIconFx({ key: now, kind: def.kind, color: def.color, xPct, yPct });
      if (abilityIconTimer.current) clearTimeout(abilityIconTimer.current);
      abilityIconTimer.current = setTimeout(() => setAbilityIconFx(null), 1100);
    }
    // Time-based abilities (those with a duration) get a countdown-bar timer,
    // keyed by kind so re-firing the same one resets its window. Wall-clock so
    // the bar drains to exactly zero when the effect ends; a per-timer timeout
    // removes it right then (no 1Hz cull lag).
    if (def && def.durationSeconds && def.durationSeconds > 0) {
      const durationMs = def.durationSeconds * 1000;
      const endMs = now + durationMs;
      const timer: AbilityTimer = { kind: def.kind, name: contentText.abilityName(t, def), color: def.color, endMs, durationMs };
      setAbilityTimers(prev => [...prev.filter(t => t.kind !== def.kind), timer]);
      window.setTimeout(() => {
        setAbilityTimers(prev => prev.filter(t => !(t.kind === def.kind && t.endMs === endMs)));
      }, durationMs);
    }
  }, [onSpendAbility, t]);
  // Read through a ref by the loop's command deps, so a new callback identity
  // cannot rebuild the loop in the middle of a map.
  abilityFiredRef.current = handleAbilityFired;

  // A board tap while a targeted ability is armed (Magnet): fire it at the point
  // and spend the charge; a tap outside the board (id/pos null) just cancels.
  const handleAbilityTarget = useCallback((abilityId: string | null, worldPos: { x: number; y: number } | null) => {
    setArmedAbility(null);
    gameRef.current.armedAbility = null;
    if (!abilityId || !worldPos) return;
    enqueueCommand(gameRef.current, {
      kind: "abilityTarget", player: getLocalPlayer(), abilityId, target: { ...worldPos },
    });
  }, []);
  useEffect(() => { handleAbilityTargetRef.current = handleAbilityTarget; }, [handleAbilityTarget]);

  // The Rubber Band is the one targeted ability that takes a DRAG rather than a
  // tap, so it owns an overlay instead of riding the input hook's tap path -
  // the same arrangement the launcher uses, and for the same reason: the
  // gesture is not a cut and never has to be told apart from one.
  const handleBandFire = useCallback((shape: BandShape) => {
    setArmedAbility(null);
    gameRef.current.armedAbility = null;
    // Whether it caught anything, and so whether it costs a charge, is decided
    // where the command applies: both devices have to reach the same answer,
    // and only one of them has the finger.
    enqueueCommand(gameRef.current, { kind: "rubberBand", player: getLocalPlayer(), shape });
  }, []);

  const handleBandCancel = useCallback(() => {
    setArmedAbility(null);
    gameRef.current.armedAbility = null;
  }, []);
  useEffect(() => { handleSuperiorInfoRef.current = onRequestSuperiorInfo ?? null; }, [onRequestSuperiorInfo]);
  useEffect(() => { handleEntityInfoRef.current = onRequestEntityInfo ?? null; }, [onRequestEntityInfo]);

  // A chest was smashed: bank the ability run-wide, log it for the level recap,
  // and flash the reward toast. Fired from the smash itself, so the gem that
  // drops alongside is a receipt showing what was won, not a thing to chase.
  const handleLootCollect = useCallback((rewardId: string) => {
    playPickupClaimedSound();
    (gameRef.current.chestRewardsLog ??= []).push(rewardId);
    onGrantAbility?.(rewardId);
    const def = getAbility(rewardId);
    setChestToast({ key: simNow(), label: def ? contentText.abilityName(t, def) : rewardId, color: def?.color ?? '#ffd76b' });
    if (chestToastTimer.current) clearTimeout(chestToastTimer.current);
    chestToastTimer.current = setTimeout(() => setChestToast(null), 1700);
  }, [onGrantAbility, t]);
  useEffect(() => { handleLootCollectRef.current = handleLootCollect; }, [handleLootCollect]);

  // A white "tappable" ball was tapped away (#57): the input layer already
  // removed it from game.balls. Play a pop, resync the ball count (Ship Early
  // windows scale by it), and let the per-frame win check pick up the change.
  const handleTapRemove = useCallback((info: { x: number; y: number; color: string }) => {
    const game = gameRef.current;
    (game.ballPops ??= []).push({ ...info, startTime: simNow() });
    setBallCount(game.balls.length || 1);
    playFenceBreakSound();
    vibrateFenceBreak();
  }, []);
  useEffect(() => { handleTapRemoveRef.current = handleTapRemove; }, [handleTapRemove]);

  // What the push has banked so far. bestRemainingPercent is a ref updated in
  // the loop, so this is recomputed each render rather than tracked separately;
  // remainingPercent is a dep of the state push below and moves with it.
  const pushBonusSoFar = pushMode === "pushing"
    ? pushBonusEarned(
        gameRef.current.pushStartPercent,
        gameRef.current.bestRemainingPercent,
        activeModifiers.pushBonusMultiplier,
      )
    : 0;

  // The unusual win requirements, recomputed each render off the live game.
  // resolveWinSpec + readWinSnapshot are exactly what applyCut's win check
  // calls, so there is one reading of the map's win, not two.
  //
  // Kept as the SAME array while its contents are unchanged. It feeds the
  // state push below as a dependency, and a fresh array every render made that
  // effect fire every render: it set the parent's state, the parent re-rendered
  // this, and round it went ("Maximum update depth exceeded" from the first
  // frame of every map, solo and paired).
  const winSpec = resolveWinSpec(level, activeModifiers);
  // A speed-clear clause counts seconds, so its goal has to be re-read each
  // second; any other map has no reason to re-render on the clock.
  useActiveSeconds([...winSpec.require, ...winSpec.alsoWinIf].some(c => c.kind === "speedClear"));
  const freshGoals = mapGoals(winSpec, readWinSnapshot(gameRef.current, level));
  const goalsRef = useRef(freshGoals);
  if (JSON.stringify(goalsRef.current) !== JSON.stringify(freshGoals)) {
    goalsRef.current = freshGoals;
  }
  const goals = goalsRef.current;
  // Same counter the win check uses for "every ball is locked", so the warning
  // cannot claim a last ball on a board the gate thinks still has two.
  const ballsInPlay = countBallsInPlay(gameRef.current.balls);

  useEffect(() => {
    if (onGameStateChange) {
      onGameStateChange({
        cutsUsed: cutCount,
        completedCuts,
        spaceRemaining: remainingPercent,
        lockedBalls: lockedBallsCount,
        // Superior locks change only when a ball locks, which also bumps
        // lockedBallsCount (an effect dep), so reading the live ref here stays fresh.
        superiorLocks: gameRef.current.superiorLockCount,
        bossActive: bossHud.active,
        bossHp: bossHud.hp,
        bossMaxHp: bossHud.maxHp,
        bossDefeated: bossHud.defeated,
        freezeUsesRemaining,
        moverDerailsRemaining,
        moverBandsRemaining,
        pushMode,
        creepPercent,
        ballCount,
        pickupPresent,
        onBankAndContinue: handleBankAndContinue,
        pushBonusSoFar,
        goals,
        ballsInPlay,
        gameMessage,
        onUseAbility: handleUseAbility,
        abilityTimers,
        armedAbility,
        selectedFenceTypeId,
        fenceSlotIds,
        onSelectFenceType: handleSelectFenceType,
        guardrailSpent,
        toolbox: toolboxSnapshot,
        pairTurn,
        onPassTurn: handlePassTurn,
      });
    }
  }, [toolboxSnapshot, pairTurn, handlePassTurn, cutCount, completedCuts, remainingPercent, pushMode, creepPercent, ballCount, pickupPresent, handleBankAndContinue, pushBonusSoFar, goals, ballsInPlay, handleUseAbility, onGameStateChange, lockedBallsCount, freezeUsesRemaining, moverDerailsRemaining, moverBandsRemaining, bossHud, abilityTimers, armedAbility, gameMessage, selectedFenceTypeId, fenceSlotIds, handleSelectFenceType, guardrailSpent]);

  const handlePushYourLuck = useCallback(() => {
    const game = gameRef.current;
    game.pushMode = "pushing";
    setPushMode("pushing");
  }, []);

  useEffect(() => {
    if (pushMode !== "pushing") return;
    const game = gameRef.current;
    game.lastTime = 0;
    game.accumulator = 0;
    startGameLoop(game);
  }, [pushMode]);

  // First time you finish a map having locked NOTHING, teach how locks work
  // before the bank / push-your-luck choice. The modal renders over the push
  // prompt (which is already mounted + paused); dismissing it reveals the choice.
  useEffect(() => {
    if (pushMode !== "prompt") { setLockExplainerOpen(false); return; }
    let seen = false;
    try { seen = localStorage.getItem("devend_lock_tutorial_seen") === "1"; } catch { /* private mode */ }
    if (!madeLockThisMapRef.current && !seen) setLockExplainerOpen(true);
  }, [pushMode]);

  useEffect(() => {
    const updateCanvasPosition = () => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      // The tutorial overlay renders `absolute inset-0` INSIDE this container, so
      // it shares the container's coordinate space (and any page-transition
      // transform). Give it the ACTUAL board box relative to the container's
      // top-left: the board is letterboxed inside the container and pushed down
      // by the reserved top-UI band (computeBoardRect). game.boardRect is in
      // physical px; convert to the container's CSS px with its CSS/phys ratio.
      const game = gameRef.current;
      const br = game?.boardRect;
      const ss = game?.screenSize;
      if (br && ss && ss.width > 0 && ss.height > 0 && br.width > 0) {
        const kx = rect.width / ss.width;   // physical -> CSS
        const ky = rect.height / ss.height;
        setCanvasOffsetLeft(br.left * kx);
        setCanvasOffsetTop(br.top * ky);
        setCanvasCssWidth(br.width * kx);
        setCanvasCssHeight(br.height * ky);
      } else {
        setCanvasOffsetTop(0);
        setCanvasOffsetLeft(0);
        setCanvasCssWidth(rect.width);
        setCanvasCssHeight(rect.height);
      }
    };
    updateCanvasPosition();
    window.addEventListener("resize", updateCanvasPosition);
    // Re-read a few times while the board settles (it is computed after mount,
    // and its size/offset only stabilises once the container has its final box).
    const timeouts = [100, 300, 600, 1000].map(ms => setTimeout(updateCanvasPosition, ms));
    // The container also changes size without a window resize (the bottom
    // stack grows when an ability is banked), and the overlays on the
    // interface canvas are placed from its box, so they follow it.
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateCanvasPosition) : null;
    if (observer && containerRef.current) observer.observe(containerRef.current);
    return () => {
      window.removeEventListener("resize", updateCanvasPosition);
      timeouts.forEach(clearTimeout);
      observer?.disconnect();
    };
  }, []);

  // The board overlays' frame of reference on the interface canvas.
  const origin = { x: containerBox.x, y: containerBox.y };
  const size = { width: containerBox.width, height: containerBox.height };
  // What the armed ability is waiting for. Keyed on the KIND, not left as the
  // magnet's line: three abilities arm this way and telling a descope player
  // to attract balls is worse than saying nothing. The rubber band is left out
  // on purpose - its own overlay carries a header, and two prompts collide.
  const armedDef = armedAbility ? getAbility(armedAbility) : undefined;
  const armedPrompt = armedDef && armedDef.kind !== 'rubberBand'
    ? {
      text: t(`abilityInfo.armed.${armedDef.kind}`, { defaultValue: t('abilityInfo.armed.fallback') }),
      color: armedDef.color ?? '#b98cff',
    }
    : null;

  return (
    // `touch-none` on the whole play region, not only on the canvas inside it.
    // A browser decides what a touch IS at touchdown, from the element under
    // the finger at that moment, and never reassigns it: with the canvas set to
    // `none` and everything around it inheriting the root's `pan-x pan-y`, a
    // fence begun on the margin or the HUD and swiped onto the board was a page
    // pan for its whole life and never reached the game. Reported as "start
    // creating a fence from outside of the gameboard, then swipe into it".
    //
    // Safe to widen because nothing in this subtree scrolls - the bars that do
    // live in GameScreen's fixed stack, outside it. The zoom guard covers the
    // rest of the screen with a handler, since `touch-action` intersects down
    // the tree and could not make the one exception the slot bar needs.
    <div className={`flex flex-col w-full h-full touch-none ${isShaking ? "animate-shake" : ""}`}>
      {/* Only the board's own canvases are DOM. Everything drawn over or around
          the board is on the interface canvas (CANVAS_UI_PLAN.md), positioned
          from this container's box on screen. */}
      <div ref={containerRef} className="flex-1 min-h-0 relative overflow-visible" style={{ height: "70%" }}>
        <canvas key={useFallback2d ? '2d' : glKind} ref={canvasRef} data-board-canvas="" data-board-renderer={useFallback2d ? '2d' : glKind} className="absolute inset-0 touch-none cursor-crosshair" style={{ zIndex: 2 }} />
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 pointer-events-none"
          style={{ zIndex: 3, opacity: 1 }}
        />
      </div>

      <div className="flex-shrink-0 px-4 py-3 flex justify-center items-center" style={{ minHeight: "15%" }} />

      {/* Under the play screen's HUD (z 10), as the DOM's board overlays sat
          under its bars. The page lock is the play layer's to set. */}
      <CanvasLayer id="board" z={5} lock={false}>
        {/* Every map opens behind this: the board's stand-in while it loads,
            then the scan-line reveal; the map is held still until it ends. */}
        {!revealed && (
          <BoardBoot ready={revealReady} runStart={runStartIntro} accentColor={accentColor}
            frame={boardFrameCss} origin={origin} levelNumber={levelNumber} onRevealed={handleRevealed} />
        )}
        {/* Full-map gravity, shouted once the board is live and before it moves. */}
        {stinger && <GravityStinger frame={boardFrameCss} origin={origin} onDone={handleStingerDone} />}
        {/* The map clock, on the board's own frame where the eyes already are. */}
        <DeadlineFrame
          frame={revealed ? boardFrameCss : null}
          secondsLeft={deadlineSecondsLeft}
          limit={deadlineLimit}
          origin={origin}
        />
        {/* The end-of-map debrief: what scored, boxed and tagged, until the board shatters. */}
        {debriefView && (() => {
          const f = boardFrameCss;
          const bounds = f
            ? { x: f.left + f.frame, y: f.top + f.frame, w: f.width - f.frame * 2, h: f.height - f.frame * 2 }
            : { x: canvasOffsetLeft, y: canvasOffsetTop, w: canvasCssWidth, h: canvasCssHeight };
          return (
            <ScoreDebrief debrief={debriefView.debrief} delayMs={debriefView.delayMs} hold={debriefView.hold}
              accentColor={accentColor} origin={origin} bounds={bounds}
              canvasWidth={canvasCssWidth} canvasHeight={canvasCssHeight}
              canvasOffsetLeft={canvasOffsetLeft} canvasOffsetTop={canvasOffsetTop} />
          );
        })()}
        {/* Development builds: the board's size and scale, top right of the
            container (the only text that was still DOM). */}
        {process.env.NODE_ENV === "development" && (
          <BoardSizeReadout origin={origin} width={containerBox.width}
            boardWidth={debugInfo.boardWidth} boardHeight={debugInfo.boardHeight} scale={debugInfo.scale} />
        )}
        {/* Frame-timing HUD, off the board's canvas so it costs the renderer
            nothing and can never land inside the render time it reports. */}
        <PerfOverlay visible={showPerfOverlay || perfHudPersisted} origin={origin} />
        {/* Admin: what the input layer did with each touch (lib/touchTrace). */}
        <TouchTraceOverlay visible={touchTraceOn} origin={origin} height={containerBox.height} />
        <BoardToasts
          origin={origin}
          width={containerBox.width}
          height={containerBox.height}
          boardTopPct={debugInfo.boardTopPct}
          chestToast={chestToast}
          beatBanner={beatBanner}
          abilityIconFx={abilityIconFx}
          armedPrompt={armedPrompt}
          bonusPulseKey={bonusPulseKey}
          screenFlash={screenFlash}
          boardFrame={boardFrameCss}
        />
        {tutorialMode && tutorialStep !== "completed" && !tutorialCutMade && revealed && (
          <InteractiveTutorialOverlay
            tutorialStep={tutorialStep}
            isPlayerDragging={isPlayerDragging}
            canvasWidth={canvasCssWidth}
            canvasHeight={canvasCssHeight}
            canvasOffsetTop={canvasOffsetTop}
            canvasOffsetLeft={canvasOffsetLeft}
            origin={origin}
          />
        )}
        {armedAbility === 'rubberBand' && revealed && (
          <RubberBandOverlay
            canvasWidth={canvasCssWidth}
            canvasHeight={canvasCssHeight}
            canvasOffsetTop={canvasOffsetTop}
            canvasOffsetLeft={canvasOffsetLeft}
            origin={origin}
            size={size}
            targets={(() => {
              const g = gameRef.current;
              const out: BandTarget[] = [];
              for (const b of g.balls) {
                if (b.state !== 'active') continue;
                out.push({ x: b.position.x, y: b.position.y, radius: b.radius, kind: 'ball' });
              }
              // Destructibles are highlighted from the SAME centroid the effect
              // tests, so the ring can never promise a smash the release does
              // not deliver.
              for (const d of g.destructibles) {
                if (d.destroyed) continue;
                const poly = d.obstaclePolygon ?? d.mirrorPolygon;
                if (!poly) continue;
                const c = polygonCentroid(poly);
                out.push({ x: c.x, y: c.y, radius: 22, kind: 'object' });
              }
              return out;
            })()}
            onFire={handleBandFire}
            onCancel={handleBandCancel}
          />
        )}

        {/* The plunger. Board-aligned and mounted only while a cup is loaded,
            which is also exactly while the board is held. */}
        {pendingLaunch && revealed && (() => {
          const game = gameRef.current;
          const loaded = pendingLaunch.ballIds
            .map(id => game.balls.find(b => b.id === id))
            .filter((b): b is NonNullable<typeof b> => !!b);
          // The ball at the muzzle is the one the preview follows, and since
          // the shot has no fan any more it is speaking for all of them: every
          // ball in the barrel leaves along this same line (physics/launcher).
          const ball = loaded[0];
          if (!ball) return null;
          return (
            <LaunchOverlay
              canvasWidth={canvasCssWidth}
              canvasHeight={canvasCssHeight}
              canvasOffsetTop={canvasOffsetTop}
              canvasOffsetLeft={canvasOffsetLeft}
              origin={origin}
              size={size}
              ballPosition={ball.position}
              loadedCount={loaded.length}
              inner={pendingLaunch.inner}
              angle={pendingLaunch.angle}
              facing={pendingLaunch.facing}
              // A run's first launcher gets the pull-and-release hand (lib/launcherHand.ts).
              hint={!launcherHandSeen()}
              onHintDone={markLauncherHandSeen}
              predict={(aim: LaunchAim) => {
                // The SAME predictor the Scrum Master preview uses, fed the
                // velocity the ball is actually about to get. A hand-rolled ray
                // per bounce would draw a line the ball never takes, and this
                // one already knows about movers, gravity and the other balls.
                const speed = (ball.baseSpeed || 250) * aim.power;
                const v = { x: aim.direction.x * speed, y: aim.direction.y * speed };
                return computeBallTrajectory(
                  ball.position, v, game.walls, 3, ball.radius,
                  game.obstaclePolygons, [], game.creepFactor || 1,
                );
              }}
              onFire={(aim: LaunchAim) => {
                fireLauncher(game, pendingLaunch, aim);
                // Re-read rather than clearing: a map with two cups arms the
                // next one instead of starting while a ball is still asleep.
                setPendingLaunch(pendingLauncher(game));
              }}
            />
          );
        })()}
        {/* The same hand, aimed at a circuit's terminals. */}
        {circuitHint && revealed && !tutorialMode && (
          <InteractiveTutorialOverlay
            tutorialStep="showingHint"
            isPlayerDragging={isPlayerDragging}
            canvasWidth={canvasCssWidth}
            canvasHeight={canvasCssHeight}
            canvasOffsetTop={canvasOffsetTop}
            canvasOffsetLeft={canvasOffsetLeft}
            origin={origin}
            gesture={(() => {
              const g = circuitHintGesture(circuitHint, BOARD_WIDTH);
              const sx = (wx: number) => canvasOffsetLeft + (wx / BOARD_WIDTH) * canvasCssWidth;
              const sy = (wy: number) => canvasOffsetTop + (wy / BOARD_HEIGHT) * canvasCssHeight;
              return { fromX: sx(g.from.x), fromY: sy(g.from.y), toX: sx(g.to.x), toY: sy(g.to.y) };
            })()}
          />
        )}
      </CanvasLayer>

      {/* Over the HUD: these halt the map and ask for a decision. */}
      <CanvasLayer id="board-modal" z={20} lock={false}>
        <UiFrame box={playFrame ?? windowBox()}>
          {/* The push prompt halts the world on BOTH devices, so both see it; only
              the host may answer it. A guest that could also answer would settle a
              question about one run twice, and the two answers can differ. */}
          {pushMode === "prompt" && clearedPercent !== null && !isPairGuest && (
            <PushYourLuckOverlay
              remainingPercent={clearedPercent}
              thresholdPercent={level.sizeThreshold}
              basePoints={level.points}
              onBank={handleBankAndContinue}
              onPush={handlePushYourLuck}
            />
          )}
          {/* ...and the guest is told who is deciding, rather than left looking at
              a stopped board with nothing to say why. */}
          {pushMode === "prompt" && clearedPercent !== null && isPairGuest && (
            <PairGuestGate what="pushing" remoteName={pairPartnerName ?? t("pair.partner")} />
          )}

          {/* One-time lock explainer, over the push prompt, on the first zero-lock finish. */}
          {lockExplainerOpen && !noCards && (
            <LockExplainerModal
              onClose={() => {
                try { localStorage.setItem("devend_lock_tutorial_seen", "1"); } catch { /* private mode */ }
                setLockExplainerOpen(false);
              }}
            />
          )}
        </UiFrame>
      </CanvasLayer>
    </div>
  );
}
