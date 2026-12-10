/**
 * The toolbox's specials (TOOLBOX_PLAN.md step 4): every ladder map hands out
 * the tool it was built around, the tree grants none, and the bot has one rule
 * a tool (policy.ts: pickToolFence, planToolboxAbility), so the sweep can read
 * a map that deals a special.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, installClock, releaseClock, plainModifiers, stepBot, tryCut } from "@/lib/bot/headlessGame";
import { pickToolFence, planToolboxAbility, ballNearBreakable, MAGNET_AFTER_FRAMES } from "@/lib/bot/policy";
import { enqueueCommand } from "@/lib/net/commands";
import { resolveToolbox, toolboxProblems, toolLeft } from "@/lib/toolbox";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import { PHYSICS_STEP } from "@/lib/gameConstants";
import { DEFAULT_SHARD_BOMB_CONFIG } from "@/lib/bombCore";
import type { LevelConfig } from "@/types/level";
import type { ToolboxEntry } from "@/types/level";
import { BRICK_BLOCK, LADDER, SLAB_QUARTERS } from "./fixtures/maps";

/** The tools the bot has a rule for; a ladder map hands out nothing else. */
const BOT_KNOWS = ["standard", "tripwire", "ice", "flare", "guardrail", "freezeAll", "slowAll", "magnet"];

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

function board(base: LevelConfig, toolbox: ToolboxEntry[], at: { x: number; y: number }, extra: Partial<LevelConfig> = {}) {
  installClock();
  setRunSeedText("specials");
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  const level = { ...base, id: `specials-${base.id}`, timeLimit: 60, toolbox, ...extra } as LevelConfig;
  const ctx = createBotGame(level, 3, plainModifiers({ spawnFreezeSeconds: 9999 }), { bombs: DEFAULT_SHARD_BOMB_CONFIG });
  for (const b of ctx.game.balls) {
    b.position = { ...at };
  }
  return ctx;
}

const OPEN: LevelConfig = { ...BRICK_BLOCK, entities: [], win: { require: [{ kind: "locks", count: 1 }] } } as LevelConfig;
const HORIZONTAL_AT = (y: number) => ({ origin: { x: 450, y }, direction: { x: 1, y: 0 } });

describe("the ladder's toolboxes", () => {
  it("hand out only tools the catalogues have and the bot can play", () => {
    for (const level of LADDER) {
      expect(toolboxProblems(level.toolbox), level.id).toEqual([]);
      for (const entry of level.toolbox ?? []) {
        expect(BOT_KNOWS, `${level.id} hands out ${entry.tool}`).toContain(entry.tool);
      }
    }
  });

  it("deal a special on most maps, within the four tools a map may hold", () => {
    const withSpecial = LADDER.filter(l => (l.toolbox ?? []).some(e => e.tool !== "standard"));
    expect(withSpecial.length).toBeGreaterThanOrEqual(8);
    for (const level of LADDER) {
      expect((level.toolbox ?? []).length).toBeLessThanOrEqual(4);
    }
  });

  it("the tree grants no fence type: the map's toolbox does", () => {
    const tree = readFileSync(resolve(__dirname, "../../public/tree.yml"), "utf8");
    expect(tree).not.toMatch(/grantsFenceType:/);
  });
});

describe("which fence the bot draws with", () => {
  it("the Tripwire once the clock is under a third, the standard fence before", () => {
    const ctx = board(OPEN, [{ tool: "standard", count: 3 }, { tool: "tripwire", count: 2 }], { x: 450, y: 200 });
    const plan = HORIZONTAL_AT(500);
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, plan, 0.6).id).toBe("standard");
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, plan, 0.3).id).toBe("tripwire");
    // And not on a map without a clock.
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, plan, null).id).toBe("standard");
  });

  it("the Ice beside a ball moving well above its base speed", () => {
    const ctx = board(OPEN, [{ tool: "standard", count: 3 }, { tool: "ice", count: 2 }], { x: 450, y: 200 });
    const plan = HORIZONTAL_AT(500);
    const ball = ctx.game.balls[0];
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, plan, 0.9).id).toBe("standard");
    ball.velocity = { x: 0, y: ball.baseSpeed * 1.6 };
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, plan, 0.9).id).toBe("ice");
  });

  it("the Guardrail for a cut drawn close to a ball", () => {
    const ctx = board(OPEN, [{ tool: "standard", count: 3 }, { tool: "guardrail", count: 2 }], { x: 450, y: 200 });
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, HORIZONTAL_AT(600), 0.9).id).toBe("standard");
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, HORIZONTAL_AT(280), 0.9).id).toBe("guardrail");
  });

  it("the Flare in a room with a standing slab, and not for bricks", () => {
    const slabs = board(SLAB_QUARTERS, [{ tool: "standard", count: 3 }, { tool: "flare", count: 2 }], { x: 450, y: 450 });
    expect(pickToolFence(slabs.game, slabs.game.toolbox!, HORIZONTAL_AT(700), 0.9).id).toBe("flare");
    const bricks = board(BRICK_BLOCK, [{ tool: "standard", count: 3 }, { tool: "flare", count: 2 }], { x: 200, y: 200 });
    expect(pickToolFence(bricks.game, bricks.game.toolbox!, HORIZONTAL_AT(700), 0.9).id).toBe("standard");
  });

  it("whatever is left when the standard fence is out", () => {
    const ctx = board(OPEN, [{ tool: "standard", count: 1 }, { tool: "flare", count: 2 }], { x: 450, y: 200 });
    ctx.game.toolbox![0].left = 0;
    expect(pickToolFence(ctx.game, ctx.game.toolbox!, HORIZONTAL_AT(600), 0.9).id).toBe("flare");
  });
});

describe("which ability the bot fires", () => {
  it("Freeze All when a ball is about to break a growing fence, spent from the toolbox", () => {
    const ctx = board(OPEN, [{ tool: "standard", count: 3 }, { tool: "freezeAll", count: 1 }], { x: 450, y: 200 });
    expect(planToolboxAbility(ctx.game, ctx.game.toolbox!, 0)).toBeNull();
    expect(tryCut(ctx, { x: 450, y: 500 }, { x: 1, y: 0 })).toBe(true);
    const ball = ctx.game.balls[0];
    ball.position = { x: 450, y: 470 };
    ball.velocity = { x: 0, y: ball.baseSpeed };
    const plan = planToolboxAbility(ctx.game, ctx.game.toolbox!, 0);
    expect(plan).toEqual({ kind: "ability", abilityId: "freezeAll" });
    enqueueCommand(ctx.game, { ...plan!, player: 0 });
    stepBot(ctx, PHYSICS_STEP);
    expect(ball.frozenUntil).toBeGreaterThan(0);
    expect(toolLeft(ctx.game.toolbox!, "freezeAll")).toBe(0);
    // Spent: the trigger is still there, the tool is not.
    expect(planToolboxAbility(ctx.game, ctx.game.toolbox!, 0)).toBeNull();
  });

  it("the Magnet toward a bomb once no ball has been near a breakable for a while", () => {
    const entities = (BRICK_BLOCK.entities ?? []).map(e => (e.id === "brick-b2" ? { ...e, bomb: true } : e));
    const ctx = board(BRICK_BLOCK, [{ tool: "standard", count: 3 }, { tool: "magnet", count: 1 }], { x: 100, y: 100 }, { entities } as Partial<LevelConfig>);
    expect(ballNearBreakable(ctx.game)).toBe(false);
    expect(planToolboxAbility(ctx.game, ctx.game.toolbox!, MAGNET_AFTER_FRAMES - 1)).toBeNull();
    const plan = planToolboxAbility(ctx.game, ctx.game.toolbox!, MAGNET_AFTER_FRAMES);
    expect(plan?.kind).toBe("abilityTarget");
    if (plan?.kind !== "abilityTarget") {
      throw new Error("no magnet");
    }
    // The bomb is the middle brick of the block.
    expect(plan.target.x).toBeCloseTo(450, 0);
    expect(plan.target.y).toBeCloseTo(450, 0);
    enqueueCommand(ctx.game, { ...plan, player: 0 });
    stepBot(ctx, PHYSICS_STEP);
    const ball = ctx.game.balls[0];
    expect(ball.velocity.x).toBeGreaterThan(0);
    expect(ball.velocity.y).toBeGreaterThan(0);
    expect(toolLeft(ctx.game.toolbox!, "magnet")).toBe(0);
  });

  it("a ball beside a brick counts as near one", () => {
    const ctx = board(BRICK_BLOCK, [{ tool: "standard", count: 3 }], { x: 300, y: 440 });
    expect(ballNearBreakable(ctx.game)).toBe(true);
  });
});

describe("the bot's loop", () => {
  it("picks the fence per cut and fires the toolbox's abilities", () => {
    const src = readFileSync(resolve(__dirname, "../lib/bot/runBot.ts"), "utf8");
    expect(src).toContain("pickToolFence(ctx.game, toolbox, plan, clockFraction)");
    expect(src).toContain("planToolboxAbility(ctx.game, toolbox, farFrames)");
  });

  it("the ladder's toolboxes resolve against both catalogues", () => {
    for (const level of LADDER) {
      const tools = resolveToolbox(level);
      expect(tools?.length, level.id).toBe(level.toolbox?.length);
    }
  });
});
