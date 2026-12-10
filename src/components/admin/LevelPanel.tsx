import type { BriefAction, BriefHow } from '@/types/level';
import { BRIEF_ACTIONS, BRIEF_HOWS } from '@/ui/game/mapBriefModel';
import { getGuestBallTypes } from '@/lib/ballTypes';
import { getAllFenceTypes } from '@/lib/fences';
import { getAllAbilities } from '@/lib/abilities';
import { TOOLBOX_MAX, toolboxProblems } from '@/lib/toolbox';
import { useState } from 'react';
import { LevelConfig } from '@/types/level';
import { MIN_MAP_LIGHT } from "@/lib/rendering/sleek/boardWash";
import { ScoringPreviewPanel } from './ScoringPreviewPanel';
import { WinConditionsPanel } from './WinConditionsPanel';
import { areaShareOf, clampAreaShare, DEFAULT_COLORED_AREA_SHARE, MAX_COLORED_AREA_SHARE } from '@/lib/coloredAreaShare';
import { getMapMutators } from '@/lib/mapMutators';
import { BOARD_SIDES, type BoardEdgeSpecs, type BoardSide } from '@/lib/physics/boardEdges';
import { clampWeather, WEATHER_MAX } from '@/lib/rendering/motes';
import { PREMISE_MAX_CHARS } from '@/lib/mapPremise';
import { probePockets, LANE_MIN_LENGTH, type PocketProbe } from '@/lib/admin/pocketProbe';
import { createInitialGameData } from '@/lib/initGame';
import { DEFAULT_MODIFIERS } from '@/hooks/useActiveModifiers';

/**
 * Optional numeric field: blank deletes it, so "this map does not say" and
 * "this map says the default" stay different things in the YAML. `scale`
 * lets a 0..1 field be edited as a percentage.
 */
function OptionalNumber({
  level, field, label, min, max, step = 1, scale = 1, hint, onUpdateLevel,
}: {
  level: LevelConfig;
  field: 'maxBalls' | 'variety' | 'timeLimit' | 'pickupChance' | 'bugChance' | 'shardBombChance' | 'tiltChance';
  label: string; min: number; max?: number; step?: number; scale?: number; hint?: string;
  onUpdateLevel: (level: LevelConfig) => void;
}) {
  const raw = level[field];
  return (
    <label className="space-y-1">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="number"
        value={raw != null ? Math.round(raw * scale * 1000) / 1000 : ''}
        onChange={(e) => {
          const next = { ...level };
          const v = e.target.value.trim();
          if (v === '') delete next[field];
          else {
            let n = Number(v) / scale;
            if (max != null) n = Math.min(max / scale, n);
            next[field] = Math.max(min / scale, n);
          }
          onUpdateLevel(next);
        }}
        className="w-full px-2 py-1 rounded bg-background border border-border"
        min={min}
        max={max}
        step={step}
      />
      {hint && <span className="block text-[10px] text-muted-foreground leading-relaxed">{hint}</span>}
    </label>
  );
}

/** One side's kick: 1 (or blank) is a plain bounce; the bearing is left to YAML. */
function edgeKick(edges: BoardEdgeSpecs | undefined, side: BoardSide): number | undefined {
  return edges?.[side]?.kick;
}

/**
 * The pocket probe, on demand: the smallest pocket one fence closes on this
 * map as authored, whether it grades superior, and how much of the board has
 * room to draw. A button rather than live, because it traces every fence a
 * player could start and the panel re-renders on every keystroke.
 */
function PocketReadout({ level }: { level: LevelConfig }) {
  const [result, setResult] = useState<{ id: string; p: PocketProbe } | null>(null);
  const measure = () => {
    const data = createInitialGameData({ ...level, neverRotates: true }, level.level, DEFAULT_MODIFIERS);
    setResult({ id: level.id, p: probePockets(data, level.maxBalls ?? 2) });
  };
  const p = result && result.id === level.id ? result.p : null;
  const pct = p?.smallestPocketPercent;
  return (
    <div className="space-y-1 col-span-2">
      <button
        type="button"
        onClick={measure}
        className="px-2 py-1 rounded border border-border bg-background hover:bg-muted"
      >
        Measure pockets
      </button>
      {p && (
        <span className="block text-[10px] text-muted-foreground leading-relaxed">
          Smallest one-fence pocket: {pct == null ? 'none' : `${pct.toFixed(2)}% of the board`}
          {pct != null && p.smallestPocketAt && ` at (${Math.round(p.smallestPocketAt.x)}, ${Math.round(p.smallestPocketAt.y)})`}.
          {' '}Superior at the start needs {p.superiorAtStartPercent.toFixed(2)}%
          {pct != null && pct <= p.superiorAtStartPercent ? ' (yes)' : ' (no)'}, and late in the map
          {' '}{p.superiorAtWorstPercent.toFixed(2)}%{pct != null && pct <= p.superiorAtWorstPercent ? ' (yes)' : ' (no)'}.
          {' '}Room to draw ({LANE_MIN_LENGTH}+ fence): {p.lanePercent.toFixed(1)}% of open ground.
        </span>
      )}
    </div>
  );
}

interface LevelPanelProps {
  level: LevelConfig;
  onUpdateLevel: (level: LevelConfig) => void;
}

export function LevelPanel({ level, onUpdateLevel }: LevelPanelProps) {
  return (
    <div className="border-b border-border">
      <div className="p-3">
        <h3 className="text-sm font-semibold text-muted-foreground mb-3">Level Settings</h3>
        
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="space-y-1 col-span-2">
            <span className="text-muted-foreground">Level ID</span>
            <input
              type="text"
              value={level.id}
              onChange={(e) => onUpdateLevel({ ...level, id: e.target.value })}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            />
          </label>

          <PocketReadout level={level} />

          {/* The ticket's title. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">Name (the ticket's title)</span>
            <input
              type="text"
              value={level.name ?? ''}
              maxLength={40}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.value.trim() === '') delete next.name;
                else next.name = e.target.value;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            />
          </label>

          {/* The map's idea in one sentence, shown under the ticket's title. Blank is
              allowed while a map is being drafted; the ladder lint refuses a
              shipped map without one (mapPremise.test.ts). */}
          <label className="space-y-1 col-span-2">
            <span className="text-muted-foreground">
              Premise ({(level.premise ?? '').length}/{PREMISE_MAX_CHARS}, "the one where...")
            </span>
            <textarea
              value={level.premise ?? ''}
              rows={2}
              maxLength={PREMISE_MAX_CHARS}
              onChange={(e) => {
                const next = { ...level };
                const v = e.target.value.replace(/\s*\n\s*/g, ' ');
                if (v.trim() === '') delete next.premise;
                else next.premise = v;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border resize-none"
            />
          </label>
          
          <label className="space-y-1">
            <span className="text-muted-foreground">Size Threshold %</span>
            <input
              type="number"
              value={level.sizeThreshold}
              onChange={(e) => onUpdateLevel({ ...level, sizeThreshold: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={1}
              max={99}
            />
          </label>
          
          <label className="space-y-1">
            <span className="text-muted-foreground">Par (fences), blank for none</span>
            <input
              type="number"
              value={level.expectedCuts ?? ""}
              placeholder="none"
              onChange={(e) => {
                // Blank retires par (TOOLBOX_PLAN.md step 5): the toolbox is the budget.
                const { expectedCuts: _par, ...rest } = level;
                void _par;
                onUpdateLevel(e.target.value === "" ? rest : { ...rest, expectedCuts: Number(e.target.value) });
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={1}
            />
          </label>
          
          <label className="space-y-1">
            <span className="text-muted-foreground">Base Points</span>
            <input
              type="number"
              value={level.points}
              onChange={(e) => onUpdateLevel({ ...level, points: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={1}
            />
          </label>

          {/* What this map's colored areas are worth, as a share of its points.
              Only meaningful on a map that HAS areas, so it is hidden otherwise
              rather than sitting there implying an effect it cannot have. */}
          {(level.coloredAreas ?? []).length > 0 && (
            <label className="space-y-1 col-span-2">
              <span className="text-muted-foreground">
                Colored areas carry {Math.round(areaShareOf(level) * 100)}% of this map's points
              </span>
              <input
                type="range"
                min={0}
                max={MAX_COLORED_AREA_SHARE}
                step={0.05}
                value={areaShareOf(level)}
                onChange={(e) => onUpdateLevel({
                  ...level,
                  coloredAreaShare: clampAreaShare(Number(e.target.value)),
                })}
                className="w-full"
              />
              <span className="block text-[10px] text-muted-foreground leading-relaxed">
                Paid in proportion to the areas satisfied, and withheld from the map's own
                points rather than added on top, so skipping the zones costs that share of
                the payout AND of the overtime cap. Default {Math.round(DEFAULT_COLORED_AREA_SHARE * 100)}%;
                lower it on maps where the zones sit alongside another demanding feature.
              </span>
            </label>
          )}

          {/* Map light: 1 (or blank) is the normal board; lower is an authored
              dark map. Blank rather than 1 when unset, so the YAML stays clean
              and a map that never wanted this carries no field. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">
              Map Light ({MIN_MAP_LIGHT}-1, blank = normal)
            </span>
            <input
              type="number"
              value={level.light ?? ''}
              placeholder="1"
              onChange={(e) => {
                const raw = e.target.value.trim();
                const next = { ...level };
                if (raw === '') delete next.light;
                else next.light = Math.max(MIN_MAP_LIGHT, Math.min(1, Number(raw)));
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={MIN_MAP_LIGHT}
              max={1}
              step={0.05}
            />
          </label>

          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="maxBalls"
            label="Max Balls (blank = derived)" min={1} max={12} />
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="variety"
            label="Variety % (blank = 0)" min={0} max={100} />

          {/* The map's clock. Blank is the ladder's own ramp (60s minus 10 per
              ten levels); levels 1-3 ignore it entirely. */}
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="timeLimit"
            label="Time Limit s (blank = ladder)" min={5} max={600} step={5} />
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="pickupChance"
            label="Pickup Chance % (blank = global)" min={0} max={100} scale={100}
            hint="Set at all and the global start-level gate is bypassed: 100 guarantees a token, 0 suppresses them." />
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="bugChance"
            label="Bug Chance % (blank = global)" min={0} max={100} scale={100}
            hint="The share of this map's breakables that carry a bug, rolled once when the map is dealt (capped by max_per_map). Set at all and the start-level gate is bypassed. 0 suppresses the random roll only: a shard pinned in the Entity panel still carries one." />
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="shardBombChance"
            label="Shard Bomb Chance % (blank = global)" min={0} max={100} scale={100}
            hint="The share of this map's brittle shards that carry a bomb. Blank is game-config.yml's chance from its start_level (17) on, and none before it. Set at all and that gate is bypassed both ways. A shard pinned in the Entity panel wins over either." />
          {/* Slab and chest bombs: blast or finish their box quietly. Blank is
              box_bombs.start_level (11) in game-config.yml. */}
          {/* The map's guest (GUEST_BALLS_PLAN.md): one ball of a guest type,
              dealt on top of the player's roster and shown in the brief. The
              list is the catalogue's guests (balls.yml guestOnly), never a
              list of its own. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">Guest ball (blank = none)</span>
            <select
              value={level.guest ?? ''}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.value === '') delete next.guest;
                else next.guest = e.target.value;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            >
              <option value="">(none)</option>
              {getGuestBallTypes().map(b => <option key={b.id} value={b.id}>{b.name} ({b.id})</option>)}
            </select>
          </label>
          {/* The toolbox (TOOLBOX_PLAN.md): at most four tools the map hands
              out, each a fence type or an ability from its catalogue with a
              count. The pickers read both catalogues, never a list. Blank =
              the map plays as before (owned slots, run charges, no budget). */}
          <div className="space-y-1">
            <span className="text-muted-foreground">Toolbox (blank = none; at most {TOOLBOX_MAX} tools)</span>
            {(level.toolbox ?? []).map((entry, i) => (
              <div key={i} className="flex gap-1 items-center">
                <select
                  value={entry.tool}
                  onChange={(e) => {
                    const toolbox = [...(level.toolbox ?? [])];
                    toolbox[i] = { ...toolbox[i], tool: e.target.value };
                    onUpdateLevel({ ...level, toolbox });
                  }}
                  className="flex-1 px-2 py-1 rounded bg-background border border-border"
                >
                  <optgroup label="Fences">
                    {getAllFenceTypes().map(f => <option key={f.id} value={f.id}>{f.name} ({f.id})</option>)}
                  </optgroup>
                  <optgroup label="Abilities">
                    {getAllAbilities().map(a => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
                  </optgroup>
                </select>
                <input
                  type="number"
                  value={entry.count}
                  min={0}
                  max={99}
                  onChange={(e) => {
                    const toolbox = [...(level.toolbox ?? [])];
                    toolbox[i] = { ...toolbox[i], count: Math.max(0, Math.floor(Number(e.target.value) || 0)) };
                    onUpdateLevel({ ...level, toolbox });
                  }}
                  className="w-16 px-2 py-1 rounded bg-background border border-border"
                />
                <button
                  type="button"
                  onClick={() => {
                    const toolbox = (level.toolbox ?? []).filter((_, j) => j !== i);
                    const next = { ...level };
                    if (toolbox.length === 0) delete next.toolbox;
                    else next.toolbox = toolbox;
                    onUpdateLevel(next);
                  }}
                  className="px-2 py-1 rounded border border-border text-muted-foreground"
                  title="Remove this tool"
                >
                  x
                </button>
              </div>
            ))}
            {(level.toolbox?.length ?? 0) < TOOLBOX_MAX && (
              <button
                type="button"
                onClick={() => {
                  const used = new Set((level.toolbox ?? []).map(e => e.tool));
                  const first = getAllFenceTypes().find(f => !used.has(f.id)) ?? getAllFenceTypes()[0];
                  onUpdateLevel({ ...level, toolbox: [...(level.toolbox ?? []), { tool: first.id, count: 3 }] });
                }}
                className="px-2 py-1 rounded border border-border text-muted-foreground"
              >
                + tool
              </button>
            )}
            {toolboxProblems(level.toolbox).map(problem => (
              <div key={problem} className="text-xs text-red-400">{problem}</div>
            ))}
          </div>
          {/* The brief in pictures at map start (MAP_BRIEF_PLAN.md): the
              action loop and the how glyph. Blank = guessed from the board
              (mapBriefModel.briefOf); the goal panels read the win spec. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">Brief: action (blank = from the board)</span>
            <select
              value={level.brief?.action ?? ''}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.value === '') delete next.brief;
                else next.brief = { action: e.target.value as BriefAction, how: next.brief?.how ?? 'fenceDown' };
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            >
              <option value="">(from the board)</option>
              {BRIEF_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Brief: how</span>
            <select
              value={level.brief?.how ?? ''}
              disabled={!level.brief}
              onChange={(e) => {
                if (!level.brief) return;
                onUpdateLevel({ ...level, brief: { ...level.brief, how: e.target.value as BriefHow } });
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            >
              {BRIEF_HOWS.map(h => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Box Bomb Blast (blank = from level 11)</span>
            <select
              value={level.boxBombBlast == null ? '' : level.boxBombBlast ? 'on' : 'off'}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.value === '') delete next.boxBombBlast;
                else next.boxBombBlast = e.target.value === 'on';
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            >
              <option value="">Default for this level</option>
              <option value="on">Blast (strike, carve, throw balls)</option>
              <option value="off">Quiet (the bomb only finishes its box)</option>
            </select>
            <span className="block text-[10px] text-muted-foreground leading-relaxed">Every slab and chest holds a bomb either way; this decides whether it goes up with the full blast. Below level 11 the default is quiet.</span>
          </label>
          <OptionalNumber level={level} onUpdateLevel={onUpdateLevel} field="tiltChance"
            label="Tilt Chance % (blank = 5-10)" min={0} max={100} scale={100}
            hint="Per progress tier. Needs a gravity well on the map and a level past the tilt floor to mean anything." />

          {/* Pinned mutator: the roll replaced by an authored one. Populated from
              mapMutators.yml, so a new mutator is offered here the moment it is
              authored, with nothing to remember. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">Pinned Mutator (blank = roll)</span>
            <select
              value={level.mutator ?? ''}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.value === '') delete next.mutator;
                else next.mutator = e.target.value;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
            >
              <option value="">(procedural roll)</option>
              {getMapMutators().map(m => (
                <option key={m.id} value={m.id}>{m.name} ({m.id})</option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 pt-5">
            <input
              type="checkbox"
              checked={level.neverRotates === true}
              onChange={(e) => {
                const next = { ...level };
                if (e.target.checked) next.neverRotates = true;
                else delete next.neverRotates;
                onUpdateLevel(next);
              }}
            />
            <span className="text-muted-foreground">Never rotates (screen-relative design)</span>
          </label>

          {/* Board edge kicks: a speed multiplier per side on contact. 1 or
              blank is a plain bounce. A side's BEARING (fire the ball along a
              heading) stays YAML-only: it is rare, and a wrong one strands a map. */}
          <div className="col-span-2 space-y-1">
            <span className="text-muted-foreground">Board Edge Kick (x speed; blank = 1)</span>
            <div className="grid grid-cols-4 gap-1">
              {BOARD_SIDES.map(side => (
                <label key={side} className="space-y-0.5">
                  <span className="block text-[10px] text-muted-foreground capitalize">{side}</span>
                  <input
                    type="number"
                    value={edgeKick(level.boardEdges, side) ?? ''}
                    placeholder="1"
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      const edges: BoardEdgeSpecs = { ...(level.boardEdges ?? {}) };
                      const spec = { ...(edges[side] ?? {}) };
                      if (v === '' || Number(v) === 1) delete spec.kick;
                      else spec.kick = Math.max(0.25, Math.min(3, Number(v)));
                      if (Object.keys(spec).length === 0) delete edges[side];
                      else edges[side] = spec;
                      const next = { ...level };
                      if (Object.keys(edges).length === 0) delete next.boardEdges;
                      else next.boardEdges = edges;
                      onUpdateLevel(next);
                    }}
                    className="w-full px-1 py-1 rounded bg-background border border-border"
                    min={0.25}
                    max={3}
                    step={0.05}
                  />
                </label>
              ))}
            </div>
          </div>

          <label className="space-y-1">
            <span className="text-muted-foreground">Random Shapes %</span>
            <input
              type="number"
              value={level.randomShapes ?? 20}
              onChange={(e) => onUpdateLevel({ ...level, randomShapes: Number(e.target.value) })}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={0}
              max={100}
            />
          </label>

          {/* The map's tempo. Blank rather than 100 when unset, the same way Map
              Light is, so "this map does not say" and "this map says normal"
              stay different things in the file. */}
          <label className="space-y-1">
            <span className="text-muted-foreground">Ball Speed % (blank = 100)</span>
            <input
              type="number"
              value={level.ballSpeedScale != null ? Math.round(level.ballSpeedScale * 100) : ''}
              onChange={(e) => {
                const next = { ...level };
                const raw = e.target.value;
                if (raw === '') delete next.ballSpeedScale;
                else next.ballSpeedScale = Math.max(0.25, Math.min(2, Number(raw) / 100));
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={25}
              max={200}
              step={5}
            />
          </label>
        </div>

        {/* Weather: the heading this map's air drifts on (motes.ts). Scenery,
            so it belongs to the map. SCREEN space, like the light and the
            board edges: snow falls down the screen whichever of the four ways
            the map was dealt. Both blank is still air. */}
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label className="space-y-1">
            <span className="text-muted-foreground">Weather X (blank = still)</span>
            <input
              type="number"
              value={level.weather?.x ?? ''}
              onChange={(e) => {
                const next = { ...level };
                const raw = e.target.value;
                const x = raw === '' ? 0 : Number(raw);
                const w = clampWeather({ x, y: level.weather?.y ?? 0 });
                if (w) next.weather = w; else delete next.weather;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={-WEATHER_MAX}
              max={WEATHER_MAX}
              step={2}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Weather Y (positive = falls)</span>
            <input
              type="number"
              value={level.weather?.y ?? ''}
              onChange={(e) => {
                const next = { ...level };
                const raw = e.target.value;
                const y = raw === '' ? 0 : Number(raw);
                const w = clampWeather({ x: level.weather?.x ?? 0, y });
                if (w) next.weather = w; else delete next.weather;
                onUpdateLevel(next);
              }}
              className="w-full px-2 py-1 rounded bg-background border border-border"
              min={-WEATHER_MAX}
              max={WEATHER_MAX}
              step={2}
            />
          </label>
        </div>
      </div>
      
      {/* What this map actually asks of the player, above the payout preview:
          the win is the design decision, the score is its consequence. */}
      <WinConditionsPanel level={level} onUpdateLevel={onUpdateLevel} />

      {/* Scoring Preview Panel */}
      <ScoringPreviewPanel level={level} />
    </div>
  );
}