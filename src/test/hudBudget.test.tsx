/**
 * A budget for the in-map HUD.
 *
 * The HUD was reported as cluttered, unclear and impossible to navigate: "not
 * even I can figure where the buttons that I'm looking for are at." Measured at
 * iPhone 15 size: the board was 46% of the screen with 150px of dead band above
 * it, five separately positioned bars stacked under it, and the controls lived
 * in four different places at 32px each.
 *
 * The density of the status rows turned out to be the least of it. An early
 * count of "ten readouts in one row" was wrong - it had swept both rows, two
 * conditional sub-rows and a modal into one figure. The rows actually carry
 * three permanent readouts each, so this file guards their CONTENTS rather than
 * counting them, and the ceilings below are on the bottom stack, where the
 * stacking really was.
 *
 * None of that was anyone's decision. Every readout was individually worth
 * adding and nothing ever removed one, which is the same way the upgrade copy
 * grew until it needed its own budget. So this is the same instrument: a ceiling
 * on the total, set just above where things sit now, that fails when the count
 * creeps rather than when someone notices.
 *
 * The touch-target floor is the part that was failing outright. The menu and
 * pause buttons were 32px against Apple's 44px minimum, and the ability buttons
 * came out near 24px - and those are the controls a player reaches for while a
 * ball is bouncing toward the gap they just opened.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOUCH_TARGET } from "@/ui/game/bottomModel";

const GAME = resolve(process.cwd(), "src/components/game");
/** The HUD is drawn on the interface canvas now (CANVAS_UI_PLAN.md). */
const UI = resolve(process.cwd(), "src/ui/game");
const read = (f: string) => readFileSync(resolve(GAME, f), "utf8");
const readUi = (f: string) => readFileSync(resolve(UI, f), "utf8");

describe("every control a player has to hit mid-map", () => {
  it("declares at least a 44px target", () => {
    // The concrete failure behind the report. A 32px control is not merely
    // fiddly on a phone, it is a control you miss while something is moving.
    // 44px is Apple's Human Interface Guidelines minimum tappable target.
    expect(readUi("ControlsRowModel.ts"), "the control floor moved off 44px")
      .toMatch(/CONTROL_TARGET = 44\b/);
    const row = readUi("ControlsRow.tsx");
    // The row's buttons and the menu sheet's rows both hold the floor.
    expect((row.match(/minHeight: CONTROL_TARGET/g) ?? []).length, "the control row lost its 44px floor")
      .toBeGreaterThanOrEqual(2);
    expect(row, "a control is narrower than the floor").toContain("minWidth: CONTROL_TARGET");
  });

  it("gives the ability buttons a real target too", () => {
    // These were px-2.5 py-1 around a 16px icon: about 24px tall, and they are
    // the most time-critical controls in the game.
    expect(TOUCH_TARGET, "ability buttons are back under the touch floor").toBeGreaterThanOrEqual(44);
    expect(readUi("AbilityBar.tsx"), "the ability button no longer takes the floor's height")
      .toMatch(/height: TOUCH_TARGET/);
  });
});

describe("where the controls live", () => {
  it("keeps them all in one place, in the thumb zone", () => {
    // THE fix for "I cannot find the button". Pause and the menu used to float
    // at top-left, Specs sat at the right end of the status row and how-to-win
    // was inside the menu sheet: four homes for one category of thing, so the
    // only way to find anything was to remember where it had been put.
    const src = read("GameScreen.tsx");
    expect(src, "the floating top-left control cluster is back")
      .not.toContain('className="fixed top-2 left-2');
  });

  it("opens the menu sheet upward, away from the screen edge", () => {
    // It lives at the bottom now. A sheet that still dropped downward would
    // open off the end of the screen.
    const row = readUi("ControlsRow.tsx");
    expect(row, "the sheet is no longer anchored above the row")
      .toContain("bottom: HUD.controlsRow + MENU_GAP");
  });

  it("puts how-to-win in the bar rather than only inside the sheet", () => {
    // It is the question players actually ask mid-map, and it was three taps
    // deep. Two references now: the bar button and the sheet row.
    const model = readUi("ControlsRowModel.ts");
    expect((model.match(/winConditions\.menuItem/g) ?? []).length).toBeGreaterThan(1);
  });
});

describe("how much the HUD is allowed to say at once", () => {
  /** Surfaces that persist during play, as opposed to modals and overlays. */
  function bottomStackSurfaces(): string[] {
    const src = read("GameScreen.tsx");
    // The canvas stack: PlayLayout's `bottom`, up to the full-screen layers.
    const stack = src.slice(src.indexOf("bottom={"), src.indexOf("over={"));
    return [...stack.matchAll(/<([A-Z][A-Za-z]+)\b/g)]
      .map(m => m[1])
      .filter(n => /Bar$/.test(n));
  }

  /**
   * The bars that can be on screen AT ONCE.
   *
   * The count above is every bar mentioned in the stack, and it overstates the
   * layout: GameMessageBar, ShipEarlyBar and AbilityCountdownBar share ONE
   * reserved lane, gated on a single `contextLane` value, so at most one of
   * them is ever drawn. The wrapper holds its height whether or not that lane
   * is in use, which is what stopped the bottom of the screen moving in the
   * first place - so the three of them cost one row, not three.
   *
   * This is the number the original complaint was about ("five separately
   * positioned bars"), and it is the one worth a ceiling.
   */
  const CONTEXT_LANE_BARS = ["GameMessageBar", "ShipEarlyBar", "AbilityCountdownBar"];
  /**
   * The toolbox row (TOOLBOX_PLAN.md) STANDS IN for the fence slots and the
   * ability bar on a map that hands out a toolbox, and is never drawn beside
   * them (GameScreen gates all three on the one `toolbox` value), so it adds a
   * name to the stack and no row to the screen.
   */
  const STANDS_IN_FOR: Record<string, string[]> = { ToolboxBar: ["FenceSlotBar", "AbilityBar"] };
  function simultaneousBars(): string[] {
    const bars = bottomStackSurfaces();
    const shared = bars.filter(b => CONTEXT_LANE_BARS.includes(b));
    const own = bars.filter(b => !CONTEXT_LANE_BARS.includes(b))
      .filter(b => !(STANDS_IN_FOR[b] && STANDS_IN_FOR[b].every(other => bars.includes(other))));
    return [...own, ...(shared.length ? ["<contextLane>"] : [])];
  }

  it("keeps the bottom stack inside its budget", () => {
    // Five stacked bars was the reported state; each was positioned
    // independently, so the layout shifted under the thumb whenever one
    // appeared. The ceiling sits just above the count so that adding another is
    // a decision someone has to make on purpose.
    //
    // FenceSlotBar was that decision (FENCE_TYPES_PLAN.md step 2), taken
    // deliberately and with the ceiling raised to say so. It earns a permanent
    // row because it is not a readout: it is what the next cut will be, and it
    // has to be reachable in the same reach as the cut itself. It draws its
    // empty slots rather than hiding them, and appears only once a special type
    // is owned, which is decided between maps: neither moves a board in play,
    // which is the failure this whole budget exists to stop.
    //
    // ToolboxBar is the next such decision (TOOLBOX_PLAN.md): one row of the
    // map's tools with their counts, in PLACE of the two bars above on a map
    // that hands out a toolbox. It raises this count by one name and the
    // screen by nothing, which the test below holds.
    const bars = bottomStackSurfaces();
    expect(bars.length, `bottom stack: ${bars.join(", ")}`).toBeLessThanOrEqual(7);
  });

  it("keeps the number that can be on screen at once lower still", () => {
    // The count that matches what a player actually sees. Three of the six
    // share one lane, so the real stack is the fence slots, the abilities, one
    // context row and the push exit.
    const at = simultaneousBars();
    expect(at.length, `at once: ${at.join(", ")}`).toBeLessThanOrEqual(4);
  });

  it("keeps the shared lane shared", () => {
    // The budget above is only honest while those three really are exclusive.
    // If one of them ever gets its own row, the count it was excused from goes
    // back up and this says so.
    const src = read("GameScreen.tsx");
    for (const bar of CONTEXT_LANE_BARS) {
      const idx = src.indexOf(`<${bar}`);
      if (idx < 0) continue;
      const before = src.slice(Math.max(0, idx - 400), idx);
      expect(before, `${bar} left the shared context lane and now has a row of its own`)
        .toMatch(/contextLane === /);
    }
  });

  it("still has the bars that carry real information", () => {
    // A budget is trivially satisfied by deleting things. These have to survive
    // it - the push exit especially, which was reported missing while it was on
    // screen and was made loud on purpose.
    const src = read("GameScreen.tsx");
    for (const bar of ["AbilityBar", "PushExitBar", "GameMessageBar"]) {
      expect(src, `${bar} was dropped rather than consolidated`).toContain(`<${bar}`);
    }
  });
});

describe("what the status bar is allowed to carry", () => {
  it("reserves no space for controls that no longer live there", () => {
    // Row 1 was padded 88px on the left to clear the floating menu and pause
    // buttons. Those moved to the thumb zone in phase 1, so the padding became
    // dead width on the narrowest screen the game supports.
    expect(readUi("GameTopBar.tsx"), "the bar still reserves room for the old floating cluster")
      .not.toContain("pl-[88px]");
  });

  it("keeps a between-run currency off a map-state bar", () => {
    // Certificate hours are earned across runs and spent in a store. They are
    // not map state, and the Specs panel already renders them in full, so the
    // permanent bar is the one place they do not need to be.
    const bar = readUi("GameTopBar.tsx");
    const rowOne = bar.slice(bar.indexOf("Row 1"), bar.indexOf("Row 2"));
    expect(rowOne, "certificate hours are back on the permanent bar")
      .not.toMatch(/<Hexagon/);
  });

  it("did not delete them on the way out", () => {
    // The relocation is only legitimate because the destination exists. A
    // budget met by dropping information is not a tidier HUD, it is a smaller
    // game.
    expect(readUi("TopBarDetailsPanel.tsx")).toContain("certificateProgress");
  });

  it("leaves the map's own numbers alone", () => {
    // Cuts, space and locks are what the map is about. They stay on the bar
    // whatever else moves.
    const bar = readUi("GameTopBar.tsx");
    for (const kept of ["cutsUsed", "spaceRemaining", "lockedBalls"]) {
      expect(bar, `${kept} was moved off the status bar`).toContain(kept);
    }
  });
});

describe("controls do not leak back into the status band", () => {
  it("keeps the Specs button out of the top bar", () => {
    // It was a full-width row there, costing 44px of the band to duplicate four
    // affordances that already existed: swipe down, tap either row, and the
    // chevron. It was also a control living in the status band, which is the
    // one thing the band is not for.
    const bar = readUi("GameTopBar.tsx");
    expect(bar, "the Specs button is back in the status band")
      .not.toMatch(/aria-label=\{t\('topBar\.specs'\)\}/);
  });

  it("puts it in the control row instead, not nowhere", () => {
    // Removing a button is not the same as moving one. The panel it opens is
    // the game's whole reference surface.
    const model = readUi("ControlsRowModel.ts");
    expect(model, "Specs was deleted rather than relocated").toMatch(/id: "specs"/);
    expect(model, "Specs lost its words").toContain('label: { key: "topBar.specs" }');
    expect(model, "the unread badge did not come with it").toContain("manualUnread");
  });

  it("leaves the shortcuts that cost no space", () => {
    // Tapping either row and swiping down still open Specs. They were never the
    // problem: they take no room at all. Only the button that claimed a row did.
    const bar = readUi("GameTopBar.tsx");
    // Both rows sit in one gesture surface, which taps and swipes to Specs.
    expect(bar, "the row taps went with the button").toContain("useTapOrSwipeDown(onExpand)");
    expect(bar, "the rows left the gesture surface").toMatch(/Rows 1 and 2 share one gesture surface/);
    expect(bar, "the there-is-more-here hint went too").toContain("ChevronDown");
  });
});

describe("the fence slot row", () => {
  it("is drawn and counted only once a special fence type is owned", async () => {
    const { bottomStackHeight, HUD } = await import("@/ui/game/hudMetrics");
    const base = { mapComplete: false, hasAbilities: false, pushExit: false };
    expect(bottomStackHeight({ ...base, hasFenceTypes: true }) - bottomStackHeight({ ...base, hasFenceTypes: false }))
      .toBe(HUD.fenceRow);
    expect(bottomStackHeight({ ...base, mapComplete: true, hasFenceTypes: true }))
      .toBe(bottomStackHeight({ ...base, mapComplete: true, hasFenceTypes: false }));
    const src = read("GameScreen.tsx");
    expect(src).toContain("{!mapComplete && !toolbox && ownsSpecialFence && (\n                  <FenceSlotBar");
    expect(src).toContain("hasFenceTypes: toolbox ? true : ownsSpecialFence");
    // And the toolbox row takes that same row when it stands in for the slots.
    expect(src).toContain("{!mapComplete && toolbox && (\n                  <ToolboxBar");
  });
});
