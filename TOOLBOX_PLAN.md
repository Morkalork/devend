# The toolbox

The plan for the toolbox: the row below the board, where the ability bar and
the fence-slot bar stand today, becomes one row of at most four tools the
MAP hands out, each with a count. Fences and abilities are both tools. When
every count is at zero and the map is not won, the player is out of moves.
Proposed 2026-12-10; not built.

## Why

Today a fence is unlimited and a special fence is a thing you own and might
test (FENCE_TYPES_PLAN.md chose "unlimited once owned, builds slower"
precisely so the bar would not be a meter to hoard). Par (`expectedCuts`)
only scales the pay. The result is that no map can say "these four Flare
fences are why this board is shaped like this", because the player brings
whatever they own and draws as many as they like.

The toolbox turns the fences into the map's statement, as the guests turned
the balls into it (GUEST_BALLS_PLAN.md). A map that hands out two standard
fences and four Flares is telling the player that speed is the answer here,
and the count is the puzzle's budget, read at a glance, counting down.

## The rule

- **A map hands out at most four tool types** (`toolbox:` in map.yml, a
  design decision: four tiles read on a phone and four is a hand). Each has
  a count. The standard fence is a tool like the others, with a count, and
  a map may hand out none of it.
- **A tool is a fence type or an ability**, from the catalogues that exist
  (`fences.yml`, `abilities.yml`). A fence tool is a mode with a count: the
  selected tile is what the next cut draws, and a completed cut spends one.
  An ability tool fires on tap and spends one. A fence a ball destroys while
  it grows is not spent (today's budget rule: only a completed partition
  counts).
- **At zero of everything, with the map not won, the player is out:** a
  life lost and the map restarted, as `fenceBudget` does today. A tile at
  zero stays on the row, greyed, so the player sees what they used up.
- **Par goes.** `expectedCuts` stops being shown and stops scaling the pay.
  The clock, the counts and the goal are the whole difficulty. Pay is the
  locks and the bricks, as the tree made it; "tools left" can be a small
  bonus later if the pay needs a reason to be tidy, but it is not part of
  the first build.
- **The tree stops selling fence types and ability retainers.** What the
  map hands out is the map's. The tree's fences branch keeps build speed,
  fences at once and the payoff rungs (Afterburner on Flare and the like),
  which make the map's tools better in the player's hands without changing
  which tools they are. Whether a tree node may add one to a count ("one
  more of everything the map gives") is an open decision below.
- **The brief shows the toolbox.** The HOW panel already draws a fence; it
  draws the map's tools with their counts, so the plan is visible before the
  clock starts.

## The row

One row, `HUD.fenceRow` tall, in the place of both bars. Up to four tiles,
each: the tool's icon or fence swatch, its name small, its count large,
counting down. A fence tile shows selection (the house ring); an ability
tile shows nothing but its count and lights while armed, as the ability
button does. Hold a tile for its explainer (the house gesture, with the
cards that exist: `FenceTypeInfoModal`, `AbilityInfoModal`). The row is
always drawn, even for a map with one tool: the count is the point.

The counters that live in the play region today (freeze taps, derails,
bands, the fence budget chip in `overlayModel.ts`) fold into tiles where they
are tools (the budget chip goes, the row is the budget) and stay as chips
where they are not (a freeze tap is a hand, not a tool, unless a map hands
it out as one).

## Authoring

```yaml
toolbox:
  - tool: standard
    count: 2
  - tool: flare
    count: 4
  - tool: freezeAll
    count: 1
```

- At most four entries; the Map Builder refuses a fifth. Each `tool` is an
  id from `fences.yml` or `abilities.yml` (the two catalogues are the
  pickers, never a list).
- A map without a `toolbox:` is read as today: unlimited standard fence,
  the owned specials, no budget. That is what every map is until it is
  retuned, so nothing breaks the day the field lands.
- `fenceBudget` and `expectedCuts` are retired once the ladder is retuned;
  until then a map with a `toolbox:` ignores both.

## The maps

Every ladder map gets a toolbox, retuned one at a time against the card
(MAP_DESIGN_CARD.md): the premise says which tool and why, the count is the
budget, two answers stay possible. The first pass gives each map its par
plus two in standard fences and nothing else, so the feel is the countdown
alone; the second pass hands out the special that the map was built around
(Ice on the bumper map, Flare where a slab wants a fast ball, Tripwire where
the clock is the whole problem, the Payload map two standard fences and a
Freeze All). The guest maps are retuned with the rest.

## The bots

The six players (BOT_PLAYERS.md) fence on a timer and never choose a tool,
so they are blind to all of this; they would lose every toolbox map by
running out, as they did on map 12. They are rebuilt rather than patched:

- The policy reads the toolbox, spends the standard fence where it spends
  fences today, and holds the last one until a cut closes a pocket.
- Each special gets one rule the policy can follow (Ice beside a fast ball,
  Flare in front of a slab, Tripwire when the clock is under a third, an
  ability when its trigger is on the board: Freeze All with two balls near
  a growing fence, Magnet with a lock one ball short).
- The archetypes keep their builds; the sweep's checklist keeps its four
  targets, and the first readings will miss them until the ladder is
  retuned, which is the point of measuring.

## Admin

- The Map Builder gets a toolbox editor: four rows of a picker over both
  catalogues and a count; the fifth row is refused.
- The Playground gets a toolbox override (the map's own, none, or an
  authored set), so any tool can be dealt to any map.
- `adminCoverage.test.ts` pins the editor, the override and that the
  pickers read the catalogues.
- The gallery shows the row full, with a tile at zero, and the brief with a
  toolbox.

## Build order

1. **The field and the row.** `toolbox` on `LevelConfig`, the counts in the
   game state, the row in place of the two bars when a map has one, the
   out-of-tools failure through `fenceBudgetOutcome`'s path, the Map Builder
   editor and the Playground override, the gallery. Maps without a toolbox
   play as today. Tests: the counts, the failure, the bars' swap.
2. **The brief and the words.** The HOW panel draws the toolbox; the
   explainers and the locales.
3. **The first retune.** Standard fences only, par plus two, every ladder
   map; the bot taught to count; the sweep read and the counts moved.
4. **The specials.** Each map hands out the special it was built around;
   the tree's fence-type nodes and ability retainers retired; the sweep
   again.
5. **Par retired.** `expectedCuts` and `fenceBudget` dropped from the ladder
   and the scoring, the top bar's scissors gone.

Step 1 is a day's work and changes nothing for a map that does not opt in.
Steps 3 and 4 are the tuning, and they are where the time goes.

## Build record

**Step 1 (2026-12-10).** `toolbox` on `LevelConfig` (`ToolboxEntry`:
tool, count); `src/lib/toolbox.ts` reads it against both catalogues
(`resolveToolbox`: unknown ids dropped, a repeated id kept once, capped at
four, counts floored at zero), spends it (`spendTool`), picks the next
fence (`nextFence`), refills it (`refillToolbox`) and knows when it is
empty (`toolboxExhausted`). `game.toolbox` is set at map start and
refilled on a restart (GameCanvas, headlessGame). A completed cut spends
its fence type in `applyCutFn`, moves the selection on when that type runs
out, and treats every count at zero as the last budgeted fence completing,
with the budget's own outcomes (fail, or bank mid-push): the failure kind
is `outOfTools`. The cut command refuses to start a fence when no fence
tool is left (`noFenceLeft`, a message with words), and draws a fence the
toolbox still has whatever a stale selection named; `selectFence` refuses
a used-up tool. An ability command fires only by count on a toolbox map,
is spent by the command on both devices (never from the run's bank), and
the last tool going is out of moves. The ticket's fail row names the
tools' total. `ToolboxBar` stands in for both bars on a toolbox map: one
row, a tile per tool with the fence's stripe or the ability's glyph, its
name and its count large, lit when selected or armed, greyed at zero, the
house hold for the two explainers that exist. The Map Builder has the
editor (both catalogues, a count, a fifth refused, problems named), which
is the Playground's editor too; the gallery shows the row full and spent.
Tests: `toolbox.test.ts`, `adminCoverage.test.ts`. A map without a
toolbox is untouched, which `toolbox.test.ts` also pins.

**Step 2 (2026-12-10).** The brief's HOW panel becomes TOOLS on a toolbox
map: a tile per tool in its colour with its count, and behind a hold the
list of tools and the rule in words, in all four languages. Gallery:
`MapBrief-toolbox`.

**Step 3 (2026-12-10).** Every ladder map hands out standard fences and
nothing else, its par plus two to start (map 12 keeps the seven its premise
names, in place of its old `fenceBudget`). The bot counts (BOT_PLAYERS.md,
"The toolbox"): on a toolbox map it takes the safe cut that claims the most,
never claims a side with a standing breakable on it, and holds its last
fence until the clock's last fifth. Swept at par plus two (six players,
20 runs, practice, par +60), Casual won 1: 100%, 2: 33%, 3: 52%, 4: 28%,
5: 50%, 6: 54%, 7: 62%, 8: 87%, 9: 33%, 10: 55%, 11: 66%, 12: 100%, out of
tools the top loss nearly everywhere, so the counts moved: maps 2, 4 and 9
to par plus three, map 8 to par plus one. Swept again: Casual 1: 100%,
2: 55%, 3: 43%, 4: 30%, 5: 44%, 6: 68%, 7: 66%, 8: 59%, 9: 30%, 10: 60%,
11: 66%, 12: 100%; maps won per player 9.9 to 11.9 of 12 (from 7.3 to 8.6
before the bot counted). Maps 2 and 8 now meet the band. Maps 4 and 9 did
not move with the extra fence (out of tools 56% and 96% of their losses):
the counting bot wastes fences on those two boards, so their counts wait
for step 4, where each gets its special and the sweep reads them again,
rather than drifting to par plus four to suit the bot. Map 3's miss is the
clock (timeUp 75%), not the toolbox, and map 12 reads 100% because the bot
locks the board without the trail. A map's "usually cleared with fences"
pin in `brickLadder.test.ts` dropped to the measured 12 of 16 with seven.

**Step 4 (2026-12-10).** Each ladder map hands out the special it was built
around, beside its standard fences: map 2 two Tripwires (the clock), map 3
two Flares and map 4 three (the slabs), map 5 two Freeze Alls (the
incidents), map 6 two Magnets (the bombs), map 7 two Tripwires (the cut
behind the door), map 8 two Ice fences (the bumpers), map 9 two Guardrails
and a Freeze All (both sides at once), map 10 a Freeze All (the Payload's
pocket), map 11 two Flares (the Plow's lost steps); maps 1 and 12 standard
only. The tree sells no fence type any more: the seven `grantsFenceType`
nodes and Hot Reload are gone from `tree.yml`, the payoff rungs stay as the
roots of their families (Crash Barrier then Tensioned Wire; Afterburner),
and no node grants an ability (the tree never did). The archetypes lost
their fence orders with it. The bot has one rule a tool (BOT_PLAYERS.md,
"The specials": Tripwire under a third of the clock, Ice beside a fast ball,
Guardrail for a close cut, Flare in a slab's room, Freeze All when a ball is
about to break a growing fence, Magnet onto a bomb when no ball has been
near a breakable for three seconds; `toolboxSpecials.test.ts`).

Swept (six players, 20 runs, practice, par +60), Casual won 1: 100%,
2: 50%, 3: 73%, 4: 63%, 5: 29%, 6: 71%, 7: 53%, 8: 40%, 9: 35%, 10: 70%,
11: 64%, 12: 100%: the specials put maps 3, 4, 6, 7, 10 and 11 in the band
that standard fences alone had not. Maps 5, 8 and 9 got one more standard
fence (seven, four and six). Swept again: 1: 100%, 2: 50%, 3: 73%, 4: 63%,
5: 39%, 6: 71%, 7: 62%, 8: 53%, 9: 30%, 10: 100%, 11: 80%, 12: 100%; maps
won per player 10.1 to 11.8 of 12, Casual 11.1. Map 5 is in the boss band
and map 8 in the band; map 9 stays short (its losses now split between out
of tools and the clock: one ball has to cross the door, and the counting bot
does not aim for it). Maps 10 and 12 read 100% because the bot locks the
board without the guest's tactic; read them by hand. A read at 20 runs moves
by ten to thirty points between sweeps on the same map (map 10 read 70%
and 100% with nothing changed on it), so a band miss of a few points is not
a reason to move a count.

**Step 5 (2026-12-10).** Par is retired from the ladder: no map in `map.yml`
carries `expectedCuts` (or `fenceBudget`, gone since step 3), and "no par" is
a state the game knows. `LevelConfig.expectedCuts` is optional; where it is
absent `effectivePar` is null whatever Padded Estimate adds, the scoring's
fence multiplier is 1 and Thrift banks nothing (the pay is the locks, the
bricks and the board: twelve fences pay what two do), the ticket has no
budget row and the details panel no scissors card, the results screen counts
the fences against nothing and draws no under- or over-par line, the debrief
boxes no fences, an `underPar` clause is a Map Builder problem and an
`underPar` objective is never dealt. The Map Builder's par field can be left
blank (blank is none; a new map starts with none), the loader no longer
demands one, the Playground's base map and the map tuning modal lose the
field where there is no par, and the scoring preview says so instead of
tabulating scenarios. The archive's 45 maps keep their pars and the
Playground plays them with the old bonus and penalty, as does the onboarding
map (a map in code, before the ladder, scored for its one lesson). The bot's
sweep passes par +60 to nothing now; its pay readings drop by Thrift's share
(about five hours a map) and are not comparable with step 4's.
Gallery: `LevelCompleteOverlay-noPar`. Tests: `parRetired.test.ts`.

## Open decisions (the owner's)

- **May the tree add to a count?** Decided yes (the owner, 2026-12-13):
  Contingency Budget, a Principal node in the fences branch, its own family
  (so it arrives by finishing another, never in the opening four), adds one
  to every tool the map hands out (`GameModifiers.toolboxExtraCount`,
  `lib/toolbox.ts` `bonusCount`). A tool the map gives none of stays at
  none, so the node never invents a tool; it buys slack, not a different
  map. It is read where the toolbox is dealt (the canvas, the bot), in the
  brief's TOOLS panel and the ticket's fail row, and the Playground has the
  knob. The Fence Engineer and Safe Hands want it. `toolboxBonus.test.ts`.
  Swept (six players, 20 runs, practice, no par): the Fence Engineer buys it
  in every run (after map 3 to 11), the Overtime Earner in 16 of 20, Safe
  Hands 13, Fleet 11, Casual 7, the Super Ball never (it buys no node);
  maps won per player 10.4 to 11.8 of 12 and Casual 57% of attempts, within
  a sweep's noise of step 4's read, so the node buys slack without moving
  the ladder's difficulty.
- **Does a lost life refill the toolbox?** Decided yes (the owner,
  2026-12-13), and it is what ships: a life lost bumps the session's
  `gameInstanceKey`, `Index.tsx` remounts the game on it, and the canvas
  deals the toolbox again from the map (`resolveToolbox`, the run's bonus
  included), every count full, the abilities too. The brief's rule says so
  now ("A lost life refills the toolbox", in all four languages), and
  `toolboxRefill.test.ts` holds the chain.
- **Pair Programming:** one toolbox shared, or one each? Shared keeps the
  map's statement one statement; each is simpler in lockstep. Undecided.
- **The standard fence at zero while specials remain:** allowed (the map
  may want you to finish with Flare) or always at least one standard?
  Allowed, I think; the count says so.
