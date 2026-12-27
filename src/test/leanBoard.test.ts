/**
 * The lean 2D board (DEVICE_LAB.md, "Found by it", 2026-12-14): the board a
 * phone gets when auto quality has found it cannot hold even the cheapest 3D
 * tier, or when it says it has 2 GB or less; the static layers as render
 * groups; the device check reading pixels once and saying where the frame's
 * time went.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  LOW_MEMORY_GB, getBoardRenderer, isLeanBoard, lowMemoryDevice, skips3d, slowGpu, setLearnedLimit, setQualitySetting, setRendererChoice,
} from "@/lib/rendering/render3dSettings";

const src = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");

/** The device as a test sees it: a touch screen or not, and what it says about its memory. */
function fakeDevice(coarse: boolean, memoryGb: number | undefined): void {
  Object.defineProperty(navigator, "deviceMemory", { value: memoryGb, configurable: true });
  Object.defineProperty(window, "matchMedia", {
    value: (q: string) => ({ matches: coarse && q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {} }),
    configurable: true,
  });
}

beforeEach(() => {
  localStorage.clear();
  fakeDevice(true, 4);
});

afterEach(() => {
  localStorage.clear();
  fakeDevice(false, undefined);
});

describe("a low-memory phone", () => {
  it("is a touch device that says it has LOW_MEMORY_GB or less; a desktop never, whatever it says", () => {
    expect(LOW_MEMORY_GB).toBe(2);
    expect(lowMemoryDevice({ coarsePointer: true, memoryGb: 2 })).toBe(true);
    expect(lowMemoryDevice({ coarsePointer: true, memoryGb: 1 })).toBe(true);
    expect(lowMemoryDevice({ coarsePointer: true, memoryGb: 4 })).toBe(false);
    expect(lowMemoryDevice({ coarsePointer: true, memoryGb: null })).toBe(false);
    expect(lowMemoryDevice({ coarsePointer: false, memoryGb: 1 })).toBe(false);
  });

  it("starts on the 2D board without trying 3D, unless a quality or renderer is pinned", () => {
    fakeDevice(true, 2);
    expect(getBoardRenderer()).toBe("sleek");
    expect(isLeanBoard()).toBe(true);
    setQualitySetting("low");
    expect(getBoardRenderer()).toBe("three");
    expect(isLeanBoard()).toBe(false);
    setQualitySetting("auto");
    setRendererChoice("three");
    expect(getBoardRenderer()).toBe("sleek");
  });

  it("a 4 GB phone tries 3D as before, and the board is lean only once it has learned 2d", () => {
    expect(getBoardRenderer()).toBe("three");
    expect(isLeanBoard()).toBe(false);
    setLearnedLimit("2d");
    expect(getBoardRenderer()).toBe("sleek");
    expect(isLeanBoard()).toBe(true);
    // Reset learned quality (Admin) brings 3D back.
    setLearnedLimit(null);
    expect(getBoardRenderer()).toBe("three");
    expect(isLeanBoard()).toBe(false);
  });

  it("the 2D board chosen outright is the full one: lean is auto quality's call", () => {
    setRendererChoice("sleek");
    expect(getBoardRenderer()).toBe("sleek");
    expect(isLeanBoard()).toBe(false);
  });
});

describe("the 2D renderer", () => {
  const renderer = src("lib/rendering/sleek/SleekRenderer.ts");

  it("keeps the static layers' draw instructions between frames (render groups)", () => {
    expect(renderer).toMatch(/this\.board\.container, this\.areas\.container, this\.props\.container, this\.entities\.container,\s*this\.objects\.container, this\.board\.cover, this\.walls\.container, this\.walls\.outer,\s*\]\) \{\s*c\.isRenderGroup = true;/);
  });

  it("lean: no light pass, motes, face light or bounce light, and the frame still renders", () => {
    expect(renderer).toContain("this.lean = !this.host && isLeanBoard();");
    const lean = renderer.slice(renderer.indexOf("if (this.lean) {"), renderer.indexOf("this.bounce.sync(game, w2s, scale);"));
    expect(lean).toContain("this.ballLights.sprite.visible = false;");
    expect(lean).toContain("this.motes.container.visible = false;");
    expect(lean).toContain("this.faceLight.container.visible = false;");
    expect(lean).toContain("this.bounce.onWalls.visible = false;");
    expect(lean).toContain("this.app.render();");
    expect(lean).not.toContain("this.ballLights.build(");
    expect(lean).not.toContain("this.ballLights.commit(");
  });

  it("the lean 3D path is untouched: the host still gets its light list", () => {
    const hybrid = renderer.slice(renderer.indexOf("private renderHybrid("));
    expect(hybrid).toContain("this.ballLights.build(game, w2s, scale, now, monitor, true);");
  });
});

describe("the device check", () => {
  it("reads a canvas's pixels in one read, not one per sample", () => {
    const probes = src("lib/deviceCheck/probes.ts");
    expect(probes).toContain("gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);");
    expect(probes).not.toMatch(/readPixels\(Math\.floor/);
    expect(probes).toContain("ctx.getImageData(0, 0, canvas.width, canvas.height)");
  });

  it("names the lean board and says where the frame went", () => {
    const screen = src("components/admin/DeviceCheckScreen.tsx");
    expect(screen).toContain("isLeanBoard() ? '2d lean' : '2d'");
    expect(screen).toMatch(/frame: \{\s*avgMs: round1\(perf\.frameAvg\)/);
    expect(screen).toContain("otherAvgMs: round1(perf.otherAvg)");
    expect(screen).toContain("longTaskPeakMs: round1(perf.taskPeak)");
  });

  it("Admin can ask for the lean board without a slow phone", () => {
    const card = src("components/admin/RendererDiagCard.tsx");
    expect(card).toContain('id="admin-renderer-lean"');
    expect(card).toContain("setLearnedLimit('2d')");
  });
});

describe("a phone whose GPU the device lab measured too slow for 3D", () => {
  it("is the A13's or the A53's GPU, however the browser spells it, and not the phones that hold 3D", () => {
    for (const gpu of ["Mali-G68", "Mali-G52", "ANGLE (ARM, Mali-G68 MC4, OpenGL ES 3.2)"]) {
      expect(slowGpu(gpu), gpu).toBe(true);
    }
    for (const gpu of ["Mali-G78", "Mali-G615", "Mali-G680", "Adreno (TM) 730", "", null]) {
      expect(slowGpu(gpu), String(gpu)).toBe(false);
    }
  });

  it("skips 3D on a touch device only, and a desktop is never asked for its GPU", () => {
    const a53 = () => "Mali-G68";
    expect(skips3d({ coarsePointer: true, memoryGb: 4 }, a53)).toBe("gpu");
    expect(skips3d({ coarsePointer: true, memoryGb: 2 }, a53)).toBe("memory");
    expect(skips3d({ coarsePointer: true, memoryGb: 4 }, () => "Mali-G78")).toBeNull();
    expect(skips3d({ coarsePointer: false, memoryGb: 4 }, () => {
      throw new Error("asked");
    })).toBeNull();
  });
});
