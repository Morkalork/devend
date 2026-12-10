# Architecture

This document explains how the game is put together. Read it once before touching code — every section links to the files it describes.

## The game in one paragraph

Balls of Fire and Ice is a JezzBall-style arcade game. Balls bounce around a square board; the player draws *fences* (growing walls) to cut the board into regions. Regions without balls are captured. Capture enough of the board and the level is won. Between levels the player spends *overtime hours* (the score) in an upgrade shop; across runs they earn *Certificate Hours* to buy permanent bonuses in the Certificate Store. Beating the final level wins the run: it is banked and filed on the result screen. (Ascension, the loop back to level 1 at higher intensity, was removed: the plan is many more maps, replayability and meta progress instead.) Fences of a type with a hit budget *wear out*: each survives that many ball hits and then crumbles, re-merging the areas it separated, except fences bordering captured space, which never break (see [physics/breakFenceWall.ts](src/lib/physics/breakFenceWall.ts)).

## Tech stack

React 18 + TypeScript + Vite, Tailwind CSS, framer-motion for screen transitions. The game itself is **not** React — it runs on a raw `<canvas>` with an imperative game loop. React renders the chrome around it.

There is no backend. All persistence is `localStorage`; all game content is YAML files in [public/](public/) fetched at runtime.

## Directory map

```
src/
├── pages/Index.tsx          The only page. Switches between full-screen views.
├── components/
│   ├── game/                One file per screen/overlay (WelcomeScreen, GameScreen, …)
│   ├── admin/               Dev-only tools: map builder, modifier playground
│   └── ui/                  Generic primitives (tooltip, progress bar)
├── hooks/                   React state managers, one per subsystem (see below)
├── contexts/                AccentColorContext — level-based UI colour theme
├── lib/                     Pure game logic, no React:
│   ├── physics/             Ball movement, collisions, fence growth, cuts
│   ├── rendering/           three/ (the 3D board), sleek/ (the 2D layers), fallbackBoard.ts
│   ├── spaceGrid.ts         Authoritative grid model of captured space
│   ├── regionOwnership.ts   Invariant: every ball belongs to exactly one region
│   ├── polygon.ts           Geometry primitives
│   ├── initGame.ts          Builds the world from a level config
│   ├── scoreAxes.ts         The five Performance Review axes (the economy)
│   ├── lockCapacity.ts      A map's lock capacity, for the Delivery/Craft axes
│   └── scoring.ts           Score calculation + scoring-config.yml loader
├── types/                   Shared TypeScript types (one file per domain)
└── test/                    Vitest setup
public/
├── map.yml                  All levels (see public/README-modifiers.md)
├── upgrades.yml             Shop upgrades
├── offers.yml              Sprint Planning offers (the run-start draft: boons, Specialisations, gambles)
├── certificates.yml         Meta-progression certificates
├── achievements.yml         Achievements
├── colors.yml               Accent colour per level range
├── game-config.yml          Global tuning (opacity, fence speed curve)
├── scoring-config.yml       Scoring bonuses/multipliers
└── README-modifiers.md      Reference for every YAML field and modifier key
```

## Screen flow

`Index.tsx` renders exactly one screen at a time, chosen by [useScreenNavigation](src/hooks/useScreenNavigation.ts) (a simple state machine over the `GameScreen` union in [types/game.ts](src/types/game.ts)):

```
welcome ──► runDraft ──► [chainPick] ──► game ──► (LevelCompleteOverlay) ──► upgradeShop ──► game … ──► result
   │      (Sprint Planning)                │ (final level: the run is won) ▲                              │
   │                       │                               │ (ContinuePrompt on death,    │
   │                       │                               └─ spend a Continue to retry)  │
   │                       └──────────────────────────────────────────────► result         │
   ├──► tutorial / options / achievements / certificateStore ◄───────────────────────────┘
   └──► admin ──► mapBuilder / animationTest        (dev builds only)
```

A fresh run visits **runDraft** ("Sprint Planning", [SPRINT_PLANNING_PLAN.md](SPRINT_PLANNING_PLAN.md)) first, once the `sprintPlanning` feature is unlocked (clearing level 3) or Tenure is owed: three cards from [offers.yml](public/offers.yml), one per pool, dealt and resolved by [sprintOffers.ts](src/lib/sprintOffers.ts). A **boon** is small and mostly helps the first maps; a **Specialisation** (one per archetype tag, handed out nowhere else) leans the store toward its tag (`ShopLean`: shelf weights, a guaranteed slot, a count toward the set) and carries a signature rule ([offerPerks.ts](src/lib/offerPerks.ts)); a **gamble** charges a price for a prize of upgrades, with a 1-in-20 jackpot. When the previous run earned **Tenure** (issue #75), its chain is the boon card, so taking it means passing on the other two. An offer whose prize is a choice (Pick a Junior, Headhunted) continues to **chainPick** before the map. The Daily deals from its seed and never offers Tenure; a pair run and the debug jump skip the draft. The taken offer rides the modifier pipeline as an `offer` source and is saved as `takenOfferId`. It replaced the curse + blessing loadouts. On running out of lives, the **ContinuePrompt** overlay offers a per-run revive (`continuesRemaining`): spend one to retry the current level with score + upgrades intact, or end the run. The `?level=` debug jump skipped the draft too.

All run state (score, lives, owned upgrades, current level) lives in [useGameSession](src/hooks/useGameSession.ts), which composes the smaller managers below and is created once in `Index.tsx`.

## The hooks layer

Each hook owns one subsystem; most load a YAML file and/or persist to localStorage.

| Hook | Owns | Config file | localStorage key |
|---|---|---|---|
| [useGameSession](src/hooks/useGameSession.ts) | run state, orchestration | — | — |
| [useScreenNavigation](src/hooks/useScreenNavigation.ts) | visible screen | — | — |
| [useLevelManager](src/hooks/useLevelManager.ts) | level sequence | `map.yml` | — |
| [useUpgradeManager](src/hooks/useUpgradeManager.ts) | upgrade catalogue | `upgrades.yml` | — |
| [sprintOffers](src/lib/sprintOffers.ts) | Sprint Planning offers, the deal, prizes, the shop lean | `offers.yml` | — |
| [useActiveModifiers](src/hooks/useActiveModifiers.ts) | **GameModifiers pipeline** | — | — |
| [useCertificateManager](src/hooks/useCertificateManager.ts) | certificates, Certificate Hours | `certificates.yml` | `jezzball_certs_v1` |
| [useAchievementManager](src/hooks/useAchievementManager.ts) | achievements + bonuses | `achievements.yml` | `jezzball_achievements_v1` |
| [useMetaProgression](src/hooks/useMetaProgression.ts) | lifetime stats, super-upgrade unlocks, encountered ball types | — | `jezzball_meta_stats`, `jezzball_unlock_state` |
| [useTutorialManager](src/hooks/useTutorialManager.ts) | one-time tutorial flags | — | `tutorials_seen_v1` |
| [useCheckpointSnapshots](src/hooks/useCheckpointSnapshots.ts) | level snapshots | — | `jezzball_checkpoints_v2` |
| [useColorProgression](src/hooks/useColorProgression.ts) | accent colour per level | `colors.yml` | — |
| [useGameConfig](src/hooks/useGameConfig.ts) | global tuning values | `game-config.yml` | — |
| [useGameInput](src/hooks/useGameInput.ts) | pointer → fence cuts (canvas-level) | — | — |
| [useGameLoop](src/hooks/useGameLoop.ts) | the rAF loop factory (canvas-level) | — | — |

**Renaming or removing a localStorage key loses player data.** If you must rename, read the old key as a fallback — see `loadPersistence()` in `useCertificateManager.ts` for the pattern.

## The modifier pipeline

Everything that changes gameplay numbers flows through one structure: **`GameModifiers`** ([useActiveModifiers.ts](src/hooks/useActiveModifiers.ts)). Three sources feed it:

```
owned upgrades (this run)        → useActiveModifiers(upgrades, ownedIds, extraBonuses)
achievement bonuses (permanent)  ─┐
certificate bonuses (permanent)  ─┼→ mergeBonuses() → extraBonuses
Sprint Planning offer (this run) ─┘
```

The merged `GameModifiers` object is passed as a prop into `GameScreen` → `GameCanvas` and read by the physics code. Multiplicative keys (listed in `MULTIPLICATIVE_KEYS`) stack by multiplication, the rest by addition. The key names are a public contract: YAML files reference them as strings, so renaming a key means updating `upgrades.yml`, `certificates.yml`, `achievements.yml` and [public/README-modifiers.md](public/README-modifiers.md) together.

## Inside the game board

[GameCanvas.tsx](src/components/game/GameCanvas.tsx) is the React/imperative boundary. Understand this and you understand the game:

- **State**: one big mutable object, `CanvasGameState` ([types/gameState.ts](src/types/gameState.ts)), held in a ref. It is *never* set via setState — the loop mutates it directly. React state exists only for UI-visible values (lives, cut count, screen flash).
- **Loop**: [useGameLoop.ts](src/hooks/useGameLoop.ts) runs fixed-timestep physics at 120 Hz with render interpolation, all inside `requestAnimationFrame`.
- **Coordinates**: gameplay runs in a 900×900 *world unit* space ([boardConstants.ts](src/lib/boardConstants.ts)); rendering scales world → screen via `boardRect`.
- **Space**: captured vs playable area is tracked by an explicit grid, [spaceGrid.ts](src/lib/spaceGrid.ts) — the authoritative source for "how much board is left".
- **Regions**: the playable area is a set of polygons ([types/game.ts](src/types/game.ts) `Region`). Core invariant, enforced by [regionOwnership.ts](src/lib/regionOwnership.ts): every ball belongs to exactly one region at all times.
- **A cut**: pointer input ([useGameInput.ts](src/hooks/useGameInput.ts)) starts a `GrowingWall`; [physics/updateFenceWall.ts](src/lib/physics/updateFenceWall.ts) grows it; when complete, [physics/applyCut.ts](src/lib/physics/applyCut.ts) splits the region, captures ball-free parts, locks lone balls and awards score.
- **Rendering**: GameCanvas drives one `BoardRenderer` ([rendering/boardRenderer.ts](src/lib/rendering/boardRenderer.ts)) per board, dynamically imported, chosen by a device setting with an Admin control ([rendering/render3dSettings.ts](src/lib/rendering/render3dSettings.ts)). Renderers only READ the game state; anything they remember between frames (a ball's roll, a shard in flight) lives in the renderer, so lockstep never sees it.
  - **The 3D board (default)**: [rendering/three/ThreeRenderer.ts](src/lib/rendering/three/ThreeRenderer.ts), three.js on WebGL2, seen from straight above ([RENDER_3D_PLAN.md](RENDER_3D_PLAN.md)). Floor, extruded walls and obstacles, rolling sphere balls, and real lights with shadow maps: the monitor, the lamp, a pool light per ball, flashes and explosions. It shares ONE WebGL context with the sleek renderer, which it runs as its flat layers: sleek draws the board's marks under a flat light into a surface texture that every 3D surface samples at its own world (x, y), and composites the lit 3D frame (shown as a sprite) under everything that sits on top - coronas, rings, labels, effects. The floor maps onto exactly the 2D board's pixels ([three/floorCamera.ts](src/lib/rendering/three/floorCamera.ts)), so input and `boardRect` are unchanged.
  - **The sleek 2D renderer**: [rendering/sleek/SleekRenderer.ts](src/lib/rendering/sleek/SleekRenderer.ts), PixiJS v8, ~30 layers with a hand-built light model ([sleek/light.ts](src/lib/rendering/sleek/light.ts)). The fallback when the 3D board will not start, and the 2D choice in Admin.
  - **The emergency board**: [rendering/fallbackBoard.ts](src/lib/rendering/fallbackBoard.ts), flat Canvas 2D, only when WebGL itself fails. The chain is 3D, then sleek, then this, each on a fresh canvas.

React callbacks the physics needs (setters, game-over handling) are bundled in `GameCallbacks` ([physics/gameCallbacks.ts](src/lib/physics/gameCallbacks.ts)) so lib code stays React-free.

## Cookbook

**Add a level** — add an entry to [public/map.yml](public/map.yml) (field reference in [public/README-modifiers.md](public/README-modifiers.md)), or use the visual Map Builder: run `npm run dev`, Welcome → Admin → Map Builder. In dev it saves straight back to `map.yml` through a Vite middleware (see `mapApiPlugin` in [vite.config.ts](vite.config.ts)).

**Make a map procedural (issue #53)** — instead of (or alongside) fixed `entities`, give a level a `slots` block ([types/level.ts](src/types/level.ts) `EntitySlot`). Each slot rolls `chance`, emits `count` entities, and picks one weighted `candidate`; any numeric candidate field may be a `[min, max]` range. [mapSlots.ts](src/lib/mapSlots.ts) `resolveSlots` resolves them through `getRunRng('slots:'+id)`, so the board varies every normal run and is identical for everyone on a Daily seed. Slots resolve **only** from level `PROCEDURAL_MIN_LEVEL` (11) up — L1-10 stay authored/fixed for the teaching cadence. A coverage/centre viability guard re-rolls a few times and falls back to authored-only, so a bad range combo can never ship an unplayable board. (level-12 and level-14 are the reference conversions.)

**Add a map mutator (issue #54)** — a per-map environmental modifier rolled once per eligible map (level 11+) from the run seed. Add an entry to [public/mapMutators.yml](public/mapMutators.yml) (`id`, `name`, `description`, `clarify?`, `behavior`, optional `minLevel`/`maxLevel`/`weight`/`params`/`overtimePremium`). Reusing an existing `behavior` (`crunch`, `overclock`, `gravity`) needs no code. A brand-new behavior needs a case in [mapMutators.ts](src/lib/mapMutators.ts) `mutatorSpeedFactor`/`resolveMutator` and its application seam: ball/mover speed rides `game.creepFactor` (folded in [useGameLoop.ts](src/hooks/useGameLoop.ts)) and `updateMovers`; positional effects go in [updateBall.ts](src/lib/physics/updateBall.ts). A positional effect must be **legible**: the `conveyor` behaviour (a steady invisible current) was removed because a force acting on every ball all map with nothing on screen to show it reads as the map being broken, and this game's skill is predicting where a ball will be. Any `overtimePremium` is hazard pay: it rides outside the five axes via `flatBonus` in [applyCut.ts](src/lib/physics/applyCut.ts), so it is owed whatever route the run took. The chip + hold-to-clarify live in [GameTopBar.tsx](src/components/game/GameTopBar.tsx); the roll is a `useMemo` in [GameScreen.tsx](src/components/game/GameScreen.tsx). `noneWeight` leaves some maps vanilla.

**Add a boss map (issue #56)** — give a level (10/20/30/40) a `boss` block ([types/level.ts](src/types/level.ts) `BossConfig`): `name`, `intro`, a mandatory `objective` (a #55 `MapObjective`), optional forced `mutator` (#54), `creepFromStart`, `phases`, and a `bossBall`. The objective is a **hard win gate**: `isBossGateSatisfied` in [applyCut.ts](src/lib/physics/applyCut.ts) blocks `evaluateWinConditions` until it is met (the deadline `timeLimit` is the fail state). The **boss ball** ("Release Candidate") spawns in `initGame` (big/fast/red, `isBoss`+`bossHp`); trapping it is a HIT, not a lock: `checkBallWonState` intercepts (`bossTrapIsDamage`/`escalateBoss`/`breakBossOut`) so it breaks out faster+smaller until its last HP locks and sets `game.bossDefeated`, which the `defeatBoss` objective reads. It spits minions via `tickBossSpit` ([bossPhases.ts](src/lib/physics/bossPhases.ts), wired into `spawnTimedBalls`). Look: GameScreen forces a danger-red `accentColor` (re-skins the whole arena) and renders the [BossBanner](src/components/game/BossBanner.tsx) (name + deadline + HP bar); HP mirrors to React via the `onBossState` callback. Winning level 10 flows into the existing Promotion capstone draft. Keep the fight winnable when space runs low — `breakBossOut` only repositions into a comfortably-open region, and falls through to a fast defeat when none exists (never a soft-lock).

**Add a map objective (issue #55)** — an optional, non-failing per-map goal rolled 0-or-1 per eligible map (level 11+) from the run seed, paying a bonus under the cap when met. Add an entry to [public/objectives.yml](public/objectives.yml) (`id`, `name`, `description`, `clarify?`, `kind`, optional `minLevel`/`maxLevel`/`weight`, `params`, `reward`). Reusing an existing `kind` (`lockCount`, `superiorLocks`, `underPar`, `speedClear`) needs no code, they are pure reads of existing per-map counters. A new `kind` needs a case in [mapObjectives.ts](src/lib/mapObjectives.ts) `evaluateObjective` plus, if it reads a counter not yet mirrored to React, a field on `GameStateInfo` (see the `superiorLocks` mirror in [GameCanvas.tsx](src/components/game/GameCanvas.tsx)). The reward is awarded at clear via `objectiveClearReward` folded into `extraBonus` in [applyCut.ts](src/lib/physics/applyCut.ts); the green chip + completion pulse + hold-to-clarify live in [GameTopBar.tsx](src/components/game/GameTopBar.tsx); the roll + live progress are `useMemo`s in [GameScreen.tsx](src/components/game/GameScreen.tsx). `noneWeight` leaves most maps objective-free.

**Add an upgrade** — add an entry to [public/upgrades.yml](public/upgrades.yml) using existing `GameModifiers` keys. No code needed unless you need a brand-new modifier key.

**Add a Sprint Planning offer** — add an entry to the right pool in [public/offers.yml](public/offers.yml) (`id`, `name`, `description`; then any of `modifiers`, `forMaps`, `price` + `priceText`, `overtime`, `prize`, `unlock`; a Specialisation also needs `tag`, `affinity`, `guaranteedSlot`, `countsTowardSet`, a gamble a `weight`). Add its `content.offers.<id>` strings to es/sv/bn. The Admin screen's offer picker lists it with nothing else to do; [sprintOffers.test.ts](src/test/sprintOffers.test.ts) checks every key is a real modifier and every unlock is reachable.

**Add a new modifier key** — add the field + default to `GameModifiers` and `DEFAULT_MODIFIERS` in [useActiveModifiers.ts](src/hooks/useActiveModifiers.ts) (and `MULTIPLICATIVE_KEYS` if it stacks by ×), consume it in the physics/scoring code, document it in `README-modifiers.md`, and add a slider entry in [PlaygroundScreen.tsx](src/components/admin/PlaygroundScreen.tsx) so it can be tested live.

**Add an achievement or certificate** — edit the YAML; the managers pick it up. Certificates referencing achievements use `sourceAchievementId`.

**Tune scoring** — [public/scoring-config.yml](public/scoring-config.yml), logic in [lib/scoring.ts](src/lib/scoring.ts) and [lib/scoreAxes.ts](src/lib/scoreAxes.ts).

A map's payout is its flat base (scaled by the over-par multiplier, where the
map has a par: the ladder's maps have none since TOOLBOX_PLAN.md step 5, so
the multiplier is 1 and Thrift banks nothing there) plus six
independently-capped **Performance Review axes**: `delivery` (did you lock the
balls), `engagement` (did you operate the features the map put on the board:
breakables smashed, syntax areas locked into, terminals lit, seams harvested,
boxes delivered into), `craft` (superior / syntax-area / simultaneous quality),
`tempo` (ship early), `thrift` (under par) and `greed` (clearing past the
requirement, plus push-your-luck). Each pays `ceiling x ratio`, and every ratio is
measured against what THIS map could give, so the same quality of play is worth
the same on level 3 and level 29.

Two rules keep it a choice rather than a formula:

- **The axes never share headroom.** Maxing one cannot spend another's. The
  four tactical axes form a ring whose neighbours physically fight each other
  (tight pockets are slow, coarse cuts are loose, extra clearing costs fences),
  so roughly two are reachable per run and any two land near the same total.
- **Delivery gates tempo, thrift and greed.** All three measure HOW you cleared
  and none needs a ball sealed, so without the gate a fast frugal greedy run
  that locked nothing would bank three full axes and the lock-centric rule
  would quietly stop being true.

`overtimeCapHeadroom` is no longer the ceiling, only a backstop on the base
against a runaway score multiplier. As a binding cap it was the worst thing in
the economy: 80h on every map (old hours) while lock income routinely earned
several times that, with Ship Early the only bonus paid above it, so speed was
the only tactic the score could see.

**The scale of an hour.** Overtime was deflated by 4 in
[economyDeflation.ts](src/lib/economyDeflation.ts): a good map paid ~136h and
now pays ~34h. Every price, ceiling and threshold moved with it, so the ratios
are unchanged; the point was legibility, not balance. Because banked scores
outlive the economy that produced them, the Hall of Fame carries an
`economyScale` stamp and is converted once on load.

Upgrade multipliers raise an axis **ceiling**, not its payout, so an upgrade is
a commitment to a lane and is dead weight in a run that never played it.

**Test gameplay changes** — Welcome → Admin → Animation Test opens the Playground: every modifier adjustable live with apply-and-restart, plus a forced mutator and forced board tilts. The Admin screen itself carries the run flags (infinite lives). The URL forms still work (`?level=N`, `?mutator=<id>`, `?tilt=1`) and win over the controls. The rule, and the test that keeps it (`src/test/adminCoverage.test.ts`): whatever changes how the game plays ships with its admin control in the same commit; see CLAUDE.md.

## Known gaps

- Test coverage is minimal (one placeholder test). The `lib/` modules are pure and React-free, so they are the natural place to start adding unit tests.
- `eslint` reports 12 `react-hooks/exhaustive-deps` warnings that are intentional (adding the deps would re-trigger effects); review carefully before "fixing".
