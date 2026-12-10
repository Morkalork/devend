/**
 * The toolbox (TOOLBOX_PLAN.md): the row below the board as at most four
 * tools the MAP hands out, each with a count. A tool is a fence type
 * (fences.yml) or an ability (abilities.yml). A fence tool is a mode with a
 * count: the selected one is what the next cut draws, and a completed cut
 * spends one. An ability tool fires on tap and spends one. When every count
 * is at zero and the map is not won, the player is out of moves.
 *
 * A map without a `toolbox:` plays as it always has: the owned fence slots,
 * the run's banked ability charges, no budget. Nothing here runs for it.
 */
import type { LevelConfig, ToolboxEntry } from "@/types/level";
import { getAllFenceTypes, STANDARD_FENCE_ID } from "@/lib/fences";
import { getAbility } from "@/lib/abilities";

/** How many tool types a map may hand out: four tiles read on a phone, and four is a hand. */
export const TOOLBOX_MAX = 4;

export type ToolKind = "fence" | "ability";

export interface ToolboxTool {
  id: string;
  kind: ToolKind;
  /** What the map handed out. */
  count: number;
  /** What is left; counts down. */
  left: number;
}

/** Which catalogue an id belongs to, or null for neither. */
export function toolKindOf(id: string): ToolKind | null {
  if (getAllFenceTypes().some(f => f.id === id)) {
    return "fence";
  }
  if (getAbility(id)) {
    return "ability";
  }
  return null;
}

/**
 * The map's toolbox as the game plays it, or null for a map without one.
 * Unknown ids are dropped, a repeated id keeps its first entry, a fifth entry
 * is dropped (the Map Builder refuses it), and a count is a whole number of
 * at least zero.
 */
export function resolveToolbox(level: Pick<LevelConfig, "toolbox">): ToolboxTool[] | null {
  if (!level.toolbox) {
    return null;
  }
  const out: ToolboxTool[] = [];
  for (const entry of level.toolbox) {
    if (out.length >= TOOLBOX_MAX) {
      break;
    }
    const kind = toolKindOf(entry.tool);
    if (!kind || out.some(t => t.id === entry.tool)) {
      continue;
    }
    const count = Math.max(0, Math.floor(Number(entry.count) || 0));
    out.push({ id: entry.tool, kind, count, left: count });
  }
  return out;
}

/** A fresh copy, for a map restart. */
export function refillToolbox(tools: readonly ToolboxTool[]): ToolboxTool[] {
  return tools.map(t => ({ ...t, left: t.count }));
}

/** The fence tools with something left, in the map's order. */
export function fencesLeft(tools: readonly ToolboxTool[]): ToolboxTool[] {
  return tools.filter(t => t.kind === "fence" && t.left > 0);
}

/** Can a cut be started at all? */
export function canDrawFence(tools: readonly ToolboxTool[]): boolean {
  return fencesLeft(tools).length > 0;
}

/**
 * The fence type the next cut draws: the preferred one while it has any
 * left, else the first fence tool that has, else null (no fence can be
 * drawn). The standard fence is no default here: a map that hands out none
 * has none.
 */
export function nextFence(tools: readonly ToolboxTool[], preferred: string | undefined): string | null {
  const open = fencesLeft(tools);
  if (preferred && open.some(t => t.id === preferred)) {
    return preferred;
  }
  return open[0]?.id ?? null;
}

/** Spend one of a tool. False when the map did not hand it out or it is used up. */
export function spendTool(tools: ToolboxTool[], id: string): boolean {
  const tool = tools.find(t => t.id === id);
  if (!tool || tool.left <= 0) {
    return false;
  }
  tool.left -= 1;
  return true;
}

export function toolLeft(tools: readonly ToolboxTool[], id: string): number {
  return tools.find(t => t.id === id)?.left ?? 0;
}

/** Every count at zero: out of moves. */
export function toolboxExhausted(tools: readonly ToolboxTool[]): boolean {
  return tools.every(t => t.left <= 0);
}

/** What the map handed out, as a total, for the ticket's words. */
export function toolboxTotal(entries: readonly ToolboxEntry[]): number {
  return entries.reduce((n, e) => n + Math.max(0, Math.floor(Number(e.count) || 0)), 0);
}

/** The ability tools as the ability bar reads charges: { id -> left }. */
export function toolboxCharges(tools: readonly ToolboxTool[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of tools) {
    if (t.kind === "ability") {
      out[t.id] = t.left;
    }
  }
  return out;
}

/** The problems a Map Builder shows beside a draft toolbox. */
export function toolboxProblems(entries: readonly ToolboxEntry[] | undefined): string[] {
  if (!entries) {
    return [];
  }
  const out: string[] = [];
  if (entries.length > TOOLBOX_MAX) {
    out.push(`at most ${TOOLBOX_MAX} tools; this has ${entries.length}`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (!toolKindOf(e.tool)) {
      out.push(`${e.tool} is in neither fences.yml nor abilities.yml`);
    }
    if (seen.has(e.tool)) {
      out.push(`${e.tool} is listed twice`);
    }
    seen.add(e.tool);
    if (!(Number(e.count) >= 0)) {
      out.push(`${e.tool} needs a count of 0 or more`);
    }
  }
  return out;
}

export { STANDARD_FENCE_ID };
