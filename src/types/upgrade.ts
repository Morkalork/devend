export type UpgradeTier = 'Junior' | 'Senior' | 'Principal' | 'Architect' | 'Wizard';

/**
 * Build archetypes (issue: synergistic upgrades). Every upgrade carries one or
 * two tags; the shop weights its random offers toward tags the player already
 * owns, so a run naturally drifts into a build (Slay-the-Spire draft coherence).
 *   lock   — pays off locking balls away
 *   freeze — freezing balls and cashing them in
 *   bank   — overtime economy: interest, shop slots, restocks
 *   tempo  — fence speed and action economy
 *   risk   — push-your-luck: multipliers with downsides
 *   safety — lives, slower/smaller balls, information
 */
export type UpgradeTag = 'lock' | 'freeze' | 'bank' | 'tempo' | 'risk' | 'safety';

import type { UpgradeCondition } from "@/lib/upgradeConditions";

export interface UpgradeConfig {
  id: string;
  name: string;
  tier: UpgradeTier;
  description: string;
  /**
   * The fine print, shown on the node's ticket under the description. The
   * tree draws `description` on the node itself (tree.yml), so that stays one
   * short line and anything a buyer only needs before buying goes here.
   */
  detail?: string;
  /**
   * Overtime cost. Optional in the YAML source: when omitted the loader derives
   * it from the unlock level's base points x the tier factor (see
   * src/lib/upgradePricing.ts). After loading, this field is always populated
   * with the resolved cost, so consumers can read it directly.
   */
  cost?: number;
  unlockLevel?: number;
  prerequisites?: string[];
  /**
   * Tier-3 "choice" grouping: upgrades sharing a `choiceGroup` are mutually
   * exclusive alternatives — the shop offers them as one card that expands to a
   * chooser, buying one locks out the rest, and each costs 50% more (the price
   * of getting to pick). See useUpgradeManager (pricing + isLocked) and
   * UpgradeShop (the chooser card).
   */
  choiceGroup?: string;
  /**
   * Eligible once the player owns ANY member of this choice group.
   *
   * "You maxed that family, whichever branch you took." Every multi-tier family
   * ends in a two-way choiceGroup, and `prerequisites` is AND, so naming both
   * branches makes an upgrade that can never be bought and naming one makes a
   * reward a coin flip can delete. See lib/upgradeUnlock.ts.
   *
   * Composes with `prerequisites` rather than replacing it: both gates must
   * pass.
   */
  unlockAfterChoice?: string;
  /**
   * A deliberate price adjustment on top of the derived cost, as a multiplier.
   *
   * Costs are normally computed from unlock level x tier, which is what keeps
   * the shelf coherent as levels are re-tuned. This exists for the upgrade
   * whose VALUE the formula cannot see - most often because it is a door, and
   * the player is buying access to a line as well as the effect itself.
   *
   * Composes with the choiceGroup surcharge rather than replacing it.
   */
  costMultiplier?: number;
  /**
   * Icon name (see upgradeIcons.ts registry) shown on the upgrade card.
   * Only set on the first tier of each family; higher tiers inherit it.
   */
  icon?: string;
  /** Build archetype tags; drives shop-offer weighting and the card chips. */
  tags?: UpgradeTag[];
  /**
   * Ability retainer card (the store's ability slot, see lib/abilityOffer.ts):
   * the ability this card grants, replenished once per map for the rest of the
   * run. Present ONLY on the synthetic cards that slot generates - never on an
   * entry in upgrades.yml - which is what lets the shop tell the two apart
   * without a second list to keep in step.
   */
  grantsAbility?: string;
  /** The ball tree (tree.yml): which branch this node is filed under. */
  branch?: import('@/lib/tree').TreeBranch;
  /**
   * The ball tree (tree.yml): the family this node belongs to. A run deals the
   * families in its own order (lib/treeDeal.ts); a node's prerequisites are
   * always inside its family.
   */
  family?: string;
  /** Ability retainer card: the ability's own colour, for the inverted card. */
  abilityColor?: string;
  /** Ability retainer card: the effect kind, so the card draws the same glyph
   *  the ability bar and the fire animation use. */
  abilityKind?: string;
  /**
   * A fence type this upgrade puts in the player's slots (FENCE_TYPES_PLAN.md).
   *
   * Unlike `grantsAbility` above, this DOES appear in upgrades.yml: a fence
   * type is authored content with a place in a chain, not a card the shop
   * synthesises. Run-scoped, like every other upgrade.
   */
  grantsFenceType?: string;
  /**
   * Draft rules (cards.yml, lib/cardRules.ts): this entry is the "+" of the
   * named card. It requires that card, rides on it, and takes no slot of its
   * own. Never set in upgrades.yml.
   */
  upgradeOf?: string;
  /**
   * Draft rules: the certificate chase this card counts toward, by the classic
   * id the certificate names (`sourceUpgradeId` in certificates.yml).
   */
  certCredit?: string;
  /** Draft rules: a line on the card saying what it costs you. Shown in red. */
  downside?: string;
  /**
   * Draft rules: the cards this one is the payoff for, by id (CARDS_PLAN.md's
   * engines). The shelf leans toward a payoff whose enabler the build holds,
   * and the card says so, which is what makes a pick feel dealt rather than
   * rolled. Never a "+", and never itself.
   */
  paysOff?: string[];
  modifiers: Record<string, number>;
  /**
   * Build scaling: this effect grows with how committed the run is to an
   * archetype (src/lib/upgradeScaling.ts). Omit for a flat upgrade.
   */
  scaling?: UpgradeScaling;
  /**
   * Situational: the modifiers apply only while this holds, evaluated once at
   * map start (src/lib/upgradeConditions.ts).
   *
   * This is the lever against "same build every run". A flat number is a
   * strictly-best pick at its price, so the shop resolves to the same order
   * every time; a conditional one is a bet, worth more to a player whose run
   * suits it and nothing to one whose does not. Omit for an unconditional
   * upgrade, which is still most of the catalogue.
   */
  condition?: UpgradeCondition;
}

/**
 * "This modifier gains `per` for every owned upgrade tagged `tag`, outside this
 * upgrade's own family, up to `max` of them."
 *
 * Excluding the own family is what stops a family powering itself: counting
 * siblings would make each tier of Technical Debt feed the next, a compounding
 * loop rather than a decision about the build.
 */
export interface UpgradeScaling {
  /** Archetype counted. Usually one of the upgrade's own tags. */
  tag: UpgradeTag;
  /** The GameModifiers key that grows. */
  key: string;
  /** Delta per counted upgrade: 0.05 on a multiplier is +5% each. */
  per: number;
  /** Cap on the COUNT, so the card can promise a legible maximum. */
  max?: number;
  /**
   * Grant `per` once for every N counted upgrades, instead of once each.
   *
   * This is what makes INTEGER keys scalable. A quarter of a Continue, or 0.6
   * of a concurrent fence, is either meaningless or actively wrong: the fence
   * limit reads its modifier through Math.round, so fractional accumulation
   * would snap at 0.5 into a hidden cliff rather than a ramp. With `every`, the
   * grant is whole from the start.
   *
   * `max` still caps the COUNT in both forms, deliberately, so it means one
   * thing everywhere. The steps are then floor(min(count, max) / every).
   */
  every?: number;
}

/**
 * Pricing config for the formula that derives upgrade costs.
 * Lives under `pricing:` in public/upgrades.yml; see src/lib/upgradePricing.ts.
 */
export interface UpgradePricing {
  minCost: number;
  /**
   * What one good map pays, in overtime hours: the yardstick every price is a
   * fraction of.
   *
   * Prices used to be derived from a level's `points`, which is 20 on every
   * map and is now a rounding error beside the six scoring axes that actually
   * pay a player (up to 164h). See upgradePricing.ts.
   */
  anchorHours: number;
  /** Price as a fraction of `anchorHours`: 1.0 is one good map's income. */
  tierFactor: Record<UpgradeTier, number>;
  /** Price multiplier applied per completed 5-level assignment block ("market
   *  rates rise each contract"). 1 disables inflation. */
  blockInflation?: number;
}

/**
 * A set bonus: auto-granted (free, no purchase) while the player owns at least
 * `tagSets.threshold` upgrades carrying `tag`. Gives every archetype a build
 * goal beyond its individual pieces. Defined under `tagSets:` in upgrades.yml.
 */
export interface TagSetBonus {
  tag: UpgradeTag;
  name: string;
  description: string;
  /**
   * A fence type this upgrade puts in the player's slots (FENCE_TYPES_PLAN.md).
   *
   * Unlike `grantsAbility` above, this DOES appear in upgrades.yml: a fence
   * type is authored content with a place in a chain, not a card the shop
   * synthesises. Run-scoped, like every other upgrade.
   */
  grantsFenceType?: string;
  modifiers: Record<string, number>;
}

export interface TagSetsConfig {
  /** Owned upgrades of a tag needed to activate its set bonus. */
  threshold: number;
  bonuses: TagSetBonus[];
}

export interface UpgradeData {
  pricing?: Partial<UpgradePricing>;
  /** The ball tree's prices (lib/tree.ts). Read loosely; parseTreeConfig checks it. */
  tree?: unknown;
  /** Draft rules: the contracts block (lib/contracts.ts). Read loosely; parseContracts checks it. */
  contracts?: unknown;
  tagSets?: TagSetsConfig;
  upgrades: UpgradeConfig[];
}

// Tag colors for the shop card chips (presentation only)
export const TAG_COLORS: Record<UpgradeTag, { bg: string; text: string }> = {
  lock:   { bg: 'bg-emerald-500/15', text: 'text-emerald-300' },
  freeze: { bg: 'bg-cyan-500/15',    text: 'text-cyan-300' },
  bank:   { bg: 'bg-yellow-500/15',  text: 'text-yellow-300' },
  tempo:  { bg: 'bg-orange-500/15',  text: 'text-orange-300' },
  risk:   { bg: 'bg-red-500/15',     text: 'text-red-300' },
  safety: { bg: 'bg-blue-500/15',    text: 'text-blue-300' },
};

// Tier colors for visual display (presentation only — no logic depends on tier)
export const TIER_COLORS: Record<UpgradeTier, { bg: string; text: string; border: string; glow?: string }> = {
  Junior:    { bg: 'bg-slate-500/20',  text: 'text-slate-300',  border: 'border-white/70' },
  Senior:    { bg: 'bg-blue-500/20',   text: 'text-blue-400',   border: 'border-blue-500/50' },
  Principal: { bg: 'bg-purple-500/20', text: 'text-purple-400', border: 'border-purple-500/50' },
  Architect: { bg: 'bg-amber-500/20',  text: 'text-amber-400',  border: 'border-amber-500/50',  glow: 'shadow-amber-500/30' },
  Wizard:    { bg: 'bg-emerald-400/20',text: 'text-emerald-300',border: 'border-emerald-400/50', glow: 'shadow-emerald-400/40' },
};
