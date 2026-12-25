/**
 * A ball's colour says what it does (balls.yml: "colour communicates
 * ability"), so two balls that do different things must never look alike.
 *
 * Map 10 deals the yellow ball (a random speed, and light) and map 11 dealt
 * the Plow in a darker gold (it drives through glass, and is heavy): the same
 * yellow to a player, two different powers. The catalogue held four such
 * pairs, the closest the Lodestone and the Payload, both orange. Distance is
 * CIEDE2000, the standard measure of how different two colours look.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getAllBallTypes } from "@/lib/ballTypes";

/** Every pair of different powers is at least this far apart. */
const MIN_DISTANCE = 15;

function lab(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const lin = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [lin(0), lin(2), lin(4)];
  const f = (v: number): number => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

export function ciede2000(c1: string, c2: string): number {
  const [l1, a1, b1] = lab(c1);
  const [l2, a2, b2] = lab(c2);
  const cBar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const a1p = (1 + g) * a1;
  const a2p = (1 + g) * a2;
  const c1p = Math.hypot(a1p, b1);
  const c2p = Math.hypot(a2p, b2);
  const h1 = (deg(Math.atan2(b1, a1p)) + 360) % 360;
  const h2 = (deg(Math.atan2(b2, a2p)) + 360) % 360;
  let dh = h2 - h1;
  if (c1p * c2p === 0) {
    dh = 0;
  } else if (dh > 180) {
    dh -= 360;
  } else if (dh < -180) {
    dh += 360;
  }
  const dL = l2 - l1;
  const dC = c2p - c1p;
  const dH = 2 * Math.sqrt(c1p * c2p) * Math.sin(rad(dh / 2));
  const lBar = (l1 + l2) / 2;
  const cBarP = (c1p + c2p) / 2;
  let hBar = h1 + h2;
  if (c1p * c2p !== 0) {
    if (Math.abs(h1 - h2) > 180) {
      hBar = hBar < 360 ? (hBar + 360) / 2 : (hBar - 360) / 2;
    } else {
      hBar /= 2;
    }
  }
  const t = 1 - 0.17 * Math.cos(rad(hBar - 30)) + 0.24 * Math.cos(rad(2 * hBar))
    + 0.32 * Math.cos(rad(3 * hBar + 6)) - 0.2 * Math.cos(rad(4 * hBar - 63));
  const dTheta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cBarP ** 7 / (cBarP ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2);
  const sc = 1 + 0.045 * cBarP;
  const sh = 1 + 0.015 * cBarP * t;
  const rt = -Math.sin(rad(2 * dTheta)) * rc;
  return Math.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh));
}

describe("ball colours", () => {
  const balls = getAllBallTypes().filter(b => !b.phase2);

  it("measures the way the eye does", () => {
    expect(ciede2000("#ffffff", "#ffffff")).toBe(0);
    expect(ciede2000("#ff5b5b", "#ff5b5b")).toBe(0);
    expect(ciede2000("#ffd93d", "#c9a227")).toBeLessThan(MIN_DISTANCE);
  });

  it("never gives two different powers look-alike colours", () => {
    const clashes: string[] = [];
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i];
        const b = balls[j];
        if ((a.ability ?? "none") === (b.ability ?? "none")) {
          continue;
        }
        // A chrome ball beside a lamp is told apart by what it is made of.
        if ((a.finish ?? "glow") !== (b.finish ?? "glow")) {
          continue;
        }
        const d = ciede2000(a.color, b.color);
        if (d < MIN_DISTANCE) {
          clashes.push(`${a.id} ${a.color} (${a.ability}) vs ${b.id} ${b.color} (${b.ability}): ${d.toFixed(1)}`);
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  it("makes the Plow chrome, the one metal ball, so strength reads without colour", () => {
    const metal = balls.filter(b => b.finish === "chrome").map(b => b.id);
    expect(metal).toEqual(["plow"]);
  });

  it("draws the brief's balls in the catalogue's colours, never a copy", () => {
    const scenes = readFileSync(resolve(process.cwd(), "src/ui/game/mapBriefScenes.ts"), "utf8");
    for (const id of ["payload", "plow", "trailblazer", "fork"]) {
      expect(scenes).toContain(`ballColor("${id}")`);
    }
    for (const b of balls) {
      expect(scenes.toLowerCase()).not.toContain(`0x${b.color.replace("#", "").toLowerCase()})`);
    }
  });
});
