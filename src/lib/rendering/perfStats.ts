/**
 * perfStats — lightweight rolling frame-timing instrumentation for the on-device
 * performance overlay (Playground/admin only).
 *
 * The game loop feeds one sample per active frame (physics-ms, render-ms, frame
 * delta, sub-step count, ball count); `drawPerfOverlay` paints a compact HUD so
 * we can see, on the actual Android WebView, where the frame budget goes and
 * whether stutter tracks ball count (render-bound) or spikes irregularly
 * (GC/physics-bound). Kept allocation-free: fixed ring buffers, no per-frame
 * objects, so measuring can't itself cause the jank it's measuring.
 */

import { CanvasGameState } from "@/types/gameState";

const WINDOW = 90; // ~1.5s of samples at 60fps

/** Fixed-size ring buffer with allocation-free avg/max over the window. */
class Ring {
  private buf = new Float64Array(WINDOW);
  private i = 0;
  private count = 0;
  push(v: number): void {
    this.buf[this.i] = v;
    this.i = (this.i + 1) % WINDOW;
    if (this.count < WINDOW) this.count++;
  }
  avg(): number {
    if (this.count === 0) return 0;
    let s = 0;
    for (let k = 0; k < this.count; k++) s += this.buf[k];
    return s / this.count;
  }
  max(): number {
    let m = 0;
    for (let k = 0; k < this.count; k++) if (this.buf[k] > m) m = this.buf[k];
    return m;
  }
  size(): number {
    return this.count;
  }
}

const _frameMs = new Ring();   // wall-clock between frames
const _physicsMs = new Ring(); // time inside the fixed-step physics loop
const _renderMs = new Ring();  // time inside callbacks.render()
/**
 * Frame time this loop cannot account for: frame - (phys + rend).
 *
 * The point is attribution, not a target. In a HEALTHY frame this is mostly idle
 * - the loop finishes in ~2ms and the browser waits ~14ms for vsync - so the
 * AVERAGE being large is normal and good. The PEAK is the diagnostic: when a
 * frame takes 50ms and only 2ms of it was ours, the other 48 went somewhere this
 * loop never sees. Browser layout, compositing the translucent board over the
 * animated background, GC, or a phase we simply are not timing.
 *
 * That distinction is the whole question behind a stutter with no cut nearby, and
 * it is exactly how the cut pass was caught: a frame peak with nothing to pin it
 * on means the work is happening outside the counters, not that it is absent.
 */
const _otherMs = new Ring();
/**
 * The background parallax tick, which runs at the TOP of the loop body - before
 * the physics timer starts and before render - so it was invisible to both and
 * landed silently in `other`. Exactly the blind spot that hid the cut pass.
 */
const _bgMs = new Ring();
/**
 * Long tasks, straight from the browser.
 *
 * The decisive question for a 65ms frame that this loop cannot account for is
 * whether the time was spent running JAVASCRIPT at all. A longtask entry means
 * some script blocked the main thread and the work is ours to find; NO entry
 * beside a 65ms frame means the time went to style, layout, paint or compositing
 * - work no amount of profiling our own functions will ever surface.
 *
 * Five suspects have already been eliminated by measurement here (native DPR,
 * the throat-gated flood, the parallax tick, the cut pass, the animated
 * background). This is the instrument that stops the sixth being a guess.
 */
let _taskMs = 0;
let _taskPeak = 0;
let _taskAt = 0;
let _taskCount = 0;
let _taskObserver: PerformanceObserver | null = null;

/** Idempotent; safe to call on every mount. */
export function startLongTaskWatch(): void {
  if (_taskObserver || typeof PerformanceObserver === "undefined") return;
  try {
    _taskObserver = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        _taskMs = entry.duration;
        if (entry.duration > _taskPeak) _taskPeak = entry.duration;
        _taskAt = performance.now();
        _taskCount++;
      }
    });
    _taskObserver.observe({ entryTypes: ["longtask"] });
  } catch {
    _taskObserver = null; // unsupported (Safari): the line just reads zero
  }
}
let _balls = 0;
let _steps = 0;
/**
 * Time inside applyCut, which runs AFTER recordFrame in the loop and so was
 * counted by neither phys nor rend. It is also the heaviest thing the game does
 * - capture flood, region rebuild, contour traces, lock check, tint flood - and
 * it landed invisibly in the NEXT frame's delta. Measured separately because a
 * frame peak with a low render peak is otherwise unattributable.
 *
 * Peak-only: cuts are occasional, so an average over a frame window is
 * meaningless. `_cutAgo` keeps the reading honest about how stale it is.
 */
let _cutMs = 0;
let _cutPeak = 0;
let _cutAt = 0;

export function recordCut(ms: number): void {
  _cutMs = ms;
  if (ms > _cutPeak) _cutPeak = ms;
  _cutAt = performance.now();
}

/**
 * Is the rAF loop actually turning, and if not, why is it allowed not to be?
 *
 * Here rather than in a debug panel of its own because of what this HUD is
 * already good at: it is DOM, so it survives being screenshotted off a phone,
 * which is the only way a stall reported from play has ever reached this
 * codebase. Twice now a board has frozen mid-map with no menu and nothing on
 * screen saying why, and both investigations started from a blank page.
 *
 * `hold` is the loop's own reason for being stopped (null = it should be
 * running), `staleMs` how long since the loop body last ran, `restarts` how
 * many times the watchdog has had to revive it. A screenshot with
 * `loop  -/1200ms  x1` on it says, on its own, that the loop died and what
 * revived it.
 */
let _loopHold: string | null = null;
let _loopHoldMs = 0;
let _loopStaleMs = 0;
let _loopRestarts = 0;

/**
 * A hold this long is not a hold any more.
 *
 * Every legitimate one is an animation with an end: the longest is the level
 * clear (lock flashes, then the score debrief, then a held beat, then the shatter),
 * and all of it together is a few seconds. Fifteen is far past any of them and
 * far short of a player's patience, so a hold still in force at that point is
 * the thing to photograph.
 */
export const HOLD_STUCK_MS = 15000;

export function recordLoopHealth(
  hold: string | null, holdMs: number, staleMs: number, restarts: number,
): void {
  _loopHold = hold;
  _loopHoldMs = holdMs;
  _loopStaleMs = staleMs;
  _loopRestarts = restarts;
}

/**
 * The loop line, exported so a test can read it without a browser.
 *
 * HOW LONG THE HOLD HAS LASTED is the field that matters, and the field the
 * first version of this line did not have. A frozen board reported from play
 * was a loop rendering happily at 60fps with its sim clock stopped, so "time
 * since the loop body ran" read a healthy 16ms and said nothing at all. The
 * hold's own age says everything: `levelComplete 47.0s STUCK` names the bug.
 */
export function loopHealthLine(): string {
  const stuck = _loopHold !== null && _loopHoldMs > HOLD_STUCK_MS ? " STUCK" : "";
  return `loop  ${_loopHold ?? "-"} ${(_loopHoldMs / 1000).toFixed(1)}s`
    + `  stale ${Math.round(_loopStaleMs)}ms  x${_loopRestarts}${stuck}`;
}

/**
 * The worst frame since the last reset, with its full attribution frozen at the
 * moment it happened.
 *
 * Rolling averages and peaks decay in ~1.5s, which made catching a stutter a
 * test of reflexes: you had to notice a dip and screenshot before the window
 * forgot it. This holds the evidence instead, so a minute of ordinary play can
 * be screenshotted at leisure and still answer the question.
 *
 * The field that matters is taskGap: how long before this frame the browser last
 * reported a long task. A few milliseconds means some JavaScript blocked the main
 * thread and the work is ours to find. Seconds - or never - means the time went
 * to style, layout, paint or compositing, and no amount of profiling our own
 * functions will surface it.
 */
interface WorstFrame {
  ms: number; phys: number; rend: number; other: number; bg: number;
  taskMs: number; taskGap: number; cutAgo: number; balls: number; at: number;
}
let _worst: WorstFrame | null = null;

/**
 * The MOST RECENT hitch, and how often hitches arrive.
 *
 * WORST alone turned out to answer the wrong question. Loading a map costs a
 * ~170ms frame, and being a single all-time maximum, that one spike wins forever
 * - so two consecutive field readings both froze the same startup frame and the
 * recurring dip we were actually hunting could never appear, no matter how long
 * anyone played. A max is the wrong summary for a PERIODIC event.
 *
 * `_last` refreshes on every hitch, so a screenshot taken at leisure shows a
 * representative dip rather than the session's outlier, and `_gap` measures the
 * interval between them - which is the claim under test: "the dips happen every 3
 * or 4 seconds" is a statement about rate, and now the HUD reports rate.
 */
let _last: WorstFrame | null = null;
let _hitchCount = 0;
let _lastHitchAt = 0;
let _gapSum = 0;
let _gapN = 0;

/**
 * When measuring began, so a hitch can be dated relative to it. A hitch at @2s is
 * the map loading; the same number at @40s is the thing we are looking for, and
 * the two are indistinguishable without this.
 */
let _sessionStart = 0;

/** Frames below this are ordinary; only a real hitch is worth freezing. */
const WORST_THRESHOLD_MS = 32;

/**
 * Clears every hitch statistic, not just the worst frame - tapping the HUD after a
 * map has loaded is the simplest way to exclude the load spike from the numbers.
 */
export function resetWorstFrame(): void {
  _worst = null;
  _last = null;
  _hitchCount = 0;
  _lastHitchAt = 0;
  _gapSum = 0;
  _gapN = 0;
  _sessionStart = 0; // re-arms on the next frame
}

/** Called once per active frame from the game loop. */
let _lastBg = 0;

export function recordBg(ms: number): void {
  _bgMs.push(ms);
  _lastBg = ms;
}

export function recordFrame(
  frameMs: number,
  physicsMs: number,
  renderMs: number,
  steps: number,
  ballCount: number,
): void {
  // All four rings take a sample or none do. They used to disagree - frame was
  // gated on the tab-switch guard while phys and rend were pushed regardless -
  // so the averages were over different frame sets and `frame - phys - rend`
  // did not equal `other`. A HUD whose own arithmetic does not add up teaches
  // you to distrust it, which defeats the point of having it.
  if (frameMs <= 0 || frameMs >= 1000) return; // tab-switch gap: not a real frame
  if (_sessionStart === 0) _sessionStart = performance.now();
  _frameMs.push(frameMs);
  _physicsMs.push(physicsMs);
  _renderMs.push(renderMs);
  // Clamped: the three are sampled at slightly different moments, so a fast
  // frame can round very slightly negative, and a negative "unaccounted" would
  // read as nonsense.
  _otherMs.push(Math.max(0, frameMs - physicsMs - renderMs));

  // Freeze the hitch and everything that might explain it. The snapshot always
  // becomes `last` and only sometimes becomes `worst`: a periodic stutter is
  // characterised by its rate and its typical cost, neither of which a running
  // maximum can express.
  if (frameMs >= WORST_THRESHOLD_MS) {
    const now = performance.now();
    const snap: WorstFrame = {
      ms: frameMs, phys: physicsMs, rend: renderMs,
      other: Math.max(0, frameMs - physicsMs - renderMs), bg: _lastBg,
      taskMs: _taskMs, taskGap: _taskAt ? now - _taskAt : -1,
      cutAgo: _cutAt ? now - _cutAt : -1,
      balls: ballCount, at: now,
    };
    _last = snap;
    if (!_worst || frameMs > _worst.ms) _worst = snap;
    if (_lastHitchAt) { _gapSum += now - _lastHitchAt; _gapN++; }
    _lastHitchAt = now;
    _hitchCount++;
  }
  _steps = steps;
  _balls = ballCount;
}

/**
 * Snapshot of the rolling window, consumed by the adaptive-DPR ramp to decide
 * whether the device has frame-time headroom to render at a higher resolution.
 */
export function getFrameStats(): {
  samples: number;
  physPeak: number;
  physAvg: number;
  renderAvg: number;
  renderPeak: number;
  /** Wall-clock between frames, averaged over the window. */
  frameAvg: number;
  frameSamples: number;
  /** The frame's time this loop did not spend itself: layout, compositing, GC, the interface canvas. */
  otherAvg: number;
  otherPeak: number;
  /** The background parallax tick. */
  bgAvg: number;
  /** The longest long task the browser reported, ms (0 where unsupported). */
  taskPeak: number;
} {
  return {
    frameAvg: _frameMs.avg(),
    frameSamples: _frameMs.size(),
    samples: _renderMs.size(),
    physPeak: _physicsMs.max(),
    physAvg: _physicsMs.avg(),
    renderAvg: _renderMs.avg(),
    renderPeak: _renderMs.max(),
    otherAvg: _otherMs.avg(),
    otherPeak: _otherMs.max(),
    bgAvg: _bgMs.avg(),
    taskPeak: _taskPeak,
  };
}

// Reused across draws so the overlay itself never allocates.
function pick(msPeak: number): string {
  // Colour by the worst frame in the window (stutter is about peaks, not means).
  if (msPeak <= 18) return "#00ff88"; // ~55fps+
  if (msPeak <= 33) return "#ffcc00"; // 30-55fps
  return "#ff4466";                    // sub-30, visible jank
}

/**
 * Paint the perf HUD at the board's top-left. Drawn AFTER renderFrame (which
 * returns early on normal frames), so it sits on top and is independent of the
 * render function's control flow.
 */
/**
 * JS heap readout for the perf HUD (Chromium-only performance.memory; other
 * engines show "n/a"). Used to catch slow leaks live: watch this while the
 * game idles - a healthy session sawtooths in place, a leak climbs steadily.
 */
export function heapLine(): string {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  if (!mem) return "n/a";
  return `${Math.round(mem.usedJSHeapSize / 1048576)}/${Math.round(mem.jsHeapSizeLimit / 1048576)}MB`;
}

/**
 * Persisted HUD toggle.
 *
 * The Playground's own switch is component state, and Index never passes the
 * prop, so the HUD could only ever appear in the admin sandbox - which is the
 * one place the numbers do not matter. The frame budget worth measuring is a
 * real map on a real phone, so the flag has to survive leaving the admin screen.
 */
export const PERF_HUD_KEY = "devend:perfHud";
let _hudEnabled: boolean | null = null;

export function isPerfHudEnabled(): boolean {
  if (_hudEnabled === null) {
    try {
      _hudEnabled = typeof localStorage !== "undefined" && localStorage.getItem(PERF_HUD_KEY) === "1";
    } catch {
      _hudEnabled = false; // blocked storage must never break the game loop
    }
  }
  return _hudEnabled;
}

export function setPerfHudEnabled(on: boolean): void {
  _hudEnabled = on;
  try {
    if (on) localStorage.setItem(PERF_HUD_KEY, "1");
    else localStorage.removeItem(PERF_HUD_KEY);
  } catch {
    /* blocked storage: the in-memory flag still holds for this session */
  }
}

/** Test seam: forget the cached flag so a fresh localStorage value is read. */
export function resetPerfHudCache(): void {
  _hudEnabled = null;
}

/**
 * Freeze the animated CRT background (admin).
 *
 * An A/B switch, not a feature. Everything this loop can measure has been ruled
 * out of the periodic stutter - render, physics, the cut pass and the parallax
 * tick are all accounted for and small - which leaves work the loop never sees:
 * compositing a translucent board over a full-screen animated DOM layer being
 * the obvious candidate. That has to be tested on a real phone, because a
 * desktop composites it for free.
 *
 * Flip this, watch `other`, and the question answers itself. If it drops, the
 * background is the cost and this toggle is already most of the fix.
 */
export const STATIC_BG_KEY = "devend:staticBg";
let _staticBg: boolean | null = null;

/**
 * Default: frozen on a touch device, live on a desktop. During play a phone
 * was compositing three or four full-screen layers under the board: the CRT
 * text scrolling with a text-shadow and a blur filter, the memory parallax
 * canvas cleared and redrawn every frame, and the translucent GL board over
 * both. A desktop composites that for free; a phone pays for it every frame,
 * and it is the one cost the quality tiers cannot touch. The setting is
 * stored explicitly ("1"/"0") so a tester can turn it either way on either
 * kind of device.
 */
export function staticBgDefault(coarsePointer: boolean): boolean {
  return coarsePointer;
}

export function isStaticBgEnabled(): boolean {
  if (_staticBg === null) {
    try {
      const v = typeof localStorage !== "undefined" ? localStorage.getItem(STATIC_BG_KEY) : null;
      _staticBg = v === "1" ? true : v === "0" ? false
        : staticBgDefault(typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
    } catch {
      _staticBg = false;
    }
  }
  return _staticBg;
}

export function setStaticBgEnabled(on: boolean): void {
  _staticBg = on;
  try {
    localStorage.setItem(STATIC_BG_KEY, on ? "1" : "0");
  } catch {
    /* blocked storage */
  }
}

/**
 * The surface actually being rasterised, recorded by whoever sizes the canvas.
 *
 * The renderer runs at `resolution: 1` over a physically-sized canvas, so on a
 * 3x phone it is filling ~9x the pixels of a 1x desktop. That is a deliberate
 * choice (pixel fidelity over frame rate) but it is invisible in a frame-time
 * number alone, so the HUD reports it: `rend` is only interpretable next to how
 * many pixels produced it.
 */
let _surfaceW = 0;
let _surfaceH = 0;

export function recordSurface(widthPx: number, heightPx: number): void {
  _surfaceW = widthPx;
  _surfaceH = heightPx;
}

/**
 * The HUD as text. Shared by the 2D painter below and the DOM overlay, so the
 * WebGL renderer (which has no 2D context to paint into) reports exactly the
 * same numbers rather than a second, drifting implementation.
 */
/**
 * A "how long before" gap, in whichever unit reads unambiguously.
 *
 * These span five orders of magnitude - the interesting case is single-digit
 * MILLISECONDS (a long task that caused this frame), the common case is tens of
 * SECONDS (one that had nothing to do with it) - and printing both as raw ms gave
 * "tk69704", which scans as 69704ms only if you stop and count the digits. Telling
 * those two cases apart at a glance is the field's entire purpose.
 *
 * Exported so this is testable directly: the gap comes from a long-task observer
 * that does not fire under jsdom, so a test going through perfLines would assert
 * on the no-task placeholder and prove nothing.
 */
export function formatGap(ms: number): string {
  return ms >= 1000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms)}ms`;
}

export function perfLines(): string[] {
  const frameAvg = _frameMs.avg();
  const framePeak = _frameMs.max();
  const fps = frameAvg > 0 ? 1000 / frameAvg : 0;
  const fpsMin = framePeak > 0 ? 1000 / framePeak : 0;
  const f1 = (n: number) => n.toFixed(1);
  /** Seconds into the measuring session, so a hitch can be told from a map load. */
  const at = (t: number) => `${Math.round((t - _sessionStart) / 1000)}s`;
  const gap = formatGap;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const mpx = (_surfaceW * _surfaceH) / 1e6;

  return [
    `FPS ${Math.round(fps)}  (min ${Math.round(fpsMin)})`,
    loopHealthLine(),
    `frame ${f1(frameAvg)}ms  peak ${f1(framePeak)}`,
    `phys  ${f1(_physicsMs.avg())}  peak ${f1(_physicsMs.max())}`,
    `rend  ${f1(_renderMs.avg())}  peak ${f1(_renderMs.max())}`,
    // dpr is rounded: devicePixelRatio is often an ugly float (1.6500000000953
    // on this machine) and the raw value pushed the line off the HUD.
    `surf  ${_surfaceW}x${_surfaceH} @${dpr.toFixed(2)}x (${mpx.toFixed(1)}Mpx)`,
    `other ${f1(_otherMs.avg())}  peak ${f1(_otherMs.max())}`,
    `bg    ${f1(_bgMs.avg())}  peak ${f1(_bgMs.max())}`,
    `task  ${f1(_taskMs)}  peak ${f1(_taskPeak)}  n=${_taskCount}${_taskAt ? `  ${Math.round((performance.now() - _taskAt) / 1000)}s ago` : ""}`,
    `cut   ${f1(_cutMs)}  peak ${f1(_cutPeak)}${_cutAt ? `  ${Math.round((performance.now() - _cutAt) / 1000)}s ago` : ""}`,
    // Rate first: the reported symptom is "every 3 or 4 seconds", which is a claim
    // about how OFTEN, and no maximum can confirm or refute it.
    `hitch n=${_hitchCount}${_gapN ? `  every ${(_gapSum / _gapN / 1000).toFixed(1)}s` : ""}${
      _lastHitchAt ? `  ${Math.round((performance.now() - _lastHitchAt) / 1000)}s ago` : ""
    }`,
    // The most recent hitch, on one line. Unlike WORST this keeps refreshing, so a
    // screenshot shows a TYPICAL dip instead of the session's single outlier.
    ...(_last
      ? [
          ` last ${f1(_last.ms)}ms ot ${f1(_last.other)} rd ${f1(_last.rend)} ${
            _last.taskGap < 0 ? "tk-" : "tk" + gap(_last.taskGap)
          } @${at(_last.at)}`,
        ]
      : []),
    ...(_worst
      ? [
          // "@Ns" dates it within the session. A worst frame at @3s is the map
          // loading, and mistaking that for the recurring dip cost two field
          // readings before the HUD said which it was.
          `WORST ${f1(_worst.ms)}ms  ${Math.round((performance.now() - _worst.at) / 1000)}s ago  @${at(_worst.at)}`,
          ` ph ${f1(_worst.phys)} rd ${f1(_worst.rend)} ot ${f1(_worst.other)} bg ${f1(_worst.bg)}`,
          ` task ${f1(_worst.taskMs)} ${_worst.taskGap < 0 ? "never" : gap(_worst.taskGap) + " before"}`,
          ` cut ${_worst.cutAgo < 0 ? "never" : Math.round(_worst.cutAgo / 1000) + "s before"}`,
        ]
      : []),
    `balls ${_balls}   steps ${_steps}`,
    `heap  ${heapLine()}`,
  ];
}

/** Frame-health colour for the HUD's first line (peak-driven; stutter is peaks). */
export function perfColor(): string {
  return pick(_frameMs.max());
}

export function drawPerfOverlay(ctx: CanvasRenderingContext2D, game: CanvasGameState): void {
  const framePeak = _frameMs.max();
  const lines = perfLines();

  const { left, top, scale } = game.boardRect;
  const pad = 6;
  const lh = 15;
  const fontPx = 11;
  const x = left + 6 * scale;
  const y = top + 6 * scale;
  const boxW = 210;
  const boxH = pad * 2 + lh * lines.length;

  ctx.save();
  ctx.font = `${fontPx}px 'JetBrains Mono', monospace`;
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(0,0,0,0.62)";
  ctx.fillRect(x, y, boxW, boxH);
  ctx.strokeStyle = pick(framePeak);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, boxW, boxH);

  // First line (FPS) coloured by health; the rest in muted white.
  ctx.fillStyle = pick(framePeak);
  ctx.fillText(lines[0], x + pad, y + pad);
  ctx.fillStyle = "rgba(230,235,245,0.92)";
  for (let i = 1; i < lines.length; i++) {
    ctx.fillText(lines[i], x + pad, y + pad + lh * i);
  }
  ctx.restore();
}
