// Profile the board as a phone sees it (DEVICE_LAB.md, "Found by it").
//
// Serves the production build, opens it in headless Chromium dressed as the
// Galaxy A13 (384x784 at 2.8125x, touch, its user agent) with the CPU slowed
// by CPU (default 6) times, pins the 2D board unless PIN2D=0, runs the device
// check through its CI hook with a CPU profile recording, and prints the
// JavaScript time by file and by function, with the native GL and browser
// time charged to the JavaScript that called it. The GPU here is software,
// so what it says about fill is nothing; what it says about the frame's
// JavaScript is the point: this is how Pixi's per-frame instruction rebuild
// was found to be the largest single cost on the 2D board.
//
//   npm run build && node scripts/profile-board.mjs [out-prefix]
//   CPU=4 PIN2D=0 node scripts/profile-board.mjs
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const PORT = 4318;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const OUT = process.argv[2] || "profile-board";
const CPU = Number(process.env.CPU || 6);
const PIN2D = process.env.PIN2D !== "0";

async function serve() {
  const server = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/`);
      if (r.ok) {
        return server;
      }
    } catch {
      // Not up yet.
    }
    await sleep(300);
  }
  throw new Error("the preview server did not start");
}

/** JavaScript time by file and function, native frames charged to their nearest JavaScript caller. */
export function analyse(profile) {
  const nodes = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) {
    for (const c of n.children ?? []) {
      parent.set(c, n.id);
    }
  }
  const self = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    self.set(profile.samples[i], (self.get(profile.samples[i]) || 0) + (profile.timeDeltas[i] || 0));
  }
  const label = (n) => {
    const cf = n.callFrame;
    const url = (cf.url || "").split("/").pop().replace(/\?.*$/, "");
    return `${cf.functionName || "(anon)"}@${url}:${cf.lineNumber}`;
  };
  const byFile = new Map();
  const byFn = new Map();
  const incl = new Map();
  let jsTotal = 0;
  for (const [id, ms] of self) {
    let n = nodes.get(id);
    const name = n.callFrame.functionName;
    if (name === "(program)" || name === "(idle)" || name === "(garbage collector)" || name === "(root)") {
      continue;
    }
    while (n && !n.callFrame.url) {
      n = nodes.get(parent.get(n.id));
    }
    if (!n) {
      continue;
    }
    const f = (n.callFrame.url || "").split("/").pop().replace(/\?.*$/, "");
    byFile.set(f, (byFile.get(f) || 0) + ms);
    byFn.set(label(n), (byFn.get(label(n)) || 0) + ms);
    jsTotal += ms;
    const seen = new Set();
    for (let a = n; a; a = nodes.get(parent.get(a.id))) {
      const l = label(a);
      if (!seen.has(l)) {
        seen.add(l);
        incl.set(l, (incl.get(l) || 0) + ms);
      }
    }
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return { jsTotal, byFile: top(byFile, 12), byFn: top(byFn, 30), inclusive: top(incl, 40) };
}

async function main() {
  const server = await serve();
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  let result = null;
  let profile = null;
  try {
    const context = await browser.newContext({
      viewport: { width: 384, height: 784 }, deviceScaleFactor: 2.8125, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (Linux; Android 14; SM-A135U Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0.0.0 Mobile Safari/537.36",
    });
    if (PIN2D) {
      await context.addInitScript(() => {
        try {
          localStorage.setItem("devend:board-renderer", "sleek");
          localStorage.setItem("devend:render3d:learned", "2d");
        } catch {
          // Storage blocked: the board picks for itself.
        }
      });
    }
    const page = await context.newPage();
    page.on("pageerror", e => console.error("pageerror:", e.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "load" });
    const evaluate = async (expression) => (await cdp.send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    await sleep(12000);
    if (await evaluate('!!document.getElementById("boot-splash")')) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 192, y: 392 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
    await evaluate("window.__devendStartDeviceCheck({ judgeFrames: true })");
    await cdp.send("Profiler.start");
    const since = Date.now();
    while (Date.now() - since < 5 * 60 * 1000) {
      await sleep(2000);
      const state = JSON.parse(await evaluate("JSON.stringify(window.__devendDeviceCheck ?? null)"));
      if (state?.status === "done") {
        result = state.result;
        break;
      }
    }
    profile = (await cdp.send("Profiler.stop")).profile;
  } finally {
    await browser.close();
    try {
      process.kill(-server.pid);
    } catch {
      server.kill();
    }
  }
  writeFileSync(`${OUT}.json`, JSON.stringify({ result, profile }));
  const a = analyse(profile);
  const line = ([k, v]) => `  ${(100 * v / a.jsTotal).toFixed(1).padStart(5)}% ${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`;
  console.log(`CPU x${CPU}, 2D pinned: ${PIN2D}. JavaScript time ${(a.jsTotal / 1000).toFixed(0)} ms, by file:`);
  console.log(a.byFile.map(line).join("\n"));
  console.log("by function (self, native charged up):");
  console.log(a.byFn.map(line).join("\n"));
  console.log("inclusive:");
  console.log(a.inclusive.map(([k, v]) => `  ${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`).join("\n"));
  if (result) {
    for (const m of result.maps) {
      const f = m.frame ? ` frame ${m.frame.avgMs} = ${m.frame.physicsAvgMs} + ${m.frame.renderAvgMs} + ${m.frame.otherAvgMs}` : "";
      console.log(`map ${m.level}: ${m.frames.fps} fps, render ${m.renderAvgMs} ms, tier ${m.tier}${f}`);
    }
  }
}

// Run only when executed, so `analyse` can be imported by a test or a script.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => {
    console.error(e);
    process.exit(1);
  });
}
