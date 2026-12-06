export interface MoverState {
  id: string;
  shape: "circle" | "rect";
  /** Center of oscillation (circle: cx/cy; rect: x+w/2, y+h/2). */
  homeX: number;
  homeY: number;
  radius?: number;
  width?: number;
  height?: number;
  axis: "horizontal" | "vertical";
  range: number;
  speed: number;
  /**
   * How this object moves. Absent or "linear" is the shuttle every mover has
   * always been; "rotate" makes it a ROTOR, pivoting instead of sliding.
   *
   * A rotor is a different threat in kind rather than a faster shuttle. It
   * sweeps an ARC through the pocket you are trying to seal, so it arrives at
   * a fence from an angle that keeps changing, and its tip travels far faster
   * than its hub - which part of it you cross matters, and that is a decision
   * a linear patrol never asks you to make.
   */
  motion?: "linear" | "rotate";
  /** Rotor: current angle, radians. Plays the part `offset` plays for a shuttle. */
  angle?: number;
  /**
   * The player's own pad (Moving Pad, physics/movingPad.ts), not the map's.
   * It never costs a life on a growing fence and is not a breakable: it is a
   * tool the player bought, so it may not punish them for fencing near it.
   */
  pad?: true;
  /** Weight 3 (physics/rungs.ts): sim ms until which a shoved mover stands still. */
  shovedUntil?: number;
  /** Rotor: half the sweep in radians. Absent means it spins all the way round. */
  halfSweep?: number;
  /**
   * Rotor: the outline relative to the PIVOT, rotated in place each step.
   *
   * The note on bentOutline below says a mover "only ever translates, never
   * rotates", and that was true when it was written. A rotor breaks it, so it
   * gets its own precomputed outline for the same reason: the step is one pass
   * that writes existing vertex objects rather than rebuilding them, and the
   * cost of a rotation is the same two multiplies as a translation.
   */
  rotorOutline?: { x: number; y: number }[];
  /** Authored 3D height multiple (BaseEntity.rise), rendering only. */
  rise?: number;
  /** Current displacement from home (−range/2 … +range/2). */
  offset: number;
  direction: 1 | -1;
  /** Polygon updated in place every physics step for collision + rendering. */
  polygon: { vertices: { x: number; y: number }[] };
  /**
   * How fast the rail parameter is changing right now, in rail units per second
   * (world units for a shuttle, RADIANS for a rotor). Set only while a player is
   * driving this mover or while it is snapping back, and cleared the moment it
   * is let go; an ordinary patrol leaves it at zero.
   *
   * It exists so ball collision can resolve in the mover's own frame and hand
   * the ball the surface's velocity (moverControl.moverSurfaceVelocity). Zero
   * makes that arithmetic an exact no-op, which is what keeps every shipped
   * map's patrol behaving precisely as it did before Control Freak existed.
   */
  driveRate?: number;
  /**
   * A bumper snapping home: where it is heading on the rail and how hard it was
   * pulled (0..1 of full stretch), or absent when it is not snapping.
   */
  snap?: { to: number; rate: number; powerT: number };
  /** Cached bounding-circle radius (circle: radius; rect: half diagonal), filled lazily. */
  boundRadius?: number;
  /**
   * A bent mover's outline, relative to its home centre.
   *
   * Bending is not recomputed per step and must not be: this update runs at
   * 120 Hz per mover, and the whole reason updateMoverPolygon writes in place
   * is that rebuilding 25 vertex objects a step was measurable GC pressure -
   * a bend would make that a 90-vertex arc rebuild instead. A mover only ever
   * translates, never rotates, so the bent shape is computed once at build and
   * the step just adds the offset to it.
   */
  bentOutline?: { x: number; y: number }[];
}

const CIRCLE_SIDES = 24;

/** The pivot a rotor turns about: its home centre. */
export function rotorPivot(m: MoverState): { x: number; y: number } {
  return { x: m.homeX, y: m.homeY };
}

/**
 * A rotor's outline in its own frame, before any rotation.
 *
 * Built once. `homeX/homeY` is the pivot, so an arm that sweeps rather than a
 * windmill that spins in place is authored by placing the pivot off the bar's
 * middle - which the level schema does with pivotX/pivotY.
 */
export function buildRotorOutline(m: MoverState): { x: number; y: number }[] {
  if (m.bentOutline) return m.bentOutline.map(p => ({ ...p }));
  if (m.shape === "circle") {
    return Array.from({ length: CIRCLE_SIDES }, (_, i) => {
      const a = (i / CIRCLE_SIDES) * Math.PI * 2;
      return { x: Math.cos(a) * m.radius!, y: Math.sin(a) * m.radius! };
    });
  }
  const hw = m.width! / 2, hh = m.height! / 2;
  return [
    { x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh },
  ];
}

export function buildMoverPolygon(m: MoverState): MoverState["polygon"] {
  if (m.motion === "rotate") {
    const base = m.rotorOutline ?? buildRotorOutline(m);
    const a = m.angle ?? 0;
    const cos = Math.cos(a), sin = Math.sin(a);
    return {
      vertices: base.map(p => ({
        x: m.homeX + p.x * cos - p.y * sin,
        y: m.homeY + p.x * sin + p.y * cos,
      })),
    };
  }
  const dx = m.axis === "horizontal" ? m.offset : 0;
  const dy = m.axis === "vertical"   ? m.offset : 0;

  if (m.bentOutline) {
    return {
      vertices: m.bentOutline.map(p => ({ x: m.homeX + p.x + dx, y: m.homeY + p.y + dy })),
    };
  }

  if (m.shape === "circle") {
    const cx = m.homeX + dx;
    const cy = m.homeY + dy;
    return {
      vertices: Array.from({ length: CIRCLE_SIDES }, (_, i) => {
        const a = (i / CIRCLE_SIDES) * Math.PI * 2;
        return { x: cx + Math.cos(a) * m.radius!, y: cy + Math.sin(a) * m.radius! };
      }),
    };
  }

  const x = m.homeX - m.width!  / 2 + dx;
  const y = m.homeY - m.height! / 2 + dy;
  return {
    vertices: [
      { x,                  y                   },
      { x: x + m.width!,   y                   },
      { x: x + m.width!,   y: y + m.height!    },
      { x,                  y: y + m.height!    },
    ],
  };
}

/**
 * Update an existing mover polygon's vertices in place for the current offset.
 * Same geometry as buildMoverPolygon, but with zero allocations — this runs at
 * 120 Hz per mover, and rebuilding 25 vertex objects per step was measurable
 * GC pressure.
 */
export function updateMoverPolygon(m: MoverState): void {
  const verts = m.polygon.vertices;

  if (m.motion === "rotate") {
    const base = m.rotorOutline;
    if (!base) return;
    const a = m.angle ?? 0;
    const cos = Math.cos(a), sin = Math.sin(a);
    for (let i = 0; i < verts.length; i++) {
      const p = base[i];
      verts[i].x = m.homeX + p.x * cos - p.y * sin;
      verts[i].y = m.homeY + p.x * sin + p.y * cos;
    }
    return;
  }

  const dx = m.axis === "horizontal" ? m.offset : 0;
  const dy = m.axis === "vertical"   ? m.offset : 0;

  if (m.bentOutline) {
    const base = m.bentOutline;
    for (let i = 0; i < verts.length; i++) {
      verts[i].x = m.homeX + base[i].x + dx;
      verts[i].y = m.homeY + base[i].y + dy;
    }
    return;
  }

  if (m.shape === "circle") {
    const cx = m.homeX + dx;
    const cy = m.homeY + dy;
    for (let i = 0; i < verts.length; i++) {
      const a = (i / verts.length) * Math.PI * 2;
      verts[i].x = cx + Math.cos(a) * m.radius!;
      verts[i].y = cy + Math.sin(a) * m.radius!;
    }
    return;
  }

  const x = m.homeX - m.width!  / 2 + dx;
  const y = m.homeY - m.height! / 2 + dy;
  verts[0].x = x;             verts[0].y = y;
  verts[1].x = x + m.width!;  verts[1].y = y;
  verts[2].x = x + m.width!;  verts[2].y = y + m.height!;
  verts[3].x = x;             verts[3].y = y + m.height!;
}

/**
 * The centre of the circle that contains this mover right now, and its radius.
 *
 * One helper because three callers had three opinions and one of them was
 * wrong. The ball's broad-phase rejection used `home + offset` with a radius of
 * `hypot(width, height) / 2`, which is right for a shuttle and silently wrong
 * for a ROTOR twice over: `homeX/homeY` is the rotor's PIVOT rather than its
 * centre (initGame moves the outline off the pivot to author a sweeping arm),
 * and `offset` means nothing to something that turns. An arm pivoting near one
 * end therefore had a rejection circle covering its hub and missing its tip, so
 * balls passed clean through the outer half of the very part that moves
 * fastest. Nothing caught it because rotors ship on zero maps.
 *
 * The rotor arm is measured the way drawRail already measured it: the furthest
 * vertex of the outline from the pivot. Cached on the mover, because the
 * outline is built once and never changes shape.
 */
export function moverBoundRadius(m: MoverState): number {
  if (m.boundRadius !== undefined) return m.boundRadius;
  if (m.motion === "rotate") {
    let reach = 0;
    for (const p of m.rotorOutline ?? buildRotorOutline(m)) {
      reach = Math.max(reach, Math.hypot(p.x, p.y));
    }
    m.boundRadius = reach;
    return reach;
  }
  m.boundRadius = m.shape === "circle"
    ? (m.radius ?? 0)
    : Math.hypot(m.width ?? 0, m.height ?? 0) / 2;
  return m.boundRadius;
}

/**
 * Where that bounding circle is centred: the pivot for a rotor (it turns about
 * a fixed point and never travels), home plus the offset along the axis for a
 * shuttle.
 */
export function moverBoundCentre(m: MoverState): { x: number; y: number } {
  if (m.motion === "rotate") return { x: m.homeX, y: m.homeY };
  return {
    x: m.homeX + (m.axis === "horizontal" ? m.offset : 0),
    y: m.homeY + (m.axis === "vertical" ? m.offset : 0),
  };
}
