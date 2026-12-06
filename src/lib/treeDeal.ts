/**
 * The dealt tree: every run its own (BALL_TREE_PLAN.md, "the shuffled tree").
 *
 * The tree's nodes come in FAMILIES (tree.yml `family`): a short chain such as
 * Fast Compile then Fast Compile+, whose prerequisites never leave the family.
 * A run does not see the whole catalogue. It is dealt:
 *
 *   1. The families are shuffled from the run seed.
 *   2. The first four whose root is cheap (a Junior node) are open at the start,
 *      one in each direction from the root.
 *   3. The first time any END of an open family is bought (a node nothing else
 *      in its family requires), the next family in the run's order opens,
 *      hanging off that end.
 *
 * So the families stay whole, the order between them changes every run, and a
 * family whose root is not cheap (more fences at once, the guardrails, the
 * second ball) can only arrive by finishing another one.
 *
 * The fleet is a family too: the second ball, then the third. Its nodes are not
 * catalogue entries but the roster's size, so they are named here.
 *
 * Pure. The session keeps a TreeDeal for the run (and saves it with the run);
 * the bot keeps its own.
 */
import type { UpgradeConfig } from "@/types/upgrade";

export const FLEET_FAMILY = "fleet";
/** The fleet family's node for the roster's n-th ball. */
export function fleetNodeId(n: number): string {
  return `fleet:${n}`;
}
export function isFleetNode(id: string): boolean {
  return id.startsWith("fleet:");
}
/** Which ball a fleet node buys: 2 or 3. */
export function fleetBall(id: string): number {
  return Number(id.slice("fleet:".length));
}

/** How many families are open before any is finished. */
export const START_FAMILIES = 4;

export interface FamilyNode {
  id: string;
  /** Prerequisites inside the family (a "+" counts its base). */
  requires: string[];
}

export interface TreeFamily {
  id: string;
  nodes: FamilyNode[];
  /** Its root is a Junior node, so it may be one of the first four. */
  cheap: boolean;
}

export interface OpenFamily {
  family: string;
  /** The family whose end opened this one; null for the first four. */
  from: string | null;
  /** The node bought that opened it; null for the first four. */
  after: string | null;
}

export interface TreeDeal {
  /** Every family, in the order this run deals them. */
  order: string[];
  /** The families open so far, in the order they opened. */
  opened: OpenFamily[];
}

/** What a node of the tree requires: its prerequisites and the node a "+" rides on. */
export function nodeRequires(node: UpgradeConfig): string[] {
  return [...(node.prerequisites ?? []), ...(node.upgradeOf ? [node.upgradeOf] : [])];
}

/**
 * The tree's families from its catalogue, in catalogue order, then the fleet
 * (one node per ball past the first, up to `rosterMax`).
 */
export function familiesOf(nodes: readonly UpgradeConfig[], rosterMax: number): TreeFamily[] {
  const out = new Map<string, TreeFamily>();
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes) {
    if (!n.family) {
      continue;
    }
    let fam = out.get(n.family);
    if (!fam) {
      fam = { id: n.family, nodes: [], cheap: false };
      out.set(n.family, fam);
    }
    const requires = nodeRequires(n).filter(r => byId.get(r)?.family === n.family);
    fam.nodes.push({ id: n.id, requires });
    if (requires.length === 0 && n.tier === "Junior") {
      fam.cheap = true;
    }
  }
  const fleet: FamilyNode[] = [];
  for (let n = 2; n <= rosterMax; n++) {
    fleet.push({ id: fleetNodeId(n), requires: n === 2 ? [] : [fleetNodeId(n - 1)] });
  }
  if (fleet.length > 0) {
    out.set(FLEET_FAMILY, { id: FLEET_FAMILY, nodes: fleet, cheap: false });
  }
  return [...out.values()];
}

/** The ends of a family: the nodes nothing else in it requires. */
export function familyEnds(family: TreeFamily): string[] {
  const required = new Set(family.nodes.flatMap(n => n.requires));
  return family.nodes.filter(n => !required.has(n.id)).map(n => n.id);
}

/**
 * A run's deal: the families shuffled by `rng`, the first START_FAMILIES cheap
 * ones open. With fewer cheap families than that, as many as there are.
 */
export function dealTree(families: readonly TreeFamily[], rng: () => number): TreeDeal {
  const ids = families.map(f => f.id);
  // Fisher-Yates, from the end, one draw a swap.
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = ids[i];
    ids[i] = ids[j];
    ids[j] = tmp;
  }
  const cheap = new Set(families.filter(f => f.cheap).map(f => f.id));
  const start = ids.filter(id => cheap.has(id)).slice(0, START_FAMILIES);
  const order = [...start, ...ids.filter(id => !start.includes(id))];
  return { order, opened: start.map(family => ({ family, from: null, after: null })) };
}

/** Every family open: Admin's "open the whole tree", and the fixed-tree tests. */
export function openDeal(families: readonly TreeFamily[]): TreeDeal {
  return { order: families.map(f => f.id), opened: families.map(f => ({ family: f.id, from: null, after: null })) };
}

/**
 * Open the next family for every open family that has an end owned and has not
 * opened one yet, in the order they opened, until nothing changes. Called
 * after every purchase; returns the same deal when nothing opened.
 */
export function advanceDeal(deal: TreeDeal, families: readonly TreeFamily[], owns: (id: string) => boolean): TreeDeal {
  const byId = new Map(families.map(f => [f.id, f]));
  const opened = [...deal.opened];
  let changed = false;
  for (let i = 0; i < opened.length; i++) {
    const entry = opened[i];
    if (opened.some(o => o.from === entry.family)) {
      continue;
    }
    const fam = byId.get(entry.family);
    if (!fam) {
      continue;
    }
    const end = familyEnds(fam).find(owns);
    if (end === undefined) {
      continue;
    }
    const next = deal.order.find(id => byId.has(id) && !opened.some(o => o.family === id));
    if (next === undefined) {
      break;
    }
    opened.push({ family: next, from: entry.family, after: end });
    changed = true;
  }
  return changed ? { ...deal, opened } : deal;
}

/** Whether `family` is open in this deal. */
export function familyOpen(deal: TreeDeal, family: string): boolean {
  return deal.opened.some(o => o.family === family);
}

/**
 * Whether a node may be bought now: its family is open and everything it
 * requires inside the family is owned. The fleet's nodes are owned when the
 * roster has that many balls.
 */
export function dealUnlocked(
  deal: TreeDeal, families: readonly TreeFamily[], id: string, owns: (id: string) => boolean,
): boolean {
  const fam = families.find(f => f.nodes.some(n => n.id === id));
  if (!fam || !familyOpen(deal, fam.id)) {
    return false;
  }
  const node = fam.nodes.find(n => n.id === id)!;
  return node.requires.every(owns);
}

/** An owned-test over catalogue ids and the roster's size, for the fleet's nodes. */
export function ownsWith(owned: ReadonlySet<string> | readonly string[], rosterSize: number): (id: string) => boolean {
  const set = owned instanceof Set ? owned : new Set(owned as readonly string[]);
  return (id: string) => {
    if (isFleetNode(id)) {
      return rosterSize >= fleetBall(id);
    }
    return set.has(id);
  };
}

/** Read a saved deal back, or null when it is not one. */
export function parseDeal(raw: unknown): TreeDeal | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const r = raw as { order?: unknown; opened?: unknown };
  if (!Array.isArray(r.order) || !Array.isArray(r.opened)) {
    return null;
  }
  const order = r.order.filter((x): x is string => typeof x === "string");
  const opened: OpenFamily[] = [];
  for (const o of r.opened) {
    if (o && typeof o === "object" && typeof (o as OpenFamily).family === "string") {
      const e = o as OpenFamily;
      opened.push({ family: e.family, from: typeof e.from === "string" ? e.from : null, after: typeof e.after === "string" ? e.after : null });
    }
  }
  return { order, opened };
}
