/**
 * The brief's drawings (MAP_BRIEF_PLAN.md): the action loops, the how glyphs
 * and the goal glyphs, as Pixi Graphics in a logical box that the panel
 * scales to its width. Every shape is primitive on purpose: the same glass,
 * amber, ball and fence a player sees on the board, nothing to learn.
 *
 * Timing is in mapBriefModel (ACTION_PERIOD, ACTION_HITS), so a test can say
 * what frame shows what without drawing it.
 */
import type { Graphics } from "pixi.js";
import type { BriefAction, BriefHow } from "@/types/level";
import { ACTION_HITS, easeInOut, easeOut, lerp, phase, type BriefGoal } from "./mapBriefModel";
import { markFor } from "@/lib/rendering/sleek/ballMark";
import { getBallType } from "@/lib/ballTypes";

/**
 * A ball's colour in the brief, from the catalogue (balls.yml), never a copy
 * of it: the colour says what the ball does, so the brief must show the one
 * the board will. A copy here kept the Plow gold after the catalogue moved.
 */
/**
 * A chrome ball (ballTypes.BallFinish), the brief's short hand for the board's
 * mirror: its colour above a horizon a little below the middle, near black
 * under it, and a hard highlight.
 */
function chromeBall(g: Graphics, x: number, y: number, r: number, color: number): void {
  g.circle(x, y, r).fill(color);
  const horizon = r * 0.12;
  const a = Math.asin(horizon / r);
  const pts: number[] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = a + ((Math.PI - 2 * a) * i) / steps;
    pts.push(x + Math.cos(t) * r, y + Math.sin(t) * r);
  }
  g.poly(pts).fill({ color: 0x14171d });
  g.circle(x - r * 0.36, y - r * 0.42, r * 0.16).fill({ color: 0xffffff, alpha: 0.95 });
}

function ballColor(id: string): number {
  const hex = getBallType(id)?.color ?? "#ff5b5b";
  return parseInt(hex.replace("#", ""), 16);
}

/** The action loop's logical box. */
export const SCENE_W = 296;
export const SCENE_H = 110;
/** The how and goal glyphs' logical box. */
export const GLYPH_W = 120;
export const GLYPH_H = 78;

const INK = {
  board: 0x0b0e14, edge: 0x34465f, claimed: 0x1b2330,
  glass: 0x5fd0d8, glassLight: 0xbff2f6, amber: 0xd99a3c, amberDark: 0x5a3b10,
  ball: 0xff5b5b, ballLight: 0xffd0d0, fence: 0x5ee6a0, solid: 0x7f8ea4, patrol: 0xffb454,
  bumper: 0xe879f9, bomb: 0xff5b5b, bombCore: 0xffe29a, white: 0xf3f6fa, lockFill: 0x13261b,
} as const;

type Pt = { x: number; y: number };

function board(g: Graphics, w = SCENE_W, h = SCENE_H): void {
  g.roundRect(2, 2, w - 4, h - 4, 8).fill(INK.board).stroke({ width: 1.5, color: INK.edge });
}

function ball(g: Graphics, p: Pt, r = 11): void {
  g.circle(p.x, p.y, r).fill(INK.ball);
  g.moveTo(p.x - r * 0.55, p.y - r * 0.35).quadraticCurveTo(p.x - r * 0.2, p.y - r * 0.95, p.x + r * 0.3, p.y - r * 0.7)
    .stroke({ width: 2, color: INK.ballLight, cap: "round" });
}

function glass(g: Graphics, x: number, y: number, w: number, h: number, alpha = 1): void {
  g.roundRect(x, y, w, h, 2).fill({ color: INK.glass, alpha });
}

function amber(g: Graphics, x: number, y: number, w: number, h: number, alpha = 1): void {
  g.roundRect(x, y, w, h, 3).fill({ color: INK.amber, alpha });
}

/** Hit pips under a slab: `left` lit of `total`. */
function pips(g: Graphics, cx: number, y: number, total: number, left: number): void {
  const gap = 9;
  const x0 = cx - ((total - 1) * gap) / 2;
  for (let i = 0; i < total; i++) {
    g.circle(x0 + i * gap, y, 2.6).fill({ color: i < left ? INK.amberDark : INK.amber, alpha: i < left ? 1 : 0.35 });
  }
}

/** A ring that bursts out of a point: `k` 0..1 of its life. */
function flash(g: Graphics, p: Pt, k: number, r = 16): void {
  if (k <= 0 || k >= 1) {
    return;
  }
  g.circle(p.x, p.y, r * lerp(0.4, 1.5, easeOut(k))).stroke({ width: 2, color: INK.white, alpha: 0.9 * (1 - k) });
}

/** Three shards flying out of a broken brick: `k` 0..1 of their flight. */
function shards(g: Graphics, from: Pt, k: number): void {
  if (k <= 0 || k >= 1) {
    return;
  }
  const a = 1 - k;
  const e = easeOut(k);
  const tri = (dx: number, dy: number, s: number) => {
    const x = from.x + dx * e, y = from.y + dy * e;
    g.poly([x, y, x + s, y - s * 0.3, x + s * 0.4, y + s * 0.7]).fill({ color: INK.glassLight, alpha: a });
  };
  tri(26, -30, 12);
  tri(30, 18, 14);
  tri(6, 36, 10);
}

function fence(g: Graphics, a: Pt, b: Pt, width = 3): void {
  g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color: INK.fence, cap: "round" });
}

function padlock(g: Graphics, p: Pt, s = 1): void {
  g.roundRect(p.x - 9 * s, p.y - 2 * s, 18 * s, 14 * s, 2 * s).fill(INK.lockFill).stroke({ width: 2 * s, color: INK.fence });
  g.moveTo(p.x - 5 * s, p.y - 2 * s).lineTo(p.x - 5 * s, p.y - 6 * s)
    .arc(p.x, p.y - 6 * s, 5 * s, Math.PI, 0)
    .lineTo(p.x + 5 * s, p.y - 2 * s).stroke({ width: 2 * s, color: INK.fence });
}

/** A path from `a` through the waypoints, parametrised 0..1 with easing per leg. */
function along(points: Pt[], stops: number[], u: number): Pt {
  for (let i = 1; i < points.length; i++) {
    if (u <= stops[i]) {
      const k = easeInOut(phase(u, stops[i - 1], stops[i]));
      return { x: lerp(points[i - 1].x, points[i].x, k), y: lerp(points[i - 1].y, points[i].y, k) };
    }
  }
  return points[points.length - 1];
}

// ── The action loops ───────────────────────────────────────────────────────

/** Draw the action's loop at loop position `u` (0..1), in the SCENE box. */
export function drawAction(g: Graphics, action: BriefAction, u: number): void {
  g.clear();
  board(g);
  switch (action) {
    case "breakBrick": drawBreakBrick(g, u); break;
    case "breakSlab": drawBreakSlab(g, u); break;
    case "throughDoor": drawThroughDoor(g, u); break;
    case "bounceKick": drawBounceKick(g, u); break;
    case "breakCore": drawBreakCore(g, u); break;
    case "hitBomb": drawHitBomb(g, u); break;
    case "lockBall": drawLockBall(g, u); break;
    case "lockBlast": drawLockBlast(g, u); break;
    case "plowThrough": drawPlowThrough(g, u); break;
    case "layTrail": drawLayTrail(g, u); break;
    case "regrowBrick": drawRegrowBrick(g, u); break;
    case "throughOneWay": drawThroughOneWay(g, u); break;
    case "hatchBall": drawHatchBall(g, u); break;
    case "fallIn": drawFallIn(g, u); break;
    case "tipOver": drawTipOver(g, u); break;
  }
}

/** The Trailblazer guest: an arc of trail behind it, and one cut from the top that closes the pocket above the arc. */
function drawLayTrail(g: Graphics, u: number): void {
  const cut = ACTION_HITS.layTrail[0];
  // The ball's arc, left to right over the top of the board, run by 0.6 of the loop.
  const arc = (k: number): Pt => ({ x: lerp(30, 268, k), y: 86 - 62 * Math.sin(k * Math.PI) });
  const travel = Math.min(1, u / 0.6);
  // The trail: the arc behind the ball, each piece fading with its age.
  const pieces = 26;
  for (let i = 1; i <= pieces; i++) {
    const k0 = (i - 1) / pieces, k1 = i / pieces;
    if (k1 > travel) {
      break;
    }
    const age = (travel - k1) * 0.6;
    const alpha = Math.max(0, 1 - age / 0.75);
    if (alpha <= 0) {
      continue;
    }
    const a = arc(k0), b = arc(k1);
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 3, color: INK.fence, alpha, cap: "round" });
  }
  // The cut from the top onto the trail's crest.
  const grow = phase(u, cut - 0.14, cut);
  if (grow > 0) {
    fence(g, { x: 149, y: 2 }, { x: 149, y: lerp(2, 24, easeOut(grow)) });
  }
  // The pocket between the cut, the arc and the top edge is claimed.
  if (u >= cut) {
    const k = 0.9 * phase(u, cut, cut + 0.14);
    const pts: number[] = [149, 2, 268, 2];
    for (let i = 20; i >= 10; i--) {
      const p = arc(i / 20);
      pts.push(p.x, p.y);
    }
    g.poly(pts).fill({ color: INK.claimed, alpha: k });
  }
  const p = arc(travel);
  const r = 11;
  g.circle(p.x, p.y, r).fill(ballColor("trailblazer"));
  g.moveTo(p.x - r * 0.55, p.y - r * 0.35).quadraticCurveTo(p.x - r * 0.2, p.y - r * 0.95, p.x + r * 0.3, p.y - r * 0.7)
    .stroke({ width: 2, color: INK.ballLight, cap: "round" });
}

/** The Payload guest: fenced in beside the bricks, locked, the fuse runs, the blast takes them. */
function drawLockBlast(g: Graphics, u: number): void {
  const [lock, blast] = ACTION_HITS.lockBlast;
  const gone = u >= blast && u < 0.97;
  const fade = gone ? 1 - phase(u, blast, blast + 0.25) : 1;
  // The crater under everything once it has gone off.
  if (gone) {
    g.circle(150, 56, lerp(10, 58, easeOut(phase(u, blast, blast + 0.3)))).fill({ color: INK.board, alpha: 0.9 });
  }
  for (const y of [30, 50, 70]) {
    for (const x of [196, 232, 268]) {
      const near = x === 196;
      glass(g, x, y, 30, 12, near ? fade : 1);
    }
  }
  // The fence that closes the pocket, then the claimed ground round it.
  const grow = phase(u, 0.1, lock);
  if (grow > 0) {
    fence(g, { x: 110, y: 2 }, { x: 110, y: lerp(2, 108, easeOut(grow)) });
  }
  if (u >= lock && !gone) {
    g.rect(2, 2, 108, 106).fill({ color: INK.claimed, alpha: 0.9 * phase(u, lock, lock + 0.12) });
  } else if (gone) {
    g.rect(2, 2, 108, 106).fill({ color: INK.claimed, alpha: 0.9 });
  }
  const wander = u < lock ? { x: 150 + 24 * Math.sin(u * 15), y: 56 + 22 * Math.cos(u * 11) } : { x: 150, y: 56 };
  // The Payload in its own colour, and its fuse ring burning down to the blast.
  const r = 11;
  g.circle(wander.x, wander.y, r).fill(ballColor("payload"));
  g.moveTo(wander.x - r * 0.55, wander.y - r * 0.35).quadraticCurveTo(wander.x - r * 0.2, wander.y - r * 0.95, wander.x + r * 0.3, wander.y - r * 0.7)
    .stroke({ width: 2, color: INK.ballLight, cap: "round" });
  if (u >= lock && u < blast) {
    const left = 1 - phase(u, lock, blast);
    const sweep = Math.PI * 2 * left;
    const steps = Math.max(3, Math.ceil(sweep / (Math.PI / 12)));
    const rr = r * 1.7;
    g.moveTo(wander.x, wander.y - rr);
    for (let i = 1; i <= steps; i++) {
      const a = -Math.PI / 2 + (sweep * i) / steps;
      g.lineTo(wander.x + Math.cos(a) * rr, wander.y + Math.sin(a) * rr);
    }
    g.stroke({ width: 2.5, color: left < 0.35 ? INK.bomb : ballColor("payload"), cap: "round" });
    const k = phase(u, lock, lock + 0.14);
    if (k > 0 && k < 1) {
      flash(g, wander, k, 18);
    }
  }
  const k = phase(u, blast, blast + 0.4);
  if (k > 0 && k < 1) {
    g.circle(150, 56, lerp(6, 80, easeOut(k))).stroke({ width: 3, color: INK.bomb, alpha: 1 - k });
  }
}

/** The Plow guest: straight through a row of bricks, a little slower after each. */
function drawPlowThrough(g: Graphics, u: number): void {
  const hits = ACTION_HITS.plowThrough;
  const xs = [150, 196, 242];
  for (let i = 0; i < xs.length; i++) {
    for (const y of [30, 50, 70]) {
      const row = y === 50;
      const gone = row && u >= hits[i] && u < 0.97;
      if (!gone) {
        glass(g, xs[i], y, 30, 12);
      }
    }
    shards(g, { x: xs[i] + 10, y: 52 }, phase(u, hits[i], hits[i] + 0.22));
  }
  // Legs of equal time over shorter ground: the eye reads it slowing.
  const p = along(
    [{ x: 36, y: 56 }, { x: 150, y: 56 }, { x: 196, y: 56 }, { x: 242, y: 56 }, { x: 266, y: 56 }, { x: 266, y: 56 }, { x: 36, y: 56 }],
    [0, hits[0], hits[1], hits[2], 0.9, 0.97, 1], u,
  );
  const r = 11;
  chromeBall(g, p.x, p.y, r, ballColor("plow"));
  // The blade, white ringed in black: the mirror is light above and dark below.
  g.moveTo(p.x - 5, p.y - 4).lineTo(p.x, p.y + 4).lineTo(p.x + 5, p.y - 4).stroke({ width: 4.5, color: INK.board, cap: "round", join: "round" });
  g.moveTo(p.x - 5, p.y - 4).lineTo(p.x, p.y + 4).lineTo(p.x + 5, p.y - 4).stroke({ width: 2, color: INK.white, cap: "round", join: "round" });
}

function drawBreakBrick(g: Graphics, u: number): void {
  const hit = ACTION_HITS.breakBrick[0];
  const rows = [26, 46, 66];
  for (const y of rows) {
    for (const x of [196, 240]) {
      const target = x === 196 && y === 46;
      const gone = target && u >= hit && u < 0.96;
      if (!gone) {
        glass(g, x, y, 38, 14);
      }
    }
  }
  shards(g, { x: 200, y: 48 }, phase(u, hit, hit + 0.28));
  flash(g, { x: 194, y: 53 }, phase(u, hit, hit + 0.18));
  const p = along([{ x: 36, y: 76 }, { x: 186, y: 53 }, { x: 36, y: 76 }], [0, hit, 1], u);
  ball(g, p);
}

/** A brick breaks and, a beat later, grows back where it stood (map 13). */
function drawRegrowBrick(g: Graphics, u: number): void {
  const [hit, back] = ACTION_HITS.regrowBrick;
  for (const x of [196, 240]) {
    glass(g, x, 26, 38, 14);
    glass(g, x, 66, 38, 14);
  }
  glass(g, 240, 46, 38, 14);
  // The target: gone after the hit, and growing back in from its middle.
  const gone = u >= hit && u < back;
  if (!gone) {
    const k = u >= back ? easeOut(phase(u, back, back + 0.14)) : 1;
    glass(g, 215 - 19 * k, 53 - 7 * k, 38 * k, 14 * k);
  }
  shards(g, { x: 200, y: 48 }, phase(u, hit, hit + 0.28));
  flash(g, { x: 194, y: 53 }, phase(u, hit, hit + 0.18));
  // The ring: how long until it is back.
  if (gone) {
    const k = phase(u, hit, back);
    g.arc(215, 53, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k).stroke({ width: 2, color: INK.glassLight, alpha: 0.8 });
  }
  const p = along([{ x: 36, y: 76 }, { x: 186, y: 53 }, { x: 36, y: 40 }], [0, hit, 1], u);
  ball(g, p);
}

/** The ball passes the membrane into the vault, breaks a brick, and bounces off the door from inside (map 14). */
function drawThroughOneWay(g: Graphics, u: number): void {
  const [through, hit] = ACTION_HITS.throughOneWay;
  // The wall and its door: chevrons pointing in.
  g.rect(150, 6, 10, 28).fill(INK.solid);
  g.rect(150, 76, 10, 28).fill(INK.solid);
  g.roundRect(150, 34, 10, 42, 2).fill({ color: INK.fence, alpha: 0.35 });
  for (const y of [44, 55, 66]) {
    g.moveTo(151, y - 4).lineTo(157, y).lineTo(151, y + 4).stroke({ width: 1.5, color: INK.fence, alpha: 0.9 });
  }
  const gone = u >= hit && u < 0.97;
  for (const y of [36, 56, 76]) {
    if (!(gone && y === 56)) {
      glass(g, 240, y, 38, 14);
    }
  }
  shards(g, { x: 244, y: 58 }, phase(u, hit, hit + 0.28));
  flash(g, { x: 234, y: 63 }, phase(u, hit, hit + 0.18));
  const p = along([{ x: 40, y: 70 }, { x: 155, y: 55 }, { x: 230, y: 63 }, { x: 166, y: 48 }, { x: 230, y: 40 }], [0, through, hit, 0.88, 1], u);
  ball(g, p);
  // The one bounce off the inside of the door, so it reads as a door with a direction.
  flash(g, { x: 162, y: 48 }, phase(u, 0.88, 0.96), 8);
}

/** A brick breaks and a second ball is born where it stood (map 15). */
function drawHatchBall(g: Graphics, u: number): void {
  const hit = ACTION_HITS.hatchBall[0];
  for (const y of [26, 66]) {
    for (const x of [196, 240]) {
      glass(g, x, y, 38, 14);
    }
  }
  glass(g, 240, 46, 38, 14);
  const gone = u >= hit && u < 0.97;
  if (!gone) {
    glass(g, 196, 46, 38, 14);
  }
  shards(g, { x: 200, y: 48 }, phase(u, hit, hit + 0.28));
  flash(g, { x: 194, y: 53 }, phase(u, hit, hit + 0.18));
  const p = along([{ x: 36, y: 76 }, { x: 186, y: 53 }, { x: 36, y: 76 }], [0, hit, 1], u);
  ball(g, p);
  // The hatchling: grows from nothing where the brick was, and heads off.
  if (gone) {
    const k = easeOut(phase(u, hit, hit + 0.2));
    const away = easeInOut(phase(u, hit + 0.1, 0.97));
    const q = { x: 215 + 60 * away, y: 53 + 30 * away };
    g.circle(q.x, q.y, 11 * k).fill(ballColor("fork"));
  }
}

/** The ball enters the well and bends down into the bricks at the bottom. */
function drawFallIn(g: Graphics, u: number): void {
  const hit = ACTION_HITS.fallIn[0];
  // The well: the lower half, tinted, with its pull marked.
  g.rect(4, 56, SCENE_W - 8, SCENE_H - 60).fill({ color: 0x3b62d9, alpha: 0.18 });
  for (const x of [60, 150, 240]) {
    g.moveTo(x, 64).lineTo(x, 80).stroke({ width: 1.5, color: 0x8fb0ff, alpha: 0.6 });
    g.moveTo(x - 4, 76).lineTo(x, 80).lineTo(x + 4, 76).stroke({ width: 1.5, color: 0x8fb0ff, alpha: 0.6 });
  }
  const gone = u >= hit && u < 0.97;
  for (const x of [150, 194, 238]) {
    if (!(gone && x === 194)) {
      glass(g, x, 92, 38, 12);
    }
  }
  shards(g, { x: 206, y: 90 }, phase(u, hit, hit + 0.25));
  flash(g, { x: 213, y: 90 }, phase(u, hit, hit + 0.16));
  // A straight flight that bends once it is in the well.
  const k = phase(u, 0, hit);
  const sx = 30 + 160 * k;
  const bend = Math.max(0, (sx - 110) / 80);
  const sy = 24 + 22 * k + 40 * bend * bend;
  const p = u < hit ? { x: sx, y: Math.min(sy, 86) } : along([{ x: 213, y: 86 }, { x: 110, y: 30 }], [hit, 1], u);
  ball(g, p);
}

/** The ball lands on the block, the room tips a quarter, and it falls on the next face (map 16). */
function drawTipOver(g: Graphics, u: number): void {
  const [first, second] = ACTION_HITS.tipOver;
  const centre = { x: SCENE_W / 2, y: SCENE_H / 2 };
  // The tip, between the landings. Shrunk in the middle of it, as the board
  // is, so the corners stay in the picture.
  const k = easeInOut(phase(u, 0.4, 0.58));
  const angle = k * Math.PI / 2;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const fit = 1 / (Math.abs(cos) + Math.abs(sin));
  const turn = (x: number, y: number): Pt => ({
    x: centre.x + (x * cos - y * sin) * fit, y: centre.y + (x * sin + y * cos) * fit,
  });
  const square = (cx: number, cy: number, half: number): number[] =>
    [[-half, -half], [half, -half], [half, half], [-half, half]].flatMap(([dx, dy]) => {
      const p = turn(cx + dx, cy + dy);
      return [p.x, p.y];
    });
  g.poly(square(0, 0, 49)).stroke({ width: 3, color: INK.solid });
  // The block, three by three. The top middle goes first, then the left
  // middle, which the tip has made the top.
  for (const by of [-13, 0, 13]) {
    for (const bx of [-13, 0, 13]) {
      const gone = u < 0.97 && ((bx === 0 && by === -13 && u >= first) || (bx === -13 && by === 0 && u >= second));
      if (!gone) {
        g.poly(square(bx, by, 5.5)).fill(INK.glass);
      }
    }
  }
  const top = { x: centre.x, y: centre.y - 26 };
  for (const hit of [first, second]) {
    shards(g, { x: top.x, y: top.y + 10 }, phase(u, hit, hit + 0.16));
    flash(g, { x: top.x, y: top.y + 6 }, phase(u, hit, hit + 0.12), 9);
  }
  // Lands, hops to the room's left side, is carried round to the top, falls again.
  const p = u < 0.4
    ? along([{ x: centre.x, y: centre.y - 39 }, top, { x: centre.x - 38, y: centre.y }], [0, first, 0.4], u)
    : u < 0.58
      ? turn(-38, 0)
      : along([{ x: centre.x, y: centre.y - 38 }, top, { x: centre.x, y: centre.y - 39 }], [0.58, second, 1], u);
  ball(g, p, 7);
  // Down is always down, and an arc says which way the room goes.
  g.moveTo(40, 34).lineTo(40, 76).stroke({ width: 3, color: INK.patrol });
  g.moveTo(32, 66).lineTo(40, 76).lineTo(48, 66).stroke({ width: 3, color: INK.patrol });
  const lit = u >= 0.36 && u < 0.62 ? 1 : 0.35;
  g.moveTo(236, 34).arc(236, 56, 22, -Math.PI / 2, 0).stroke({ width: 3, color: INK.fence, alpha: lit });
  g.moveTo(250, 50).lineTo(258, 58).lineTo(266, 50).stroke({ width: 3, color: INK.fence, alpha: lit });
}

function drawBreakSlab(g: Graphics, u: number): void {
  const hits = ACTION_HITS.breakSlab;
  const taken = hits.filter(h => u >= h).length;
  const broken = u >= hits[2] && u < 0.97;
  if (!broken) {
    amber(g, 200, 30, 60, 50);
    pips(g, 230, 92, 3, 3 - taken);
  } else {
    pips(g, 230, 92, 3, 0);
  }
  shards(g, { x: 206, y: 50 }, phase(u, hits[2], hits[2] + 0.12));
  for (const h of hits) {
    flash(g, { x: 190, y: 55 }, phase(u, h, h + 0.14), 12);
  }
  const home = { x: 36, y: 55 }, face = { x: 188, y: 55 }, mid = { x: 100, y: 55 };
  const p = along([home, face, mid, face, mid, face, home], [0, hits[0], 0.45, hits[1], 0.72, hits[2], 1], u);
  ball(g, p);
}

function drawThroughDoor(g: Graphics, u: number): void {
  const hit = ACTION_HITS.throughDoor[0];
  // The wall and its door.
  g.rect(150, 2, 12, 30).fill(INK.solid);
  g.rect(150, 78, 12, 30).fill(INK.solid);
  // The patrol, sliding the gap.
  const py = 55 + 22 * Math.sin(u * Math.PI * 2 - Math.PI / 2);
  g.roundRect(149, py - 13, 14, 26, 2).fill(INK.patrol);
  // The vault.
  for (const y of [32, 50, 68]) {
    for (const x of [210, 238, 266]) {
      const target = x === 210 && y === 50;
      if (!(target && u >= hit && u < 0.96)) {
        glass(g, x, y, 24, 10);
      }
    }
  }
  shards(g, { x: 212, y: 52 }, phase(u, hit, hit + 0.24));
  flash(g, { x: 206, y: 55 }, phase(u, hit, hit + 0.16), 14);
  const p = along([{ x: 30, y: 80 }, { x: 30, y: 80 }, { x: 156, y: 40 }, { x: 200, y: 55 }, { x: 30, y: 80 }], [0, 0.08, 0.40, hit, 1], u);
  ball(g, p, 10);
}

function drawBounceKick(g: Graphics, u: number): void {
  const [kick, hit] = ACTION_HITS.bounceKick;
  // The bumper, in the corner, with its rays when it fires.
  g.circle(34, 84, 20).fill(INK.bumper);
  const fired = phase(u, kick, kick + 0.2);
  if (fired > 0 && fired < 1) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r0 = 24 + 10 * fired, r1 = r0 + 6;
      g.moveTo(34 + Math.cos(a) * r0, 84 + Math.sin(a) * r0).lineTo(34 + Math.cos(a) * r1, 84 + Math.sin(a) * r1)
        .stroke({ width: 2, color: INK.bumper, alpha: 1 - fired, cap: "round" });
    }
  }
  // The slab it is kicked into: three pips, one goes.
  const taken = u >= hit ? 1 : 0;
  amber(g, 230, 22, 50, 46);
  pips(g, 255, 80, 3, 3 - taken);
  flash(g, { x: 222, y: 45 }, phase(u, hit, hit + 0.14), 12);
  // Slow in, fast out: the leg after the kick is short in time.
  const p = along([{ x: 140, y: 30 }, { x: 56, y: 70 }, { x: 218, y: 45 }, { x: 140, y: 30 }], [0, kick, hit, 1], u);
  ball(g, p);
}

function drawBreakCore(g: Graphics, u: number): void {
  const hits = ACTION_HITS.breakCore;
  // The core: a big slab with its health in pips.
  amber(g, 200, 24, 72, 62);
  const taken = hits.filter(h => u >= h).length;
  pips(g, 236, 96, 6, 6 - taken);
  // The shell: a column of bricks on the core's face, with a gap the ball uses.
  for (const y of [22, 40, 70, 88]) {
    glass(g, 184, y, 10, 14);
  }
  for (const h of hits) {
    flash(g, { x: 194, y: 55 }, phase(u, h, h + 0.14), 12);
  }
  const home = { x: 40, y: 55 }, face = { x: 188, y: 55 }, mid = { x: 110, y: 55 };
  const p = along([home, face, mid, face, home], [0, hits[0], 0.7, hits[1], 1], u);
  ball(g, p);
}

function drawHitBomb(g: Graphics, u: number): void {
  const hit = ACTION_HITS.hitBomb[0];
  const gone = u >= hit && u < 0.96;
  const fade = gone ? 1 - phase(u, hit, hit + 0.3) : 1;
  for (const y of [30, 50, 70]) {
    for (const x of [196, 232, 268]) {
      const middle = x === 232 && y === 50;
      if (middle) {
        g.roundRect(x, y, 30, 12, 2).fill({ color: INK.bomb, alpha: fade });
        g.circle(x + 15, y + 6, 3).fill({ color: INK.bombCore, alpha: fade });
      } else {
        glass(g, x, y, 30, 12, fade);
      }
    }
  }
  // The blast ring, then the ball thrown back fast.
  const k = phase(u, hit, hit + 0.4);
  if (k > 0 && k < 1) {
    g.circle(247, 56, lerp(6, 70, easeOut(k))).stroke({ width: 3, color: INK.bomb, alpha: 1 - k });
  }
  const p = along([{ x: 36, y: 80 }, { x: 186, y: 58 }, { x: 60, y: 24 }, { x: 36, y: 80 }], [0, hit, hit + 0.22, 1], u);
  ball(g, p);
}

function drawLockBall(g: Graphics, u: number): void {
  // Two locks in one loop, so the lesson is the pocket and not one nook: first
  // the corner nook behind a lip, closed with one fence; then a bare corner,
  // closed with two. Each act redraws the board from clean.
  const [lockA, lockB] = ACTION_HITS.lockBall;
  if (u < 0.5) {
    const a = u / 0.5;
    const lock = lockA / 0.5;
    g.rect(196, 40, 98, 8).fill(INK.solid);
    const grow = phase(a, 0.3, 0.5);
    if (grow > 0) {
      fence(g, { x: 196, y: 2 }, { x: 196, y: lerp(2, 40, easeOut(grow)) });
    }
    if (a >= 0.5) {
      const k = 0.9 * phase(a, 0.5, 0.62);
      g.rect(2, 2, 194, 106).fill({ color: INK.claimed, alpha: k });
      g.rect(196, 48, 98, 60).fill({ color: INK.claimed, alpha: k });
    }
    const wander = a < lock ? { x: 245 + 30 * Math.sin(a * 14), y: 22 + 10 * Math.cos(a * 11) } : { x: 245, y: 22 };
    ball(g, wander, 10);
    const k = phase(a, lock, lock + 0.16);
    if (k > 0) {
      padlock(g, { x: 245, y: 24 }, 0.6 + 0.4 * easeOut(k));
      flash(g, { x: 245, y: 22 }, k, 18);
    }
    return;
  }
  const b = (u - 0.5) / 0.5;
  const lock = (lockB - 0.5) / 0.5;
  // Fence one: down the board, a strip's width from the left wall.
  const grow1 = phase(b, 0.18, 0.38);
  if (grow1 > 0) {
    fence(g, { x: 70, y: 2 }, { x: 70, y: lerp(2, 108, easeOut(grow1)) });
  }
  if (b >= 0.38) {
    g.rect(70, 2, 224, 106).fill({ color: INK.claimed, alpha: 0.9 * phase(b, 0.38, 0.5) });
  }
  // Fence two: across the strip, above the ball, and the strip above it goes.
  const grow2 = phase(b, 0.52, 0.66);
  if (grow2 > 0) {
    fence(g, { x: 2, y: 62 }, { x: lerp(2, 70, easeOut(grow2)), y: 62 });
  }
  if (b >= 0.66) {
    g.rect(2, 2, 68, 60).fill({ color: INK.claimed, alpha: 0.9 * phase(b, 0.66, 0.76) });
  }
  const wander = b < lock ? { x: 36 + 14 * Math.sin(b * 13), y: 84 + 10 * Math.cos(b * 9) } : { x: 36, y: 84 };
  ball(g, wander, 10);
  const k = phase(b, lock, lock + 0.16);
  if (k > 0) {
    padlock(g, { x: 36, y: 86 }, 0.6 + 0.4 * easeOut(k));
    flash(g, { x: 36, y: 84 }, k, 18);
  }
}

// ── The how glyphs (static) ───────────────────────────────────────────────

export function drawHow(g: Graphics, how: BriefHow): void {
  g.clear();
  board(g, GLYPH_W, GLYPH_H);
  switch (how) {
    case "fenceDown":
      g.roundRect(4, 4, 46, 70, 6).fill(INK.claimed);
      fence(g, { x: 50, y: 4 }, { x: 50, y: 74 });
      for (const [x, y] of [[70, 32], [86, 32], [70, 41], [86, 41]]) {
        glass(g, x, y, 14, 7);
      }
      ball(g, { x: 62, y: 58 }, 6);
      break;
    case "fenceBehindDoor":
      g.roundRect(4, 4, 66, 70, 6).fill(INK.claimed);
      g.rect(56, 4, 8, 22).fill(INK.solid);
      g.rect(56, 52, 8, 22).fill(INK.solid);
      g.roundRect(55, 34, 10, 20, 2).fill({ color: INK.patrol, alpha: 0.7 });
      fence(g, { x: 70, y: 4 }, { x: 70, y: 74 });
      for (const [x, y] of [[84, 31], [97, 31], [84, 40], [97, 40]]) {
        glass(g, x, y, 11, 6);
      }
      ball(g, { x: 79, y: 60 }, 6);
      break;
    case "shutInWithSlab":
      g.rect(4, 14, 60, 8).fill(INK.solid);
      g.rect(4, 56, 60, 8).fill(INK.solid);
      amber(g, 4, 22, 10, 34);
      g.roundRect(64, 4, 52, 70, 6).fill(INK.claimed);
      fence(g, { x: 64, y: 22 }, { x: 64, y: 56 });
      ball(g, { x: 38, y: 39 }, 6);
      break;
    case "fenceIn":
      g.roundRect(4, 4, 112, 70, 6).fill(INK.claimed);
      g.rect(30, 14, 60, 50).fill(INK.board);
      fence(g, { x: 30, y: 14 }, { x: 90, y: 14 }, 2.5);
      fence(g, { x: 30, y: 64 }, { x: 90, y: 64 }, 2.5);
      fence(g, { x: 30, y: 14 }, { x: 30, y: 64 }, 2.5);
      fence(g, { x: 90, y: 14 }, { x: 90, y: 64 }, 2.5);
      amber(g, 52, 30, 26, 18);
      ball(g, { x: 42, y: 54 }, 6);
      break;
    case "claimCleared":
      // A row of bricks, two of them already gone, and the cut that takes
      // the row's ground before they grow back.
      g.roundRect(4, 4, 112, 26, 6).fill(INK.claimed);
      fence(g, { x: 4, y: 30 }, { x: 116, y: 30 });
      for (const [x, y] of [[10, 12], [36, 12], [88, 12]]) {
        glass(g, x, y, 22, 9, 0.45);
      }
      ball(g, { x: 60, y: 54 }, 6);
      break;
    case "lockNook":
      g.rect(70, 30, 46, 6).fill(INK.solid);
      fence(g, { x: 70, y: 4 }, { x: 70, y: 30 });
      g.roundRect(4, 4, 66, 70, 6).fill(INK.claimed);
      g.rect(70, 36, 46, 38).fill(INK.claimed);
      ball(g, { x: 92, y: 18 }, 6);
      padlock(g, { x: 104, y: 20 }, 0.6);
      break;
  }
}

// ── The goal glyphs (static) ──────────────────────────────────────────────

export function drawGoal(g: Graphics, goal: BriefGoal): void {
  g.clear();
  switch (goal.kind) {
    case "brick": {
      // Up to nine bricks; the spare ones (total minus count) dimmed.
      const shown = Math.min(9, Math.max(goal.count, goal.total ?? goal.count));
      const spare = Math.max(0, shown - Math.min(goal.count, shown));
      for (let i = 0; i < shown; i++) {
        const col = i % 3, row = Math.floor(i / 3);
        glass(g, 8 + col * 37, 10 + row * 20, 30, 14, i >= shown - spare ? 0.35 : 1);
      }
      break;
    }
    case "slab": {
      const shown = Math.min(4, Math.max(goal.count, goal.total ?? goal.count));
      const spare = Math.max(0, shown - Math.min(goal.count, shown));
      for (let i = 0; i < shown; i++) {
        const x = 12 + i * 26;
        amber(g, x, 18, 20, 36, i >= shown - spare ? 0.35 : 1);
        pips(g, x + 10, 62, 3, 3);
      }
      break;
    }
    case "lock":
      g.roundRect(30, 18, 60, 44, 6).fill(INK.board).stroke({ width: 2, color: INK.fence });
      ball(g, { x: 60, y: 40 }, 8);
      padlock(g, { x: 84, y: 22 }, 0.8);
      break;
    case "claim": {
      g.roundRect(8, 8, 104, 62, 6).fill(INK.board).stroke({ width: 1.5, color: INK.edge });
      const w = 104 * Math.max(0, Math.min(1, goal.count / 100));
      g.roundRect(8, 8, w, 62, 6).fill(INK.claimed);
      fence(g, { x: 8 + w, y: 8 }, { x: 8 + w, y: 70 });
      ball(g, { x: Math.min(100, 8 + w + 20), y: 40 }, 6);
      break;
    }
    case "zone":
      g.roundRect(20, 12, 80, 54, 6).fill({ color: INK.fence, alpha: 0.18 }).stroke({ width: 2, color: INK.fence });
      ball(g, { x: 60, y: 39 }, 8);
      padlock(g, { x: 88, y: 20 }, 0.7);
      break;
    default:
      g.circle(60, 39, 18).stroke({ width: 2, color: INK.fence });
  }
}

// ── The guest ──────────────────────────────────────────────────────────────

/** The guest's glyph box. */
export const GUEST_W = 40;
export const GUEST_H = 40;

/**
 * The map's guest ball (GUEST_BALLS_PLAN.md): the ball in its own colour with
 * its ability mark, the same mark the board draws on it, so the brief and the
 * board say the same thing about it.
 */
export function drawGuest(g: Graphics, color: number, ability: string): void {
  g.clear();
  const c = { x: GUEST_W / 2, y: GUEST_H / 2 };
  const r = 15;
  g.circle(c.x, c.y, r).fill(color);
  g.moveTo(c.x - r * 0.55, c.y - r * 0.35).quadraticCurveTo(c.x - r * 0.2, c.y - r * 0.95, c.x + r * 0.3, c.y - r * 0.7)
    .stroke({ width: 2, color: INK.white, alpha: 0.7, cap: "round" });
  const strokes = markFor(ability);
  if (!strokes) {
    return;
  }
  for (const st of strokes) {
    if (st.kind === "dot") {
      g.circle(c.x + st.at[0] * r, c.y + st.at[1] * r, st.r * r).fill({ color: INK.board, alpha: 0.85 });
    } else {
      g.moveTo(c.x + st.pts[0][0] * r, c.y + st.pts[0][1] * r);
      for (let i = 1; i < st.pts.length; i++) {
        g.lineTo(c.x + st.pts[i][0] * r, c.y + st.pts[i][1] * r);
      }
      if (st.close) {
        g.lineTo(c.x + st.pts[0][0] * r, c.y + st.pts[0][1] * r);
      }
      g.stroke({ width: 3, color: INK.board, alpha: 0.85, cap: "round", join: "round" });
    }
  }
}
