/**
 * The 2D board steps its resolution down when frames run slow.
 *
 * Every nightly device-lab run failed on a Galaxy A13: even after auto quality
 * dropped it to the 2D board it held ~15 fps (the bar is 20), because the 2D
 * board had no cheaper step left. Now it steps its pixels per CSS pixel down,
 * toward 1x, remembers where it landed, and the interface canvas over it no
 * longer draws at the phone's full 2.8x.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BOARD_SLOW_FRAME_MS, nextBoardRatio } from "@/lib/rendering/adaptiveDpr";
import {
  boardPixelRatioCap, getBoardRatioLimit, setBoardRatioLimit, setQualitySetting,
} from "@/lib/rendering/render3dSettings";

describe("nextBoardRatio", () => {
  it("holds while frames are fast enough", () => {
    expect(nextBoardRatio(2, 30, 90)).toBeNull();
    expect(nextBoardRatio(2, BOARD_SLOW_FRAME_MS, 90)).toBeNull();
  });

  it("waits for a full sample before judging", () => {
    expect(nextBoardRatio(2, 70, 10)).toBeNull();
  });

  it("steps down when slow, and never below 1x", () => {
    const first = nextBoardRatio(2, 66, 90);
    expect(first).toBe(1.5);
    const second = nextBoardRatio(first as number, 66, 90);
    expect(second).toBe(1.13);
    expect(nextBoardRatio(second as number, 66, 90)).toBe(1);
    expect(nextBoardRatio(1, 66, 90)).toBeNull();
  });
});

describe("the learned board ratio", () => {
  beforeEach(() => {
    localStorage.clear();
    setQualitySetting("auto");
  });

  it("is null until the board has had to drop", () => {
    expect(getBoardRatioLimit()).toBeNull();
    expect(boardPixelRatioCap()).toBeLessThanOrEqual(3);
  });

  it("caps the board and is cleared by a reset", () => {
    const tierCap = boardPixelRatioCap();
    setBoardRatioLimit(1.5);
    expect(getBoardRatioLimit()).toBe(1.5);
    expect(boardPixelRatioCap()).toBe(Math.min(tierCap, 1.5));
    setBoardRatioLimit(null);
    expect(getBoardRatioLimit()).toBeNull();
    expect(boardPixelRatioCap()).toBe(tierCap);
  });

  it("ignores a stored value that is not a ratio", () => {
    localStorage.setItem("devend:render3d:boardRatio", "banana");
    expect(getBoardRatioLimit()).toBeNull();
    localStorage.setItem("devend:render3d:boardRatio", "0.5");
    expect(getBoardRatioLimit()).toBeNull();
  });

  it("is reset from Admin with the rest of the learned quality", () => {
    const card = readFileSync(resolve(__dirname, "../components/admin/RendererDiagCard.tsx"), "utf8");
    expect(card).toContain("setBoardRatioLimit(null)");
  });
});

describe("the interface canvas", () => {
  it("draws at no more than 2x", () => {
    const style = readFileSync(resolve(__dirname, "../ui/kit/style.ts"), "utf8");
    expect(style).toMatch(/RESOLUTION\s*=\s*[^;]*Math\.min\(\s*2\s*,/);
    const host = readFileSync(resolve(__dirname, "../ui/UiHost.tsx"), "utf8");
    expect(host).toContain("resolution={RESOLUTION}");
  });
});
