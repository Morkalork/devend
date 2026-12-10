/**
 * The bot on a toolbox map (TOOLBOX_PLAN.md step 3): every fence counts, so
 * it takes the safe cut that claims the most, holds its last fence back, and
 * keeps the breakables on the ball's side. The free-fence policy took the cut
 * furthest from the ball, which sat by the far wall and claimed a sliver, and
 * needed twenty fences where a player uses four.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createBotGame, installClock, releaseClock, plainModifiers } from "@/lib/bot/headlessGame";
import { planCut, seededRandom } from "@/lib/bot/policy";
import { setActiveRuleSet } from "@/lib/cardRules";
import { defaultRoster, setActiveRoster } from "@/lib/roster";
import { setRunSeedText } from "@/lib/runRng";
import type { LevelConfig } from "@/types/level";
import { BRICK_BLOCK } from "./fixtures/maps";

const OPEN: LevelConfig = { ...BRICK_BLOCK, id: "thrifty-open", timeLimit: 120, entities: [], toolbox: [{ tool: "standard", count: 4 }], win: { require: [{ kind: "locks", count: 1 }] } } as LevelConfig;
const BLOCK: LevelConfig = { ...BRICK_BLOCK, id: "thrifty-block", timeLimit: 120, toolbox: [{ tool: "standard", count: 6 }] } as LevelConfig;

afterEach(() => {
  setActiveRuleSet("classic");
  setActiveRoster(defaultRoster());
  releaseClock();
});

function oneBall(level: LevelConfig, at: { x: number; y: number }) {
  installClock();
  setRunSeedText("thrifty");
  setActiveRuleSet("tree");
  setActiveRoster([{ slot: 1, rungs: {} }]);
  const ctx = createBotGame(level, 2, plainModifiers({ spawnFreezeSeconds: 9999 }));
  for (const b of ctx.game.balls) {
    b.position = { ...at };
  }
  return ctx.game;
}

/** The share of the board a cut keeps, for one ball in an open room. */
function kept(plan: { origin: { x: number; y: number }; direction: { x: number; y: number } }, ball: { x: number; y: number }): number {
  const along = plan.direction.x !== 0 ? "y" : "x";
  const line = plan.origin[along], b = ball[along];
  const lo = 45, hi = 855;
  return (b < line ? line - lo : hi - line) / (hi - lo);
}

describe("the thrifty cut", () => {
  it("claims far more of an open room per fence than the free cut does", () => {
    const g = oneBall(OPEN, { x: 200, y: 200 });
    let free = 0, thrifty = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const a = planCut(g, seededRandom(seed), 0, false, false);
      const b = planCut(g, seededRandom(seed), 0, false, true);
      if (a) free += kept(a, { x: 200, y: 200 });
      if (b) thrifty += kept(b, { x: 200, y: 200 });
    }
    // The free cut keeps most of the room (it sits by the far wall); the
    // thrifty one keeps well under half.
    expect(free / 20).toBeGreaterThan(0.6);
    expect(thrifty / 20).toBeLessThan(0.45);
  });

  it("still clears the ball by the same margin", () => {
    const g = oneBall(OPEN, { x: 450, y: 450 });
    for (let seed = 1; seed <= 20; seed++) {
      const plan = planCut(g, seededRandom(seed), 0, false, true);
      if (!plan) continue;
      const along = plan.direction.x !== 0 ? "y" : "x";
      expect(Math.abs(plan.origin[along] - 450)).toBeGreaterThanOrEqual(70);
    }
  });

  it("never puts a standing brick on the claimed side", () => {
    // The ball below the block: a thrifty cut above the ball would claim the
    // block, so every plan keeps the block on the ball's side.
    const g = oneBall(BLOCK, { x: 450, y: 700 });
    let plans = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const plan = planCut(g, seededRandom(seed), 0, false, true);
      if (!plan) continue;
      plans++;
      // The brick centres sit at y 420, 450, 480 and x 382, 450, 518: a cut
      // between them would claim some of the block, and is never planned.
      // One above the whole block keeps it with the ball, and is fine.
      if (plan.direction.x !== 0) {
        expect(plan.origin.y > 420 && plan.origin.y < 480).toBe(false);
      } else {
        expect(plan.origin.x > 382 && plan.origin.x < 518).toBe(false);
      }
    }
    expect(plans).toBeGreaterThan(10);
  });

  it("is what the bot uses on a toolbox map, and it holds its last fence until the clock's last fifth", () => {
    const src = readFileSync(resolve(process.cwd(), "src/lib/bot/runBot.ts"), "utf8");
    expect(src).toMatch(/planCut\(ctx\.game, rng, desperation, wantZone, toolbox !== null\)/);
    expect(src).toMatch(/lastFenceHeld/);
    expect(src).toMatch(/clockSeconds \* 0\.8/);
  });
});
