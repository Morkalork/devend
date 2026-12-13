/**
 * The map's brief in pictures (MAP_BRIEF_PLAN.md): the ticket at map start,
 * drawn instead of written, for a player who would rather not read.
 *
 * Three panels. DO THIS plays the action the map wants as a short loop (a
 * ball into a glass brick, three hits on a slab, a slip past the patrol);
 * GOAL shows what the win counts with the map's own numbers over it; HOW
 * shows the fence that gets you there. The clock is a number in the corner.
 * Nothing about losing is pictured.
 *
 * The words are one gesture away, never gone: READ IT turns the card into the
 * map's ticket (AcceptanceTicket, premise and criteria as before), and holding
 * a panel shows that panel's sentence alone, the game's standard gesture.
 *
 * The loops are the same glass, amber, ball and fence the board draws, in
 * Pixi Graphics redrawn on the UI ticker (mapBriefScenes.ts). Their timing is
 * in mapBriefModel.ts, where a test can read it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useTick } from "@pixi/react";
import type { Graphics, Ticker } from "pixi.js";
import { Clock, Info, List, Image } from "lucide-react";
import type { BriefAction, LevelConfig } from "@/types/level";
import type { WinSpec } from "@/types/winSpec";
import type { Criterion } from "@/lib/winConditions";
import { contentText } from "@/i18n/content";
import { Appear, Icon, Label, Modal, Pressable, RADIUS, ROLE, TEXT, View, hex, tint, useUiScreen } from "../kit/ui";
import { tutorialCardWidth } from "./TutorialOverlayModel";
import { AcceptanceTicket } from "./AcceptanceTicket";
import { actionText, briefGoals, briefOf, goalFigure, howText, loopPhase, type BriefGoal } from "./mapBriefModel";
import { drawAction, drawGoal, drawGuest, drawHow, GLYPH_H, GLYPH_W, GUEST_H, GUEST_W, SCENE_H, SCENE_W } from "./mapBriefScenes";
import { getBallType } from "@/lib/ballTypes";
import { resolveToolbox, type ToolboxTool } from "@/lib/toolbox";
import { getFenceType } from "@/lib/fences";
import { getAbility } from "@/lib/abilities";

export interface MapBriefProps {
  level: LevelConfig;
  levelNumber: number;
  /** The win as this run resolves it (resolveWinSpec). */
  spec: WinSpec;
  /** The clock in seconds, or null for an untimed map. */
  clockSeconds: number | null;
  accent: number;
  width: number;
  /** READ IT: the caller shows the words. */
  onRead: () => void;
  /** Hold on a panel: the caller shows this sentence. */
  onExplain: (text: string) => void;
  /** A tap on the card: the caller closes the brief. */
  onTap?: () => void;
  /** The run's bonus on every tool count (the tree's Contingency Budget), so the tiles show what the row will. */
  toolboxBonus?: number;
}

const PANEL_PAD = 10;
const CARD_PAD = 16;

/** The DO THIS loop, redrawn every frame of the UI ticker. */
/** The element wants a draw callback; the ticker does the drawing, so this one only clears. */
const clearOnly = (g: Graphics) => { g.clear(); };

function ActionLoop({ action, width }: { action: BriefAction; width: number }) {
  const ref = useRef<Graphics | null>(null);
  const elapsed = useRef(0);
  const scale = width / SCENE_W;
  const height = Math.round(SCENE_H * scale);
  useTick(useCallback((ticker: Ticker) => {
    const g = ref.current;
    if (!g || g.destroyed) {
      return;
    }
    elapsed.current += ticker.deltaMS / 1000;
    g.scale.set(scale);
    drawAction(g, action, loopPhase(action, elapsed.current));
  }, [action, scale]));
  return (
    <View layout={{ width, height }}>
      <pixiGraphics ref={ref} draw={clearOnly} layout={false} />
    </View>
  );
}

/** A static glyph, drawn once at its box's scale. */
function Glyph({ draw, width }: { draw: (g: Graphics) => void; width: number }) {
  const scale = width / GLYPH_W;
  const height = Math.round(GLYPH_H * scale);
  const drawScaled = useCallback((g: Graphics) => {
    g.scale.set(scale);
    draw(g);
  }, [draw, scale]);
  return (
    <View layout={{ width, height }}>
      <pixiGraphics draw={drawScaled} layout={false} />
    </View>
  );
}

function Caption({ text, color = ROLE.muted }: { text: string; color?: number }) {
  return <Label text={text} size={TEXT.xs} weight="700" upper letterSpacing={1.2} color={color} />;
}

export function MapBrief({ level, levelNumber, spec, clockSeconds, accent, width, onRead, onExplain, onTap , toolboxBonus }: MapBriefProps) {
  const { t } = useTranslation();
  const brief = briefOf(level);
  const goals = briefGoals(spec, level);
  const name = level.name ? contentText.levelName(t, { id: level.id, name: level.name }) : t("pipeline.level", { level: levelNumber });
  const inner = width - CARD_PAD * 2;
  const sceneWidth = inner - PANEL_PAD * 2;
  // The small panels share a row: every goal, then the how.
  const columns = goals.length + 1;
  const gap = 10;
  const panelWidth = Math.floor((inner - gap * (columns - 1)) / columns);
  const glyphWidth = Math.min(GLYPH_W, panelWidth - PANEL_PAD * 2);
  const panel = { flex: 1, padding: PANEL_PAD, gap: 6, alignItems: "center" as const, borderRadius: RADIUS.md, backgroundColor: ROLE.surface, borderWidth: 1, borderColor: ROLE.edge };
  const drawHowGlyph = useCallback((g: Graphics) => drawHow(g, brief.how), [brief.how]);
  // A toolbox map (TOOLBOX_PLAN.md): the HOW panel shows the map's tools with
  // their counts, since the tools ARE the how; the hold says what each is.
  const tools = resolveToolbox(level, toolboxBonus ?? 0);
  // The map's guest (GUEST_BALLS_PLAN.md): the ball the map deals on top of
  // the player's own, shown before the clock starts so it changes the plan
  // rather than surprising it.
  const guest = level.guest ? getBallType(level.guest) : undefined;
  const guestColor = guest ? parseInt(guest.color.replace("#", ""), 16) : 0;
  const drawGuestGlyph = useCallback((g: Graphics) => {
    if (guest) {
      drawGuest(g, guestColor, guest.ability);
    }
  }, [guest, guestColor]);

  return (
    // No tap handler on the card itself: a tap bubbles up from whatever it
    // landed on (usePress has no target check), so a card that dismissed on
    // tap also dismissed on READ IT. The panels dismiss; the buttons do their
    // own thing; the card's bare frame swallows the rest.
    <Pressable pressedAlpha={1} label="map-brief" layout={{
      width, padding: CARD_PAD, gap: 12, borderRadius: RADIUS.lg,
      backgroundColor: ROLE.raised, borderWidth: 1, borderColor: tint(accent, 0.5),
    }}>
      {/* Level, name, clock. */}
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View layout={{ width: 34, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: tint(accent, 0.18), borderWidth: 1, borderColor: tint(accent, 0.5) }}>
          <Label text={String(levelNumber)} size={TEXT.base} font="display" weight="700" color={accent} />
        </View>
        <View layout={{ flex: 1 }}>
          <Label text={name} size={TEXT.xl} font="display" weight="700" upper color={ROLE.ink} truncate />
        </View>
        {clockSeconds != null && (
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon icon={Clock} size={18} color={ROLE.hours} />
            <Label text={String(clockSeconds)} size={TEXT.xl} font="display" weight="700" color={ROLE.hours} />
          </View>
        )}
      </View>

      {/* DO THIS: the loop. */}
      <Pressable label="brief-action" onHold={() => onExplain(actionText(t, brief.action))} onTap={onTap} pressedAlpha={0.9}
        layout={{ ...panel, alignSelf: "stretch", flex: 0 }}>
        <Caption text={t("brief.doThis")} color={accent} />
        <ActionLoop action={brief.action} width={sceneWidth} />
      </Pressable>

      {/* GUEST: the ball the map deals. */}
      {guest && (
        <Pressable label="brief-guest" onHold={() => onExplain(contentText.ballDesc(t, guest))} onTap={onTap} pressedAlpha={0.9}
          layout={{ ...panel, flexDirection: "row", alignSelf: "stretch", flex: 0, gap: 10 }}>
          <View layout={{ width: GUEST_W, height: GUEST_H }}>
            <pixiGraphics draw={drawGuestGlyph} layout={false} />
          </View>
          <View layout={{ flex: 1, gap: 2 }}>
            <Caption text={t("brief.guest")} color={guestColor} />
            <Label text={contentText.ballName(t, guest.id)} size={TEXT.base} font="display" weight="700" upper color={ROLE.ink} truncate />
          </View>
          <Icon icon={Info} size={12} color={ROLE.muted} />
        </Pressable>
      )}

      {/* GOAL(s) and HOW. */}
      <View layout={{ flexDirection: "row", gap, alignItems: "stretch" }}>
        {goals.map((goal, i) => (
          <GoalPanel key={i} goal={goal} width={panelWidth} glyphWidth={glyphWidth} panel={panel} accent={accent}
            onHold={() => onExplain(criterionTextFor(goal, level, t))} onTap={onTap} />
        ))}
        {tools ? (
          <Pressable label="brief-tools" onHold={() => onExplain(toolsText(t, tools))} onTap={onTap} pressedAlpha={0.9} layout={{ ...panel, width: panelWidth, flex: 0 }}>
            <Caption text={t("brief.tools")} />
            <ToolTiles tools={tools} width={glyphWidth} accent={accent} />
            <Icon icon={Info} size={12} color={ROLE.muted} />
          </Pressable>
        ) : (
          <Pressable label="brief-how" onHold={() => onExplain(howText(t, brief.how))} onTap={onTap} pressedAlpha={0.9} layout={{ ...panel, width: panelWidth, flex: 0 }}>
            <Caption text={t("brief.how")} />
            <Glyph draw={drawHowGlyph} width={glyphWidth} />
            <Icon icon={Info} size={12} color={ROLE.muted} />
          </Pressable>
        )}
      </View>

      {/* The words, one tap away; and the hint that a hold works. */}
      <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Pressable label="brief-read" onTap={onRead} layout={{
          flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingLeft: 14, paddingRight: 14,
          borderRadius: RADIUS.md, backgroundColor: ROLE.surface, borderWidth: 1, borderColor: ROLE.edge,
        }}>
          <Icon icon={List} size={16} color={ROLE.ink} />
          <Label text={t("brief.readIt")} size={TEXT.sm} font="display" weight="700" letterSpacing={1} color={ROLE.ink} />
        </Pressable>
        <View layout={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
          <Icon icon={Info} size={13} color={ROLE.muted} />
          <Label text={t("brief.holdHint")} size={TEXT.xs} color={ROLE.muted} truncate />
        </View>
      </View>
    </Pressable>
  );
}

/** A tool's colour and name, from its catalogue. */
function toolFace(tool: ToolboxTool, t: ReturnType<typeof useTranslation>["t"], accent: number): { color: number; name: string } {
  if (tool.kind === "fence") {
    const f = getFenceType(tool.id);
    return { color: f.color ? parseInt(f.color.replace("#", ""), 16) : accent, name: contentText.fenceName(t, f) };
  }
  const a = getAbility(tool.id);
  return { color: a?.color ? parseInt(a.color.replace("#", ""), 16) : accent, name: a ? contentText.abilityName(t, a) : tool.id };
}

/** The toolbox in the brief: a tile per tool, its colour and its count, at most four across. */
function ToolTiles({ tools, width, accent }: { tools: ToolboxTool[]; width: number; accent: number }) {
  const { t } = useTranslation();
  const gap = 4;
  const tile = Math.floor((width - gap * Math.max(0, tools.length - 1)) / Math.max(1, tools.length));
  return (
    <View layout={{ width, height: GLYPH_H * (width / GLYPH_W), flexDirection: "row", gap, alignItems: "center", justifyContent: "center" }}>
      {tools.map(tool => {
        const face = toolFace(tool, t, accent);
        return (
          <View key={tool.id} layout={{ width: tile, height: 54, borderRadius: 6, borderWidth: 1, borderColor: face.color, backgroundColor: tint(face.color, 0.12), alignItems: "center", justifyContent: "center", gap: 2 }}>
            <View layout={{ width: tile - 12, height: 3, borderRadius: 1.5, backgroundColor: face.color }} />
            <Label text={String(tool.count)} size={TEXT.lg} font="display" weight="700" color={face.color} />
          </View>
        );
      })}
    </View>
  );
}

/** The words behind a hold on the TOOLS panel: each tool and its count, then the rule. */
function toolsText(t: ReturnType<typeof useTranslation>["t"], tools: ToolboxTool[]): string {
  const list = tools.map(tool => `${tool.count} x ${toolFace(tool, t, 0).name}`).join(", ");
  return `${list}. ${t("brief.toolsRule")}`;
}

function criterionTextFor(goal: BriefGoal, level: LevelConfig, t: ReturnType<typeof useTranslation>["t"]): string {
  // The goal's own words are the criteria row the ticket shows; the brief
  // knows only the clause, so it says the figure and the thing in plain words.
  const figure = goalFigure(goal);
  const what = t(`brief.goalWord.${goal.kind}`, { defaultValue: "" }) as string;
  const line = `${figure.big}${figure.small ? " " + figure.small : ""}`;
  return what ? `${what}: ${line}` : `${level.name ?? ""} ${line}`.trim();
}

function GoalPanel({ goal, width, glyphWidth, panel, accent, onHold, onTap }: {
  goal: BriefGoal; width: number; glyphWidth: number; panel: Record<string, unknown>; accent: number; onHold: () => void; onTap?: () => void;
}) {
  const { t } = useTranslation();
  const figure = goalFigure(goal);
  const draw = useCallback((g: Graphics) => drawGoal(g, goal), [goal]);
  return (
    <Pressable label={`brief-goal-${goal.kind}`} onHold={onHold} onTap={onTap} pressedAlpha={0.9} layout={{ ...panel, width, flex: 0 }}>
      <Caption text={t("brief.goal")} />
      <Glyph draw={draw} width={glyphWidth} />
      <View layout={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
        <Label text={figure.big} size={TEXT["2xl"]} font="display" weight="700" color={accent} />
        {figure.small !== "" && <Label text={figure.small} size={TEXT.sm} font="display" color={ROLE.muted} />}
      </View>
    </Pressable>
  );
}

// ── The modal: the brief over the board, with the words behind READ IT ─────

export interface MapBriefModalProps {
  level: LevelConfig;
  levelNumber: number;
  spec: WinSpec;
  clockSeconds: number | null;
  /** The ticket's rows, for the words (winConditions). */
  criteria: Criterion[];
  accentColor?: string;
  /** Open on the words rather than the pictures (the Specs panel's "how to win"). */
  startWithWords?: boolean;
  onDismiss: () => void;
  /** The run's bonus on every tool count (MapBriefProps.toolboxBonus). */
  toolboxBonus?: number;
}

export function MapBriefModal({ level, levelNumber, spec, clockSeconds, criteria, accentColor = "#00ff88", startWithWords = false, onDismiss, toolboxBonus }: MapBriefModalProps) {
  const { t } = useTranslation();
  const screen = useUiScreen();
  const accent = hex(accentColor);
  const [words, setWords] = useState(startWithWords);
  const [explain, setExplain] = useState<string | null>(null);
  useEffect(() => { setWords(startWithWords); }, [startWithWords, level.id]);
  const width = tutorialCardWidth(screen.width);
  const full = { position: "absolute" as const, left: 0, top: 0, width: screen.width, height: screen.height };
  return (
    <View layout={full} zIndex={60}>
      <Appear duration={0.2} layout={{ width: screen.width, height: screen.height }}>
        {/* The scrim is a SIBLING of the card, as in the kit's Modal, never its
            parent: a tap on a button inside the card must not bubble into
            "tap anywhere to start". Outside the card, and the hint under it,
            dismiss. */}
        <Pressable onTap={onDismiss} pressedAlpha={1} label="brief-dismiss" layout={{ ...full, backgroundColor: tint(0x000000, 0.75) }} />
        <View layout={{ ...full, alignItems: "center", justifyContent: "center", padding: 24, gap: 14 }}>
          <Appear fromY={12} duration={0.25}>
            {words ? (
              <AcceptanceTicket rows={criteria} levelNumber={levelNumber} levelId={level.id} levelName={level.name} levelPremise={level.premise}
                accent={accent} width={width}
                footer={(
                  <Pressable label="brief-pictures" onTap={() => setWords(false)} layout={{
                    alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingLeft: 14, paddingRight: 14, marginTop: 4,
                    borderRadius: RADIUS.md, backgroundColor: ROLE.surface, borderWidth: 1, borderColor: ROLE.edge,
                  }}>
                    <Icon icon={Image} size={16} color={ROLE.ink} />
                    <Label text={t("brief.pictures")} size={TEXT.sm} font="display" weight="700" letterSpacing={1} color={ROLE.ink} />
                  </Pressable>
                )} />
            ) : (
              <MapBrief level={level} levelNumber={levelNumber} spec={spec} clockSeconds={clockSeconds} accent={accent} width={width}
                onRead={() => setWords(true)} onExplain={setExplain} onTap={onDismiss} toolboxBonus={toolboxBonus} />
            )}
          </Appear>
          <Pressable onTap={onDismiss} pressedAlpha={0.8} label="brief-start" layout={{ minHeight: 44, paddingLeft: 16, paddingRight: 16, alignItems: "center", justifyContent: "center" }}>
            <Label text={t("brief.tapToStart")} size={TEXT.xs} font="display" letterSpacing={1.5} upper color={ROLE.muted} />
          </Pressable>
        </View>
      </Appear>
      {explain !== null && (
        <Modal screen={screen} onClose={() => setExplain(null)} accent={accent} maxWidth={360}>
          <Label text={explain} size={TEXT.base} lineHeight={24} color={ROLE.ink} wrap />
        </Modal>
      )}
    </View>
  );
}
