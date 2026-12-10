/**
 * useLevelManager — loads public/map.yml and owns the level sequence.
 *
 * Multiple map entries may share one logical level number ('variants');
 * loadLevels() picks one variant per level at random to build the run's
 * sequence. Exposes the current level config plus advance/reset helpers.
 *
 * On a brand new install the FIRST slot is replaced by the onboarding map
 * (onboardingMap.ts), an empty board that teaches the loop once and is then
 * never seen again.
 */
import { useState, useCallback, useMemo, useSyncExternalStore } from 'react';
import { applyMapTuning, mapTuningVersion, resetMapTuningBaselines, subscribeMapTuning } from '@/lib/mapTuning';
import yaml from 'js-yaml';
import { LevelConfig, LevelData, LevelEntity } from '@/types/level';
import { getRunRng, getRunSeedText } from '@/lib/runRng';
import { ONBOARDING_MAP, ONBOARDING_MAP_ID } from '@/lib/onboardingMap';
import { hasSeenOnboarding } from './useTutorialManager';
import { fetchConfig } from '@/lib/configFetch';

interface LevelManagerState {
  allMaps: LevelConfig[]; // all maps from YAML
  levelSequence: LevelConfig[]; // one randomly-chosen map per logical level
  currentLevelIndex: number;
  isLoading: boolean;
  error: string | null;
}

/**
 * Dev-time pay-curve sanity check. Warns (does not throw) when, across the
 * level-sorted maps, reward `points` decreases. The economy is lock-centric:
 * `points` is only the flat clear floor (locks pay the real income), so it is
 * deliberately unrelated to expectedCuts. No-op in production.
 */
function warnOnPayCurveRegressions(allMaps: LevelConfig[]): void {
  if (!import.meta.env.DEV) return;
  const byLevel = new Map<number, LevelConfig>();
  for (const map of allMaps) {
    if (!byLevel.has(map.level)) byLevel.set(map.level, map);
  }
  const sorted = [...byLevel.keys()].sort((a, b) => a - b);
  let prevPoints: number | null = null;
  for (const lvl of sorted) {
    const m = byLevel.get(lvl)!;
    if (prevPoints !== null && m.points < prevPoints) {
      console.warn(
        `[pay curve] Level ${lvl} points (${m.points}) is lower than the previous level (${prevPoints}) — pay should grow steadily.`,
      );
    }
    prevPoints = m.points;
  }
}

/**
 * Group maps by their `level` field, then pick one random map per level.
 * Seeded runs (Daily Stand-up) roll through getRunRng, so everyone on the
 * same seed plays the same variant lineup; normal runs stay Math.random.
 * The generator is created fresh inside the call, keeping this safe when
 * invoked from a React state updater (StrictMode double-invocation).
 *
 * The onboarding map is never a variant: it is swapped into slot 1 afterwards,
 * and only until the player has completed it once.
 */
export function buildLevelSequence(allMaps: LevelConfig[]): LevelConfig[] {
  const rng = getRunRng('levels');
  const groups = new Map<number, LevelConfig[]>();
  for (const map of allMaps) {
    if (map.id === ONBOARDING_MAP_ID) continue;
    const lvl = map.level;
    if (!groups.has(lvl)) groups.set(lvl, []);
    groups.get(lvl)!.push(map);
  }

  // Sort by level number, pick one random variant per level
  const sortedLevels = [...groups.keys()].sort((a, b) => a - b);
  const sequence = sortedLevels.map(lvl => {
    const variants = groups.get(lvl)!;
    return variants[Math.floor(rng() * variants.length)];
  });

  // First run ever: the opening map is the no-obstacle onboarding board instead
  // of the authored level-1 map. Every later run plays the real level 1. Seeded
  // runs (Daily Stand-up) are exempt, so everyone on a seed plays the same board.
  const seeded = getRunSeedText() !== null;
  if (sequence.length > 0 && !seeded && !hasSeenOnboarding()) sequence[0] = ONBOARDING_MAP;
  return sequence;
}

export function useLevelManager() {
  const [state, setState] = useState<LevelManagerState>({
    allMaps: [],
    levelSequence: [],
    currentLevelIndex: 0,
    isLoading: false,
    error: null,
  });

  const loadLevels = useCallback(async (): Promise<boolean> => {
    setState(prev => ({ ...prev, isLoading: true, error: null }));
    
    try {
      const response = await fetchConfig('/map.yml');
      if (!response.ok) {
        throw new Error(`Failed to load map.yml: ${response.status}`);
      }
      
      const yamlText = await response.text();
      const data = yaml.load(yamlText) as LevelData;
      
      if (!data?.levels || !Array.isArray(data.levels) || data.levels.length === 0) {
        throw new Error('Invalid map.yml: no levels found');
      }

      // Validate level structure. A single malformed level is skipped (with a
      // warning) rather than bricking the entire game — only an empty result
      // after filtering is fatal.
      const validLevels = data.levels.filter((level) => {
        try {
          // Issue #37: levels declare `maxBalls` (the game picks ball types);
          // legacy `balls` arrays are still accepted for backward compatibility.
          const hasBallSpec = typeof level.maxBalls === 'number' || Array.isArray(level.balls);
          if (!level.id || typeof level.sizeThreshold !== 'number' || !hasBallSpec) {
            throw new Error(`Invalid level configuration for: ${level.id || 'unknown'}`);
          }

          // Par is optional since TOOLBOX_PLAN.md step 5 (the ladder has none).
          if (typeof level.points !== 'number') {
            throw new Error(`Level "${level.id}" is missing points`);
          }

          // Default level number from id if not specified
          if (typeof level.level !== 'number') {
            const match = level.id.match(/^level-(\d+)/);
            level.level = match ? parseInt(match[1], 10) : 1;
          }

          if (level.entities && Array.isArray(level.entities)) {
            for (const entity of level.entities) {
              const ent = entity as LevelEntity;
              if (!ent.id || !ent.kind || !ent.shape) {
                throw new Error(`Invalid entity in level "${level.id}": missing id, kind, or shape`);
              }

              if (ent.shape === 'rect') {
                if (typeof ent.x !== 'number' || typeof ent.y !== 'number' ||
                    typeof ent.width !== 'number' || typeof ent.height !== 'number') {
                  throw new Error(`Invalid rect entity "${ent.id}" in level "${level.id}": missing x, y, width, or height`);
                }
              } else if (ent.shape === 'polygon') {
                if (!Array.isArray(ent.points) || ent.points.length < 3) {
                  throw new Error(`Invalid polygon entity "${ent.id}" in level "${level.id}": points must be array with at least 3 vertices`);
                }
              }
            }
          }
          return true;
        } catch (e) {
          console.warn('Skipping invalid level in map.yml:', e);
          return false;
        }
      });

      if (validLevels.length === 0) {
        throw new Error('Invalid map.yml: no valid levels after validation');
      }

      warnOnPayCurveRegressions(validLevels);
      // Fresh level objects: re-capture the authored baselines the tuner
      // restores from, so an edited map.yml is picked up rather than shadowed.
      resetMapTuningBaselines();
      const sequence = buildLevelSequence(validLevels);

      setState({
        allMaps: validLevels,
        levelSequence: sequence,
        currentLevelIndex: 0,
        isLoading: false,
        error: null,
      });
      
      return true;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load levels';
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: errorMessage,
      }));
      return false;
    }
  }, []);

  const advanceToNextLevel = useCallback((): boolean => {
    let advanced = false;
    setState(prev => {
      if (prev.currentLevelIndex >= prev.levelSequence.length - 1) return prev;
      advanced = true;
      return { ...prev, currentLevelIndex: prev.currentLevelIndex + 1 };
    });
    return advanced;
  }, []);

  const resetToFirstLevel = useCallback(() => {
    // Re-randomize the sequence each run
    setState(prev => ({
      ...prev,
      levelSequence: buildLevelSequence(prev.allMaps),
      currentLevelIndex: 0,
    }));
  }, []);

  const setLevelIndex = useCallback((index: number) => {
    setState(prev => {
      const clampedIndex = Math.max(0, Math.min(index, prev.levelSequence.length - 1));
      return { ...prev, currentLevelIndex: clampedIndex };
    });
  }, []);

  /**
   * Restore a previously-played sequence (by map id) and position, for resuming
   * a saved run. Rebuilds levelSequence from allMaps so the resumed run keeps
   * the exact variants it was playing instead of the freshly-randomized ones.
   * Ids no longer present in the YAML are dropped; an empty result leaves the
   * current (random) sequence untouched.
   */
  const restoreSequence = useCallback((levelIds: string[], index: number) => {
    setState(prev => {
      const byId = new Map(prev.allMaps.map(m => [m.id, m]));
      // A run saved mid-onboarding refers to a map that is not in map.yml.
      byId.set(ONBOARDING_MAP_ID, ONBOARDING_MAP);
      const sequence = levelIds
        .map(id => byId.get(id))
        .filter((m): m is LevelConfig => m != null);
      // If the saved ids no longer resolve (e.g. map.yml changed between
      // sessions) keep the current sequence but still honour the saved index,
      // so a resume never silently drops the player back to level 1.
      if (sequence.length === 0) {
        const clampedIndex = Math.max(0, Math.min(index, prev.levelSequence.length - 1));
        return { ...prev, currentLevelIndex: clampedIndex };
      }
      const clampedIndex = Math.max(0, Math.min(index, sequence.length - 1));
      return { ...prev, levelSequence: sequence, currentLevelIndex: clampedIndex };
    });
  }, []);

  // Admin live tuning: overlay any per-map overrides onto the level the game
  // actually plays. Memoised on the tuning version so an untuned run keeps the
  // exact same level object it always had (a new identity here would tear down
  // and re-init the running game on every render).
  const tuningVersion = useSyncExternalStore(
    subscribeMapTuning, mapTuningVersion, mapTuningVersion,
  );
  const rawLevel = state.levelSequence[state.currentLevelIndex] || null;
  const currentLevel = useMemo(
    () => applyMapTuning(rawLevel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawLevel, tuningVersion],
  );
  const totalLevels = state.levelSequence.length;
  const isLastLevel = state.currentLevelIndex >= state.levelSequence.length - 1;

  return {
    levels: state.levelSequence,
    currentLevel,
    currentLevelIndex: state.currentLevelIndex,
    totalLevels,
    isLastLevel,
    isLoading: state.isLoading,
    error: state.error,
    loadLevels,
    advanceToNextLevel,
    resetToFirstLevel,
    setLevelIndex,
    restoreSequence,
  };
}
