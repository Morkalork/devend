/**
 * A ball's finish: what it is made of, which says what colour alone cannot.
 * The Plow is chrome (its power is that it is strong); every other ball is the
 * lamp. The Playground can put every ball in one finish, to compare.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BALL_FINISHES, ballFinish, getAllBallTypes } from "@/lib/ballTypes";
import { finishFor, resetBallLookCache, setBallLook } from "@/lib/ballLook";

const read = (p: string): string => readFileSync(resolve(process.cwd(), p), "utf8");

describe("the finish", () => {
  beforeEach(() => {
    localStorage.clear();
    resetBallLookCache();
  });

  it("is glow unless the catalogue says otherwise, and the Plow says chrome", () => {
    expect(BALL_FINISHES).toEqual(["glow", "chrome"]);
    expect(ballFinish("plow")).toBe("chrome");
    expect(ballFinish("red")).toBe("glow");
    expect(ballFinish("no-such-ball")).toBe("glow");
    expect(ballFinish(undefined)).toBe("glow");
    for (const b of getAllBallTypes()) {
      expect(b.finish === undefined || BALL_FINISHES.includes(b.finish)).toBe(true);
    }
  });

  it("can be forced on every ball from the Playground, and back to each its own", () => {
    setBallLook({ finish: "chrome" });
    expect(finishFor("red")).toBe("chrome");
    setBallLook({ finish: "glow" });
    expect(finishFor("plow")).toBe("glow");
    setBallLook({ finish: "auto" });
    expect(finishFor("plow")).toBe("chrome");
    expect(finishFor("red")).toBe("glow");
    // A value from an older build, or a typo, falls back to each its own.
    setBallLook({ finish: "gold" as never });
    expect(finishFor("plow")).toBe("chrome");
  });

  it("is drawn by both boards and reachable in the Playground", () => {
    const three = read("src/lib/rendering/three/balls3d.ts");
    expect(three).toContain('v.uniforms.uChrome.value = finishFor(ball.typeId) === "chrome" ? 1 : 0;');
    expect(three).toContain("if (uChrome > 0.5) {");
    const sleek = read("src/lib/rendering/sleek/ballLayer.ts");
    expect(sleek).toContain("sphereTexture(bodyColor, bucket(r), finishFor(ball.typeId))");
    // The mark on a mirror: white ringed in black, or it vanishes on one half.
    expect(sleek).toMatch(/finishFor\(ball\.typeId\) === "chrome"\) \{[\s\S]*?0x101418[\s\S]*?0xffffff/);
    const playground = read("src/components/admin/PlaygroundScreen.tsx");
    expect(playground).toContain('id="ball-finish"');
  });
});
