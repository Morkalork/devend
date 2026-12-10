/**
 * ToolboxBar - the row below the board on a map that hands out a toolbox
 * (TOOLBOX_PLAN.md): at most four tools, fences and abilities alike, each
 * with its count, counting down.
 *
 * It stands in for BOTH the fence-slot bar and the ability bar: a fence tile
 * is a mode with a count (the selected one is what the next cut draws, and a
 * completed cut spends one), an ability tile fires on tap and spends one. A
 * tile at zero stays on the row, greyed, so the player sees what they used
 * up; its hold still explains it. One row, HUD.fenceRow tall, always drawn
 * on a toolbox map, even with one tool: the count is the point.
 *
 *  - Tap a fence tile: select it. Tap an ability tile: use it (a targeted one
 *    arms, as on the ability bar).
 *  - Long-press (450ms): the explainer, the house gesture, with the cards the
 *    two bars already have.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getFenceType, type FenceTypeDef } from "@/lib/fences";
import { getAbility, type AbilityDef } from "@/lib/abilities";
import type { ToolboxTool } from "@/lib/toolbox";
import { contentText } from "@/i18n/content";
import { HoldHint, Label, Pressable, RADIUS, ScrollView, TEXT, View, tint, COLOR } from "../kit/ui";
import { HUD } from "./hudMetrics";
import { FenceTypeInfoModal } from "./FenceTypeInfoModal";
import { AbilityInfoModal } from "./AbilityInfoModal";
import { AbilityIcon } from "./AbilityIcon";
import { ScreenOverlay } from "./bottomOverlay";
import { GlowRing } from "./bottomParts";
import { cssColor, toolTileLook, TOUCH_TARGET } from "./bottomModel";

interface ToolboxBarProps {
  tools: readonly ToolboxTool[];
  /** The fence the next cut draws. */
  selectedFenceId: string;
  accentColor: string;
  onSelectFence: (fenceTypeId: string) => void;
  /** Fire (or arm, for a targeted one) an ability tool. */
  onUseAbility: (abilityId: string) => void;
  armedAbilityId?: string | null;
  /** Signals when an explainer opens/closes, so the shell can pause the game. */
  onInfoOpenChange?: (open: boolean) => void;
  /** Admin/Playground: no explainer on hold. */
  noInfo?: boolean;
}

const TILE_TEXT = 11;

export function ToolboxBar({
  tools, selectedFenceId, accentColor, onSelectFence, onUseAbility, armedAbilityId, onInfoOpenChange, noInfo = false,
}: ToolboxBarProps) {
  const { t } = useTranslation();
  const [fenceInfo, setFenceInfo] = useState<FenceTypeDef | null>(null);
  const [abilityInfo, setAbilityInfo] = useState<AbilityDef | null>(null);

  useEffect(() => {
    onInfoOpenChange?.(!!fenceInfo || !!abilityInfo);
    return () => onInfoOpenChange?.(false);
  }, [fenceInfo, abilityInfo, onInfoOpenChange]);

  return (
    <>
      <ScrollView direction="horizontal" layout={{ height: HUD.fenceRow, alignSelf: "stretch", backgroundColor: tint(COLOR.black, 0.55) }}>
        <View layout={{
          flexDirection: "row", alignItems: "center", gap: 6, marginLeft: "auto", marginRight: "auto",
          paddingLeft: 12, paddingRight: 12, paddingTop: 4, paddingBottom: 4,
        }}>
          {tools.map(tool => {
            const fence = tool.kind === "fence" ? getFenceType(tool.id) : null;
            const ability = tool.kind === "ability" ? getAbility(tool.id) ?? null : null;
            const color = cssColor((fence?.color || ability?.color) ?? accentColor, cssColor(accentColor));
            const active = tool.kind === "fence" ? selectedFenceId === tool.id : armedAbilityId === tool.id;
            const look = toolTileLook(tool, active);
            const name = fence ? contentText.fenceName(t, fence) : ability ? contentText.abilityName(t, ability) : tool.id;
            const onTap = () => {
              if (tool.left <= 0) {
                return;
              }
              if (tool.kind === "fence") {
                onSelectFence(tool.id);
              } else {
                onUseAbility(tool.id);
              }
            };
            const onHold = () => {
              if (noInfo) {
                return;
              }
              if (fence) {
                setFenceInfo(fence);
              } else if (ability) {
                setAbilityInfo(ability);
              }
            };
            return (
              <Pressable
                key={tool.id}
                label={`tool-${tool.id}`}
                onTap={onTap}
                onHold={onHold}
                pressedAlpha={0.8}
                alpha={look.alpha}
                layout={{
                  flexDirection: "row", alignItems: "center", gap: 6, height: TOUCH_TARGET,
                  paddingLeft: 10, paddingRight: 10, borderRadius: RADIUS.md,
                  borderWidth: 1, borderColor: color, backgroundColor: tint(color, look.fillAlpha),
                }}
              >
                {look.ring && <GlowRing color={color} />}
                {/* A fence tile wears the fence's stripe, the colour the cut will be; an ability its glyph. */}
                {fence && <View layout={{ width: 3, height: 18, borderRadius: 1.5, backgroundColor: color }} />}
                {ability && <AbilityIcon kind={ability.kind} size={16} color={color} />}
                <Label text={name} size={TILE_TEXT} weight="700" font="mono" color={color} />
                {/* The count, large: what is left, counting down. */}
                <Label text={String(tool.left)} size={TEXT.lg} weight="700" font="display" color={color} />
                <HoldHint color={color} size={12} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {fenceInfo && (
        <ScreenOverlay>
          <FenceTypeInfoModal fence={fenceInfo} onClose={() => setFenceInfo(null)} />
        </ScreenOverlay>
      )}
      {abilityInfo && (
        <ScreenOverlay>
          <AbilityInfoModal ability={abilityInfo} onClose={() => setAbilityInfo(null)} />
        </ScreenOverlay>
      )}
    </>
  );
}
