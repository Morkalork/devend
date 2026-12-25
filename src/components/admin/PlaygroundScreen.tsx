import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ModifierInput } from '@/components/admin/ModifierInput';
import { getBallLook, setBallLook, type BallLook } from '@/lib/ballLook';
import { getLightLook, setLightLook, underReach } from '@/lib/lightLook';
import { motion, AnimatePresence } from 'framer-motion';
import { stepLevelIndex } from '@/lib/levelStep';
import { SlidersHorizontal, RotateCcw, X, Layers, Save, Check, AlertCircle, ChevronLeft, ChevronRight, Circle, Plus, Trash2, Pencil } from 'lucide-react';
import yaml from 'js-yaml';
import { spliceYamlEntry } from '@/lib/yamlSplice';
import { GameScreen } from '@/components/game/GameScreen';
import { getAllBugs } from '@/lib/bugs';
import { requestBugSpawn } from '@/lib/physics/bugs';
import type { GameStateInfo } from '@/components/game/GameCanvas';
import { getAllAbilities, loadAbilities } from '@/lib/abilities';
import { getAllFenceTypes, loadFenceTypes, STANDARD_FENCE_ID } from '@/lib/fences';
import { GameModifiers, useActiveModifiers } from '@/hooks/useActiveModifiers';
import { useBottomBarsHeight } from '@/hooks/useBottomBarsHeight';
import { uiCovers } from '@/ui/hitGate';
import { useColorProgression } from '@/hooks/useColorProgression';
import { AreaKind, ColoredArea, LevelConfig, LevelData, LevelEntity, BallConfig, WallRectEntity, WallCircleEntity, WallPolygonEntity } from '@/types/level';
import { makeColoredArea } from '@/lib/coloredAreas';
import { BallTypeDef, BALL_FINISHES, BALL_PATTERNS, getAllBallTypes, getBallType, getGuestBallTypes, loadBallTypes, selectBallTypesForMap } from '@/lib/ballTypes';
import { getActiveRuleSet, setActiveRuleSet } from '@/lib/cardRules';
import { RUNG_IDS, RUNG_META, ROSTER_MAX, defaultRoster, setActiveRoster, type Roster, type RungRank } from '@/lib/roster';
import { LevelPanel } from './LevelPanel';
import { EntityPanel } from './EntityPanel';
import { isLockDebugEnabled, setLockDebugEnabled } from '@/lib/lockDiagnostics';
import {
  getDebugMutatorOverride, setDebugMutatorOverride,
  getDebugBugOverride, setDebugBugOverride,
  getForcedTiltsOverride, setForcedTiltsOverride,
} from '@/lib/devFlags';
import { getMapMutators } from '@/lib/mapMutators';
import { isPerfHudEnabled, setPerfHudEnabled, isStaticBgEnabled, setStaticBgEnabled } from '@/lib/rendering/perfStats';
import { saveMapYaml, mapSaveMessage, promptForMapSecret, mapEditSecret, gitBlobSha, type MapSaveFailure } from '@/lib/mapSave';

interface PlaygroundScreenProps {
  onBack: () => void;
  accentColor?: string;
}

// ─── Modifier metadata ────────────────────────────────────────────────────────

type ModifierMeta = {
  label: string;
  kind: 'multiplicative' | 'additive';
  step: number;
  min: number;
  defaultValue: number;
  description: string;
};

const MODIFIER_META: Record<keyof GameModifiers, ModifierMeta> = {
  ballSpeedMultiplier:              { label: 'Ball Speed',             kind: 'multiplicative', step: 0.05, min: 0.1,  defaultValue: 1,    description: 'Multiplies ball movement speed (< 1 = slower)' },
  ballSizeMultiplier:               { label: 'Ball Size',              kind: 'multiplicative', step: 0.05, min: 0.1,  defaultValue: 1,    description: 'Multiplies ball radius (< 1 = smaller)' },
  fenceGenerationSpeedMultiplier:   { label: 'Fence Gen Speed',        kind: 'multiplicative', step: 0.05, min: 0.1,  defaultValue: 1,    description: 'Multiplies how fast fences grow (> 1 = faster)' },
  scoreMultiplier:                  { label: 'Score (OT) Mult.',       kind: 'multiplicative', step: 0.05, min: 0.1,  defaultValue: 1,    description: 'Multiplies overtime hours earned per map' },
  instantFencesPerMap:              { label: 'Instant Fences',         kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Fences that generate instantly at map start' },
  additionalConcurrentFences:       { label: 'Extra Concurrent',       kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Additional fences that can grow simultaneously' },
  toolboxExtraCount:                { label: 'Toolbox +N',             kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Contingency Budget: N more of every tool a toolbox map hands out (TOOLBOX_PLAN.md)' },
  bentFenceBends:                   { label: 'Bent Fence Corners',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Bent fences (#66): corners a drawn cut may keep. 0 = straight cuts only' },
  parBonus:                         { label: 'Par Bonus',              kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Padded Estimate: extra fences added to each map par (whole numbers)' },
  underParBonusMultiplier:          { label: 'Under-Par Bonus x',      kind: 'multiplicative', step: 0.25, min: 0.25, defaultValue: 1,    description: 'Overdelivery: multiplies the under-par bonus, applied after its cap' },
  extraLives:                       { label: 'Extra Lives',            kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Extra lives granted immediately' },
  extraShopItems:                   { label: 'Extra Shop Slots',       kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Additional item slots in the upgrade shop' },
  shopRestockCount:                 { label: 'Shop Restocks',          kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Purchases per shop visit that refill their slot with a new offer' },
  extraAbilityOffers:               { label: 'Extra Ability Offers',   kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Extra ability retainers offered beside the shop\'s standing one' },
  freeAbilityPerStore:              { label: 'Free Ability Per Store', kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Removes the ability slot; grants a random ability on every store visit' },
  extraCertificateHours:          { label: 'Extra Cert. Hours',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Bonus Certificate Hours banked when the run ends' },
  microManagerPerLock:              { label: 'MicroManager/Lock',      kind: 'additive',       step: 0.01, min: 0,    defaultValue: 0,    description: 'Speed reduction per locked ball (0.01 = 1%, max 50%)' },
  fastestBallSlowPercent:           { label: 'Fastest Ball Slow %',    kind: 'additive',       step: 5,    min: 0,    defaultValue: 0,    description: 'Load Balancer: percent off the fastest ball type only' },
  ballPathPredictionBounces:        { label: 'Path Preview Bounces',   kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'SCRUM Master: bounces ahead to preview (0 = off)' },
  ballPathPredictionBalls:          { label: 'Path Preview Balls',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'SCRUM Master: fastest N balls to track (≥100 = all, 0 = off)' },
  shopDiscountMultiplier:           { label: 'Shop Discount',          kind: 'multiplicative', step: 0.05, min: 0.1,  defaultValue: 1,    description: 'Multiplies upgrade-shop prices (< 1 = cheaper)' },
  pushBonusMultiplier:              { label: 'Push Bonus Mult.',       kind: 'multiplicative', step: 0.25, min: 0.25, defaultValue: 1,    description: 'Multiplies push-your-luck chunk payouts' },
  startingCapturePercent:           { label: 'Starting Capture %',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Board starts with this % already captured (max 40)' },
  disablePushYourLuck:              { label: 'Disable Push Luck',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Bus Factor loadout: > 0 banks straight through, no push prompt' },
  ballFreezeDuration:               { label: 'Feature Freeze (s)',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Feature Freeze: seconds a tapped ball stays frozen (0 = off)' },
  freezeUsesPerMap:                 { label: 'Freeze Uses/Map',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Feature Freeze: tap-freezes allowed per map, refilled each map (0 = off)' },
  moverBrake:                       { label: 'Mover Brake',            kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Control Freak Junior: press and hold a mover to stop it where it is (0 = off)' },
  moverDrive:                       { label: 'Mover Drive Rate',       kind: 'additive',       step: 0.25, min: 0,    defaultValue: 0,    description: 'Control Freak Senior: drag a mover along its own rail, at up to this multiple of its patrol speed (0 = off)' },
  movingPads:                       { label: 'Moving Pad',             kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Moving Pad: every map gets the player\'s own pad patrolling a free row near the bottom (0 = off). Add Mover Drive to drag it' },
  moverDerailPerMap:                { label: 'Mover Derails/Map',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Control Freak Principal A: derails per map, refilled each map. Hold a mover against its end stop to break it (0 = off)' },
  moverBandPerMap:                  { label: 'Mover Bumper Snaps/Map', kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Control Freak Principal B: bumper snaps per map, refilled each map. Pull a mover off rest and release to fling what it hits (0 = off)' },
  slowOneBallFactor:                { label: 'Slow One Ball (x)',      kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Runtime Opt B: speed multiplier for one random ball each map (0 = off, 0.5 = half speed)' },
  freezePickups:                    { label: 'Freeze Pickups',         kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Cryo Protocol: >0 = pickup tokens never expire (iced over until claimed)' },
  ballFreezeCount:                  { label: 'Cascade Freeze (+balls)',kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Cascade Freeze: extra nearby balls frozen per tap (total = 1 + this)' },
  autoFreezeDuration:               { label: 'Cron Job (s)',           kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Cron Job: seconds an auto-frozen ball stays frozen, fired every 10s (0 = off)' },
  bugSquashChance:                  { label: 'Bug Squash (%)',         kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Bug Squash: percent chance a wall hit squashes the ball flat and sticks it (0 = off)' },
  bugSquashSeconds:                 { label: 'Bug Squash (s)',         kind: 'additive',       step: 0.5,  min: 0,    defaultValue: 0,    description: 'Bug Squash: seconds a squashed ball stays stuck to the wall' },
  extraContinues:                   { label: 'Extra Continues',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Extra per-run revives (runs start with none)' },
  overtimePerLock:                  { label: 'Overtime/Lock',          kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Severance Package: flat overtime hours added to the lock bonus per locked ball' },
  overtimePerSuperiorLock:          { label: 'Overtime/Superior Lock', kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Severance Package (Equity Package): extra flat overtime per Superior Lock, on top of Overtime/Lock' },
  fenceSpeedPerLock:                { label: 'Fence Speed/Lock',       kind: 'additive',       step: 0.01, min: 0,    defaultValue: 0,    description: 'Knowledge Transfer: fence-speed bonus per ball locked this map (0.04 = +4%)' },
  frozenLockBonus:                  { label: 'Frozen Lock Bonus',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Frozen Assets: extra lock-bonus multiplier when locking a frozen ball (1 = double)' },
  gravityLockBonus:                 { label: 'Gravity Lock Bonus',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Free Fall: extra lock-bonus multiplier for a ball locked under gravity, in a live well or on a gravity map (1 = double)' },
  gravityBendMultiplier:            { label: 'Gravity Bend',          kind: 'multiplicative', step: 0.05, min: 0,    defaultValue: 1,    description: 'Free Fall (Escape Velocity): how hard gravity bends your heading. Below 1 you fly straighter through wells and gravity maps' },
  simultaneousLockBonus:            { label: 'Simul. Lock Bonus',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Chain Reaction set: every lock pass counts as this many balls bigger for the trap multiplier' },
  freezeNoCooldown:                 { label: 'No Freeze Cooldown',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Absolute Zero set: >0 = balls can be re-frozen the moment they thaw' },
  fenceSpeedPerFence:               { label: 'Fence Speed/Fence',      kind: 'additive',       step: 0.01, min: 0,    defaultValue: 0,    description: 'Continuous Delivery: fence-speed bonus per fence completed this map (0.04 = +4%)' },
  fenceSpeedPerMapCleared:          { label: 'Fence Speed/Map Cleared', kind: 'additive',       step: 0.01, min: 0,    defaultValue: 0,    description: 'Warm Cache: fence-speed bonus per map cleared this run (0.10 = +10%; capped)' },
  underParInstantFence:             { label: 'Under-Par Carry',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Clean Release: instant fences granted on the next map after an under-par finish' },
  winRequiresSplitLocks:            { label: 'Run: split-lock win',   kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Locks demanded on EACH side of every eligible map, on top of its own win' },
  bankedSlowPerStep:                 { label: 'Banked Slow/step',       kind: 'additive',       step: 0.01, min: 0,    defaultValue: 0,    description: 'War Chest: ball-speed reduction per 13h banked at map start (max 8%)' },
  spaceBonusMultiplier:             { label: 'Space Bonus Mult.',      kind: 'multiplicative', step: 0.5,  min: 0.5,  defaultValue: 1,    description: 'Tech Evangelist: multiplies the space-optimization bonus payout' },
  overtimeCapBonus:                 { label: 'Overtime Cap +',         kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Stock Options capstone: raises the per-map overtime cap' },
  freeCheapestOffer:                { label: 'Free Cheapest Offer',    kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Company Card capstone: >0 = the cheapest shop offer is free' },
  wallShieldsPerMap:                { label: 'Fence Shields/Map',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Second Wind capstone: fence hits absorbed per map without losing a life' },
  fenceGraceMs:                     { label: 'Fence Grace (ms)',       kind: 'additive',       step: 250,  min: 0,    defaultValue: 0,    description: 'Ghost Protocol capstone: growing fences ignore ball hits for their first N ms' },
  shipEarlySecondsPerBall:          { label: 'Ship Early +s/Ball',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Deadline Extension: extra seconds per ball added to every Ship Early window' },
  scopeCreepImmediate:              { label: 'Creep Immediate',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Hard Deadline rung: >0 = Scope Creep surges start at second 0 (no grace window)' },
  runwayInstantFenceAt:             { label: 'Runway Fence @h',        kind: 'additive',       step: 25,   min: 0,    defaultValue: 0,    description: 'Runway: bank threshold granting +1 instant fence per map while met (0 = off)' },
  runwayConcurrentFenceAt:          { label: 'Runway Concurrent @h',   kind: 'additive',       step: 25,   min: 0,    defaultValue: 0,    description: 'Runway: bank threshold granting +1 concurrent fence while met (0 = off)' },
  runwayFreezeAt:                   { label: 'Runway Freeze @h',       kind: 'additive',       step: 25,   min: 0,    defaultValue: 0,    description: 'Runway: bank threshold granting a 2s tap-freeze while met (0 = off)' },
  spendInstantFencePerChunk:        { label: 'Spend Fence/Chunk',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Budget Cycle: instant fences on the next map per 15h spent in one shop visit' },
  spendFenceSpeedPerChunk:          { label: 'Spend Fence Speed/Chunk',kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Budget Cycle: fence-speed bonus on the next map per 15h spent (0.05 = +5%)' },
  spendCapturePerChunk:             { label: 'Spend Capture/Chunk',    kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Budget Cycle (Retained Earnings): next-map board pre-capture per 15h spent (0.05 = +5%)' },
  spendChunkCapBonus:               { label: 'Spend Chunk Cap +',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Budget Cycle (Leveraged Buyout): raises the per-visit chunk ceiling above 3' },
  shipEarlyBonusMultiplier:         { label: 'Ship Early Mult.',       kind: 'multiplicative', step: 0.5,  min: 0.5,  defaultValue: 1,    description: 'Multiplies the Ship Early payout' },
  lockThresholdBonus:               { label: 'Lock Threshold +%',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Code Review: percentage points added to the lock threshold (pockets slightly over the limit still lock)' },
  spawnFreezeSeconds:               { label: 'Spawn Freeze (s)',       kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Cold Boot: seconds every ball stays frozen at map start' },
  openingSlowSeconds:               { label: 'Opening Slow (s)',       kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Reliability: seconds balls move at 70% speed at the start of every map' },
  fenceHeadStart:                   { label: 'Fence Head Start',       kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Platform: fraction of every fence already built when it starts (0.12 = 12%)' },
  shopInterestPercent:              { label: 'Store Interest (%)',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Procurement: percent of banked hours paid on arriving at every store (capped at 10h)' },
  lockStunSeconds:                  { label: 'Lock Stun (s)',          kind: 'additive',       step: 0.5,  min: 0,    defaultValue: 0,    description: 'Containment: seconds the nearest free ball is held still after every lock' },
  iceFreezeSeconds:                 { label: 'Ice Freeze (s)',         kind: 'additive',       step: 0.5,  min: 0,    defaultValue: 0,    description: 'Permafrost: seconds a ball is frozen when an Ice fence slows it' },
  freezeUsesPerLock:                { label: 'Freeze Taps per Lock',   kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Thaw Cycle: Feature Freeze taps handed back by every lock' },
  fastLockBonus:                    { label: 'Fast Lock Bonus',        kind: 'additive',       step: 0.5,  min: 0,    defaultValue: 0,    description: 'Afterburner: extra lock bonus for a ball locked at 1.05x its base speed or more (1 = double)' },
  guardrailExtraShields:            { label: 'Guardrail Extra Shields', kind: 'additive',      step: 1,    min: 0,    defaultValue: 0,    description: 'Crash Barrier: extra Guardrail shields every map' },
  fenceExtraHits:                   { label: 'Tripwire Extra Hits',    kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Tensioned Wire: extra touches a Tripwire survives' },
  slingExtraThrows:                 { label: 'Redeploy Extra Throws',   kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Hot Reload: extra throws a Redeploy fence has before it is spent' },
  breakpointsPerMap:                { label: 'Breakpoints / Map',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Breakpoint: tap empty board to set a trap; the first ball across it freezes for 3s' },
  stashPerMap:                      { label: 'Stash / Map',            kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Stash: the ability button remembers the balls; the next lost life puts them back instead' },
  refactorsPerMap:                  { label: 'Refactors / Map',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Refactor: hold a finished fence to delete it (not one bordering captured space)' },
  ballMerge:                        { label: 'Merge Conflict',         kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Merge Conflict: > 0 and two plain balls that collide fuse into one bigger, slower ball' },
  stickyTapsPerMap:                 { label: 'Sticky Wall Taps / Map', kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Rate Limiter: tap a wall to make a stretch sticky for 2s; the next ball to hit it stops for 3s' },
  startFrozenBalls:                 { label: 'Start Frozen Balls',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Cold Storage: balls (fastest first) that start every map frozen for 12s' },
  scoreBonusPerMissingLife:         { label: 'Desperation Bonus',      kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Growth: extra overtime per life below 3 at map start (0.15 = +15% each)' },
  shardBombsPerMap:                 { label: 'Shard Bombs / Map',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Chaos Engineering, Game Day: every map with shards has at least this many shard bombs, topped up after the chance rolls. Applies when a map is dealt' },
  shardBombChanceBonus:             { label: 'Shard Bomb Chance +',    kind: 'additive',       step: 0.1,  min: 0,    defaultValue: 0,    description: 'Extra chance a brittle shard carries a bomb, on top of the map\'s own (which is 0 before level 17); 1 = every shard on any map. Applies when a map is dealt' },
  pickupChanceBonus:                { label: 'Pickup Chance +',        kind: 'additive',       step: 0.03, min: 0,    defaultValue: 0,    description: 'Benefits Package: extra pickup-token spawn chance per roll (0.03 = +3 points; only where pickups are enabled)' },
  pickupPayoutLevel:                { label: 'Pickup Payout Lvl',      kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Total Compensation: +1h/+1s per level on token payouts, split balls 5% slower per level; level 3 = Fork splits into three' },
  destructibleHitsReduction:        { label: 'Destr. Hits -',        kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Breaking Change: destructibles need this many fewer hits to break (never below 1)' },
  startingOvertime:                 { label: 'Starting Overtime',    kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Signing Bonus: overtime hours already banked when a run starts' },
  storeLockRelief:                  { label: 'Store Lock Relief',    kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Corporate Card: 1 = shop never asks for more than one lock, 2 = it never asks at all' },
  breakMultiplierBonus:             { label: 'Demolition Mult +',    kind: 'additive',       step: 0.05, min: 0,    defaultValue: 0,    description: 'Write-Off: added to the x1.15 per-smash demolition multiplier' },
  smashKeepsLockMultiplier:         { label: 'Smash Keeps Lock',     kind: 'additive',       step: 1,    min: 0,    defaultValue: 0,    description: 'Blameless Postmortem: >0 = smashing a mirror/mover does not cost the ball its lock multiplier' },
};

const MULTIPLICATIVE_KEYS = Object.entries(MODIFIER_META)
  .filter(([, m]) => m.kind === 'multiplicative')
  .map(([k]) => k as keyof GameModifiers);

const ADDITIVE_KEYS = Object.entries(MODIFIER_META)
  .filter(([, m]) => m.kind === 'additive')
  .map(([k]) => k as keyof GameModifiers);

// ─── Helpers ──────────────────────────────────────────────────────────────────

type ModifierValues = Partial<Record<keyof GameModifiers, number>>;

function isDefaultValue(key: keyof GameModifiers, value: number): boolean {
  return value === MODIFIER_META[key].defaultValue;
}

function countActive(values: ModifierValues): number {
  return Object.entries(values).filter(
    ([k, v]) => v !== undefined && !isDefaultValue(k as keyof GameModifiers, v)
  ).length;
}

function toBonuses(values: ModifierValues): Partial<Record<keyof GameModifiers, number>> | undefined {
  const result: Partial<Record<keyof GameModifiers, number>> = {};
  for (const [k, v] of Object.entries(values)) {
    const key = k as keyof GameModifiers;
    if (v !== undefined && !isDefaultValue(key, v)) result[key] = v;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

// ─── Default playground level ─────────────────────────────────────────────────

const PLAYGROUND_LEVEL: LevelConfig = {
  id: 'playground',
  level: 1,
  sizeThreshold: 5,
  points: 5,   // what every shipped map pays; was 100, stale since before the deflation
  balls: [
    { id: 'test-1', initialSpeed: 80, topSpeed: 80, color: 'ff4444' },
    { id: 'test-2', initialSpeed: 70, topSpeed: 70, color: '4488ff' },
    { id: 'test-3', initialSpeed: 60, topSpeed: 60, color: '44ff44' },
  ],
};

// ─── Component ────────────────────────────────────────────────────────────────


/**
 * The Playground's own DOM controls live UNDER the interface canvas (z 30,
 * below the canvas's 40), so a popup or modal the game draws, the control
 * row's menu with its sound and tuning entries or a fence explainer, is drawn
 * over them rather than having a dev button sit on top of it. The canvas lets
 * pointers through (hitGate.ts), so a tap on a popup item still lands on the
 * DOM control beneath it: this swallows that tap, in the capture phase, when
 * the interface has something interactive at that point. The interface's own
 * listener on the page root still sees it, and the popup item fires alone.
 */
const DEV_CONTROL_Z = 30;
function swallowTapOwnedByUi(e: React.MouseEvent): void {
  if (uiCovers(e.clientX, e.clientY)) {
    e.stopPropagation();
  }
}

export function PlaygroundScreen({ onBack, accentColor = '#00ff88' }: PlaygroundScreenProps) {
  // `applied` drives the game — only changes on Apply / Reset
  const [applied, setApplied] = useState<ModifierValues>({});
  // `draft` is live editing state inside the modal
  const [draft, setDraft] = useState<ModifierValues>({});
  const [gameKey, setGameKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  // Knob search. Seventy-odd rows on a phone is a scroll, not a list; typing
  // "squash" should be enough to find Bug Squash.
  const [modFilter, setModFilter] = useState('');

  // Level picker
  const [allLevels, setAllLevels] = useState<LevelConfig[]>([]);
  // The maps from before the brick pivot (public/maps-archive.yml), listed in
  // the picker to be tried again. They are not on the ladder and never saved
  // from here: `fromArchive` says the open map is one of them, which matters
  // because the two files reuse ids (both have a level-1).
  const [archiveLevels, setArchiveLevels] = useState<LevelConfig[]>([]);
  const [fromArchive, setFromArchive] = useState(false);
  const [selectedLevel, setSelectedLevel] = useState<LevelConfig | null>(null);
  const [levelPickerOpen, setLevelPickerOpen] = useState(false);

  // Ball picker — explicit ball-type override for trying balls out.
  // null = no override (use the level's default selection); [] = explicitly no
  // balls; non-empty = exactly those balls.
  const [ballCatalog, setBallCatalog] = useState<BallTypeDef[]>(getAllBallTypes());
  const [ballTypeIds, setBallTypeIds] = useState<string[] | null>(null);
  // The guest (GUEST_BALLS_PLAN.md): null plays the map's own, '' deals none,
  // an id deals that guest on any map, so each can be watched where it was
  // never authored.
  const [guestOverride, setGuestOverride] = useState<string | null>(null);
  const [ballPickerOpen, setBallPickerOpen] = useState(false);
  // The roster editor (BALL_TREE_PLAN.md): while on, the board plays the tree
  // rule set and spawns THIS roster, so a tester can walk onto any map with
  // any build. The ball picker above still wins when it is set, as in initGame.
  const [rosterOn, setRosterOn] = useState(false);
  const [roster, setRoster] = useState<Roster>(defaultRoster);
  const [rosterOpen, setRosterOpen] = useState(false);
  // The roster reaches the game through the module state initGame reads; the
  // rule set it was opened under comes back when the editor is switched off
  // or the Playground is left, so a run started afterwards is not a tree run
  // by accident.
  useEffect(() => {
    if (!rosterOn) return;
    const previous = getActiveRuleSet();
    setActiveRuleSet('tree');
    setActiveRoster(roster);
    setGameKey(k => k + 1);
    return () => {
      setActiveRuleSet(previous);
    };
  }, [rosterOn, roster]);

  /** The phone's version of the floating toolbar: one button, one sheet. */
  const [devMenuOpen, setDevMenuOpen] = useState(false);
  const [showBallSpeeds, setShowBallSpeeds] = useState(false);
  const [showPerfOverlay, setShowPerfOverlay] = useState(isPerfHudEnabled);
  const [lockDebug, setLockDebug] = useState(isLockDebugEnabled);
  const [ballLook, setBallLookState] = useState(getBallLook);
  const [lightLook, setLightLookState] = useState(getLightLook);
  const [staticBg, setStaticBg] = useState(isStaticBgEnabled);
  // The URL dev flags as controls (CLAUDE.md, "Admin must be able to test it").
  // Session-scoped: see devFlags.ts for why these are not persisted.
  const [forcedMutator, setForcedMutator] = useState(getDebugMutatorOverride);
  const [forcedBug, setForcedBug] = useState(getDebugBugOverride);
  const [forceTilts, setForceTilts] = useState(getForcedTiltsOverride);
  // Dev: on clear, play the desaturation drain then freeze on the drained frame;
  // click the board to reload. `frozen` arms the click-to-reload catcher.
  const [freezeOnClear, setFreezeOnClear] = useState(false);
  const [frozen, setFrozen] = useState(false);
  // Chest-earned ability charges (#38). In the real game these live in the run
  // session; the Playground keeps its own local inventory so smashing a chest
  // banks a charge and the ability bar shows up here too.
  const [abilityCharges, setAbilityCharges] = useState<Record<string, number>>({});
  // Direct-fire ability tester: capture the live fire callback GameCanvas exposes
  // via GameStateInfo, so the test panel can trigger any ability on demand.
  const abilityFireRef = useRef<((id: string) => void) | undefined>(undefined);
  const [abilitiesReady, setAbilitiesReady] = useState(false);
  // Every fence type in the catalogue, held as state so a fences.yml reload
  // below re-renders the bar with it.
  const [fenceCatalog, setFenceCatalog] = useState(() => getAllFenceTypes());
  // Mobile: the level-edit sidebar is a slide-in drawer (on desktop it's a
  // static side column). `editorOpen` toggles the drawer on small screens.
  const [editorOpen, setEditorOpen] = useState(false);

  // The map.yml source as fetched, kept so a save can splice one level back in
  // rather than re-dumping the document and deleting every comment in it.
  const rawMapYaml = useRef<string | null>(null);

  useEffect(() => {
    fetch('/map.yml')
      .then(r => r.text())
      .then(text => {
        rawMapYaml.current = text;
        const data = yaml.load(text) as LevelData;
        // Migrated maps have no `balls` array (the game derives them). Normalise
        // so the legacy entity/ball editor panels don't choke on `undefined`.
        if (data?.levels) {
          const levels = data.levels.map(l => ({ ...l, balls: l.balls ?? [] }));
          setAllLevels(levels);
          // Open ON the first level rather than on the blank sandbox. The
          // sandbox was the default, so the Level button had nothing to name
          // until you pressed next: reported twice as "the label only shows
          // after switching map". It is still one tap away, as the picker's
          // "Playground default" row.
          if (levels.length > 0) setSelectedLevel(prev => prev ?? levels[0]);
        }
      })
      .catch(() => {/* silently ignore */});
    // The archive, for the picker's second list. Missing is fine: no list.
    fetch('/maps-archive.yml')
      .then(r => r.text())
      .then(text => {
        const data = yaml.load(text) as LevelData;
        if (data?.levels) setArchiveLevels(data.levels.map(l => ({ ...l, balls: l.balls ?? [] })));
      })
      .catch(() => {/* no archive: the picker shows the ladder alone */});
    // Load the ball catalogue (balls.yml) so the picker lists the latest types,
    // then restart so the running game reflects the loaded catalogue.
    loadBallTypes().then(() => { setBallCatalog([...getAllBallTypes()]); setGameKey(k => k + 1); });
    // Pick up abilities.yml edits too, so the tester lists the latest catalogue.
    loadAbilities().then(() => setGameKey(k => k + 1));
    // And fences.yml, so the slot bar below lists every type as authored.
    loadFenceTypes().then(() => { setFenceCatalog([...getAllFenceTypes()]); setGameKey(k => k + 1); });
  }, []);

  // The level the game is running (base for the ball override below).
  const baseLevel = selectedLevel ?? PLAYGROUND_LEVEL;

  /**
   * What the Level button says.
   *
   * Two things had to change for this to read correctly on open. The no-level
   * toolbar had the word "Level" hard-coded, so it could not name anything; and
   * the Playground started on the synthetic sandbox, so there was nothing to
   * name. It now opens on a real level and both toolbars share this label, so
   * the button states the map from the first frame. "Sandbox" is left for when
   * the blank tester is chosen on purpose.
   */
  const levelLabel = selectedLevel
    ? `${fromArchive ? 'Archive ' : ''}L${selectedLevel.level}: ${selectedLevel.id}`
    : 'Sandbox';

  // The balls the game spawns by default for this level - what the picker shows
  // when there's no explicit override yet, so adding appends instead of
  // replacing.
  //
  // An authored `ballTypeIds` WINS, exactly as it does in initGame. This read
  // the selector unconditionally, so a map that pins its roster was tested here
  // against a roster it can never deal: level 12 pins two plain balls and the
  // Playground dealt it three including the rainbow, which spawns a new ball
  // every ten seconds. Reported as "one ball too many", and it was the tool
  // rather than the map - the shipped level spawns exactly what it names.
  const defaultBallIds = useMemo(
    () => (baseLevel.ballTypeIds !== undefined
      ? baseLevel.ballTypeIds.filter(id => !!getBallType(id))
      : selectBallTypesForMap(
          baseLevel.id,
          baseLevel.level,
          baseLevel.maxBalls ?? baseLevel.balls?.length ?? 1,
        ).map(t => t.id)),
    // selectBallTypesForMap reads the module-level catalogue, which balls.yml
    // mutates on load; ballCatalog is the render signal that it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseLevel, ballCatalog],
  );

  // What's actually in play: the user's explicit override (which may be empty =
  // no balls), or the level default when there's no override yet.
  const effectiveBallIds = ballTypeIds ?? defaultBallIds;

  const addBallType = useCallback((id: string) => {
    setBallTypeIds([...effectiveBallIds, id]);
    setGameKey(k => k + 1);
  }, [effectiveBallIds]);

  const removeBallTypeAt = useCallback((index: number) => {
    // Removing leaves an explicit list — it may become empty (no balls), which
    // is intentional and does NOT revert to the default.
    setBallTypeIds(effectiveBallIds.filter((_, i) => i !== index));
    setGameKey(k => k + 1);
  }, [effectiveBallIds]);

  // Reset back to the level's default ball selection (drops the override).
  const clearBallTypes = useCallback(() => {
    setBallTypeIds(null);
    setGameKey(k => k + 1);
  }, []);

  // Level editor panel
  const [editDraft, setEditDraft] = useState<LevelConfig | null>(null);
  const [editEntityId, setEditEntityId] = useState<string | null>(null);
  const [editBallId, setEditBallId] = useState<string | null>(null);
  // Colored Areas have no id in the schema, so selection is by index.
  const [editAreaIndex, setEditAreaIndex] = useState<number | null>(null);
  const [editSaveStatus, setEditSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  /** Why the last save failed, so the button can say something useful. */
  const [saveError, setSaveError] = useState<MapSaveFailure | null>(null);
  // The server's own sentence, when it sent one: it names the config var to set
  // or the conflict to resolve, and a deployed build has no console to read.
  const [saveDetail, setSaveDetail] = useState<string | null>(null);

  // Sync draft whenever the selected level changes (new level picked)
  useEffect(() => {
    if (selectedLevel) {
      setEditDraft(JSON.parse(JSON.stringify(selectedLevel)));
      setEditEntityId(null);
      setEditBallId(null);
      setEditAreaIndex(null);
    } else {
      setEditDraft(null);
    }
    // Depend on the level ID, not the object reference: editDraft is mutated
    // in place by the editor panels, and we only want to reset it when the
    // user actually switches to a different level, not on every local edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLevel?.id]);

  const updateEditLevel = useCallback((updated: LevelConfig) => {
    setEditDraft(updated);
  }, []);

  const addEditEntity = useCallback((type: 'circle' | 'polygon' | 'rect') => {
    setEditDraft(prev => {
      if (!prev) return prev;
      let entity: LevelEntity;
      if (type === 'circle') entity = { id: `wall-${Date.now()}`, kind: 'wall', shape: 'circle', cx: 450, cy: 800, radius: 100 };
      else if (type === 'rect') entity = { id: `wall-${Date.now()}`, kind: 'wall', shape: 'rect', x: 350, y: 700, width: 200, height: 200 };
      else entity = { id: `wall-${Date.now()}`, kind: 'wall', shape: 'polygon', points: [[350,700],[550,700],[550,900],[350,900]] };
      setEditEntityId(entity.id);
      setEditBallId(null);
      return { ...prev, entities: [...(prev.entities || []), entity] };
    });
  }, []);

  const addEditBall = useCallback(() => {
    setEditDraft(prev => {
      if (!prev) return prev;
      const colors = ['ff6b6b', '4ecdc4', 'ffd93d', '6bcb77', 'c792ea', '00d4ff', 'ff8c42'];
      const ball: BallConfig = {
        id: `ball-${Date.now()}`,
        initialSpeed: 300,
        topSpeed: 600,
        color: colors[Math.floor(Math.random() * colors.length)],
      };
      setEditBallId(ball.id);
      setEditEntityId(null);
      return { ...prev, balls: [...prev.balls, ball] };
    });
  }, []);

  const deleteEditEntity = useCallback((id: string) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      if (editEntityId === id) setEditEntityId(null);
      return { ...prev, entities: (prev.entities || []).filter(e => e.id !== id) };
    });
  }, [editEntityId]);

  const duplicateEditEntity = useCallback((id: string) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      const entity = (prev.entities || []).find(e => e.id === id);
      if (!entity) return prev;
      const copy: LevelEntity = JSON.parse(JSON.stringify(entity));
      copy.id = `wall-${Date.now()}`;
      if (copy.shape === 'rect') { (copy as WallRectEntity).x += 30; (copy as WallRectEntity).y += 30; }
      else if (copy.shape === 'circle') { (copy as WallCircleEntity).cx += 30; (copy as WallCircleEntity).cy += 30; }
      else if (copy.shape === 'polygon') { (copy as WallPolygonEntity).points = (copy as WallPolygonEntity).points.map(([x, y]) => [x + 30, y + 30]); }
      setEditEntityId(copy.id);
      return { ...prev, entities: [...(prev.entities || []), copy] };
    });
  }, []);

  const deleteEditBall = useCallback((id: string) => {
    setEditDraft(prev => {
      if (!prev || prev.balls.length <= 1) return prev;
      if (editBallId === id) setEditBallId(null);
      return { ...prev, balls: prev.balls.filter(b => b.id !== id) };
    });
  }, [editBallId]);

  const updateEditEntity = useCallback((id: string, updates: Partial<LevelEntity>) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      return { ...prev, entities: (prev.entities || []).map(e => e.id === id ? { ...e, ...updates } as LevelEntity : e) };
    });
  }, []);

  // ── Colored Areas (win-gate zones) ──────────────────────────────────────────
  const addEditArea = useCallback((kind: AreaKind) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      const existing = prev.coloredAreas || [];
      setEditAreaIndex(existing.length);
      setEditEntityId(null);
      setEditBallId(null);
      return { ...prev, coloredAreas: [...existing, makeColoredArea(kind, existing.length)] };
    });
  }, []);

  const updateEditArea = useCallback((index: number, updates: Partial<ColoredArea>) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        coloredAreas: (prev.coloredAreas || []).map((a, i) => i === index ? { ...a, ...updates } : a),
      };
    });
  }, []);

  const deleteEditArea = useCallback((index: number) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      setEditAreaIndex(null);
      const remaining = (prev.coloredAreas || []).filter((_, i) => i !== index);
      const next = { ...prev, coloredAreas: remaining };
      // Drop the key entirely when the last area goes, so the map falls back to
      // the normal clear-the-space win.
      if (remaining.length === 0) delete next.coloredAreas;
      return next;
    });
  }, []);

  const updateEditBall = useCallback((id: string, updates: Partial<BallConfig>) => {
    setEditDraft(prev => {
      if (!prev) return prev;
      return { ...prev, balls: prev.balls.map(b => b.id === id ? { ...b, ...updates } : b) };
    });
  }, []);

  const applyEdits = useCallback(() => {
    if (!editDraft) return;
    const updated = editDraft;
    setSelectedLevel(updated);
    // Into the list the map came from: the archive and the ladder share ids.
    const setList = fromArchive ? setArchiveLevels : setAllLevels;
    setList(prev => prev.map(l => l.id === updated.id ? updated : l));
    setGameKey(k => k + 1);
  }, [editDraft, fromArchive]);

  /**
   * The YAML the current draft would write, also used by the download fallback.
   *
   * Splices the edited level over its own lines in the fetched source, so every
   * comment in map.yml survives a save: the schema header, the per-map design
   * notes, the MAP_DESIGN_GUIDELINES.md cross-references. Re-dumping the whole document
   * (the old behaviour) deleted all of it on every save, silently, because the
   * game loads a comment-free file perfectly well.
   *
   * Falls back to a full dump when the level cannot be located unambiguously,
   * which loses comments but never writes a mangled file.
   */
  const draftYaml = useCallback(() => {
    if (!editDraft) return '';
    const raw = rawMapYaml.current;
    if (raw) {
      // One level, dumped as a sequence of one, so js-yaml produces the "  - "
      // entry shape and indentation the file already uses.
      const entry = yaml.dump([editDraft], { indent: 2, lineWidth: -1, noRefs: true })
        .split('\n').map(l => (l ? '  ' + l : l)).join('\n');
      const spliced = spliceYamlEntry(raw, 'id', String(editDraft.id), entry);
      if (spliced) return spliced;
    }
    const nextLevels = allLevels.map(l => l.id === editDraft.id ? editDraft : l);
    return yaml.dump({ levels: nextLevels }, { indent: 2, lineWidth: -1, noRefs: true });
  }, [editDraft, allLevels]);

  const saveEditsToDisk = useCallback(async () => {
    // An archived map is for trying out: it is never written back, and saving
    // it here would splice it over the ladder map that shares its id.
    if (!editDraft || fromArchive) return;
    setEditSaveStatus('saving');
    const updated = editDraft;
    const nextLevels = allLevels.map(l => l.id === updated.id ? updated : l);

    const yamlContent = draftYaml();
    // The version this panel loaded, so a save cannot overwrite a map.yml that
    // moved underneath it. Same guard as the MapBuilder's, same helper.
    const baseSha = await gitBlobSha(rawMapYaml.current ?? '');
    let result = await saveMapYaml(yamlContent, fetch, mapEditSecret(), baseSha);
    // The same 401 retry the MapBuilder does, through the same helper. This
    // button used to send no secret at all, so against the production server it
    // could only ever fail - and it reported the failure as "the dev server
    // could not write map.yml", which was wrong twice over.
    if (!result.ok && result.reason === 'auth' && promptForMapSecret()) {
      result = await saveMapYaml(yamlContent, fetch, mapEditSecret(), baseSha);
    }
    if (!result.ok) {
      // Deliberately does NOT update the in-memory levels: showing the edit as
      // applied after a failed write is what made the deployed build look like
      // it had saved.
      setSaveError(result.reason ?? 'server');
      setSaveDetail(result.detail ?? null);
      setEditSaveStatus('error');
      setTimeout(() => setEditSaveStatus('idle'), 4000);
      return;
    }
    setSaveDetail(null);
    setSelectedLevel(updated);
    setAllLevels(nextLevels);
    setGameKey(k => k + 1);
    setEditSaveStatus('saved');
    setSaveError(null);
    setTimeout(() => setEditSaveStatus('idle'), 1200);
  }, [editDraft, allLevels, draftYaml, fromArchive]);

  /** Fallback when there is no dev server: hand the YAML over as a file. */
  const downloadYaml = useCallback(() => {
    const blob = new Blob([draftYaml()], { type: 'text/yaml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'map.yml';
    a.click();
    URL.revokeObjectURL(url);
  }, [draftYaml]);

  const openModal = useCallback(() => {
    setDraft(applied); // seed draft from currently applied values
    setModFilter('');
    setModalOpen(true);
  }, [applied]);

  /** Keys whose label, description or id mention the search text. */
  const matchesFilter = useCallback((key: keyof GameModifiers): boolean => {
    const q = modFilter.trim().toLowerCase();
    if (!q) return true;
    const meta = MODIFIER_META[key];
    return key.toLowerCase().includes(q)
      || meta.label.toLowerCase().includes(q)
      || meta.description.toLowerCase().includes(q);
  }, [modFilter]);
  const shownMultiplicative = MULTIPLICATIVE_KEYS.filter(matchesFilter);
  const shownAdditive = ADDITIVE_KEYS.filter(matchesFilter);

  const closeModal = useCallback(() => {
    if (JSON.stringify(draft) !== JSON.stringify(applied)) {
      setApplied(draft);
      setGameKey(k => k + 1);
    }
    setModalOpen(false);
  }, [draft, applied]);

  const resetAll = useCallback(() => {
    setDraft({});
  }, []);

  const hardReset = useCallback(() => {
    // Reset the modifiers and restart the run, but KEEP the selected map -
    // clearing it here kicked you back to the default playground level. To
    // return to the default playground, use the Level picker's Playground entry.
    setApplied({});
    setDraft({});
    setGameKey(k => k + 1);
  }, []);

  const stepLevel = useCallback((delta: 1 | -1) => {
    // Step within the list the open map came from.
    const list = fromArchive ? archiveLevels : allLevels;
    if (list.length === 0) return;
    const idx = selectedLevel ? list.findIndex(l => l.id === selectedLevel.id) : -1;
    setSelectedLevel(list[stepLevelIndex(idx, list.length, delta)]);
    setGameKey(k => k + 1);
  }, [allLevels, archiveLevels, fromArchive, selectedLevel]);

  const goToNextLevel = useCallback(() => stepLevel(1), [stepLevel]);
  const goToPreviousLevel = useCallback(() => stepLevel(-1), [stepLevel]);

  const getDraftValue = useCallback((key: keyof GameModifiers): number => {
    return draft[key] ?? MODIFIER_META[key].defaultValue;
  }, [draft]);

  const setDraftValue = useCallback((key: keyof GameModifiers, num: number) => {
    setDraft(prev => ({ ...prev, [key]: num }));
  }, []);

  const resetDraftKey = useCallback((key: keyof GameModifiers) => {
    setDraft(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const draftActiveCount = countActive(draft);
  const appliedActiveCount = countActive(applied);

  const achievementBonuses = toBonuses(applied);
  const activeModifiers = useActiveModifiers([], [], achievementBonuses);
  // The game always spawns exactly the effective ball list (override or default),
  // so the picker and the running game never disagree.
  const activeLevel = useMemo<LevelConfig>(
    () => {
      const next: LevelConfig = { ...baseLevel, ballTypeIds: effectiveBallIds, maxBalls: effectiveBallIds.length };
      if (guestOverride !== null) {
        if (guestOverride === '') delete next.guest;
        else next.guest = guestOverride;
      }
      return next;
    },
    [baseLevel, effectiveBallIds, guestOverride],
  );
  const { accentHex: levelAccent } = useColorProgression(activeLevel.level);
  // What the dev testers have to float above. Measured, never assumed.
  const bottomBars = useBottomBarsHeight(gameKey);
  const accent = levelAccent;

  return (
    <div className="fixed inset-0 bg-background flex flex-row">

      {/* ── Game pane ── transform containment makes GameScreen's fixed children relative to this div */}
      <div style={{ flex: 1, overflow: 'hidden', transform: 'translateZ(0)', position: 'relative' }}>
        <GameScreen
          key={gameKey}
          canvasPageLock={false}
          level={activeLevel}
          levelNumber={activeLevel.level}
          totalLevels={1}
          totalScore={0}
          ownedUpgradeIds={[]}
          upgrades={[]}
          lives={99}
          onLivesChange={() => {}}
          // The Playground is a tester, not a run, so there are no lives to
          // spend and onLivesChange is a no-op. The map deadline still has to
          // DO something: without this the timer expired, flashed red, and
          // called an undefined callback, so the map sat there past its own
          // deadline and the timer looked broken. Remounting is exactly what
          // the panel's own restart button does.
          onMapTimedOut={() => setGameKey(k => k + 1)}
          onGrantAbility={(id) => setAbilityCharges(prev => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }))}
          onSpendAbility={(id) => setAbilityCharges(prev => {
            const have = prev[id] ?? 0;
            return have <= 0 ? prev : { ...prev, [id]: have - 1 };
          })}
          abilityCharges={abilityCharges}
          // Every fence type, not the four a run can own. The Playground is
          // where a type is tried before it is priced, and the slot rules are
          // an economy question that belongs to a run - so `fenceSlotsFrom` is
          // deliberately NOT used here. Standard is dropped because the bar
          // owns slot 1 itself.
          fenceSlotIds={fenceCatalog.filter(f => f.id !== STANDARD_FENCE_ID).map(f => f.id)}
          onGameStateChange={(s) => {
            abilityFireRef.current = s.onUseAbility;
            setAbilitiesReady(!!s.onUseAbility); // React bails if unchanged, so no churn
          }}
          onGameEnd={onBack}
          onLevelComplete={() => setGameKey(k => k + 1)}
          freezeOnClear={freezeOnClear}
          onMapComplete={() => { if (freezeOnClear) setFrozen(true); }}
          onMainMenu={onBack}
          onRestart={hardReset}
          accentColor={accent}
          achievementBonuses={achievementBonuses}
          activeModifiers={activeModifiers}
          showBallSpeeds={showBallSpeeds}
          showPerfOverlay={showPerfOverlay}
          noCards
        />

        {/* Dev: ability tester - fire ANY ability on demand (no charge needed),
            so each effect can be tried directly without waiting on a chest. */}
        {abilitiesReady && (
          <div
            className="absolute left-1/2 flex flex-col gap-1 px-3 py-2 rounded-lg shadow-lg"
            onClickCapture={swallowTapOwnedByUi}
            style={{
              bottom: bottomBars + 8, transform: 'translateX(-50%)', zIndex: DEV_CONTROL_Z, maxWidth: '92%',
              backgroundColor: 'rgba(0,0,0,0.7)', border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <span className="text-center text-[10px] font-semibold tracking-wider" style={{ color: accent, opacity: 0.7 }}>
              ABILITY TESTER
            </span>
            {/* Single horizontal row that side-scrolls, so the tester stays a thin
                strip instead of a tall block covering the board. */}
            <div className="flex flex-nowrap gap-2 overflow-x-auto" style={{ scrollbarWidth: 'thin' }}>
              {getAllAbilities().map(a => (
                <button
                  key={a.id}
                  onClick={() => abilityFireRef.current?.(a.id)}
                  title={`Fire ${a.name} (${a.kind})`}
                  className="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-bold transition-transform active:scale-95"
                  style={{ color: a.color, border: `1px solid ${a.color}`, background: `${a.color}1f` }}
                >
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Dev: freeze-on-clear toggle (always visible) */}
        <button
          onClick={() => setFreezeOnClear(v => !v)}
          onClickCapture={swallowTapOwnedByUi}
          title="On clear, play the desaturation drain then freeze; click the board to reload"
          className="hidden lg:flex absolute bottom-4 left-4 items-center gap-2 px-3 py-2 rounded-lg shadow-lg transition-opacity hover:opacity-90"
          style={{
            zIndex: DEV_CONTROL_Z,
            backgroundColor: freezeOnClear ? `${accent}1a` : '#1a1f1a',
            border: `1px solid ${freezeOnClear ? `${accent}55` : 'rgba(255,255,255,0.12)'}`,
          }}
        >
          <span className="text-xs font-semibold" style={{ color: freezeOnClear ? accent : 'hsl(var(--foreground))' }}>
            Freeze on clear
          </span>
          <span
            className="relative inline-flex items-center rounded-full transition-colors"
            style={{ width: 36, height: 20, backgroundColor: freezeOnClear ? accent : 'rgba(255,255,255,0.15)' }}
          >
            <span className="absolute rounded-full bg-white transition-all" style={{ width: 14, height: 14, top: 3, left: freezeOnClear ? 19 : 3 }} />
          </span>
        </button>

        {/* Dev: click anywhere on the frozen drained board to reload the map */}
        {frozen && (
          <div
            onClick={() => { setFrozen(false); setGameKey(k => k + 1); }}
            className="absolute inset-0 flex items-end justify-center pb-12 cursor-pointer"
            style={{ zIndex: 40 }}
          >
            <span
              className="px-3 py-1.5 rounded-full text-xs font-semibold animate-pulse"
              style={{ backgroundColor: 'rgba(0,0,0,0.6)', color: '#fff', border: '1px solid rgba(255,255,255,0.25)' }}
            >
              Click to reload
            </span>
          </div>
        )}

        {/* Controls overlay — only visible when a level is selected (floating toolbar handles the no-level case).
            Desktop only: on a phone this sat in the same 16px band as the GAME's
            own control row (menu, specs, objective) and the two interleaved into
            an unreadable pile. Everything here is in the controls sheet below. */}
        {selectedLevel && <div
          className="scrollbar-hide hidden lg:block"
          onClickCapture={swallowTapOwnedByUi}
          style={{ position: 'absolute', bottom: 16, left: 16, right: 16, zIndex: DEV_CONTROL_Z, overflowX: 'auto' }}
        >
        <div style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8, width: 'max-content', marginLeft: 'auto' }}>
          {/* Mobile-only: open the level-edit drawer. */}
          <button
            onClick={() => setEditorOpen(true)}
            title="Edit level"
            className="md:hidden flex items-center justify-center w-9 h-9 rounded-lg shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#a855f722', color: '#a855f7', border: '1px solid #a855f755' }}
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            onClick={hardReset}
            title="Reset game"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#ef4444', color: '#fff' }}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setLevelPickerOpen(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg font-semibold text-sm shadow-lg transition-opacity hover:opacity-90 flex-shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: selectedLevel ? '#a855f722' : '#1a1f1a',
              color: selectedLevel ? '#a855f7' : accent,
              border: `1px solid ${selectedLevel ? '#a855f7' : accent}55`,
            }}
          >
            <Layers className="w-4 h-4 flex-shrink-0" />
            <span>{levelLabel}</span>
          </button>
          <button
            onClick={goToPreviousLevel}
            title="Previous level"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={goToNextLevel}
            title="Next level"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setBallPickerOpen(true)}
            title="Balls"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg flex-shrink-0 shadow-lg text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <Circle className="w-4 h-4" /> Balls
            {ballTypeIds !== null && (
              <span className="bg-black/30 px-1.5 rounded-full text-[10px] font-bold">{effectiveBallIds.length}</span>
            )}
          </button>
          {/* The guest the map deals (GUEST_BALLS_PLAN.md), or any guest on any map. */}
          <select
            value={guestOverride ?? 'map'}
            onChange={(e) => {
              const v = e.target.value;
              setGuestOverride(v === 'map' ? null : v);
              setGameKey(k => k + 1);
            }}
            title="Guest ball"
            className="px-2 py-2 rounded-lg flex-shrink-0 shadow-lg text-sm font-semibold"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <option value="map">Guest: map's own{baseLevel.guest ? ` (${baseLevel.guest})` : ''}</option>
            <option value="">Guest: none</option>
            {getGuestBallTypes().map(b => <option key={b.id} value={b.id}>Guest: {b.name}</option>)}
          </select>
          <button
            onClick={() => setRosterOpen(true)}
            title="Roster (the ball tree)"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg flex-shrink-0 shadow-lg text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: rosterOn ? accent : '#1a1f1a', color: rosterOn ? '#000' : accent, border: `1px solid ${accent}55` }}
          >
            <Layers className="w-4 h-4" /> Roster
            {rosterOn && <span className="bg-black/30 px-1.5 rounded-full text-[10px] font-bold">{roster.length}</span>}
          </button>
        </div>
        </div>}
      </div>

      {/* ── Level sidebar ── a static side column on desktop; a slide-in drawer
          on mobile (so the board keeps the full width) toggled by editorOpen. ── */}
      {selectedLevel && editDraft && (
        <>
          {/* Mobile-only dim backdrop while the drawer is open. */}
          {editorOpen && (
            <div className="md:hidden fixed inset-0 bg-black/50 z-[55]" onClick={() => setEditorOpen(false)} />
          )}
          <div
            className={`flex flex-col flex-shrink-0 fixed inset-y-0 right-0 w-[88%] max-w-[340px] z-[60] transition-transform duration-200 ${editorOpen ? 'translate-x-0' : 'translate-x-full'} md:static md:inset-auto md:right-auto md:w-[320px] md:max-w-none md:z-auto md:translate-x-0 md:transition-none`}
            style={{
              backgroundColor: '#0a0f0a',
              borderLeft: '1px solid #a855f733',
            }}
          >
          {/* Header */}
          <div
            className="flex items-center gap-2 px-3 py-2 flex-shrink-0"
            style={{ borderBottom: '1px solid #a855f722' }}
          >
            <Layers className="w-3.5 h-3.5 flex-shrink-0" style={{ color: '#a855f7' }} />
            <span
              className="flex-1 min-w-0 text-xs font-bold truncate"
              style={{ fontFamily: 'Michroma, sans-serif', color: '#a855f7' }}
            >
              L{selectedLevel.level}: {selectedLevel.id}
            </span>
            {/* Mobile-only close button. */}
            <button
              onClick={() => setEditorOpen(false)}
              className="md:hidden flex-shrink-0 p-1 rounded"
              style={{ color: '#a855f7' }}
              title="Close editor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable body: LevelPanel + EntityPanel */}
          <div className="flex-1 overflow-y-auto">
            <LevelPanel level={editDraft} onUpdateLevel={updateEditLevel} />
            <EntityPanel
              level={editDraft}
              selectedEntityId={editEntityId}
              selectedBallId={editBallId}
              selectedAreaIndex={editAreaIndex}
              onSelectEntity={id => { setEditEntityId(id); setEditBallId(null); setEditAreaIndex(null); }}
              onSelectBall={id => { setEditBallId(id); setEditEntityId(null); setEditAreaIndex(null); }}
              onSelectArea={index => { setEditAreaIndex(index); setEditEntityId(null); setEditBallId(null); }}
              onAddEntity={addEditEntity}
              onAddBall={addEditBall}
              onAddArea={addEditArea}
              onDeleteEntity={deleteEditEntity}
              onDuplicateEntity={duplicateEditEntity}
              onDeleteBall={deleteEditBall}
              onDeleteArea={deleteEditArea}
              onUpdateEntity={updateEditEntity}
              onUpdateBall={updateEditBall}
              onUpdateArea={updateEditArea}
            />
          </div>

          {/* Footer */}
          <div
            className="flex-shrink-0 p-3 flex flex-col gap-2"
            style={{ borderTop: '1px solid #a855f722' }}
          >
            <button
              onClick={saveEditsToDisk}
              disabled={editSaveStatus === 'saving' || fromArchive}
              title={fromArchive ? 'An archived map is for trying out: it is not saved' : undefined}
              className="flex items-center justify-center gap-2 w-full py-2 rounded-lg text-sm font-semibold"
              style={{
                backgroundColor:
                  editSaveStatus === 'saved'  ? '#16a34a' :
                  editSaveStatus === 'error'  ? '#dc2626' :
                  '#a855f7',
                color: '#fff',
              }}
            >
              {editSaveStatus === 'saved'  ? <><Check className="w-4 h-4" /> Saved!</> :
               editSaveStatus === 'error'  ? <><AlertCircle className="w-4 h-4" /> {mapSaveMessage(saveError ?? 'server', saveDetail ?? undefined)}</> :
               editSaveStatus === 'saving' ? 'Saving…' :
               fromArchive ? <><Save className="w-4 h-4" /> Archived map (not saved)</> :
               <><Save className="w-4 h-4" /> Save map</>}
            </button>
            {saveError === 'unavailable' && (
              <button
                onClick={downloadYaml}
                className="flex items-center justify-center gap-2 w-full py-2 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: '#1a1f1a', color: '#a855f7', border: '1px solid #a855f733' }}
              >
                <Save className="w-3.5 h-3.5" /> Download map.yml instead
              </button>
            )}
            <div className="flex gap-2">
              <button
                onClick={applyEdits}
                className="flex-1 py-2 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: '#1a1f1a', color: '#a855f7', border: '1px solid #a855f733' }}
              >
                Apply &amp; Restart
              </button>
              <button
                onClick={openModal}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold"
                style={{ backgroundColor: `${accent}22`, color: accent, border: `1px solid ${accent}44` }}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Mods
                {appliedActiveCount > 0 && (
                  <span className="ml-0.5 bg-black/30 px-1 rounded-full text-[10px] font-bold">
                    {appliedActiveCount}
                  </span>
                )}
              </button>
            </div>
          </div>
          </div>
        </>
      )}

      {/* ── Floating toolbar (only when in default playground mode, no level selected) ── */}
      {!selectedLevel && (
        <div className="hidden lg:block fixed bottom-4 left-2 right-2 z-30 overflow-x-auto scrollbar-hide" onClickCapture={swallowTapOwnedByUi}>
        <div className="flex flex-nowrap items-center gap-2 w-max ml-auto pr-1">
          <button
            onClick={hardReset}
            title="Reset game & modifiers"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 font-semibold shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#ef4444', color: '#fff' }}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setLevelPickerOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg font-semibold text-sm shadow-lg transition-opacity hover:opacity-90 flex-shrink-0 whitespace-nowrap"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <Layers className="w-4 h-4 flex-shrink-0" />
            <span>{levelLabel}</span>
          </button>
          <button
            onClick={goToPreviousLevel}
            title="Previous level"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={goToNextLevel}
            title="Next level"
            className="flex items-center justify-center w-9 h-9 rounded-lg flex-shrink-0 shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => setBallPickerOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg flex-shrink-0 font-semibold text-sm shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
          >
            <Circle className="w-4 h-4" />
            Balls
            {ballTypeIds !== null && (
              <span className="ml-1 bg-black/30 px-1.5 py-0.5 rounded-full text-xs font-bold">{effectiveBallIds.length}</span>
            )}
          </button>
          <button
            onClick={() => setRosterOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg flex-shrink-0 font-semibold text-sm shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: rosterOn ? accent : '#1a1f1a', color: rosterOn ? '#000' : accent, border: `1px solid ${accent}55` }}
          >
            <Layers className="w-4 h-4" />
            Roster
            {rosterOn && <span className="ml-1 bg-black/30 px-1.5 py-0.5 rounded-full text-xs font-bold">{roster.length}</span>}
          </button>
          <button
            onClick={openModal}
            className="flex items-center gap-2 px-4 py-2 rounded-lg flex-shrink-0 font-semibold text-sm shadow-lg transition-opacity hover:opacity-90"
            style={{ backgroundColor: accent, color: '#000', boxShadow: `0 0 16px ${accent}66` }}
          >
            <SlidersHorizontal className="w-4 h-4" />
            Modifiers
            {appliedActiveCount > 0 && (
              <span className="ml-1 bg-black/30 px-1.5 py-0.5 rounded-full text-xs font-bold">
                {appliedActiveCount}
              </span>
            )}
          </button>
        </div>
        </div>
      )}

      {/* Mobile: one button, everything behind it.
          The same controls laid out in a row do not fit a phone. They were in a
          horizontally scrolling strip with the freeze toggle pinned underneath
          them, so the two overlapped and most of the bar sat off-screen: a
          toolbar you cannot read is not a toolbar. Below `lg` it collapses to a
          single button and a sheet where every control has room for its label.

          Deliberately not a second copy of the desktop bar. That layout leans
          on `title` tooltips and icon-only buttons, and a phone has no hover to
          reveal either, so the sheet spells each control out.

          Under the interface canvas (DEV_CONTROL_Z): it used to float above it,
          so it sat on top of whatever the game drew down here, the control
          row's menu and every modal. */}
      <button
        onClick={() => setDevMenuOpen(true)}
        onClickCapture={swallowTapOwnedByUi}
        aria-label="Playground controls"
        className="lg:hidden fixed bottom-4 left-4 z-30 flex items-center justify-center w-12 h-12 rounded-full shadow-lg transition-opacity hover:opacity-90"
        style={{ backgroundColor: accent, color: '#000', boxShadow: `0 0 16px ${accent}66` }}
      >
        <SlidersHorizontal className="w-5 h-5" />
        {appliedActiveCount > 0 && (
          <span
            className="absolute -top-1 -left-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold"
            style={{ backgroundColor: 'rgba(0,0,0,0.7)', color: accent }}
          >
            {appliedActiveCount}
          </span>
        )}
      </button>

      {/* The sheets and modals are portalled to <body>. Inside the page they
          sit under the screen wrapper, which scrolls on this screen, and on
          iOS a scrolling ancestor traps its fixed descendants' z-index: the
          modifiers modal (z 70) then drew UNDER the interface canvas (z 40,
          on <body>), with the fence bar and the HUD on top of it. On <body>
          they share the canvas's stacking context and 70 beats 40. */}
      {createPortal(<AnimatePresence>
        {devMenuOpen && (
          <motion.div
            key="dev-menu-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="lg:hidden fixed inset-0 z-[70] flex items-end"
            style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
            onClick={() => setDevMenuOpen(false)}
          >
            <motion.div
              key="dev-menu-panel"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.2 }}
              className="w-full rounded-t-xl overflow-y-auto p-4 space-y-2"
              style={{
                backgroundColor: '#0a0f0a',
                border: `1px solid ${accent}55`,
                maxHeight: '80vh',
                // Clear of the phone's own gesture bar, which otherwise
                // swallows taps on the last row.
                paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))',
              }}
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2">
                <span
                  className="font-black tracking-widest uppercase text-sm"
                  style={{ fontFamily: 'Michroma, sans-serif', color: accent }}
                >
                  Playground
                </span>
                <button onClick={() => setDevMenuOpen(false)} aria-label="Close">
                  <X className="w-5 h-5" style={{ color: accent }} />
                </button>
              </div>

              {/* Opens the level-edit drawer, and only exists with a level
                  loaded. `md:hidden` matches the button it replaces: from `md`
                  up the editor is a static sidebar and there is nothing to
                  open. */}
              {selectedLevel && (
                <button
                  onClick={() => { setDevMenuOpen(false); setEditorOpen(true); }}
                  className="md:hidden w-full flex items-center gap-2 px-4 h-12 rounded-lg font-semibold text-sm"
                  style={{ backgroundColor: '#a855f722', color: '#a855f7', border: '1px solid #a855f755' }}
                >
                  <Pencil className="w-4 h-4" />
                  Edit level
                </button>
              )}

              {/* The level, the roster, the reset and the freeze toggle are on
                  BOTH desktop toolbars, so they are unguarded here. Only the
                  first draft of this sheet put them behind `!selectedLevel`,
                  which is why picking a level emptied it down to one row while
                  the pile it replaced was still on screen. */}
              <>
                  {/* The arrows keep the sheet OPEN. Stepping is something you
                      do several times in a row, and a menu that closed on each
                      press would have to be reopened for every level. */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={goToPreviousLevel}
                      aria-label="Previous level"
                      className="flex items-center justify-center w-12 h-12 rounded-lg flex-shrink-0"
                      style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => { setDevMenuOpen(false); setLevelPickerOpen(true); }}
                      className="flex-1 flex items-center gap-2 px-4 h-12 rounded-lg font-semibold text-sm min-w-0"
                      style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
                    >
                      <Layers className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{levelLabel}</span>
                    </button>
                    <button
                      onClick={goToNextLevel}
                      aria-label="Next level"
                      className="flex items-center justify-center w-12 h-12 rounded-lg flex-shrink-0"
                      style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </div>

                  <button
                    onClick={() => { setDevMenuOpen(false); setBallPickerOpen(true); }}
                    className="w-full flex items-center gap-2 px-4 h-12 rounded-lg font-semibold text-sm"
                    style={{ backgroundColor: '#1a1f1a', color: accent, border: `1px solid ${accent}55` }}
                  >
                    <Circle className="w-4 h-4" />
                    Balls
                    {ballTypeIds !== null && (
                      <span
                        className="ml-auto px-1.5 py-0.5 rounded-full text-xs font-bold"
                        style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
                      >
                        {effectiveBallIds.length}
                      </span>
                    )}
                  </button>

              </>

              {/* Modifiers, ALWAYS. This used to be guarded behind !selectedLevel
                  on the reasoning that the selected-level toolbar never carried
                  it. That held while the sandbox was the default. The Playground
                  now opens ON a level, so the guard hid the knobs from every
                  phone in the normal case; the only route left was the pencil
                  drawer's small "Mods" button at the bottom of the level editor,
                  and the report was "I cannot find the upgrade editor on
                  mobile". Reached from the sheet like everything else now. */}
              {(
                <button
                  onClick={() => { setDevMenuOpen(false); openModal(); }}
                  className="w-full flex items-center gap-2 px-4 h-12 rounded-lg font-semibold text-sm"
                  style={{ backgroundColor: accent, color: '#000' }}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Modifiers
                  {appliedActiveCount > 0 && (
                    <span
                      className="ml-auto px-1.5 py-0.5 rounded-full text-xs font-bold"
                      style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
                    >
                      {appliedActiveCount}
                    </span>
                  )}
                </button>
              )}

              {/* Freeze on clear, available in both modes like the rest. */}
              <button
                onClick={() => setFreezeOnClear(v => !v)}
                className="w-full flex items-center gap-2 px-4 h-12 rounded-lg text-sm font-semibold"
                style={{
                  backgroundColor: freezeOnClear ? `${accent}1a` : '#1a1f1a',
                  border: `1px solid ${freezeOnClear ? `${accent}55` : 'rgba(255,255,255,0.12)'}`,
                  color: freezeOnClear ? accent : 'hsl(var(--foreground))',
                }}
              >
                Freeze on clear
                <span
                  className="ml-auto relative inline-flex items-center rounded-full transition-colors flex-shrink-0"
                  style={{ width: 36, height: 20, backgroundColor: freezeOnClear ? accent : 'rgba(255,255,255,0.15)' }}
                >
                  <span
                    className="absolute rounded-full bg-white transition-all"
                    style={{ width: 14, height: 14, top: 3, left: freezeOnClear ? 19 : 3 }}
                  />
                </span>
              </button>

              {/* Last, and set apart: it throws the run away. Sitting flush with
                  the others it is one mis-tap from every control above it. */}
              <button
                onClick={() => { setDevMenuOpen(false); hardReset(); }}
                className="w-full flex items-center gap-2 px-4 h-12 rounded-lg font-semibold text-sm mt-3"
                style={{ backgroundColor: '#ef4444', color: '#fff' }}
              >
                <RotateCcw className="w-4 h-4" />
                Reset game and modifiers
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}

      {/* Level picker modal */}
      {createPortal(<AnimatePresence>
        {levelPickerOpen && (
          <motion.div
            key="level-picker-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
            onClick={() => setLevelPickerOpen(false)}
          >
            <motion.div
              key="level-picker-panel"
              initial={{ opacity: 0, scale: 0.93, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.93, y: 16 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-sm max-h-[80vh] rounded-xl overflow-hidden flex flex-col"
              style={{
                backgroundColor: '#0a0f0a',
                border: '1px solid #a855f755',
                boxShadow: '0 0 40px #a855f722',
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div
                className="flex items-center justify-between px-5 py-3 flex-shrink-0"
                style={{ borderBottom: '1px solid #a855f733' }}
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4" style={{ color: '#a855f7' }} />
                  <span
                    className="font-black tracking-widest uppercase text-sm"
                    style={{ fontFamily: 'Michroma, sans-serif', color: '#a855f7' }}
                  >
                    Pick a Level
                  </span>
                </div>
                <button onClick={() => setLevelPickerOpen(false)}>
                  <X className="w-5 h-5" style={{ color: '#a855f799' }} />
                </button>
              </div>

              {/* Level list */}
              <div className="overflow-y-auto flex-1 px-3 py-3 space-y-1">
                {/* Playground default */}
                <button
                  className="w-full text-left px-3 py-2 rounded-lg transition-colors"
                  style={{
                    backgroundColor: !selectedLevel ? '#a855f722' : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${!selectedLevel ? '#a855f755' : 'rgba(255,255,255,0.06)'}`,
                  }}
                  onClick={() => { setSelectedLevel(null); setFromArchive(false); setGameKey(k => k + 1); setLevelPickerOpen(false); }}
                >
                  <div className="text-xs font-semibold" style={{ color: !selectedLevel ? '#a855f7' : 'hsl(var(--muted-foreground))' }}>
                    Playground (default)
                  </div>
                  <div className="text-[10px]" style={{ color: 'hsl(var(--muted-foreground) / 0.6)', fontFamily: "'JetBrains Mono', monospace" }}>
                    3 balls · threshold 5%
                  </div>
                </button>

                {allLevels.map(lvl => {
                  const isActive = selectedLevel?.id === lvl.id && fromArchive === false;
                  return (
                    <button
                      key={lvl.id}
                      className="w-full text-left px-3 py-2 rounded-lg transition-colors"
                      style={{
                        backgroundColor: isActive ? '#a855f722' : 'rgba(255,255,255,0.03)',
                        border: `1px solid ${isActive ? '#a855f755' : 'rgba(255,255,255,0.06)'}`,
                      }}
                      onClick={() => { setSelectedLevel(lvl); setFromArchive(false); setGameKey(k => k + 1); setLevelPickerOpen(false); }}
                    >
                      <div className="text-xs font-semibold" style={{ color: isActive ? '#a855f7' : 'hsl(var(--foreground))' }}>
                        L{lvl.level}: {lvl.id}
                      </div>
                      <div className="text-[10px]" style={{ color: 'hsl(var(--muted-foreground) / 0.6)', fontFamily: "'JetBrains Mono', monospace" }}>
                        {(() => { const n = lvl.maxBalls ?? lvl.balls?.length ?? 0; return `max ${n} ball${n !== 1 ? 's' : ''}`; })()} · threshold {lvl.sizeThreshold}%
                        {lvl.entities?.length ? ` · ${lvl.entities.length} entity` : ''}
                      </div>
                    </button>
                  );
                })}


                {/* The maps from before the brick pivot: open one to try it, nothing here is saved. */}
                {archiveLevels.length > 0 && (
                  <div id="playground-archive-heading" className="pt-3 pb-1 px-1 text-[10px] font-bold tracking-widest uppercase" style={{ color: '#a855f799' }}>
                    Archive: the {archiveLevels.length} old maps (try them, edits are not saved)
                  </div>
                )}
                {archiveLevels.map(lvl => {
                  const isActive = selectedLevel?.id === lvl.id && fromArchive === true;
                  return (
                    <button
                      key={`archive-${lvl.id}`}
                      className="w-full text-left px-3 py-2 rounded-lg transition-colors"
                      style={{
                        backgroundColor: isActive ? '#a855f722' : 'rgba(255,255,255,0.03)',
                        border: `1px solid ${isActive ? '#a855f755' : 'rgba(255,255,255,0.06)'}`,
                      }}
                      onClick={() => { setSelectedLevel(lvl); setFromArchive(true); setGameKey(k => k + 1); setLevelPickerOpen(false); }}
                    >
                      <div className="text-xs font-semibold" style={{ color: isActive ? '#a855f7' : 'hsl(var(--foreground))' }}>
                        L{lvl.level}: {lvl.id}
                      </div>
                      <div className="text-[10px]" style={{ color: 'hsl(var(--muted-foreground) / 0.6)', fontFamily: "'JetBrains Mono', monospace" }}>
                        {(() => { const n = lvl.maxBalls ?? lvl.balls?.length ?? 0; return `max ${n} ball${n !== 1 ? 's' : ''}`; })()} · threshold {lvl.sizeThreshold}%
                        {lvl.entities?.length ? ` · ${lvl.entities.length} entity` : ''}
                      </div>
                    </button>
                  );
                })}


                {allLevels.length === 0 && (
                  <div className="text-xs text-center py-4" style={{ color: 'hsl(var(--muted-foreground))' }}>
                    Loading levels…
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}

      {/* Ball picker modal */}
      {createPortal(<AnimatePresence>
        {rosterOpen && (
          <motion.div
            key="roster-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
            onClick={() => setRosterOpen(false)}
          >
            <motion.div
              key="roster-panel"
              initial={{ opacity: 0, scale: 0.93, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.93, y: 16 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md max-h-[85vh] rounded-xl overflow-hidden flex flex-col"
              style={{ backgroundColor: '#0a0f0a', border: `1px solid ${accent}55`, boxShadow: `0 0 40px ${accent}22` }}
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3 flex-shrink-0" style={{ borderBottom: `1px solid ${accent}33` }}>
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4" style={{ color: accent }} />
                  <span className="font-black tracking-widest uppercase text-sm" style={{ fontFamily: 'Michroma, sans-serif', color: accent }}>
                    Roster
                  </span>
                </div>
                <button onClick={() => setRosterOpen(false)}>
                  <X className="w-5 h-5" style={{ color: `${accent}99` }} />
                </button>
              </div>
              <div className="px-5 pt-4 flex-shrink-0">
                <button
                  onClick={() => setRosterOn(v => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: rosterOn ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${rosterOn ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                    color: rosterOn ? accent : 'rgba(255,255,255,0.7)',
                  }}
                >
                  <span className="text-sm font-semibold">Spawn this roster (the tree rule set)</span>
                  <span className="text-xs">{rosterOn ? 'ON' : 'OFF'}</span>
                </button>
                <p className="text-[11px] mt-2" style={{ color: 'rgba(255,255,255,0.45)' }}>
                  BALL_TREE_PLAN.md: the map brings no balls, your roster does. A map's maxBalls caps it.
                  The Balls picker still wins when it is set. Rungs are marks on the ball until phase 2 gives them rules.
                </p>
              </div>
              <div className="px-5 py-4 overflow-y-auto flex flex-col gap-3">
                {roster.map((ball, i) => (
                  <div key={ball.slot} className="rounded-lg p-3" style={{ border: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.03)' }}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold" style={{ color: accent }}>Ball {ball.slot}</span>
                      {roster.length > 1 && (
                        <button title="Remove" onClick={() => setRoster(r => r.filter((_, j) => j !== i).map((b, j) => ({ ...b, slot: j + 1 })))}>
                          <Trash2 className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.5)' }} />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {RUNG_IDS.map(id => {
                        const rank = ball.rungs[id] ?? 0;
                        return (
                          <label key={id} className="flex items-center justify-between gap-2 text-xs" title={RUNG_META[id].ranks[Math.max(0, rank - 1)]}>
                            <span style={{ color: 'rgba(255,255,255,0.75)' }}>{RUNG_META[id].label}</span>
                            <select
                              className="bg-black/40 border border-white/10 rounded px-1 py-0.5 text-xs"
                              style={{ color: accent }}
                              value={rank}
                              onChange={e => {
                                const next = Number(e.target.value);
                                setRoster(r => r.map((b, j) => {
                                  if (j !== i) return b;
                                  const rungs = { ...b.rungs };
                                  if (next === 0) delete rungs[id];
                                  else rungs[id] = next as RungRank;
                                  return { ...b, rungs };
                                }));
                              }}
                            >
                              <option value={0}>none</option>
                              <option value={1}>1</option>
                              <option value={2}>2</option>
                              <option value={3}>3</option>
                            </select>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {roster.length < ROSTER_MAX && (
                  <button
                    onClick={() => setRoster(r => [...r, { slot: r.length + 1, rungs: {} }])}
                    className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold"
                    style={{ border: `1px dashed ${accent}66`, color: accent }}
                  >
                    <Plus className="w-4 h-4" /> Add a ball
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
        {ballPickerOpen && (
          <motion.div
            key="ball-picker-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
            onClick={() => setBallPickerOpen(false)}
          >
            <motion.div
              key="ball-picker-panel"
              initial={{ opacity: 0, scale: 0.93, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.93, y: 16 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md max-h-[85vh] rounded-xl overflow-hidden flex flex-col"
              style={{ backgroundColor: '#0a0f0a', border: `1px solid ${accent}55`, boxShadow: `0 0 40px ${accent}22` }}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-3 flex-shrink-0" style={{ borderBottom: `1px solid ${accent}33` }}>
                <div className="flex items-center gap-2">
                  <Circle className="w-4 h-4" style={{ color: accent }} />
                  <span className="font-black tracking-widest uppercase text-sm" style={{ fontFamily: 'Michroma, sans-serif', color: accent }}>
                    Balls
                  </span>
                </div>
                <button onClick={() => setBallPickerOpen(false)}>
                  <X className="w-5 h-5" style={{ color: `${accent}99` }} />
                </button>
              </div>

              {/* Show-speeds toggle */}
              <div className="px-5 pt-4 flex-shrink-0">
                <button
                  onClick={() => setShowBallSpeeds(v => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: showBallSpeeds ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${showBallSpeeds ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <span className="text-xs font-semibold" style={{ color: showBallSpeeds ? accent : 'hsl(var(--foreground))' }}>
                    Show ball speeds
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors"
                    style={{ width: 36, height: 20, backgroundColor: showBallSpeeds ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span
                      className="absolute rounded-full bg-white transition-all"
                      style={{ width: 14, height: 14, top: 3, left: showBallSpeeds ? 19 : 3 }}
                    />
                  </span>
                </button>
              </div>

              {/* Perf-overlay toggle (frame-timing HUD) */}
              <div className="px-5 pt-3 flex-shrink-0">
                <button
                  onClick={() => { const next = !showPerfOverlay; setShowPerfOverlay(next); setPerfHudEnabled(next); }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: showPerfOverlay ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${showPerfOverlay ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <span className="text-xs font-semibold" style={{ color: showPerfOverlay ? accent : 'hsl(var(--foreground))' }}>
                    Show perf overlay
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors"
                    style={{ width: 36, height: 20, backgroundColor: showPerfOverlay ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span
                      className="absolute rounded-full bg-white transition-all"
                      style={{ width: 14, height: 14, top: 3, left: showPerfOverlay ? 19 : 3 }}
                    />
                  </span>
                </button>
              </div>

              {/* Static background: the A/B for the unattributed frame time.
                  Persists into normal runs, because the measurement that matters
                  is a real map on a real device, not a desktop that composites
                  an animated layer for free. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <button
                  onClick={() => { const next = !staticBg; setStaticBg(next); setStaticBgEnabled(next); }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: staticBg ? accent + '1a' : 'rgba(255,255,255,0.03)',
                    border: '1px solid ' + (staticBg ? accent + '55' : 'rgba(255,255,255,0.08)'),
                  }}
                >
                  <span className="text-xs font-semibold text-left" style={{ color: staticBg ? accent : 'hsl(var(--foreground))' }}>
                    Freeze background
                    <span className="block text-[10px] font-normal opacity-60">Default on for touch devices. Persists; watch "bg" and "other" in the perf HUD</span>
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors flex-shrink-0"
                    style={{ width: 36, height: 20, backgroundColor: staticBg ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span className="absolute rounded-full bg-white transition-all" style={{ width: 14, height: 14, top: 3, left: staticBg ? 19 : 3 }} />
                  </span>
                </button>
              </div>

              {/* Lock diagnostics. Unlike the two toggles above, this one PERSISTS
                  (localStorage) and shows in normal runs too: the suspect locks
                  happen mid-run on a real map, not in the playground. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <button
                  onClick={() => { const next = !lockDebug; setLockDebug(next); setLockDebugEnabled(next); }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: lockDebug ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${lockDebug ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <span className="text-xs font-semibold text-left" style={{ color: lockDebug ? accent : 'hsl(var(--foreground))' }}>
                    Log lock decisions
                    <span className="block text-[10px] font-normal opacity-60">Persists into normal runs</span>
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors flex-shrink-0"
                    style={{ width: 36, height: 20, backgroundColor: lockDebug ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span
                      className="absolute rounded-full bg-white transition-all"
                      style={{ width: 14, height: 14, top: 3, left: lockDebug ? 19 : 3 }}
                    />
                  </span>
                </button>
              </div>

              {/* Ball look: the web on the shell and the flicker of the light
                  inside (ballLook.ts). Rendering, not gameplay, so not a
                  modifier; persisted, so a tester's dial survives a reload. A
                  slider for the web because the right strength is judged in
                  play: off, and obvious, are both one drag away. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="ball-web-strength" style={{ color: ballLook.web > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Ball web: {Math.round(ballLook.web * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    The pattern on the shell. The light pool is plain and does not hear this. 0 is a bare bulb.
                  </span>
                </label>
                <input
                  id="ball-web-strength"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(ballLook.web * 100)}
                  onChange={e => setBallLookState(setBallLook({ web: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
                <button
                  onClick={() => setBallLookState(setBallLook({ flicker: !ballLook.flicker }))}
                  className="mt-2 w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: ballLook.flicker ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${ballLook.flicker ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <span className="text-xs font-semibold text-left" style={{ color: ballLook.flicker ? accent : 'hsl(var(--foreground))' }}>
                    Light flicker
                    <span className="block text-[10px] font-normal opacity-60">The light inside stutters every few seconds</span>
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors flex-shrink-0"
                    style={{ width: 36, height: 20, backgroundColor: ballLook.flicker ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span className="absolute rounded-full bg-white transition-all" style={{ width: 14, height: 14, top: 3, left: ballLook.flicker ? 19 : 3 }} />
                  </span>
                </button>

                {/* The 3D board's shell (rendering/three/balls3d.ts): what shows a
                    ball rolling. Depth and glint are judged in play, so sliders;
                    the pattern override puts every ball in one pattern so they
                    can be compared side by side, "auto" being each type's own
                    from balls.yml. */}
                <label className="block text-xs font-semibold mt-3 mb-1" htmlFor="ball-shade-strength" style={{ color: ballLook.shade > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Ball pattern depth (3D): {Math.round(ballLook.shade * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    How much the shell's pattern holds the light back. 0 is a bare bulb with nothing to show it rolling.
                  </span>
                </label>
                <input
                  id="ball-shade-strength"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(ballLook.shade * 100)}
                  onChange={e => setBallLookState(setBallLook({ shade: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
                <label className="block text-xs font-semibold mt-3 mb-1" htmlFor="ball-glint-strength" style={{ color: ballLook.glint > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Ball glint (3D): {Math.round(ballLook.glint * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    The highlight facing the light. It holds still while the pattern turns under it.
                  </span>
                </label>
                <input
                  id="ball-glint-strength"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(ballLook.glint * 100)}
                  onChange={e => setBallLookState(setBallLook({ glint: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
                <label className="block text-xs font-semibold mt-3 mb-1" htmlFor="ball-pattern">
                  Ball pattern (3D)
                  <span className="block text-[10px] font-normal opacity-60">
                    Auto gives each type its own. Pick one to put every ball in it.
                  </span>
                </label>
                <select
                  id="ball-pattern"
                  value={ballLook.pattern}
                  onChange={e => setBallLookState(setBallLook({ pattern: e.target.value as BallLook['pattern'] }))}
                  className="w-full px-2 py-1 rounded bg-background border border-border text-xs"
                >
                  {(['auto', ...BALL_PATTERNS] as const).map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <label className="block text-xs font-semibold mt-3 mb-1" htmlFor="ball-finish">
                  Ball finish
                  <span className="block text-[10px] font-normal opacity-60">
                    Auto gives each type its own (the Plow is chrome). Pick one to put every ball in it.
                  </span>
                </label>
                <select
                  id="ball-finish"
                  value={ballLook.finish}
                  onChange={e => setBallLookState(setBallLook({ finish: e.target.value as BallLook['finish'] }))}
                  className="w-full px-2 py-1 rounded bg-background border border-border text-xs"
                >
                  {(['auto', ...BALL_FINISHES] as const).map(f => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>

              {/* The light model (lightLook.ts). One slider per dial, and every
                  one reaches 0, which is the behaviour before it existed: the
                  before/after is a drag rather than a rebuild. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-bounce" style={{ color: lightLook.bounce > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Bounce light: {Math.round(lightLook.bounce * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A wall lights up where a ball is nearly touching it, and the ball takes some of it back.
                  </span>
                </label>
                <input
                  id="light-bounce"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.bounce * 100)}
                  onChange={e => setLightLookState(setLightLook({ bounce: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-reflected" style={{ color: lightLook.reflected > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Second-hand light: {Math.round(lightLook.reflected * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A mirror gives a ball's light back; a portal passes it to the far mouth before the ball arrives.
                  </span>
                </label>
                <input
                  id="light-reflected"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.reflected * 100)}
                  onChange={e => setLightLookState(setLightLook({ reflected: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-caustic" style={{ color: lightLook.caustic > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Caustics: {Math.round(lightLook.caustic * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A ball is translucent, so it focuses a bright core into its own shadow instead of blocking the light.
                  </span>
                </label>
                <input
                  id="light-caustic"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.caustic * 100)}
                  onChange={e => setLightLookState(setLightLook({ caustic: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-flash" style={{ color: lightLook.flash > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Lock flash lights the room: {Math.round(lightLook.flash * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    For the second it burns, every fence around the pocket throws a long shadow. 0 leaves it a bright fill.
                  </span>
                </label>
                <input
                  id="light-flash"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.flash * 100)}
                  onChange={e => setLightLookState(setLightLook({ flash: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-tell" style={{ color: lightLook.tell > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Light as a tell: {Math.round(lightLook.tell * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A compass ball's light beats with its countdown, and a ball warms up like a filament when it switches on.
                  </span>
                </label>
                <input
                  id="light-tell"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.tell * 100)}
                  onChange={e => setLightLookState(setLightLook({ tell: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-ball-shadows" style={{ color: lightLook.ballShadows > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Balls block each other: {Math.round(lightLook.ballShadows * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A glowing ball is still opaque, so it throws a shadow in another ball's pool.
                  </span>
                </label>
                <input
                  id="light-ball-shadows"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.ballShadows * 100)}
                  onChange={e => setLightLookState(setLightLook({ ballShadows: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-reaction" style={{ color: lightLook.reaction > 0 ? accent : 'hsl(var(--foreground))' }}>
                  The board reacts: {Math.round(lightLook.reaction * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A flash where a ball strikes, and a hot tip on the fence you are drawing.
                  </span>
                </label>
                <input
                  id="light-reaction"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.reaction * 100)}
                  onChange={e => setLightLookState(setLightLook({ reaction: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>


              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-energy" style={{ color: lightLook.energy > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Speed drives brightness: {Math.round(lightLook.energy * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A ball burns harder the faster it moves. 0 is one output whatever the board is doing.
                  </span>
                </label>
                <input
                  id="light-energy"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.energy * 100)}
                  onChange={e => setLightLookState(setLightLook({ energy: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-exposure" style={{ color: lightLook.exposure > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Local exposure: {Math.round(lightLook.exposure * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    Rolls a light off by how crowded the board is around it, so four pools in a corner stop summing to white.
                  </span>
                </label>
                <input
                  id="light-exposure"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.exposure * 100)}
                  onChange={e => setLightLookState(setLightLook({ exposure: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-facing" style={{ color: lightLook.facing > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Directional shading: {Math.round(lightLook.facing * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A wall's face lights up when a ball is in front of it, not merely near it. 0 is the flat disc.
                  </span>
                </label>
                <input
                  id="light-facing"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.facing * 100)}
                  onChange={e => setLightLookState(setLightLook({ facing: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-soft-shadows" style={{ color: lightLook.softShadows > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Soft shadows: {Math.round(lightLook.softShadows * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A ball is an area source, so its shadow spreads with distance from whatever cast it. 0 is a hard edge.
                  </span>
                </label>
                <input
                  id="light-soft-shadows"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.softShadows * 100)}
                  onChange={e => setLightLookState(setLightLook({ softShadows: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-motes" style={{ color: lightLook.motes > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Motes in the air: {Math.round(lightLook.motes * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    Specks a pool lights as it passes, plus debris from anything that breaks. 0 is a board with no air in it.
                  </span>
                </label>
                <input
                  id="light-motes"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.motes * 100)}
                  onChange={e => setLightLookState(setLightLook({ motes: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              {/* Light as a mechanic: each of these makes the light carry
                  information the board did not show before. 3D board only;
                  every one reaches 0, which is the board without it. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-cut-preview" style={{ color: lightLook.cutPreview > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Cut preview by light: {Math.round(lightLook.cutPreview * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    While you drag a cut, each ball lights its own side and the side you would capture goes dark. 3D board.
                  </span>
                </label>
                <input
                  id="light-cut-preview"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.cutPreview * 100)}
                  onChange={e => setLightLookState(setLightLook({ cutPreview: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-pocket-glow" style={{ color: lightLook.pocketGlow > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Pocket glow: {Math.round(lightLook.pocketGlow * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A ball glows hotter as its pocket shrinks, and gold when halving the pocket would make a superior lock. 3D board.
                  </span>
                </label>
                <input
                  id="light-pocket-glow"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.pocketGlow * 100)}
                  onChange={e => setLightLookState(setLightLook({ pocketGlow: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-charge-tell" style={{ color: lightLook.chargeTell > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Charge tell: {Math.round(lightLook.chargeTell * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    An armed charge lights its blast radius red, pulsing faster as it nears. Fences in the red go with it. 3D board.
                  </span>
                </label>
                <input
                  id="light-charge-tell"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.chargeTell * 100)}
                  onChange={e => setLightLookState(setLightLook({ chargeTell: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-phase-tell" style={{ color: lightLook.phaseTell > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Pillar shadow warning: {Math.round(lightLook.phaseTell * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    A phasing pillar casts its shadow just before it turns solid again. 3D board.
                  </span>
                </label>
                <input
                  id="light-phase-tell"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.phaseTell * 100)}
                  onChange={e => setLightLookState(setLightLook({ phaseTell: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-power-drain" style={{ color: lightLook.powerDrain > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Room loses power: {Math.round(lightLook.powerDrain * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    The room dims in the last stretch of a timed map and stutters at 30s and 20s. The balls stay bright. 3D board.
                  </span>
                </label>
                <input
                  id="light-power-drain"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.powerDrain * 100)}
                  onChange={e => setLightLookState(setLightLook({ powerDrain: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-circuit-spark" style={{ color: lightLook.circuitSpark > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Circuit spark: {Math.round(lightLook.circuitSpark * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    Lighting a terminal sends a spark to the ball it wakes. 3D board.
                  </span>
                </label>
                <input
                  id="light-circuit-spark"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.circuitSpark * 100)}
                  onChange={e => setLightLookState(setLightLook({ circuitSpark: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-underglow" style={{ color: lightLook.underglow > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Light through the floor: {Math.round(lightLook.underglow * 100)}%
                  <span className="block text-[10px] font-normal opacity-60">
                    Each ball lights the code under the board in its own colour. 0 is the solid floor. 3D board.
                  </span>
                </label>
                <input
                  id="light-underglow"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.underglow * 100)}
                  onChange={e => setLightLookState(setLightLook({ underglow: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" htmlFor="light-underglow-reach" style={{ color: lightLook.underglow > 0 ? accent : 'hsl(var(--foreground))' }}>
                  Light through the floor, reach: {underReach(lightLook.underglowReach).toFixed(2)}x the ball's pool
                  <span className="block text-[10px] font-normal opacity-60">
                    How far it spreads under the floor. 3D board.
                  </span>
                </label>
                <input
                  id="light-underglow-reach"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(lightLook.underglowReach * 100)}
                  onChange={e => setLightLookState(setLightLook({ underglowReach: Number(e.target.value) / 100 }))}
                  className="w-full"
                  style={{ accentColor: accent }}
                />
              </div>

              {/* Forced mutator: `?mutator=<id>` as a picker, from the catalogue so
                  a new mutator is offered the moment it is authored. Re-deals the
                  board, because a mutator is rolled when a map mounts. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" style={{ color: forcedMutator ? accent : 'hsl(var(--foreground))' }}>
                  Force mutator
                  <span className="block text-[10px] font-normal opacity-60">
                    Every eligible map this session; restarts the board. Off the ledger.
                  </span>
                </label>
                <select
                  value={forcedMutator ?? ''}
                  onChange={(e) => {
                    const next = e.target.value || null;
                    setDebugMutatorOverride(next);
                    setForcedMutator(next);
                    setGameKey(k => k + 1);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs"
                  style={{
                    backgroundColor: forcedMutator ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${forcedMutator ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                    color: 'hsl(var(--foreground))',
                  }}
                >
                  <option value="">(normal roll)</option>
                  {getMapMutators().map(mut => (
                    <option key={mut.id} value={mut.id}>{mut.name} ({mut.id})</option>
                  ))}
                </select>
              </div>

              {/* Forced bug: `?bug=<id>` as a picker, read straight from
                  bugs.yml so a new bug is offered the moment it is authored,
                  with nothing here to remember. Does NOT restart the board: a
                  bug is drawn per spawn roll, not per map, so the next one that
                  appears is already the forced kind. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <label className="block text-xs font-semibold mb-1" style={{ color: forcedBug ? accent : 'hsl(var(--foreground))' }}>
                  Force bug
                  <span className="block text-[10px] font-normal opacity-60">
                    Which bug spawns, not whether. Needs a map with bugs on. Off the ledger.
                  </span>
                </label>
                <select
                  value={forcedBug ?? ''}
                  onChange={(e) => {
                    const next = e.target.value || null;
                    setDebugBugOverride(next);
                    setForcedBug(next);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs"
                  style={{
                    backgroundColor: forcedBug ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${forcedBug ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                    color: 'hsl(var(--foreground))',
                  }}
                >
                  <option value="">(weighted draw)</option>
                  {getAllBugs().map(bug => (
                    <option key={bug.id} value={bug.id}>{bug.name} ({bug.id}){bug.danger ? ' \u26a0' : ''}</option>
                  ))}
                </select>
                {/* Spawn one NOW. The picker alone still leaves a tester waiting
                    out a spawn roll on a map whose chance may be low, and
                    "waited and saw nothing" is not a reading of anything. */}
                <button
                  onClick={() => requestBugSpawn(forcedBug)}
                  className="w-full mt-2 px-3 py-2 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    color: 'hsl(var(--foreground))',
                  }}
                >
                  Spawn a bug now
                  <span className="block text-[10px] font-normal opacity-60">
                    Puts one on the live board immediately, forced kind if set.
                  </span>
                </button>
              </div>

              {/* Forced tilts: `?tilt=1` as a toggle. Pins the per-tier chance to 1;
                  still needs a gravity well on the map to mean anything. */}
              <div className="px-5 pt-3 flex-shrink-0">
                <button
                  onClick={() => { const next = !forceTilts; setForcedTiltsOverride(next); setForceTilts(next); setGameKey(k => k + 1); }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg"
                  style={{
                    backgroundColor: forceTilts ? `${accent}1a` : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${forceTilts ? `${accent}55` : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <span className="text-xs font-semibold text-left" style={{ color: forceTilts ? accent : 'hsl(var(--foreground))' }}>
                    Force board tilts
                    <span className="block text-[10px] font-normal opacity-60">Needs a map with a gravity well. This session; off the ledger.</span>
                  </span>
                  <span
                    className="relative inline-flex items-center rounded-full transition-colors flex-shrink-0"
                    style={{ width: 36, height: 20, backgroundColor: forceTilts ? accent : 'rgba(255,255,255,0.15)' }}
                  >
                    <span className="absolute rounded-full bg-white transition-all" style={{ width: 14, height: 14, top: 3, left: forceTilts ? 19 : 3 }} />
                  </span>
                </button>
              </div>

              {/* In-play balls (override if set, otherwise the level default) */}
              <div className="px-5 pt-4 flex-shrink-0">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] uppercase tracking-widest font-bold" style={{ color: `${accent}99`, fontFamily: 'Michroma, sans-serif' }}>
                    In play ({effectiveBallIds.length}){ballTypeIds === null ? ' · level default' : ''}
                  </span>
                  {ballTypeIds !== null && (
                    <button onClick={clearBallTypes} className="text-[10px] px-2 py-0.5 rounded" style={{ color: '#ef4444', border: '1px solid #ef444433' }}>
                      Reset to default
                    </button>
                  )}
                </div>
                {effectiveBallIds.length === 0 && (
                  <div className="text-[11px] mb-3" style={{ color: 'hsl(var(--muted-foreground) / 0.7)', fontFamily: "'JetBrains Mono', monospace" }}>
                    No balls - add some below, or Reset to default.
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mb-3">
                  {effectiveBallIds.map((id, i) => {
                    const t = ballCatalog.find(b => b.id === id);
                    return (
                      <button
                        key={`${id}-${i}`}
                        onClick={() => removeBallTypeAt(i)}
                        title="Remove"
                        className="flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-full text-xs"
                        style={{ backgroundColor: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)' }}
                      >
                        <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: t?.color ?? '#888', boxShadow: `0 0 6px ${t?.color ?? '#888'}` }} />
                        <span style={{ color: 'hsl(var(--foreground))' }}>{t?.name ?? id}</span>
                        <X className="w-3 h-3" style={{ color: '#ef4444' }} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Catalogue */}
              <div className="overflow-y-auto flex-1 px-3 pb-3 space-y-1.5">
                {ballCatalog.map(ball => (
                  <div
                    key={ball.id}
                    className="flex items-center gap-3 px-3 py-2 rounded-lg"
                    style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <span
                      className="flex-shrink-0 w-7 h-7 rounded-full"
                      style={{ backgroundColor: ball.color, boxShadow: `0 0 10px ${ball.color}, inset -2px -2px 4px rgba(0,0,0,0.4)`, border: '1px solid rgba(255,255,255,0.2)' }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'hsl(var(--foreground))' }}>
                        {ball.name}
                        {ball.phase2 && <span className="text-[9px] px-1 rounded" style={{ color: '#f59e0b', border: '1px solid #f59e0b55' }}>WIP</span>}
                      </div>
                      <div className="text-[10px] truncate" style={{ color: 'hsl(var(--muted-foreground) / 0.7)', fontFamily: "'JetBrains Mono', monospace" }}>
                        spd {ball.baseSpeed} · L{ball.unlockLevel} · ×{ball.lockMultiplier} · {ball.ability}
                      </div>
                    </div>
                    <button
                      onClick={() => addBallType(ball.id)}
                      title={`Add ${ball.name}`}
                      className="flex items-center justify-center w-7 h-7 rounded-lg flex-shrink-0"
                      style={{ backgroundColor: `${accent}22`, color: accent, border: `1px solid ${accent}44` }}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                {ballCatalog.length === 0 && (
                  <div className="text-xs text-center py-4" style={{ color: 'hsl(var(--muted-foreground))' }}>Loading balls…</div>
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 flex-shrink-0 flex items-center justify-between" style={{ borderTop: `1px solid ${accent}33` }}>
                <span className="text-[10px]" style={{ color: `${accent}44`, fontFamily: "'JetBrains Mono', monospace" }}>
                  Adding / removing restarts the game.
                </span>
                <button
                  onClick={clearBallTypes}
                  disabled={ballTypeIds === null}
                  className="flex items-center gap-1.5 text-[11px] px-2 py-1 rounded"
                  style={{ color: '#ef4444', border: '1px solid #ef444433', opacity: ballTypeIds === null ? 0.3 : 1 }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Reset to default
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}

      {/* Modifiers modal */}
      {createPortal(<AnimatePresence>
        {modalOpen && (
          <motion.div
            key="modifier-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
            onClick={closeModal}
          >
            <motion.div
              key="modifier-modal-panel"
              initial={{ opacity: 0, scale: 0.93, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.93, y: 16 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-lg max-h-[85vh] rounded-xl overflow-hidden flex flex-col"
              style={{
                backgroundColor: '#0a0f0a',
                border: `1px solid ${accent}55`,
                boxShadow: `0 0 40px ${accent}22`,
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div
                className="flex items-center justify-between px-5 py-3 flex-shrink-0"
                style={{ borderBottom: `1px solid ${accent}33` }}
              >
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4" style={{ color: accent }} />
                  <span
                    className="font-black tracking-widest uppercase text-sm"
                    style={{ fontFamily: 'Michroma, sans-serif', color: accent }}
                  >
                    Playground Modifiers
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {draftActiveCount > 0 && (
                    <button
                      onClick={resetAll}
                      className="text-xs px-2 py-1 rounded"
                      style={{ color: '#ef4444', border: '1px solid #ef444433' }}
                    >
                      Clear all
                    </button>
                  )}
                  <button onClick={closeModal}>
                    <X className="w-5 h-5" style={{ color: `${accent}99` }} />
                  </button>
                </div>
              </div>

              {/* Search */}
              <div className="px-5 py-2 flex-shrink-0" style={{ borderBottom: `1px solid ${accent}1a` }}>
                <input
                  type="search"
                  value={modFilter}
                  onChange={e => setModFilter(e.target.value)}
                  placeholder="Search modifiers"
                  aria-label="Search modifiers"
                  autoFocus={false}
                  className="w-full px-3 py-2 rounded-lg text-xs bg-transparent"
                  style={{ border: `1px solid ${accent}33`, color: 'hsl(var(--foreground))' }}
                />
              </div>

              {/* Scrollable body */}
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-6">
                {shownMultiplicative.length === 0 && shownAdditive.length === 0 && (
                  <div className="text-xs text-center py-6" style={{ color: `${accent}66` }}>
                    No modifier matches "{modFilter.trim()}".
                  </div>
                )}
                {shownMultiplicative.length > 0 && <ModifierSection
                  title="Multiplicative"
                  subtitle="Stack by ×  - default 1.0"
                  keys={shownMultiplicative}
                  getValue={getDraftValue}
                  setValue={setDraftValue}
                  resetKey={resetDraftKey}
                  accentColor={accent}
                />}
                {shownAdditive.length > 0 && <ModifierSection
                  title="Additive"
                  subtitle="Stack by +  - default 0"
                  keys={shownAdditive}
                  getValue={getDraftValue}
                  setValue={setDraftValue}
                  resetKey={resetDraftKey}
                  accentColor={accent}
                />}
              </div>

              {/* Footer */}
              <div
                className="px-5 py-3 flex-shrink-0"
                style={{ borderTop: `1px solid ${accent}33` }}
              >
                <span
                  className="text-[10px]"
                  style={{ color: `${accent}44`, fontFamily: "'JetBrains Mono', monospace" }}
                >
                  Changes apply and restart the game on close.
                </span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}
    </div>
  );
}

// ─── Section ──────────────────────────────────────────────────────────────────

function ModifierSection({
  title,
  subtitle,
  keys,
  getValue,
  setValue,
  resetKey,
  accentColor,
}: {
  title: string;
  subtitle: string;
  keys: (keyof GameModifiers)[];
  getValue: (k: keyof GameModifiers) => number;
  setValue: (k: keyof GameModifiers, v: number) => void;
  resetKey: (k: keyof GameModifiers) => void;
  accentColor: string;
}) {
  return (
    <div>
      <div className="mb-3">
        <div
          className="text-xs font-bold uppercase tracking-widest"
          style={{ fontFamily: 'Michroma, sans-serif', color: accentColor }}
        >
          {title}
        </div>
        <div className="text-[10px]" style={{ color: `${accentColor}55`, fontFamily: "'JetBrains Mono', monospace" }}>
          {subtitle}
        </div>
      </div>
      <div className="space-y-2">
        {keys.map(key => {
          const meta = MODIFIER_META[key];
          const value = getValue(key);
          const isDefault = isDefaultValue(key, value);
          return (
            <div
              key={key}
              className="flex items-center gap-3 rounded-lg px-3 py-2"
              style={{
                backgroundColor: isDefault ? 'rgba(255,255,255,0.03)' : `${accentColor}0d`,
                border: `1px solid ${isDefault ? 'rgba(255,255,255,0.06)' : `${accentColor}33`}`,
              }}
            >
              {/* Label + description */}
              <div className="flex-1 min-w-0">
                <div
                  className="text-xs font-semibold truncate"
                  style={{ color: isDefault ? 'hsl(var(--muted-foreground))' : 'hsl(var(--foreground))' }}
                >
                  {meta.label}
                </div>
                <div
                  className="text-[10px] truncate"
                  style={{ color: 'hsl(var(--muted-foreground) / 0.6)', fontFamily: "'JetBrains Mono', monospace" }}
                >
                  {meta.description}
                </div>
              </div>

              {/* Input */}
              <ModifierInput
                value={value}
                step={meta.step}
                min={meta.min}
                onChange={v => setValue(key, v)}
                className="w-20 text-right text-sm font-mono rounded px-2 py-1 bg-transparent outline-none border"
                style={{
                  color: isDefault ? 'hsl(var(--muted-foreground))' : accentColor,
                  borderColor: isDefault ? 'rgba(255,255,255,0.1)' : `${accentColor}55`,
                }}
              />

              {/* Reset button */}
              <button
                onClick={() => resetKey(key)}
                disabled={isDefault}
                className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded transition-opacity"
                style={{
                  color: '#ef4444',
                  opacity: isDefault ? 0.2 : 0.8,
                  border: '1px solid #ef444444',
                }}
                title="Reset to default"
              >
                ↺
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
