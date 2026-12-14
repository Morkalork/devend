/**
 * SleekRenderer — the experimental board renderer.
 *
 * Implements the same 8-member contract GameCanvas already drives the Pixi
 * renderer through (init / resize / render / destroy / markStaticDirty /
 * presentEmpty / captureForDissolve / isReady), so it drops in behind the
 * existing `devend:renderer` flag as a third option with no changes to the game
 * loop, input mapping or physics.
 *
 * WHAT MAKES IT "SLEEK", in priority order:
 *
 * A note on what is NOT here any more: this used to carry a `noteMissing` list
 * that logged "not yet ported" for board features the sleek slice did not draw.
 * Both of its entries had since been ported - the boss splash is drawn by the
 * ball layer, and breakable damage is drawn as dents carved into the hull's
 * silhouette rather than as the cracks the note named - so it had become a
 * console message crying wolf, sending the next reader after work already done.
 * The principle it stood for is still right and worth keeping in mind: a
 * silently missing mechanic is far worse than a noisy console, because a chest
 * that simply is not rendered looks like a physics bug rather than an
 * unfinished renderer.
 *
 * 1. PIXEL DISCIPLINE. The surface is created at `resolution: 1` over a canvas
 *    GameCanvas sized in physical pixels, so this coordinate space IS the device
 *    pixel grid. Axis-aligned geometry snaps to it exactly (see pixelGrid.ts);
 *    diagonals and curves are left unsnapped and resolved by MSAA at native DPR.
 *    Crisp where crispness is possible, smooth where it isn't - never the blurry
 *    half-pixel middle, and never a quantised diagonal.
 *
 * 2. ONE LIGHT. A single off-screen monitor past the bottom-right corner (see
 *    light.ts) owns every shadow, rim and wash in the scene. Layers are handed
 *    the same LightScope object each frame; none may invent its own.
 *
 * 3. ONE PALETTE. Every colour comes from palette.ts.
 *
 * DELIBERATELY NOT YET PORTED (this is the vertical slice): breakables, mirrors,
 * debris, pickups, chests, circuits, charges, data streams, phasing objects,
 * chains, lock-flash assimilations, the shatter dissolve,
 * ambient rain and the perf HUD. `missingFeatures()` reports what a given board
 * would have needed, so finishing the tail is a checklist rather than a hunt.
 */

import { Application, Container, Graphics, RenderTexture, Sprite, Texture } from "pixi.js";
import { canvasAntialias } from "@/lib/rendering/canvasCompat";
import { isLeanBoard } from "@/lib/rendering/render3dSettings";
import type { WebGLRenderer, Texture as PixiTexture } from "pixi.js";
import type { MoteLight } from "@/lib/rendering/motes";
import { boardAngleFor, tiltWorldPoint } from "@/lib/boardTilt";
import { BeamProbe, beamProbeMode, showBeamReadout } from "./beamProbe";
import type { CanvasGameState } from "@/types/gameState";
import type { RenderContext } from "../types";
import { BoardLayer } from "./boardLayer";
import { WallLayer } from "./wallLayer";
import { EntityLayer } from "./entityLayer";
import { AreaLayer } from "./areaLayer";
import { SleekBallLayer, clearSphereCache } from "./ballLayer";
import { BallLightPass, clearPoolTexture } from "./ballLightPass";
import { BounceLayer, clearBounceTextures } from "./bounceLayer";
import { FaceLightLayer, clearFaceLightTexture } from "./faceLightLayer";
import { MoteLayer, clearMoteTexture } from "./moteLayer";
import { ObjectLayer } from "./objectLayer";
import { PropLayer } from "./propLayer";
import { FxLayer } from "./fxLayer";
import { ChromeLayer } from "./chromeLayer";
import { ShatterTransition } from "./transitions";
import { lightScope, lampScope, type LightScope } from "./light";
import { handoverProgress, lampSample, lampLevel, type LampState } from "@/lib/lampBall";
import type { Ball } from "@/types/game";
import type { BoardRect } from "@/lib/boardConstants";
import { PALETTE, mix } from "./palette";
import { simNow } from "@/lib/simClock";
import {
  splitWarnSides, stepSplitWarnFade, splitWarnAlpha, splitHalfQuad, SPLIT_WARN_COLOR,
} from "@/lib/splitWarn";
import { dealtSplit } from "@/lib/winSpec";
import { visibleOutline } from "@/lib/headStartStrip";
import { polygonBounds } from "@/lib/polygon";
import { BOARD_WIDTH, BOARD_HEIGHT } from "@/lib/boardConstants";

/**
 * The 3D renderer, seen from here (rendering/three/ThreeRenderer.ts).
 *
 * With a host, this renderer stops being the whole picture and becomes the
 * two flat halves of it, on the host's WebGL context:
 *
 *   UNDER  the board's marks - surface, areas, props, the tops of walls and
 *     slabs, trails, pocket fills - drawn under a FLAT light (no baked wash,
 *     no baked shadows) into a texture the 3D floor and solids are coloured
 *     from. Real lights and shadow maps do the lighting this layer used to
 *     fake.
 *   OVER   everything that sits on top of a lit scene - coronas, rings, marks,
 *     labels, motes, effects, the rim and danger frame - composited over the
 *     host's frame, which arrives here as an ordinary sprite. That is what
 *     keeps the shatter and the first-frame capture working
 *     unchanged: they snapshot a container, and the 3D frame is in it.
 *
 * Without a host nothing here changes; the plain 2D board is exactly what it
 * was, which is also what the 3D renderer falls back to.
 */
export interface HybridHost {
  /** The context Pixi shares. The host created it, on the board's canvas. */
  readonly gl: WebGL2RenderingContext;
  /**
   * The three-quarter view's lean (floorCamera.leanProjection): screen units
   * a thing rises per unit of its height. The floor never moves, so only what
   * this layer draws ON a ball has to rise with the sphere.
   */
  readonly lean: number;
  /** Pixi is up; textures can now be handed across. */
  attach(renderer: WebGLRenderer): void;
  /**
   * The 3D frame's size changed (or is first known). Returns the Pixi texture
   * showing it and the scale it is drawn at relative to the canvas.
   */
  resizeScene(widthPx: number, heightPx: number): { texture: PixiTexture; scale: number };
  /** Draw the 3D frame, coloured from `surface`. */
  renderScene(frame: HybridFrame): void;
  /** Free the 3D side. Called while Pixi is still up, so shared textures can be let go. */
  destroyScene(): void;
}

/** Everything the host needs for one frame. */
export interface HybridFrame {
  game: CanvasGameState;
  now: number;
  /** The flat marks, at the 3D frame's resolution. */
  surface: RenderTexture;
  /** surface pixels per canvas pixel. */
  surfaceScale: number;
  /** Every light the 2D light pass measured (ballLightPass.worldLights). */
  lights: readonly MoteLight[];
  /** The monitor's flicker. */
  monitorLevel: number;
  /** 0..1 while a ball holds the lamp; dims the monitor. */
  lampLevel: number;
  /** Where the lamp is, in world units, while a ball holds it (lampBall.ts). */
  lamp: { x: number; y: number; level: number; color: number } | null;
  /** The map clock's limit while it is showing (RenderContext.deadlineLimit). */
  deadlineLimit: number | null;
}

/**
 * Under the 3D board, how far (px) the light may move before the kept fence
 * drawing is relit (WallLayer.sync): the 3D scene does the visible lighting.
 */
const HYBRID_LIGHT_STEP = 32;

export class SleekRenderer {
  private app = new Application();
  private ready = false;
  private pendingSize: { w: number; h: number } | null = null;

  private root = new Container();
  private boardScope = new Container();
  private boardMask = new Graphics();
  /**
   * The floor plane every cast shadow is drawn into. Owned here, not by the
   * layers, because a shadow belongs to the FLOOR rather than to the object
   * that casts it - see the draw order in init().
   */
  private shadowPlane = new Graphics();
  /** How far each half's "this side is done" tint is faded in (splitWarn.ts). */
  private splitFade = { before: 0, after: 0, at: -1 };
  /**
   * Pools of light travelling with the balls, occluded by the board's geometry.
   * Composited over the floor and UNDER everything standing on it, so a wall
   * blocks the pool the same way it blocks the monitor's light.
   */
  private ballLights = new BallLightPass();

  private board = new BoardLayer();
  private areas = new AreaLayer();
  private bounce = new BounceLayer();
  private faceLight = new FaceLightLayer();
  private motes = new MoteLayer();
  private props = new PropLayer();
  private entities = new EntityLayer();
  private objects = new ObjectLayer();
  private walls = new WallLayer();
  private fx = new FxLayer();
  private balls = new SleekBallLayer();
  private chrome = new ChromeLayer();

  private shatter = new ShatterTransition();
  /** GPU snapshot for the shatter, taken by captureForDissolve. */
  private shatterRT: RenderTexture | null = null;

  private staticDirty = true;

  // ── Hybrid (3D) mode only ────────────────────────────────────────────────
  /** The flat marks the 3D scene is coloured from. */
  private surfaceStage = new Container();
  private surfaceScope = new Container();
  private surfaceMask = new Graphics();
  private surfaceRT: RenderTexture | null = null;
  private surfaceScale = 1;
  /** The host's 3D frame, shown as the bottom of the board. */
  private sceneSprite = new Sprite(Texture.EMPTY);
  /** Where layers draw shadows nobody will see: the 3D scene casts real ones. */
  private shadowSink = new Graphics();

  constructor(private readonly host: HybridHost | null = null) {}

  /** `?beam=1` detect / `?beam=2` dump. Read once: the URL cannot change. */
  private readonly probeMode = beamProbeMode();
  private readonly probe = new BeamProbe();
  private maskKey = "";
  /**
   * The lean board (render3dSettings.isLeanBoard): no light pass, no motes,
   * no face light, no bounce light. What a phone that cannot hold the cheapest
   * 3D tier gets, so that it holds this one: the Galaxy A13 ran the full 2D
   * board at 20 fps with the render alone at 24 ms a frame.
   */
  private lean = false;

  async init(canvas: HTMLCanvasElement, width: number, height: number): Promise<void> {
    await this.app.init({
      canvas,
      width,
      height,
      // The whole point: MSAA is what resolves a diagonal fence into one clean
      // edge instead of a staircase. Given up only where the GPU cannot show a
      // multisampled canvas at all (canvasCompat.ts): a staircase beats nothing.
      antialias: canvasAntialias(),
      backgroundAlpha: 0,
      // 1:1 with the physical canvas, so renderer coordinates ARE device pixels
      // and `Math.round` is an exact hardware-pixel snap.
      resolution: 1,
      autoDensity: false,
      preserveDrawingBuffer: false,
      autoStart: false,
      sharedTicker: false,
      powerPreference: "high-performance",
      // Under the 3D renderer, the context is the host's (one context, two
      // libraries: textureBridge.ts).
      ...(this.host ? { context: this.host.gl, preference: "webgl" as const } : {}),
    });
    this.app.ticker.stop(); // the game loop drives presentation
    this.lean = !this.host && isLeanBoard();
    // The layers whose geometry is keyed and rarely changes are their own
    // render groups, so Pixi keeps their draw instructions between frames
    // instead of collecting and batching every layer again whenever a ball
    // moves. On a slow phone that rebuild was the largest single cost in the
    // frame's JavaScript, about twice the layers' own work.
    for (const c of [
      this.board.container, this.areas.container, this.props.container, this.entities.container,
      this.objects.container, this.board.cover, this.walls.container, this.walls.outer,
    ]) {
      c.isRenderGroup = true;
    }

    if (this.host) {
      this.initHybrid(width, height);
      return;
    }

    // Draw order: surface, floor markings, THE SHADOW PLANE, then everything
    // that stands on the floor, then effects and actors.
    //
    // Every cast shadow in the scene is drawn into one shared plane here rather
    // than by the layer that owns the caster. A shadow lies ON the floor, so
    // anything standing on the floor must occlude it - and with per-layer
    // shadows the ball layer (drawn last) painted its shadow straight over
    // walls and obstacles, which reads as the shadow floating above the board.
    // Sharing one plane makes occlusion fall out of the existing draw order for
    // free: obstacles, fences and props are all painted after it.
    // Nothing casts a shadow onto ground that has been locked away: the pocket
    // is settled, and a fence bounding it stands right at its edge, so its
    // shadow would fall almost entirely inside the tint. Masking the shared
    // plane catches every caster at once rather than per layer.
    this.shadowPlane.mask = this.board.shadowMask;

    this.boardScope.addChild(
      this.board.container,
      this.areas.container,
      this.board.shadowMask,
      this.shadowPlane,
      // Above the shadow plane on purpose: a ball's own light falls INTO the
      // monitor's shadows, which is what light does. Below everything that
      // stands on the floor, so those objects occlude the pool - the shadow
      // quads handle the floor beyond them, and this handles the object itself.
      this.ballLights.sprite,
      this.props.container,
      this.entities.container,
      this.objects.container,
      // Fenced-off ground, filled over whatever stands in it (filledGround.ts).
      this.board.cover,
      this.walls.container,
      // Directional shading: a wall's face answering the light in front of it
      // (faceLightLayer.ts). Above the walls for the same reason the bounce
      // is - the light buffer is composited UNDER them, so a wall's own face
      // is the one surface in the scene it cannot reach. Below the bounce,
      // which is the sharper and rarer of the two and should win at contact.
      this.faceLight.container,
      // Bounce light lands ON the surface it comes off, so each half sits
      // directly above the layer that drew that surface: the bands over the
      // walls, the return light over the balls (bounceLayer.ts).
      this.bounce.onWalls,
      // Motes hang in the AIR, so they sit above everything standing on the
      // floor and below the balls: a speck in front of a ball would read as
      // dirt on the lens rather than as air in the room.
      this.motes.container,
      this.fx.container,
      this.balls.container,
      this.bounce.onBalls,
      // Rim + danger frame: masked with the board, so their wide halo strokes
      // clip at the edge instead of blooming out over the page.
      this.chrome.container,
    );
    this.root.addChild(this.boardScope, this.boardMask);
    this.boardScope.mask = this.boardMask;
    // The board's outer wall is the one thing that belongs OUTSIDE the board
    // mask: it is drawn beyond the play boundary on purpose, and inside the
    // scope it would be clipped flat against the very edge it frames. Added
    // after boardScope so it sits over the margin rather than under the panel.
    this.root.addChild(this.walls.outer);
    // The frame's bounce goes with the frame, outside the board mask that
    // would otherwise clip it off at the edge it is lighting.
    this.root.addChild(this.bounce.onFrame);
    // The board's drop shadow falls on the page BEHIND the board, so it is a
    // stage-level underlay added before everything else. The space bar is the
    // one piece of chrome that belongs outside the board on top. The shatter
    // sits above everything: while it runs, it IS the frame.
    this.app.stage.addChild(
      this.board.underlay,
      this.root,
      this.chrome.outer,
      this.shatter.container,
    );

    // No bloom pass. The classic renderer leans on it to sell the neon; here the
    // form is carried by the light model, and a bloom would smear exactly the
    // crisp edges this renderer exists to produce.

    this.ready = true;
    if (this.pendingSize) {
      this.resize(this.pendingSize.w, this.pendingSize.h);
      this.pendingSize = null;
    }
  }

  /**
   * The scene tree under the 3D renderer: the floor-level layers into the
   * surface stage, the over-the-top layers onto the stage around the host's
   * frame. The layers that faked light (the shadow plane's casts, the ball
   * light buffer, face light, bounce) are simply not in it.
   */
  private initHybrid(width: number, height: number): void {
    const host = this.host!;
    this.board.showWash = false;
    this.balls.hybrid = true;
    this.fx.hybrid = true;
    this.props.hybrid = true;

    // The split-warn tint still lives in the shadow plane; nothing else does.
    this.shadowPlane.mask = this.board.shadowMask;
    this.surfaceScope.addChild(
      this.board.container,
      this.areas.container,
      this.board.shadowMask,
      this.shadowPlane,
      this.props.container,
      this.balls.trails,
      this.entities.container,
      this.objects.container,
      // Fenced-off ground, filled over whatever stands in it (filledGround.ts);
      // the 3D board raises it into a block. The floor effects go over it, so
      // a claim flash and a sealed pocket's badges still land on the fill.
      this.board.cover,
      this.fx.under,
      this.walls.container,
    );
    this.surfaceScope.mask = this.surfaceMask;
    // The frame is drawn outside the board mask, as on the plain board; the
    // 3D frame's blocks take their colour from it.
    this.surfaceStage.addChild(this.surfaceScope, this.surfaceMask, this.walls.outer);

    this.boardScope.addChild(
      this.motes.container,
      this.fx.container,
      this.balls.container,
      this.chrome.container,
    );
    this.boardScope.mask = this.boardMask;
    this.root.addChild(this.sceneSprite, this.boardScope, this.boardMask);
    this.app.stage.addChild(
      this.board.underlay,
      this.root,
      this.chrome.outer,
      this.shatter.container,
    );

    host.attach(this.app.renderer as WebGLRenderer);
    this.ready = true;
    this.resize(width, height, true);
    if (this.pendingSize) {
      this.resize(this.pendingSize.w, this.pendingSize.h);
      this.pendingSize = null;
    }
  }

  /** Size the surface texture and the host's frame together. */
  private resizeHybrid(widthPx: number, heightPx: number): void {
    const host = this.host!;
    const { texture, scale } = host.resizeScene(widthPx, heightPx);
    this.surfaceScale = scale;
    this.sceneSprite.texture = texture;
    // The host draws GL-side up; Pixi's textures are y-down.
    this.sceneSprite.scale.set(1 / scale, -1 / scale);
    this.sceneSprite.position.set(0, heightPx);
    this.surfaceStage.scale.set(scale);
    const w = Math.max(1, Math.round(widthPx * scale));
    const h = Math.max(1, Math.round(heightPx * scale));
    if (!this.surfaceRT || this.surfaceRT.width !== w || this.surfaceRT.height !== h) {
      this.surfaceRT?.destroy(true);
      this.surfaceRT = RenderTexture.create({ width: w, height: h, antialias: true });
    }
  }

  get isReady(): boolean {
    return this.ready;
  }

  resize(widthPx: number, heightPx: number, force = false): void {
    if (!this.ready) {
      this.pendingSize = { w: widthPx, h: heightPx };
      return;
    }
    if (!force && this.app.renderer.width === widthPx && this.app.renderer.height === heightPx) return;
    this.app.renderer.resize(widthPx, heightPx);
    if (this.host) this.resizeHybrid(widthPx, heightPx);
    // Every bake is sized in device pixels, so a real resize invalidates all.
    clearSphereCache();
    this.staticDirty = true;
    this.maskKey = "";
  }

  markStaticDirty(): void {
    this.staticDirty = true;
  }

  render(game: CanvasGameState, rctx: RenderContext): void {
    if (!this.ready) return;
    const now = simNow();

    // ── Shatter owns the whole frame ────────────────────────────────────────
    if (game.dissolve) {
      this.root.visible = false;
      this.board.underlay.visible = false;
      this.chrome.outer.visible = false;
      this.shatter.render(game.dissolve, now, this.shatterRT?.source);
      this.app.render();
      return;
    }
    // Nothing in flight: release transition resources and restore the scene.
    this.shatter.clear();
    this.clearShatterRT();
    this.root.visible = true;
    this.board.underlay.visible = true;
    this.chrome.outer.visible = true;

    if (this.host) {
      this.renderHybrid(game, rctx, now);
      return;
    }

    const { boardRect } = game;
    const scale = boardRect.scale;

    // ONE light for the whole frame, sampled once so the flicker can't drift
    // between layers.
    //
    // Normally that light is the monitor. When a ball holds the lamp it is the
    // BALL instead, at its own position and in its own colour, and every layer
    // picks that up for free because they all read the scope rather than baking
    // the monitor's position in. The monitor is the fallback for a board with
    // no eligible ball, which is every circuit map's opening seconds.
    //
    // The monitor is kept alongside it. The BOARD layer always uses the
    // monitor: its wash and its drop shadow are properties of the room the
    // panel sits in, not of a lamp lying on its surface - and both are baked
    // canvases that would otherwise be rebuilt every frame as the lamp moves.
    const monitor = lightScope(boardRect, now);
    const light = this.lampLight(game, boardRect, now) ?? monitor;

    // Board tilt (issue #77): a gravity map turns so its pull always reads as
    // screen-down. Applied HERE, in the one transform every layer already goes
    // through, so walls, balls, areas, props, lock tints and the trajectory
    // preview all swing round together for free. Zero on every other map, where
    // the branch below keeps the original arithmetic untouched.
    const tilt = boardAngleFor(game.activePlaySeconds, game.gravityConfig, game.boardTilt);
    const w2s = tilt === 0
      ? (x: number, y: number) => ({
          x: boardRect.left + x * scale,
          y: boardRect.top + y * scale,
        })
      : (x: number, y: number) => {
          const p = tiltWorldPoint(x, y, tilt);
          return { x: boardRect.left + p.x * scale, y: boardRect.top + p.y * scale };
        };

    this.syncMask(game);

    // One clear per frame: every layer draws its shadows into this same plane.
    this.shadowPlane.clear();
    // Drawn into the shadow plane on purpose: that plane is masked to LIVE
    // ground, which is exactly where the warning belongs. Captured ground is
    // settled and has nothing to warn about.
    this.drawSplitWarn(game, w2s, now);

    this.board.sync(game, monitor, w2s, this.staticDirty);
    this.areas.sync(game, light, w2s, scale, tilt, rctx.accentColor);
    this.props.sync(game, light, this.shadowPlane, w2s, scale, now);
    this.entities.sync(game, light, this.shadowPlane, w2s, scale, now);
    this.objects.sync(game, light, this.shadowPlane, w2s, scale);
    this.walls.sync(game, light, this.shadowPlane, w2s, scale);
    this.fx.sync(game, light, rctx.activeModifiers, w2s, scale, now);
    this.balls.sync(game, light, this.shadowPlane, w2s, scale, now);
    this.chrome.sync(game, light, w2s, scale, now, rctx.spaceThreshold);
    this.staticDirty = false;

    if (this.lean) {
      // The lean board: the light pass (a second render target every frame,
      // and a pool and shadow quads per ball on the CPU), the motes, the face
      // light and the bounce light are simply not drawn.
      this.ballLights.sprite.visible = false;
      this.motes.container.visible = false;
      this.faceLight.container.visible = false;
      this.bounce.onWalls.visible = false;
      this.bounce.onBalls.visible = false;
      this.bounce.onFrame.visible = false;
      this.probeForBeams(now);
      this.app.render();
      return;
    }
    this.bounce.sync(game, w2s, scale);

    // Composed after the layers so it sees this frame's walls, and committed
    // before app.render() because it is a separate pass into its own target.
    // The monitor, not the lamp: a caustic is the ROOM's beam being focused by
    // a translucent ball, and it has to sit in the shadow that same beam casts.
    this.ballLights.build(game, w2s, scale, now, monitor);
    this.ballLights.commit(this.app.renderer, boardRect);
    // After the pass, because the motes catch exactly the emitters it just
    // built - handed over rather than recomputed (ballLightPass.worldLights).
    this.motes.sync(game, this.ballLights.worldLights, w2s, scale, now);
    // Same list, same reason: the faces answer the emitters the pass just
    // built, flicker, tell, exposure and all. A face that held steady while
    // the pool lighting it stuttered would read as a second, unrelated source.
    this.faceLight.sync(game, this.ballLights.worldLights, w2s, scale);

    this.probeForBeams(now);

    this.app.render();
  }

  /**
   * One frame under the 3D renderer: the layers draw under a flat light, the
   * flat marks go into the surface texture, the host draws the lit 3D frame
   * from it, and the stage composites that frame with everything over it.
   */
  private renderHybrid(game: CanvasGameState, rctx: RenderContext, now: number): void {
    const host = this.host!;
    const { boardRect } = game;
    const scale = boardRect.scale;
    const monitor = lightScope(boardRect, now);
    const lamp = this.lampLight(game, boardRect, now);
    const light = lamp ?? monitor;
    // FLAT: the layers keep their rims and materials but bake in no falloff
    // and no flicker. Reach is what drives the falloff (light.ts ambientAt).
    const flat: LightScope = { ...light, level: 1, reach: 1e7 };
    const flatRoom: LightScope = { ...monitor, level: 1, reach: 1e7 };

    const tilt = boardAngleFor(game.activePlaySeconds, game.gravityConfig, game.boardTilt);
    const w2s = tilt === 0
      ? (x: number, y: number) => ({
          x: boardRect.left + x * scale,
          y: boardRect.top + y * scale,
        })
      : (x: number, y: number) => {
          const p = tiltWorldPoint(x, y, tilt);
          return { x: boardRect.left + p.x * scale, y: boardRect.top + p.y * scale };
        };

    this.syncMask(game);
    this.shadowPlane.clear();
    this.drawSplitWarn(game, w2s, now);
    const sink = this.shadowSink;
    sink.clear();

    this.balls.lift = host.lean;
    this.board.sync(game, flatRoom, w2s, this.staticDirty);
    this.areas.sync(game, flat, w2s, scale, tilt, rctx.accentColor);
    this.props.sync(game, flat, sink, w2s, scale, now);
    this.entities.sync(game, flat, sink, w2s, scale, now);
    this.objects.sync(game, flat, sink, w2s, scale);
    this.walls.sync(game, flat, sink, w2s, scale, HYBRID_LIGHT_STEP);
    this.fx.sync(game, light, rctx.activeModifiers, w2s, scale, now);
    this.balls.sync(game, flat, sink, w2s, scale, now);
    this.chrome.sync(game, light, w2s, scale, now, rctx.spaceThreshold);
    sink.clear();
    this.staticDirty = false;

    // The light LIST only; the 3D scene lights it.
    this.ballLights.build(game, w2s, scale, now, monitor, true);
    this.motes.sync(game, this.ballLights.worldLights, w2s, scale, now);

    const surface = this.surfaceRT;
    if (surface) {
      this.app.renderer.render({ container: this.surfaceStage, target: surface, clear: true });
      const lampState = game.lamp;
      host.renderScene({
        game, now, surface, surfaceScale: this.surfaceScale,
        lights: this.ballLights.worldLights,
        monitorLevel: monitor.level,
        lampLevel: lamp ? handoverLevel(lampState, now) : 0,
        lamp: lamp ? this.lampWorld(game, now) : null,
        deadlineLimit: rctx.deadlineLimit ?? null,
      });
      // The host drew with its own GL state; Pixi must not trust its cache.
      this.app.renderer.resetState();
    }
    this.app.render();
  }

  /**
   * A `splitLocks` map: the half that already has its lock tints a slow, faint
   * red while a ball that could still be sealed is standing in it, because a
   * second lock there is wasted (splitWarn.ts has the rule and the reasons).
   * Faded in and out rather than switched, so a ball skimming the line does
   * not make the half flicker.
   */
  private drawSplitWarn(
    game: CanvasGameState, w2s: (x: number, y: number) => { x: number; y: number }, now: number,
  ): void {
    const clause = game.splitClause;
    const fade = this.splitFade;
    const dt = fade.at < 0 || now < fade.at ? 0 : Math.min(100, now - fade.at);
    fade.at = now;
    if (!clause) { fade.before = 0; fade.after = 0; return; }
    const want = splitWarnSides(clause, game.mapRotation, game.lockPoints ?? [], game.balls);
    fade.before = stepSplitWarnFade(fade.before, want.before, dt);
    fade.after = stepSplitWarnFade(fade.after, want.after, dt);
    if (fade.before <= 0 && fade.after <= 0) return;

    const { axis, at } = dealtSplit(clause, game.mapRotation);
    const bounds = game.boardPolygon
      ? polygonBounds(game.boardPolygon)
      : { minX: 0, minY: 0, maxX: BOARD_WIDTH, maxY: BOARD_HEIGHT };
    for (const side of ["before", "after"] as const) {
      const alpha = splitWarnAlpha(fade[side], now);
      if (alpha < 0.005) continue;
      const pts = splitHalfQuad(side, axis, at, bounds).map(p => w2s(p.x, p.y));
      this.shadowPlane.poly(pts.flatMap(p => [p.x, p.y])).fill({ color: SPLIT_WARN_COLOR, alpha });
    }
  }

  /**
   * The light, if a ball is holding it.
   *
   * The handover is the delicate part and it is two curves working together
   * (see lampBall.ts): the light TRAVELS between the two balls on a smootherstep
   * so it is slowest at both ends and fastest through the middle, while its
   * brightness DIPS on a half-sine to its lowest at exactly that midpoint. The
   * effect is that the light does its moving, and therefore its shadow-sweeping,
   * while there is least shadow to see. Without the dip, every shadow on the
   * board swings through a huge arc in three quarters of a second, which is the
   * version that makes people ill.
   *
   * Returns null when no ball is eligible, and the caller falls back.
   */
  private lampLight(
    game: CanvasGameState, boardRect: BoardRect, now: number,
  ): LightScope | null {
    const lamp = game.lamp;
    if (!lamp?.ballId) return null;
    const to = game.balls.find(b => b.id === lamp.ballId);
    if (!to) return null;

    const t = handoverProgress(lamp, now);
    const from = lamp.fromBallId
      ? game.balls.find(b => b.id === lamp.fromBallId)
      : undefined;

    const pos = (b: Ball) => b.renderPosition ?? b.position;
    const world = lampSample(from ? pos(from) : pos(to), pos(to), t);

    // Screen space, through the same tilt transform every layer uses. Rebuilt
    // here rather than threaded down because the light is computed before the
    // transform exists; the maths is the two lines below and duplicating them
    // is cheaper than reordering the frame.
    const scale = boardRect.scale;
    const tilt = boardAngleFor(game.activePlaySeconds, game.gravityConfig, game.boardTilt);
    const p = tilt === 0 ? world : tiltWorldPoint(world.x, world.y, tilt);
    const sx = boardRect.left + p.x * scale;
    const sy = boardRect.top + p.y * scale;

    // The colour crosses over with the travel, so the board is already turning
    // the new ball's hue by the time it brightens again.
    const colour = from
      ? mix(parseBallColor(from.color), parseBallColor(to.color), world.blend)
      : parseBallColor(to.color);

    return lampScope(boardRect, sx, sy, world.level, colour);
  }

  /**
   * The lamp in WORLD units, sampled exactly as lampLight samples it, for the
   * 3D renderer, which places its own light and applies the tilt itself.
   */
  private lampWorld(
    game: CanvasGameState, now: number,
  ): { x: number; y: number; level: number; color: number } | null {
    const lamp = game.lamp;
    if (!lamp?.ballId) return null;
    const to = game.balls.find(b => b.id === lamp.ballId);
    if (!to) return null;
    const t = handoverProgress(lamp, now);
    const from = lamp.fromBallId ? game.balls.find(b => b.id === lamp.fromBallId) : undefined;
    const pos = (b: Ball) => b.renderPosition ?? b.position;
    const world = lampSample(from ? pos(from) : pos(to), pos(to), t);
    const color = from
      ? mix(parseBallColor(from.color), parseBallColor(to.color), world.blend)
      : parseBallColor(to.color);
    return { x: world.x, y: world.y, level: world.level, color };
  }

  /**
   * `?beam=1` names a stray; `?beam=2` dumps the longest run in every layer.
   *
   * A reported beam has survived two correct fixes, a nine-layer headless
   * sweep and several minutes of local play. When a bug will not reproduce
   * anywhere but in the reporter's session, the cheapest next move is to put
   * the instrument in that session rather than build a tenth theory.
   *
   * Costs nothing when the flag is absent: `beamProbeMode()` is read once, and
   * without it this returns before touching the display tree.
   */
  private probeForBeams(now: number): void {
    if (this.probeMode === 0) return;
    const hits = this.probe.run([
      ["shadowPlane", this.shadowPlane],
      ["board", this.board.container],
      ["areas", this.areas.container],
      ["props", this.props.container],
      ["entities", this.entities.container],
      ["objects", this.objects.container],
      ["walls", this.walls.container],
      ["fx", this.fx.container],
      ["balls", this.balls.container],
      ["chrome", this.chrome.container],
    ], now, this.probeMode === 2);
    if (!hits) return;
    const lines = hits.map(h =>
      `${h.stray ? "STRAY " : ""}${h.layer} ${h.length}px `
      + `(${Math.round(h.from.x)},${Math.round(h.from.y)})`
      + `->(${Math.round(h.to.x)},${Math.round(h.to.y)})`);
    for (const line of lines) console.warn(line);
    showBeamReadout(lines);
  }

  /**
   * Clip everything to the board so nothing bleeds into the margin.
   *
   * The VISIBLE outline, not the physics one: on a board a starting capture
   * trimmed, the strip between them is part of the board, shaded as captured
   * ground (lib/headStartStrip.ts). Clipping to the trimmed board is what used
   * to hide the head start entirely.
   */
  private syncMask(game: CanvasGameState): void {
    const { boardRect } = game;
    const outline = visibleOutline(game);
    const key = `${boardRect.left},${boardRect.top},${boardRect.width},${boardRect.height},`
      + `${outline?.vertices.length ?? 0},${outline?.vertices[0]?.x ?? 0}`;
    if (key === this.maskKey) return;
    this.maskKey = key;

    this.boardMask.clear();
    this.drawOutline(this.boardMask, outline, boardRect);
    // Under the 3D renderer the flat marks have their own scope, and a Pixi
    // mask belongs to one container, so it gets its own copy of the outline.
    if (this.host) {
      this.surfaceMask.clear();
      this.drawOutline(this.surfaceMask, outline, boardRect);
    }
  }

  private drawOutline(
    mask: Graphics, outline: ReturnType<typeof visibleOutline>, boardRect: BoardRect,
  ): void {
    if (outline && outline.vertices.length >= 3) {
      mask
        .poly(
          outline.vertices.map(v => ({
            x: Math.round(boardRect.left + v.x * boardRect.scale),
            y: Math.round(boardRect.top + v.y * boardRect.scale),
          })),
        )
        .fill({ color: 0xffffff });
    } else {
      mask
        .rect(boardRect.left, boardRect.top, boardRect.width, boardRect.height)
        .fill({ color: 0xffffff });
    }
  }

  private clearShatterRT(): void {
    this.shatterRT?.destroy(true);
    this.shatterRT = null;
  }

  /** Blank frame (used between levels), so the canvas is never a stale image. */
  presentEmpty(): void {
    if (!this.ready) return;
    this.shatter.clear();
    this.clearShatterRT();
    this.root.visible = false;
    this.app.renderer.background.color = PALETTE.boardVoid;
    this.app.render();
  }

  /**
   * GPU snapshot of whatever is currently presented - the finished board after
   * a level clear, or the live scene on game over - for the shatter tiles to
   * be cut from.
   *
   * Snapshotting on the GPU rather than reading the canvas back matters: a
   * drawImage(webglCanvas) readback stalls the pipeline, and it stalls it at
   * exactly the frame the shatter is supposed to start, which is the most
   * visible possible moment for a hitch.
   */
  captureForDissolve(_tint?: string): void {
    if (!this.ready) return;
    this.clearShatterRT();
    this.shatterRT = RenderTexture.create({
      width: this.app.renderer.width,
      height: this.app.renderer.height,
    });
    this.app.renderer.render({ container: this.app.stage, target: this.shatterRT });
  }

  destroy(): void {
    // The host releases its textures while Pixi is still up to let go of them.
    try { this.host?.destroyScene(); } catch { /* half-initialised host */ }
    this.surfaceRT?.destroy(true);
    this.surfaceRT = null;
    this.shadowSink.destroy();
    clearSphereCache();
    clearPoolTexture();
    clearBounceTextures();
    clearFaceLightTexture();
    clearMoteTexture();
    this.shatter.clear();
    this.clearShatterRT();
    this.board.destroy();
    this.areas.destroy();
    this.props.destroy();
    this.entities.destroy();
    this.objects.destroy();
    this.walls.destroy();
    this.bounce.destroy();
    this.faceLight.destroy();
    this.motes.destroy();
    this.fx.destroy();
    this.balls.destroy();
    this.ballLights.destroy();
    this.chrome.destroy();
    try {
      // Not `destroy(true)`: in Pixi 8 a bare `true` also means
      // releaseGlobalResources, which empties the process-wide pools
      // (TexturePool, CanvasPool, batchers). The game interface is a SECOND
      // Pixi app on its own canvas (src/ui), and its text still holds pooled
      // textures; the next GC pass there returned one to the wiped pool,
      // threw, and stopped the interface drawing. That was "it crashes after
      // the first map, just a black background": the board is torn down as
      // the results screen goes up.
      this.app.destroy({ removeView: true, releaseGlobalResources: false }, { children: true });
    } catch {
      /* half-initialised app */
    }
    this.ready = false;
  }
}

/** A ball's `#rrggbb` as a packed number, falling back to white. */
function parseBallColor(c: string): number {
  const n = Number.parseInt(c.replace("#", ""), 16);
  return Number.isFinite(n) ? n : 0xffffff;
}

/** How strongly a ball holds the lamp right now (the handover dips it). */
function handoverLevel(lamp: LampState | undefined, now: number): number {
  if (!lamp?.ballId) return 0;
  return lampLevel(handoverProgress(lamp, now));
}
