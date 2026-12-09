/**
 * The Plow (GUEST_BALLS_PLAN.md): a guest that goes straight through bricks.
 * It does not bounce off a brittle brick: it breaks it and carries on, a step
 * slower for each, down to its floor. Everything else it meets as a ball does.
 */
import { describe, it, expect, afterEach } from "vitest";
import { createBotGame, stepBot, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import { getBallType } from "@/lib/ballTypes";
import { plowsThrough, plowSpeedAfter, DEFAULT_PLOW_SPEED_LOSS } from "@/lib/physics/plow";
import { BALL_MARKS } from "@/lib/rendering/sleek/ballMark";
import { BRIEF_ACTIONS, ACTION_HITS, ACTION_PERIOD, briefOf } from "@/ui/game/mapBriefModel";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK } from "./fixtures/maps";

// The win is a lock rather than the bricks, so clearing the block does not end the map under the ball.
const PLOW_MAP: LevelConfig = { ...BRICK_BLOCK, id: "plow-map", timeLimit: 120, guest: "plow", win: { require: [{ kind: "locks", count: 1 }] } } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

describe("the rule", () => {
  it("drives through a brittle brick and nothing else", () => {
    expect(plowsThrough({ ability: "plow" }, true)).toBe(true);
    expect(plowsThrough({ ability: "plow" }, false)).toBe(false);
    expect(plowsThrough({ ability: "plow" }, undefined)).toBe(false);
    expect(plowsThrough({ ability: "none" }, true)).toBe(false);
  });

  it("loses a step per brick and never goes under its floor", () => {
    expect(plowSpeedAfter({ speed: 300, minimumSpeed: 110, plowSpeedLoss: 45 })).toBe(255);
    expect(plowSpeedAfter({ speed: 130, minimumSpeed: 110, plowSpeedLoss: 45 })).toBe(110);
    expect(plowSpeedAfter({ speed: 300, minimumSpeed: 110 })).toBe(300 - DEFAULT_PLOW_SPEED_LOSS);
    const t = getBallType("plow")!;
    expect(t.guestOnly).toBe(true);
    expect(t.plowSpeedLoss).toBe(45);
    expect(t.description).not.toContain("—");
  });

  it("has a mark, a brief action with its loop, and is the guessed action for a map that deals it", () => {
    expect(BALL_MARKS.plow).toHaveLength(1);
    expect(BRIEF_ACTIONS).toContain("plowThrough");
    expect(BRIEF_ACTIONS).toContain("lockBlast");
    expect(ACTION_HITS.plowThrough.length).toBe(3);
    for (const h of ACTION_HITS.plowThrough) {
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThan(1);
    }
    expect(ACTION_PERIOD.plowThrough).toBeGreaterThan(2);
    expect(briefOf({ ...PLOW_MAP, brief: undefined }).action).toBe("plowThrough");
    expect(briefOf({ ...PLOW_MAP, brief: undefined, guest: "payload" }).action).toBe("lockBlast");
  });
});

/** The brick block (three columns, x 352..548), the roster ball parked, the Plow fired along its middle row. */
function fireAlongTheRow(typeId: "plow" | "none", speed: number) {
  installClock();
  setRunSeedText("plow");
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  const level = typeId === "plow" ? PLOW_MAP : ({ ...PLOW_MAP, guest: undefined } as LevelConfig);
  const ctx = createBotGame(level, 2, plainModifiers({ spawnFreezeSeconds: 0 }));
  const g = ctx.game;
  for (const b of g.balls) {
    b.position = { x: 120, y: 820 };
    b.velocity = { x: 0, y: 0 };
    b.speed = 0;
    b.frozenUntil = Number.MAX_SAFE_INTEGER;
  }
  const ball = typeId === "plow" ? g.balls.find(b => b.id === "guest-plow")! : g.balls[0];
  ball.frozenUntil = undefined;
  // Along the middle row of bricks (y 439..461), from the left, at `speed`.
  ball.position = { x: 250, y: 450 };
  ball.velocity = { x: speed, y: 0 };
  ball.speed = speed;
  const bricks = () => (g.destructibles ?? []).filter(d => d.brittle);
  const before = bricks().filter(d => d.destroyed).length;
  // Long enough for a crawl at the floor to clear the block (a step is 1/120 s).
  for (let i = 0; i < 420; i++) {
    stepBot(ctx);
  }
  const middleRow = bricks().filter(d => d.id.startsWith("brick-b"));
  return { g, ball, smashed: bricks().filter(d => d.destroyed).length - before, middleRowGone: middleRow.every(d => d.destroyed) };
}

describe("on the brick block", () => {
  // A ball is 18 units across and the rows sit 8 apart, so a ball along the
  // middle row touches all three: a column is three bricks, and three steps.
  it("an ordinary ball breaks the first column it reaches and comes back", () => {
    const out = fireAlongTheRow("none", 260);
    expect(out.smashed).toBeGreaterThanOrEqual(1);
    expect(out.smashed).toBeLessThanOrEqual(3);
    expect(out.middleRowGone).toBe(false);
    expect(out.ball.position.x).toBeLessThan(352);
  });

  it("the Plow goes through the whole block, a step slower per brick, and ends on the far side", () => {
    const out = fireAlongTheRow("plow", 300);
    expect(out.middleRowGone).toBe(true);
    expect(out.smashed).toBeGreaterThanOrEqual(3);
    expect(out.ball.position.x).toBeGreaterThan(548);
    // Nine steps off 300 would be under the floor: it crawls out at its minimum.
    expect(out.ball.speed).toBeGreaterThanOrEqual(out.ball.minimumSpeed - 0.01);
    expect(out.ball.speed).toBeLessThan(200);
  });

  it("crawls at its floor once the bricks have taken its speed", () => {
    const out = fireAlongTheRow("plow", 180);
    expect(out.middleRowGone).toBe(true);
    expect(out.ball.speed).toBeCloseTo(out.ball.minimumSpeed, 0);
    expect(out.ball.position.x).toBeGreaterThan(548);
  });
});
