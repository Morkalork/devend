# CLAUDE.md

Guidance for Claude Code (and humans) working in this repository.

## Project

**Dev/End** — a browser game built with Vite + React 18 + TypeScript, packaged
for Android via Capacitor. Game content (levels, upgrades, scoring, Sprint Planning offers,
etc.) is data-driven from YAML files in `public/`.

## Commands

| Task | Command |
|------|---------|
| Dev server | `npm run dev` |
| Production build | `npm run build` |
| Typecheck | `npx tsc --noEmit -p tsconfig.app.json` (see note below) |
| Lint | `npm run lint` |
| Run tests | `npm run test` |
| Watch tests | `npm run test:watch` |
| Android sync / open | `npm run android:sync` / `npm run android:open` |

Before committing, run **`npx tsc --noEmit -p tsconfig.app.json`** and
**`npm run test`**; both should pass clean.

> **Typecheck gotcha:** plain `npx tsc --noEmit` is a no-op here. The root
> `tsconfig.json` has `"files": []` plus project `references`, and in
> non-build mode `tsc` does not traverse references, so it checks zero files
> and always "passes." Use `npx tsc --noEmit -p tsconfig.app.json` to
> actually typecheck `src` (pure check, no build artifacts). `npx tsc -b`
> also works but writes `*.tsbuildinfo`.

## Layout

- `src/components/` — React components (`game/`, `admin/`, `ui/`).
- `src/hooks/` — game-loop, input, level-manager and related hooks.
- `src/lib/` — game logic: `physics/`, `rendering/`, `scoring.ts`, `initGame.ts`.
- `src/types/` — shared TypeScript types.
- `src/i18n/` — `react-i18next` setup and `locales/{en,es,sv,bn}.json` (Bangla draws in the bundled Noto Sans Bengali; see `src/ui/fonts.ts`).
- `src/test/` — Vitest tests.
- `public/*.yml` — runtime game config (`map.yml`, the ladder; `maps-archive.yml`,
  the 45 maps from before the brick pivot, opened in the Playground; `upgrades.yml`,
  `scoring-config.yml`, `offers.yml`, `certificates.yml`, `balls.yml`,
  `bugs.yml`, …),
  loaded at runtime with `js-yaml`.

See **ARCHITECTURE.md** for the game design and data model,
**MAP_DESIGN_CARD.md** first, before designing or changing any map (one page:
the premise, every object is a promise, fair difficulty, how to measure),
**MAP_DESIGN_GUIDELINES.md** for how the ladder is designed (the mechanic
ledger, the combination matrix, the per-map conventions, the engine
constraints a map must satisfy, and the map archetypes in section 11),
**FENCE_TYPES_PLAN.md** for the design of the fence-slot bar (built),
**DEMOLITION_PLAN.md** for the plan and build record of level 17, the first
Demolition map (built), **TWO_PLAYER_PLAN.md** for the design and build record
of Pair Programming, the two-phone co-op mode (built; deterministic lockstep
over a WebRTC or Nearby Connections link, with a WebSocket relay on the server
for public Wi-Fi, where client isolation keeps the phones apart), and
**RENDER_3D_PLAN.md** for the design and build record of the 3D board, a
three.js scene seen from above in a three-quarter view (a sheared projection, so the floor and touch never move) that is now the default renderer (built; it
shares one WebGL context with the sleek 2D renderer, which still draws the
board's flat marks into it and its effects over it, and is the fallback), and
**MAP_BRIEF_PLAN.md** for the map's brief in pictures (the ticket at map start drawn as three panels, the action as a short loop, the words one tap away; built), and
**CANVAS_UI_PLAN.md** for the design and build record of the canvas
interface: the whole game interface except Admin, moved from React DOM onto
one full-screen Pixi canvas over the board (built), and
**UI_REDO_PLAN.md** for the redo of the menus and between-map screens
(direction B, "Pipeline": one between-map screen of stages on a rail; Oxanium
for display, Michroma for the logo only; built), **SPRINT_PLANNING_PLAN.md**
for the plan to redo the run-start draft as a Slay-the-Spire style offer (a
boon, a Specialisation that leans the shop toward one archetype, a gamble with
a jackpot; built), and
**ANDROID.md** for Capacitor/Play-Store packaging, and **DEVICE_LAB.md** for
the device check and where it runs: in the app (Admin > Device check), on
emulated 2022 phones in CI, and on real phones in Firebase Test Lab, and
**LATE_GAME_PLAN.md** for the plan and build record of the late game's
continued innovation (maps 30-45: the Autoscaler and Feature Flag balls, the
late mutators, the reshaped bosses, the late palettes and clocks), and
**BRICKS_PLAN.md** for the brick pivot (breaking bricks at the centre of the
game, the ladder restarted in `map.yml` and the old maps kept in
`maps-archive.yml`; sixteen maps built, with the regrowing and the hatching
brick in `src/lib/physics/brickTypes.ts`), and
**CARDS_PLAN.md** for the redo of the upgrades as a card draft (one card free
after every map, the hours spent at the shop after a boss, a build of six,
`public/cards.yml`; the classic store and `upgrades.yml` remain behind an
Admin toggle), **TOOLBOX_PLAN.md** for the toolbox: the row below the board as at most four tools the map hands out, fences and abilities with counts, out of moves at zero (the field, the row, the failure, Admin and the brief built; the ladder's retune and the bot open), **GUEST_BALLS_PLAN.md** for the guests: balls the map deals on
top of the roster, shown in the brief (the Payload, which locks with a bang,
the Plow, which drives through bricks, and the Trailblazer, which lays its own fading fence; all three built), **BALL_TREE_PLAN.md** for the plan to replace the cards with
an upgrade tree where the balls are the player's (one super ball or a fleet
of good ones; no map balls; phases 1 to 4 built: the roster, the rungs' rules,
`public/tree.yml` and the tree stage; the tree is dealt per run, its families
shuffled with four cheap ones open and a finished family opening the next,
`src/lib/treeDeal.ts`; the maps' retune is open), and
**BOSS_PLAN.md** for the bosses on the brick ladder (Legacy Systems: a Core to break inside a Shell of bricks, defending itself with telegraphed incidents; the first, The Monolith, built as map 5), and
**BOT_PLAYERS.md** for the six bot players (archetypes that build a run differently under the tree: Fleet, Super Ball, Fence Engineer, Overtime Earner, Safe Hands, Casual), how a whole run is played (`src/lib/bot/runCampaign.ts`) and the opt-in sweep that compares them on a ladder, and
**UPGRADE_SWEEP_REPORT.md** for what each upgrade measurably changes when the bot
plays it (and `src/test/upgradeSweep.test.ts`, the opt-in sweep that made it), and
**PLAY_RELEASE_PLAN.md** for the first Play release (an invite-only beta): the
checklist, the owner's open decisions, the signed-bundle workflow and the
drafts the Play Console asks for.

## Conventions

- **TypeScript everywhere**; prefer explicit types for shared structures
  (`src/types/`). Path alias `@/` maps to `src/`.
- **Match the surrounding style** — this codebase uses concise inline comments
  and `lucide-react` for icons. Don't introduce new icon assets; use
  `lucide-react`.
- **The game's interface is drawn on a canvas** (CANVAS_UI_PLAN.md). Every
  screen but Admin's is React rendered by `@pixi/react` with `@pixi/layout`
  (Yoga flexbox), built from the kit in `src/ui/kit` (`View`, `Label`, `Icon`,
  `Pressable`, `Button`, `ScrollView`, `Modal`, `Appear`, ...) and filed onto the
  one interface canvas with `<CanvasLayer>`; `src/ui/PORTING.md` is the guide.
  Tailwind and `framer-motion` remain for Admin (and the DOM backdrops) only.
  lucide-react icons go straight into the kit's `Icon`. A new canvas screen,
  bar or modal gets an entry in the Admin screen gallery
  (`src/ui/dev/gallery/`), so it can be looked at without playing to it.
- **Config-driven content**: gameplay tuning (points, costs, levels, upgrades)
  lives in `public/*.yml`, not hardcoded. When adding game content, edit the
  YAML and the matching type in `src/types/`.
- **i18n**: user-facing strings go through `react-i18next`; add keys to all
  locale files under `src/i18n/locales/`.
- **Tap-and-hold for explanations.** Press-and-hold (~450ms) is the game's
  standard gesture for revealing an info/explainer modal on an interactive or
  status element (e.g. upgrade cards, the closed-store banner). Prefer it over
  always-visible help text or a plain click; add a small `Info` hint icon so the
  element reads as holdable, and dismiss the modal on backdrop tap or an X.
- **No em-dashes in UI text.** Never use the em-dash character (`—`) in
  user-facing strings — this means the locale files in `src/i18n/locales/` and
  the `name`/`description`/other displayed fields in `public/*.yml`. Use a
  comma, colon, parentheses, or a spaced hyphen (`-`) instead. (Code comments
  are not UI text and are exempt.)
- **Admin must be able to test it, in the same commit.** Anything new that
  changes how the game plays lands together with the Admin control that lets a
  tester reach it, not as a follow-up. Concretely:
  - a new `GameModifiers` key gets a Playground knob in `MODIFIER_META`
    (`src/components/admin/PlaygroundScreen.tsx`; the table is typed over every
    key, so the compiler holds this one);
  - a new scalar `LevelConfig` field gets an editor in `LevelPanel.tsx`; a
    structured field (entities, beats, circuits, ...) gets one in
    `EntityPanel.tsx` or is listed in `src/test/adminCoverage.test.ts` with a
    reason, and that list may only shrink;
  - a new mutator, ability, ball type or fence type comes from its YAML
    catalogue, so the existing pickers list it with nothing to remember - keep
    it that way, never a hardcoded list in admin;
  - a new dev flag or debug switch gets a control in `AdminScreen.tsx` or the
    Playground, never a URL parameter alone: URL-only flags are exactly as
    testable as they are discoverable, which is how shifting gravity shipped
    without ever being watched;
  - a chance-based mechanic must be forceable from admin (a knob that reaches
    100%, or a toggle), because "did not fire" and "does not work" look the
    same from the outside.
  `src/test/adminCoverage.test.ts` pins all of this; when a new CLASS of thing
  appears, extend that test in the same commit.

## TL;DR first

Open every reply that finishes a task with a **TL;DR**: three to five bullets,
before the detailed write-up, saying what changed and what I still need to know.
The long explanation stays, it just stops being the only way in.

What earns a bullet: what the work actually does, anything I decided on my own
that could have gone the other way, anything I got wrong and reversed, and
anything left for the user to do. What does not: how I got there, files touched,
or a restatement of the ask.

The deploy and CI line belongs here too, at the top: the SHA, the deploy state
and the CI conclusion, so "is it testable" is answered in the first line rather
than the last paragraph.

## Closing recap

End every reply with a short recap, after the work, as a markdown blockquote so
it stands apart from the answer itself:

> **You asked:** the prompt, quoted, or tightly paraphrased when it was long.
> **I read it as:** the task I actually acted on.

Keep it to a couple of lines. Its job is to surface a misread while it is still
cheap to fix, so state the interpretation I really worked from, not a tidied-up
version of it. Anything I assumed, any ambiguity I resolved on my own, any part
of the ask I deliberately left out or deferred belongs in the second line.

When the prompt was a screenshot, a file or a link, say what I took FROM it,
since that reading is the most likely thing to be wrong.

After the recap, end with the time I finished, taken from
`date -u '+%Y-%m-%d %H:%M UTC'` at the end rather than guessed, as the last
line (e.g. `Finished 2026-09-25 14:32 UTC`). The owner runs several agents at
once and reads it to see how long each has sat idle.

**If CI failed at any point and I fixed it, say so when I wrap up.** Not only in
the turn where it broke: a red build that got fixed three turns ago is still
something the recap should carry, because the alternative is a summary that
reads as though the work went cleanly. Name what failed and what the fix was, in
a line.

## Git

- Default working branch is `dev`; the release branch is `main`.
- Push to `dev` automatically once work is committed; no need to ask.
- `main` is the release branch: merging or pushing there still needs an
  explicit ask.

## After a push: wait for the deploy, then say it is testable

A push to `dev` starts two INDEPENDENT things, and the useful one is not the
one people watch:

| | trigger | takes | where to read it |
|---|---|---|---|
| GitHub Actions CI | push to `dev` / `main` | ~3.5 min | `actions_list` / `get_job_logs` |
| Heroku deploy | push to `dev` | ~80 s | GitHub **Deployments** API |

The Heroku deploy is what makes a build testable, and it is **not gated on
CI** - it starts within ~20s of the push and finishes before CI does. A commit
whose CI went red still deployed (`eb3d344` deployed `success` at 11:13:32
while its CI failed at 11:15:24), so a live staging site is not evidence of a
green build, and both have to be reported.

Do not end a turn on "pushed". Wait for BOTH, then say so:

```sh
# Heroku: the deployment record, newest first, and its statuses
curl -s "https://api.github.com/repos/Morkalork/devend/deployments?per_page=1"
curl -s "https://api.github.com/repos/Morkalork/devend/deployments/<id>/statuses"
```

`state: success` on the newest deployment for the pushed SHA means staging is
live at the `environment_url` it carries
(`https://dev-end-staging-*.herokuapp.com/`). The site itself cannot be fetched
from this sandbox - the egress proxy refuses `herokuapp.com` - so the
deployment status is the authority, not a page load.

Report the SHA, the deploy state, and the CI conclusion. If either is still
running, wait rather than guessing; if the deploy succeeded but CI failed, say
exactly that, because the thing being tested is then a build with a known
failure in it.

## Github

- If working on an issue, always add a comment there with what you've done
- Don't ever add the "Co-authored-by" in the commit message