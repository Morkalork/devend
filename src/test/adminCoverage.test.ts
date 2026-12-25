/**
 * Whatever changes how the game plays must be reachable from Admin.
 *
 * The rule (CLAUDE.md, "Admin must be able to test it") exists because of how
 * things went without it: shifting gravity shipped behind a URL parameter
 * nobody knew to type, board edges and pinned mutators were authored straight
 * into map.yml with no editor, and a 5% mechanic could only be confirmed by
 * playing until it happened. Each of those was correct code that could not be
 * looked at.
 *
 * Source checks, on purpose: rendering the admin screens boots a game canvas,
 * and none of this is behaviour a render would show. It is "does a control for
 * this exist", which is exactly the class of gap that kept opening.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_MODIFIERS } from "@/hooks/useActiveModifiers";
import { DEFAULT_LIGHT_LOOK } from "@/lib/lightLook";
import { DEFAULT_BALL_LOOK } from "@/lib/ballLook";
import { SMASH_CLASS_FILTERS } from "@/lib/destructibleClass";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const PLAYGROUND = read("src/components/admin/PlaygroundScreen.tsx");
const ADMIN = read("src/components/admin/AdminScreen.tsx");
const LEVEL_PANEL = read("src/components/admin/LevelPanel.tsx");
const ENTITY_PANEL = read("src/components/admin/EntityPanel.tsx");
const DEV_FLAGS = read("src/lib/devFlags.ts");
const LEVEL_TYPES = read("src/types/level.ts");

describe("every modifier has a Playground knob", () => {
  // The MODIFIER_META table is typed Record<keyof GameModifiers, ...>, so a
  // missing key is a compile error. What the compiler cannot see is an entry
  // with nothing in it: a knob with no label or description is a knob nobody
  // can find or understand.
  const meta = PLAYGROUND.slice(PLAYGROUND.indexOf("const MODIFIER_META"));
  for (const key of Object.keys(DEFAULT_MODIFIERS)) {
    it(`${key} is labelled and described`, () => {
      const m = meta.match(new RegExp(`^\\s{2}${key}:\\s*\\{([^}]*)\\}`, "m"));
      expect(m, `${key} has no MODIFIER_META entry`).not.toBeNull();
      expect(m![1]).toMatch(/label:\s*'[^']+'/);
      expect(m![1]).toMatch(/description:\s*'[^']+'/);
    });
  }

  it("lets a chance-based mechanic be forced, not merely nudged", () => {
    // The knobs are plain number inputs with a min and no max, so 100 can be
    // typed. If someone ever adds a max, this is the one that must stay open.
    const entry = meta.match(/^\s{2}bugSquashChance:\s*\{([^}]*)\}/m)![1];
    expect(entry).not.toMatch(/max:/);
  });
});

describe("every look dial has a Playground slider", () => {
  // A NEW CLASS of thing for this file, added with the four dials that made it
  // necessary. The rule in CLAUDE.md is about anything that changes how the
  // game plays, and a rendering dial does not - but the reason behind it does
  // apply: a light model with an unreachable term is a term nobody ever looks
  // at, which is how the ball gobo survived being obviously wrong for as long
  // as it did. Every dial must reach 0, so the before/after is a drag rather
  // than a rebuild, and every dial must be findable.
  //
  // The dials are the keys of the two look objects, so this cannot be
  // satisfied by remembering to update a list: adding a key to either
  // interface fails here until its slider exists.
  const dials: [string, string][] = [
    ...Object.keys(DEFAULT_LIGHT_LOOK).map(k => [k, `light-${kebab(k)}`] as [string, string]),
    ...Object.keys(DEFAULT_BALL_LOOK).filter(k => k !== "flicker" && k !== "pattern" && k !== "finish")
      .map(k => [k, `ball-${kebab(k)}-strength`] as [string, string]),
  ];

  it("is checking a real set of dials", () => {
    expect(dials.length).toBeGreaterThanOrEqual(9);
  });

  for (const [key, id] of dials) {
    it(`${key} has a slider that reaches 0`, () => {
      expect(PLAYGROUND, `no input id="${id}"`).toContain(`id="${id}"`);
      // The setter must name this key, or the slider is wired to another dial.
      expect(PLAYGROUND).toMatch(new RegExp(`\\{\\s*${key}:\\s*Number\\(e\\.target\\.value\\)`));
      // min 0 on the input that owns this id: the block is written in one
      // shape throughout, so the id and its min sit within a few lines.
      const at = PLAYGROUND.indexOf(`id="${id}"`);
      expect(PLAYGROUND.slice(at, at + 220)).toMatch(/min=\{0\}/);
    });
  }

  it("the flicker is a toggle rather than a slider, and is still reachable", () => {
    expect(PLAYGROUND).toMatch(/setBallLook\(\{ flicker:/);
  });

  it("the 3D shell pattern is a picker over every pattern, not a list", () => {
    // Forcing one pattern on every ball is how they get compared; the picker
    // reads BALL_PATTERNS, so a new pattern is listed without remembering.
    expect(PLAYGROUND).toMatch(/id="ball-pattern"/);
    expect(PLAYGROUND).toMatch(/\['auto', \.\.\.BALL_PATTERNS\]/);
    expect(PLAYGROUND).toMatch(/setBallLook\(\{ pattern:/);
  });

  it("the finish is a picker over every finish, not a list", () => {
    // Forcing chrome on every ball is how the mirror is checked against each
    // colour; the picker reads BALL_FINISHES, so a new finish is listed too.
    expect(PLAYGROUND).toMatch(/id="ball-finish"/);
    expect(PLAYGROUND).toMatch(/\['auto', \.\.\.BALL_FINISHES\]/);
    expect(PLAYGROUND).toMatch(/setBallLook\(\{ finish:/);
  });
});

/** `softShadows` -> `soft-shadows`, which is how the ids are spelled. */
function kebab(k: string): string {
  return k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
}

describe("every URL dev flag has an admin control", () => {
  // A flag is a parse<Name>Param in devFlags.ts. Its live getter must be set
  // by something in Admin or the Playground - i.e. a session override setter
  // exists AND is called from one of the two screens.
  const flags = [...DEV_FLAGS.matchAll(/export function parse(\w+)Param\(/g)].map(m => m[1]);

  it("is checking a real set of flags", () => {
    expect(flags.length).toBeGreaterThanOrEqual(3);
  });

  for (const flag of flags) {
    it(`?${flag.toLowerCase()} can be set from a screen, not only the address bar`, () => {
      // Any set...Override naming the flag: setDebugMutatorOverride,
      // setForcedTiltsOverride, setDebugAscensionOverride.
      const setter = new RegExp(`set\\w*${flag}\\w*Override\\(`);
      expect(DEV_FLAGS, `no session override setter for ${flag}`).toMatch(setter);
      expect(PLAYGROUND + ADMIN, `nothing in Admin calls the ${flag} override`).toMatch(setter);
    });
  }
});

describe("the roster can be built in the Playground", () => {
  // BALL_TREE_PLAN.md: a per-ball rung is a new class of thing the engine
  // reads. The Playground's roster editor lists every rung from the catalogue
  // (RUNG_IDS / RUNG_META), never a hardcoded list, and switches the board to
  // the tree rule set so the roster is what spawns. Admin picks the rule set
  // for new runs by name, the tree among them.
  it("renders every rung from the catalogue and spawns the roster", () => {
    expect(PLAYGROUND).toMatch(/RUNG_IDS\.map\(/);
    expect(PLAYGROUND).toMatch(/RUNG_META\[id\]\.label/);
    expect(PLAYGROUND).toMatch(/setActiveRoster\(roster\)/);
    expect(PLAYGROUND).toMatch(/setActiveRuleSet\('tree'\)/);
    expect(PLAYGROUND).toMatch(/ROSTER_MAX/);
  });

  it("lets Admin start a run under the tree", () => {
    expect(ADMIN).toMatch(/<option value="tree">/);
  });
});

describe("every persisted dev switch has an admin control", () => {
  // The other class of flag in devFlags.ts: a stored switch with no URL form
  // at all (infinite lives, the forced 2-Player relay, the simulated server
  // nap). Nothing but a control can set one, so a setter nobody calls is a
  // switch that cannot be flipped. Any exported set<Name>Enabled, plus the
  // simulated nap, whose setter takes a state rather than a boolean.
  // The touch trace keeps its switch beside its log (lib/touchTrace.ts), but
  // it is the same class of thing: stored, no URL form, Admin or nothing.
  const SWITCHES = DEV_FLAGS + read("src/lib/touchTrace.ts") + read("src/ui/onDemand.ts");
  const setters = [
    ...[...SWITCHES.matchAll(/export function (set\w+Enabled)\(/g)].map(m => m[1]),
    ...[...SWITCHES.matchAll(/export function (setSimulated\w+)\(/g)].map(m => m[1]),
  ];

  it("is checking a real set of switches", () => {
    expect(setters).toEqual(expect.arrayContaining(["setInfiniteLivesEnabled", "setForceRelayEnabled", "setSimulatedNap", "setTouchTraceEnabled", "setUiOnDemandEnabled"]));
  });

  for (const setter of setters) {
    it(`${setter} is called from Admin or the Playground`, () => {
      expect(PLAYGROUND + ADMIN).toMatch(new RegExp(`${setter}\\(`));
    });
  }
});

describe("every board renderer setting has an Admin control", () => {
  // A NEW CLASS of thing, added with the 3D renderer (RENDER_3D_PLAN.md): the
  // renderer choice and the 3D board's quality, field of view and wall height
  // are stored device settings with no URL form. A setter nothing calls is a
  // setting nobody can change - and "did the 3D board start, or did it fall
  // back to 2D" is a question a tester has to be able to answer by switching.
  const SETTINGS = read("src/lib/rendering/render3dSettings.ts");
  const setters = [...SETTINGS.matchAll(/export function (set\w+)\(/g)].map(m => m[1]);

  it("is checking a real set of settings", () => {
    expect(setters).toEqual(expect.arrayContaining([
      "setRendererChoice", "setQualitySetting", "setFov", "setHeightScale",
    ]));
  });

  // The renderer's own card (what 3D did on this device, and what auto quality
  // has learned) is part of the Admin screen.
  const RENDERER_ADMIN = ADMIN + read("src/components/admin/RendererDiagCard.tsx");
  for (const setter of setters) {
    it(`${setter} is called from Admin`, () => {
      expect(RENDERER_ADMIN).toMatch(new RegExp(`${setter}\\(`));
    });
  }
});

describe("every level field has a Map Builder editor", () => {
  /**
   * Structured fields with their own editor elsewhere, or authored in YAML by
   * design. Each carries the reason. This list may only SHRINK: a new scalar
   * field goes in LevelPanel, and a new structured one gets an EntityPanel
   * editor or an argued entry here.
   */
  const AUTHORED_ELSEWHERE: Record<string, string> = {
    level:            "assigned by position in the ladder, not edited",
    entities:         "EntityPanel",
    balls:            "legacy per-ball config; maxBalls + ballTypeIds replaced it",
    ballTypeIds:      "the Playground's Balls picker sets it as an override",
    coloredAreas:     "drawn on the MapCanvas",
    gravityWells:     "drawn on the MapCanvas",
    fenceZones:       "drawn on the MapCanvas",
    pickupSpots:      "curated spawn anchors; authored in YAML until a canvas tool exists",
    slots:            "procedural obstacle slots; authored in YAML",
    boss:             "boss maps are set pieces authored in YAML",
    beats:            "scripted turns; authored in YAML",
    circuit:          "terminals + wire; authored in YAML",
    charges:          "deploy charges; authored in YAML",
    dataStream:       "seam polyline; authored in YAML",
    win:              "WinConditionsPanel",
    threadLockRequired: "legacy: superseded by the win spec",
    fenceBudget:      "authored in YAML alongside the map's par",
  };

  const block = LEVEL_TYPES.slice(LEVEL_TYPES.indexOf("export interface LevelConfig"));
  const fields = [...block.slice(0, block.indexOf("\n}")).matchAll(/^\s{2}([a-zA-Z]+)\??:/gm)].map(m => m[1]);

  it("is checking a real set of fields", () => {
    expect(fields.length).toBeGreaterThanOrEqual(25);
  });

  for (const field of fields) {
    it(`${field} is editable or accounted for`, () => {
      if (AUTHORED_ELSEWHERE[field]) return;
      // Read as level.<field>, written as `<field>:` in an update, or bound as
      // an OptionalNumber field - any of the three is an editor.
      const edited =
        new RegExp(`level\\.${field}\\b`).test(LEVEL_PANEL) ||
        new RegExp(`\\b${field}:`).test(LEVEL_PANEL) ||
        new RegExp(`field="${field}"`).test(LEVEL_PANEL) ||
        new RegExp(`level\\.${field}\\b`).test(ENTITY_PANEL);
      expect(edited, `LevelPanel has no editor for ${field}, and it is not in AUTHORED_ELSEWHERE`).toBe(true);
    });
  }

  it("keeps the exception list honest: every entry is a real field", () => {
    for (const name of Object.keys(AUTHORED_ELSEWHERE)) {
      expect(fields, `${name} is no longer a LevelConfig field; drop it from the list`).toContain(name);
    }
  });
});

describe("catalogue-driven pickers stay catalogue-driven", () => {
  it("the Map Builder's mutator picker reads mapMutators.yml, not a list", () => {
    expect(LEVEL_PANEL).toMatch(/getMapMutators\(\)/);
  });
  it("the Playground's mutator picker reads mapMutators.yml, not a list", () => {
    expect(PLAYGROUND).toMatch(/getMapMutators\(\)/);
  });
  it("Admin's Sprint Planning offer picker reads offers.yml, not a list", () => {
    expect(ADMIN).toMatch(/allOffers\(\)\.map\(/);
  });
});

describe("Sprint Planning can be reached on purpose", () => {
  // A NEW CLASS for this file, with the run-start offer: the draft is a
  // feature unlock, every card is a draw from its pool, and the jackpot is one
  // gamble in twenty at best. Each of those needs a way past it, in memory.
  const setters = [...DEV_FLAGS.matchAll(/export function (setForced\w+|setSprint\w+)\(/g)].map(m => m[1]);

  it("is checking a real set of switches", () => {
    expect(setters).toEqual(expect.arrayContaining(["setForcedSprintOffer", "setForcedJackpot", "setSprintAlwaysOn"]));
  });

  for (const setter of setters) {
    it(`${setter} is called from Admin or the Playground`, () => {
      expect(PLAYGROUND + ADMIN).toMatch(new RegExp(`${setter}\\(`));
    });
  }
});

describe("a phone can reach the knobs", () => {
  // The Playground's dev controls collapse to one sheet below `lg`. The knobs
  // were unreachable from it whenever a level was selected, which is the
  // default, so on a phone the modifier table effectively did not exist.
  const start = PLAYGROUND.indexOf('aria-label="Playground controls"');
  const end = PLAYGROUND.indexOf("{/* Level picker modal */}", start);
  const sheet = PLAYGROUND.slice(start, end);

  it("opens the modifiers modal from the sheet, unconditionally", () => {
    expect(start).toBeGreaterThan(-1);
    expect(sheet).toContain("openModal()");
    const guard = sheet.indexOf("{!selectedLevel && (");
    if (guard >= 0) {
      const guarded = sheet.slice(guard, sheet.indexOf("\n              )}", guard));
      expect(guarded, "Modifiers is behind a level-selected guard").not.toContain("openModal()");
    }
  });

  it("lets a knob be found by name rather than by scrolling", () => {
    expect(PLAYGROUND).toMatch(/placeholder="Search modifiers"/);
    // The search reads label, description AND key, so "squash" finds Bug Squash
    // whichever of the three a tester remembers.
    expect(PLAYGROUND).toMatch(/meta\.label\.toLowerCase\(\)\.includes\(q\)/);
    expect(PLAYGROUND).toMatch(/meta\.description\.toLowerCase\(\)\.includes\(q\)/);
    expect(PLAYGROUND).toMatch(/key\.toLowerCase\(\)\.includes\(q\)/);
  });
});

/**
 * A new CLASS of thing appeared with two-player: something that only misbehaves
 * when there are two DEVICES, which is the one class the Playground's knobs
 * cannot reach. CLAUDE.md says to extend this file when that happens, so:
 *
 *   - anything that needs a second device gets a rig that fakes one, or a
 *     panel that says what the hardware is doing, and it is reachable from the
 *     admin screen;
 *   - because "did not desync" and "is not running" look identical from the
 *     outside, and so do "found nobody" and "was never allowed to look".
 */
describe("anything that needs a second device is testable without one", () => {
  const ADMIN = read("src/components/admin/AdminScreen.tsx");
  const LOOPBACK = read("src/components/admin/PairLoopbackPanel.tsx");
  const NEARBY = read("src/components/admin/NearbyDiagnosticsPanel.tsx");

  it("reaches both rigs from the admin screen", () => {
    expect(ADMIN, "Pair Loopback is not on the admin screen").toContain("onPairLoopback");
    expect(ADMIN, "Nearby Diagnostics is not on the admin screen").toContain("onNearbyDiagnostics");
  });

  it("runs two real simulations rather than a mock of one", () => {
    // A rig that faked the second board would pass whatever the first board
    // did, which is the opposite of the thing being tested.
    expect(LOOPBACK).toContain("createBotGame");
    expect(LOOPBACK).toContain("LockstepSession");
    expect(LOOPBACK).toContain("MemoryTransport");
  });

  it("can make the link bad on purpose", () => {
    // A mode that is only ever exercised on a perfect link is a mode whose
    // first real bug arrives in someone's living room.
    expect(LOOPBACK).toMatch(/latencyMs/);
    expect(LOOPBACK).toMatch(/jitterMs/);
    expect(LOOPBACK).toMatch(/loss/);
    expect(LOOPBACK, "there is no way to force a desync").toMatch(/forceDesync/);
  });

  it("shows whether the two boards still agree, and every repair", () => {
    expect(LOOPBACK).toContain("motionHash");
    expect(LOOPBACK).toContain("topologyHash");
    expect(LOOPBACK).toMatch(/BOARDS DISAGREE/);
    expect(LOOPBACK).toMatch(/resyncs/);
  });

  it("names the missing permission rather than just failing to find anyone", () => {
    expect(NEARBY).toContain("permissionState");
    expect(NEARBY, "the panel does not say which permission is missing")
      .toMatch(/bluetooth[\s\S]{0,200}wifi[\s\S]{0,200}location/);
    expect(NEARBY, "a build without the plugin looks the same as a failure")
      .toContain("isNearbyAvailable");
  });
});

describe("a win clause's class picker", () => {
  /**
   * `smashed` grew an `of` field (shards / monoliths / any) and the rule this
   * file exists for applies: a tester has to be able to reach it.
   *
   * It matters more than most. The class is the difference between a clause
   * that asks for one deliberate break and one that six incidental contacts
   * settle, and "did not fire" and "does not work" look identical from the
   * outside on a chance-free mechanic too. A clause authored only in YAML is
   * exactly as testable as it is discoverable.
   *
   * Three of the count kinds had no editor at all when this was written -
   * delivered, terminals and harvested were listed in the kind picker and then
   * offered no way to set their number - so they are pinned here too.
   */
  const PANEL = read("src/components/admin/WinConditionsPanel.tsx");

  it("offers every class the clause accepts", () => {
    for (const of of SMASH_CLASS_FILTERS) {
      expect(PANEL, `the panel cannot author \`of: ${of}\``)
        .toContain(`value="${of}"`);
    }
  });

  it("writes the field the clause actually reads", () => {
    expect(PANEL).toContain("of: e.target.value as SmashClassFilter");
  });

  it("lets a tester set the count on every counting clause", () => {
    const params = PANEL.slice(PANEL.indexOf("function ConditionParams"));
    for (const kind of ["smashed", "delivered", "terminals", "harvested"]) {
      expect(params, `${kind} has no count editor: its number is YAML-only`)
        .toContain(`case '${kind}':`);
    }
  });
});

describe("every canvas screen, bar and modal is in the Admin screen gallery", () => {
  // The canvas interface (CANVAS_UI_PLAN.md) has the same failure mode the
  // rest of this file guards against, in a visual form: a modal that only
  // appears on the first zero-lock finish, or a draft screen reached after
  // twenty maps, cannot be looked at unless something draws it on demand. The
  // gallery (Admin > Canvas UI kit > Screens) is that something.
  const GALLERY = readdirSync(resolve(process.cwd(), "src/ui/dev/gallery"))
    .filter(f => /\.tsx?$/.test(f)).map(f => read(`src/ui/dev/gallery/${f}`)).join("\n");
  const users = ["src/components/game/GameScreen.tsx", "src/components/game/GameCanvas.tsx", "src/pages/Index.tsx"];
  const rendered = new Set<string>();
  for (const file of users) {
    const src = read(file);
    // `import { A, B } from '@/ui/game/A'` and the lazy `import('@/ui/screens/A')`.
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]@\/ui\/(?:game|screens)\/[^'"]+['"]/g)) {
      for (const name of m[1].split(",").map(n => n.trim()).filter(n => /^[A-Z]/.test(n) && !n.startsWith("type "))) rendered.add(name);
    }
    for (const m of src.matchAll(/import\(['"]@\/ui\/screens\/([A-Za-z]+)['"]\)/g)) rendered.add(m[1]);
  }
  // Layout plumbing, a constant, and art passed into another piece.
  const NOT_PIECES = new Set(["PlayLayout", "FenceArt", "HUD"]);
  it("finds the pieces it is checking", () => {
    expect(rendered.size, "the import scan found nothing; did the imports move?").toBeGreaterThan(30);
  });
  for (const name of [...rendered].filter(n => !NOT_PIECES.has(n)).sort()) {
    it(`${name} has a gallery entry`, () => {
      expect(GALLERY, `${name} is rendered by the game but missing from src/ui/dev/gallery`)
        .toMatch(new RegExp(`<${name}\\b`));
    });
  }
});

describe("a guest ball can be dealt on purpose", () => {
  // GUEST_BALLS_PLAN.md: a map's guest is authored in the Map Builder from the
  // catalogue's guests, and the Playground can deal any guest to any map.
  it("the Map Builder picks the guest from the catalogue, not a list", () => {
    expect(LEVEL_PANEL).toMatch(/level\.guest/);
    expect(LEVEL_PANEL).toMatch(/getGuestBallTypes\(\)/);
  });
  it("the Playground deals any guest to any map, or none", () => {
    expect(PLAYGROUND).toMatch(/guestOverride/);
    expect(PLAYGROUND).toMatch(/getGuestBallTypes\(\)/);
  });
});

describe("a toolbox can be authored and dealt", () => {
  // TOOLBOX_PLAN.md: the Map Builder's toolbox editor picks from both
  // catalogues and refuses a fifth tool; the Playground edits the same level.
  it("the Map Builder's toolbox editor reads fences.yml and abilities.yml, not a list", () => {
    expect(LEVEL_PANEL).toMatch(/level\.toolbox/);
    expect(LEVEL_PANEL).toMatch(/getAllFenceTypes\(\)/);
    expect(LEVEL_PANEL).toMatch(/getAllAbilities\(\)/);
    expect(LEVEL_PANEL).toMatch(/TOOLBOX_MAX/);
    expect(LEVEL_PANEL).toMatch(/toolboxProblems\(/);
  });
  it("the row is in the gallery, full and spent", () => {
    const gallery = read("src/ui/dev/gallery/play.tsx");
    expect(gallery).toMatch(/id: "ToolboxBar"/);
    expect(gallery).toMatch(/id: "ToolboxBar-spent"/);
  });
});
