/**
 * The sleek board's single source of colour truth.
 *
 * The old renderers scatter hex literals across ~2700 + ~1400 lines; every one
 * of them is collected here so the board can be retuned in one place. Hues are
 * unchanged from the classic look (the game still reads as Dev/End) - what is
 * retuned is VALUE and SATURATION: structural elements (grid, captured space,
 * obstacle bodies) drop back so they read as a quiet substrate, and only the
 * things the player acts on (fences, balls, areas, hazards) keep full chroma.
 *
 * Everything is a 0xRRGGBB number: Pixi's native form, so no per-frame string
 * parsing. `withAlpha` is for the few places that still need a CSS string (the
 * baked OffscreenCanvas layers).
 */

/** 0xRRGGBB -> "#rrggbb". */
export function hex(c: number): string {
  return `#${c.toString(16).padStart(6, "0")}`;
}

/** 0xRRGGBB + alpha -> "rgba(r,g,b,a)", for the 2D-baked layers. */
export function withAlpha(c: number, alpha: number): string {
  return `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${alpha})`;
}

/** Linear blend between two packed colours (t = 0 -> a, 1 -> b). */
export function mix(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    ((ar + (br - ar) * k) & 255) << 16 |
    ((ag + (bg - ag) * k) & 255) << 8 |
    ((ab + (bb - ab) * k) & 255)
  );
}

/** Scale a colour's brightness (t > 1 lightens toward white, < 1 darkens). */
export function shade(c: number, t: number): number {
  if (t <= 1) return mix(0x000000, c, t);
  return mix(c, 0xffffff, Math.min(1, t - 1));
}

export const PALETTE = {
  // ── Substrate ────────────────────────────────────────────────────────────
  /** Deep console black-green the whole board sits on. */
  boardVoid: 0x080e0a,
  /**
   * Uncut, still-playable space. Deliberately NOT near-black: this is the
   * surface every shadow in the game falls on, and a shadow cast onto black is
   * no shadow at all. It has to sit far enough above the shadow colour for the
   * light model to exist, which is the one place this renderer must depart from
   * the classic board's pure-black live area.
   *
   * Lifted about 60% from the original 0x111e19 after repeated tester reports
   * that the game is too dark. That value composited to RGB(16,28,23) at the
   * near edge and RGB(9,15,13) at the far corner once the ambient falloff had
   * taken its cut, which on a phone in daylight is black. Every surface below
   * moved by the same factor, so the live/captured contrast the whole game is
   * read by is unchanged (1.72 before, 1.73 after), and the shadow colour did
   * NOT move - so the light model gained range rather than losing it.
   */
  active: 0x1b3028,
  /** Captured/fenced-off territory. The classic #1a3020, lifted to match. */
  captured: 0x305542,
  /** The faint lattice over uncut space. Barely there by design. */
  grid: 0x3a6d53,
  /** Territory where a ball was locked: captured, plus an accent wash. */
  locked: 0x2d5e43,

  // ── The accent (fences, the player's own marks) ───────────────────────────
  accent: 0x00ff88,
  accentDim: 0x0a8a4e,
  accentGlow: 0x6bffbc,
  /**
   * Superior locks. The same gold the lock flash already uses, so the moment of
   * the tight seal and the mark it leaves behind are recognisably one thing.
   */
  superior: 0xffd54a,

  // ── Structure ─────────────────────────────────────────────────────────────
  /**
   * Static obstacle bodies.
   *
   * These must sit CLEARLY above `captured` in value. The first version used
   * 0x263b33, which after the ambient mix landed around 0x1d2f28-0x233729 -
   * essentially identical to the captured fill at 0x1e3529 - so obstacles had no
   * silhouette against the territory they stood on and simply vanished. The job
   * here is value separation from the substrate, not chroma: these are furniture
   * and must never compete with the accent for attention.
   *
   * Lifted again (0x51705f -> 0x7c9d8e) for low vision: "some of the game
   * board is too dark ... even people with slightly bad eyesight [must be
   * able to] differ between a wall and a destructable wall". Under the 3D
   * board's lighting the old value landed at 1.4-1.65:1 against the floor,
   * under the 3:1 a shape needs to be seen; this, with the solids' self-lit
   * share (ThreeRenderer SOLID_SELF_LIT), measures 3.4-3.8:1 on screen.
   */
  obstacle: 0x7c9d8e,
  /** Lit obstacle edge: bright enough to draw the silhouette on its own. */
  /**
   * Breakable slabs: gold, and a clear step BRIGHTER than the wall.
   *
   * Everything from here to the gold paragraph is the history of why this
   * used to sit at the wall's brightness. That rule was reversed for low
   * vision (see `obstacle`): brightness is the cue that survives weak eyesight
   * and colour-blindness, where a hue shift alone does not, so a destructible
   * now stands 1.5:1 or more above the wall (measured 1.5-1.65:1 on the 3D
   * board) while keeping its gold hue, its dark seams and its broken rim. The
   * "sticker" worry below was a 2D-board effect; on the lit 3D board a
   * brighter slab still reads as a lit block. objectLighting.test.ts pins it.
   *
   * The original note:
   *
   * It used to be `mix(obstacle, amber, 0.18)`, which shifted the hue and took
   * the luma up 20% with it. That made a breakable the brightest thing on the
   * board, and once the wash gained a floor it stopped reading as an object
   * standing in the light and started reading as a flat sticker lying on top of
   * it - the one thing on the board that did not respond to the lighting.
   *
   * Warmth still separates it from the wall beside it. Brightness does not,
   * because brightness here means "how much light is falling on this", and a
   * breakable is made of the same stuff standing in the same room. The broken
   * rim is what says it comes apart, which is what objectLayer already called
   * the load-bearing cue.
   *
   * The warm shift was 0x5e6d51, an olive a couple of steps off the wall, and
   * it was reported as not readable: a breakable slab was taken for scenery on
   * a phone. So the HUE goes all the way to gold while the luma stays where it
   * was - 108 against the wall's 104, inside a couple of percent - which keeps
   * everything the note above is protecting. It is the same colour family the
   * chest and the shatter debris (#ffb454) already use, so the board says
   * "this comes apart" in one language instead of three.
   */
  breakable: 0xf2bc55,
  /**
   * The rim on a breakable, and the change that actually does the work.
   *
   * Breakables were outlined in `obstacleEdge` - the SAME mint edge as the wall
   * beside them. The silhouette is what the eye reads first at a glance, so the
   * one part of a breakable that was doing the identifying was drawing it as an
   * ordinary wall. Gold at roughly the mint edge's brightness, so it reads as
   * the same light on different material rather than as a highlight.
   */
  breakableEdge: 0xf2c66a,
  /**
   * Brittle bricks: glass. Cool and pale where every other breakable is warm,
   * because the thing it has to say is "one touch", and a player who has
   * learned that gold takes three good hits must never mistake this for gold.
   * Kept apart from the mirror's saturated cyan (a mirror bends fences; this
   * just breaks) by being nearly white. Lifted with the wall (0x8fb8c4 ->
   * 0xbfe4ee) so it keeps its step above it: 7.6-8:1 against the floor.
   */
  brittle: 0xbfe4ee,
  brittleEdge: 0xe8f8ff,
  /**
   * Deformable slabs: the obstacle colour pulled cool and grey at the SAME
   * value, on the breakable's reasoning and for the same reason.
   *
   * Hue carries the material, brightness carries the light. A deformable stands
   * in the same room as the wall beside it, so making it brighter would say
   * "lit differently" rather than "made of something else" - the mistake the
   * breakable comment above records. Cool and desaturated because the thing it
   * has to read as is dense and soft, a lead-lined pad rather than the warm
   * brittle stuff that chips. Lifted with the wall (0x5f6b7a -> 0x8c99aa)
   * so it stays at the wall's value, which is the point of this entry.
   */
  deformable: 0x8c99aa,
  /** The same material once it has drunk a lot of speed: duller still. */
  deformableWorn: 0x8ea0b4,
  obstacleEdge: 0x9fd0b6,
  /** Board perimeter. */
  edge: 0x5c8172,

  // ── Hazards + special objects (full chroma, these must pop) ───────────────
  mover: 0xff8800,
  // The player's own Moving Pad: a tool, so the player's green, never the hazard orange.
  pad: 0x35d0a0,
  mirror: 0x88ddff,
  /** Pop bumper: a warm sprung orange, apart from the cool mirror blue. */
  bouncer: 0xffb347,
  /** A bumper with hours still in it. */
  bouncerFull: 0x4ade80,
  /** A bumper that has paid out everything it had. */
  bouncerSpent: 0xff5b5b,
  /** Portal mouth: a cold violet, so it never reads as the warm sprung bumper. */
  portal: 0xa77cff,
  danger: 0xff2244,
  /** The compass ball's countdown ring, in the ball's own teal (a shade lighter,
   *  to read against it) rather than the accent: the ring belongs to the BALL,
   *  and wearing the player's colour would read as something the player did to
   *  it. */
  compassRing: 0x4fd6c4,
  amber: 0xffd76b,
  frost: 0xbfefff,
  /** The gravity indicator. Its own violet-blue rather than the accent or the
   *  danger red: the pull is not something the player did and it is not a
   *  threat, it is a condition of the room. Kin to compassRing for the same
   *  reason - both are the board acting on its own schedule. */
  gravity: 0x8aa8ff,

  // ── Colored areas (var / let / const) ─────────────────────────────────────
  areaVar: 0xff9ebf,
  areaLet: 0xffbf80,
  areaConst: 0x7fe3d4,

  // ── Light ─────────────────────────────────────────────────────────────────
  /** The off-screen monitor's colour: a cold CRT white-blue. */
  monitor: 0xbfe6ff,
  /** What unlit surfaces fall toward. Near-black, but never pure: a true 0x000000
   *  shadow reads as a hole punched in the board rather than an absence of light. */
  shadow: 0x020506,
} as const;

/** Ball body colours are authored per ball type; this is the fallback. */
export const BALL_FALLBACK = 0xffffff;

/** Colour per pickup effect, so a token is identifiable before you read it. */
export const PICKUP_COLORS: Record<string, number> = {
  overtime: 0x00ff88,
  capRaise: 0xffd76b,
  freezeCharge: 0xbfefff,
  fork: 0xff9ebf,
  freeShopItem: 0x9fe6ff,
  extraLife: 0xff5b7a,
  rainbowConvert: 0xffbf80,
};
