# MAP_BRIEF_PLAN.md

The map's brief in pictures: the ticket at map start, drawn instead of
written, so the game can be played by someone who would rather not read.
Asked for by the owner on 2026-12-08 ("each map had its instructions in
images instead; the text could still be available if they want it"), with
two rules added on seeing the first mock-up: show only what wins, nothing
about losing, and show the expected action itself, "such as a ball breaking
a brick". Status: **built** (the modal, the loops, the Map Builder editor,
the gallery; the between-map stage still names the next map in words).

## What a brief is

Three panels and a number:

| Panel | What it shows | Where it comes from |
|---|---|---|
| **DO THIS** | the action the map wants, as a short loop: a ball into a glass brick that shatters; three hits on an amber slab; a slip past the sliding patrol into the vault; a bumper's kick into a slab; through the shell and onto the core; one hit on the bomb brick; a fence shutting a ball into a nook | `brief.action` in map.yml |
| **GOAL** | what the win counts, with the map's numbers over a glyph: glass bricks with the spare ones dimmed, slabs with their pips, a lock, the share of the board to claim | the win spec's `require` clauses, counted against the board |
| **HOW** | the fence that gets you there: fence the board down, fence in behind the door, shut the ball in with the slab, fence it in with the thing to break, the one-fence nook | `brief.how` in map.yml |
| the clock | seconds, as a number beside a clock | `timeLimit` |

The loops are generic: one per action, shared by every map that asks for it,
with the map's own counts laid over the goal panel. Nothing is drawn per map,
so a retuned count or a moved brick cannot outdate a brief. A map that says
no `brief:` gets one guessed from its board (`briefOf`: a boss is a core, a
bomb is the thing to hit, a patrol before bricks is a door, bumpers kick,
slabs crack, bricks break, else the lock).

## Where the words went

Nowhere. The premise, the acceptance criteria and the explainer cards keep
their text; none of it shows by default.

- **READ IT** turns the card into the map's ticket (`AcceptanceTicket`,
  premise and criteria as before), with **PICTURES** to turn it back.
- **Hold a panel** (the game's standard gesture, 450 ms) and that panel's one
  sentence shows alone: `brief.action.*`, `brief.how.*`, or the goal's figure.
- The Specs panel keeps everything, as it did.

## Where it shows

- At the start of every map but a boss's (the boss has its own intro card),
  as the first card in GameScreen's explainer queue: the game is paused
  behind it, "tap anywhere to start" closes it.
- When the goals in the top bar, or "How to win" in the menu, are tapped: the
  same card, in place of the criteria modal it replaces.
- In Admin's screen gallery: `MapBrief-bricks` (map 2), `MapBrief-door`
  (map 7) and `MapBrief-words` (the ticket side), so every loop can be
  looked at without playing to it.
- The Map Builder's Level panel edits `brief.action` and `brief.how`; blank
  means guessed from the board.

## Files

- `src/ui/game/mapBriefModel.ts`: the goals from a win spec, the guess from a
  board, the loops' periods and the moments they hit (`ACTION_HITS`), the
  words' keys.
- `src/ui/game/mapBriefScenes.ts`: the drawings, as Pixi Graphics in a
  logical box the panel scales: `drawAction(g, action, phase)`,
  `drawHow`, `drawGoal`.
- `src/ui/game/MapBrief.tsx`: the card and the modal; the loop is redrawn on
  the UI ticker.
- `src/i18n/locales/*.json` under `brief`.
- `src/test/mapBrief.test.ts`.

## Open

- The between-map stage (the tree's "next map" line) still names the next map
  in words; the brief could stand there too, before the player presses on.
- A new action needs a loop drawn in `mapBriefScenes.ts` and a sentence in
  four languages; the test holds the ladder's briefs to the objects they
  name, so a map cannot claim a door it does not have.
