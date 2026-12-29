# Device lab: does it work on a four-year-old phone?

Asked for as "I need to know that it works on phones as old as four years."
Three layers answer it. They all run the same in-app **device check**, and
each tests something the others cannot.

| Layer | Where | When | What it can tell |
|---|---|---|---|
| **Device check** | in the app (Admin > Device check) | by hand, on any phone in front of you | everything below, on that exact phone and browser |
| **Emulated tiers** | CI (`ci.yml`, job `device-check`) | every push | boot, menu and boards visible, fences taken, no errors, on 2022 phone screens with the CPU slowed to their class |
| **Device lab** | Firebase Test Lab (`device-lab.yml`) | nightly, by hand, or a push that asks | the same, plus the real frame rate, on real 2022 phones with their own GPUs and drivers |

The emulated tiers cannot judge frame rate. Chromium there draws WebGL on a
software GPU, at about two frames a second on any CPU, so the rate is reported
but never judged. Nor can they find a GPU-driver bug like the one Opera hit on
a PowerVR phone, where the whole menu was drawn and none of it was shown. Only
real hardware shows those, which is what the device lab is for.

## The device check

`src/lib/deviceCheck/` and `src/components/admin/DeviceCheckScreen.tsx`.

1. **The menu.** Once it has loaded and the splash is gone, the interface
   canvas is drawn and its pixels are read back. A menu that draws nothing
   visible fails.
2. **Four maps, light to heavy** (`DEVICE_CHECK_LEVELS` in `model.ts`): one
   ball (1); 22 obstacles (6); moving obstacles and three balls (9); four balls
   (27). None of them is a launcher map, because those wait for the player's
   pull and would measure the wait.

   Each map is the real board (GameScreen, as the Playground mounts it), not
   the headless bot. Per map, the check:
   - lets it settle for 3s, then reads the board's pixels back right after the
     game loop renders (`boardFrameHook.ts`);
   - draws a fence across it with touch events, through the board's real input
     path;
   - measures 12s of frames.
3. **The verdict** (`verdict` in `model.ts`). It fails on:
   - a boot over 20s;
   - an invisible menu or board;
   - a map that did not load;
   - a fence not taken;
   - a median frame slower than 20 fps (55 ms, not 50: see "a steady 20 fps
     failed on jitter" below);
   - any error on the page.

   It warns when a quarter of the frames are slower than 30 fps. The report
   also lists the renderer's quality steps and any shader error from that run.

It starts three ways, all through `launch.ts`:

- **Admin > Device check.** It goes back to the menu first, so the menu it
  measures is the player's.
- **`window.__devendStartDeviceCheck({ judgeFrames })`**, the hook the CI tiers
  call; the result appears on `window.__devendDeviceCheck`.
- **A Firebase Test Lab launch of the APK.** Test Lab sends a `TEST_LOOP`
  intent, `TestLoopPlugin.java` tells the web layer, and the check runs. Its
  report is written to Test Lab's results file and logcat, and then the app
  closes.

## Running it on real phones (one-time setup)

Firebase Test Lab is Google's lab of real phones. The free (Spark) plan runs
five physical-device tests a day, which is why the nightly run uses four.

1. **Make a Firebase project.** Go to https://console.firebase.google.com and
   use "Add project". Any name will do (say `devend-lab`); Analytics is not
   needed. Open **Test Lab** in its menu once, which switches it on.
2. **Turn on the APIs.** In https://console.cloud.google.com, with the same
   project selected, enable the **Cloud Testing API** and the **Cloud Tool
   Results API** (APIs & Services > Library).
3. **Make a service account** for GitHub. In IAM & Admin > Service Accounts >
   Create:
   - name: `github-device-lab`;
   - roles: **Firebase Test Lab Admin** and **Editor** (Basic > Editor).
     Editor because of where Test Lab keeps its files. The run uploads the
     APK into Test Lab's default bucket (`test-lab-*`) and reads the results
     back from it, and that bucket is not in your project: it sits in a
     project Google owns, and its access list admits your project's Editors.
     So no storage role on your own project reaches it; both Storage Object
     Viewer and Storage Object Admin were refused with
     `storage.objects.create` denied. (Pointing Test Lab at a bucket in your
     own project instead needs billing on the project, the paid Blaze plan.)
     Editor can change anything in the project, which is one more reason the
     key lives only in the GitHub secret, and a reason to keep the lab in a
     project of its own if the project also holds something that matters.

   Then open it, go to Keys > Add key > JSON, and keep the file that downloads.
4. **Add two repository secrets** in GitHub: the repository's Settings >
   Secrets and variables > Actions > New repository secret.
   - `GCP_SA_KEY`: the whole JSON file's contents.
   - `GCP_PROJECT_ID`: the project id (shown on the Firebase project's
     settings page, for example `devend-lab-1a2b3`).
5. **Run it.**
   - Once `device-lab.yml` is on `main`, it runs every night, and the Actions
     tab has **Device lab > Run workflow**. GitHub only offers scheduled and
     hand-started runs for workflows on the default branch, `main`.
   - Before that, a push to `dev` that touches the Android project or the check,
     with `[device-lab]` in its commit message, runs it on the phones.

   Any other push to `dev` touching those files only builds the APK, which
   catches a broken build without spending the day's quota.

Until the secrets exist, the workflow still builds the APK and says in its
summary what is missing, without failing.

## Reading the results

The run's summary has a table per phone:
- the GPU, the screen and the boot time;
- per map: the median fps, the 95th-percentile frame, the share of frames
  under 30 fps, the board pixels, whether the fence was taken, the renderer
  tier it ran at, and where the frame's time went: the average frame as
  physics plus render plus the rest (the browser's layout, compositing and
  GC, and the interface canvas), with the worst "rest" and the longest long
  task. A frame of 50 with render at 24 is slow outside the board's own
  render, and no renderer step will fix it;
- then every failure and warning.

The job fails when any phone fails. The reports are kept as the run's
`device-lab-results` artifact. Each run's video is in the Firebase console
under Test Lab, which is the place to look when a phone has "No report",
meaning the check never finished.

## Which phones

`device-lab.json` lists 2022 phones by priority, spread across GPU makers:
- Mali-G52: Galaxy A13;
- PowerVR: moto g22 or Galaxy A04;
- Mali-G68: Galaxy A33 or A53;
- Mali-G78: Pixel 6a;
- Adreno: Galaxy S22.

Each wish names Test Lab model ids or pieces of catalogue names, because the
catalogue changes. `scripts/device-lab-pick.mjs` takes the first match the
catalogue has, at the newest Android it offers. If fewer than `min` are found,
it fails and lists every physical phone Test Lab has, so the wishlist can be
fixed from the job log.

## Tests

`src/test/deviceCheck.test.ts`:
- the verdict's rules;
- frame statistics;
- the board hook;
- the maps chosen (no launcher);
- the three ways in;
- the device picker and the report reader;
- the governor fix below.

## Found by it

**The Galaxy A13 could not hold the full 2D board (2026-12-14).** Every nightly
run from 22 November failed on the A13 (Mali-G52, 2 GB): auto quality learned
"2d" twenty-five seconds into map 1, and the 2D board then held 20 fps at the
median on every map, render alone 24 ms a frame, after stepping its resolution
down three times. A CPU profile of the 2D board at the A13's size with the CPU
slowed six times put the largest JavaScript cost in Pixi collecting and
batching every layer's draw instructions again each frame, about twice the
layers' own work, and the light pass second. Three changes: the layers whose
geometry is keyed (board, areas, props, entities, objects, the filled ground,
the walls and the frame) are their own render groups, so Pixi keeps their
instructions between frames; a device that has learned "2d" gets the **lean
2D board** (`SleekRenderer.lean`, `render3dSettings.isLeanBoard`): no light
pass, motes, face light or bounce light; and a touch device that reports
`LOW_MEMORY_GB` (2) or less starts on it without trying 3D
(`lowMemoryDevice`), so its first map is measured on a board it can hold.
Profiled again the same way, the frame's JavaScript fell by a fifth (18.2 s to
14.2 s over the check), the 2D render by a quarter, and the check's own pixel
reads, 5.3 s of GPU waits, went entirely. What remains is Pixi batching the
layers that do change every frame (balls, effects, chrome, the shadow plane)
and the interface canvas's own tick. The check reads a canvas's pixels in one
read instead of 256 (each waited for the GPU), and reports where the frame's
time went, so the next report says
whether what is left is the board's render or the browser's. Admin's renderer
card has "Try the lean 2D board". Whether this is enough for the A13 is for the
next nightly run to say; `src/test/leanBoard.test.ts` holds the rules, and
`scripts/profile-board.mjs` is the profile, to run again after the next change.

**The Galaxy A53 spent all of map 1 on a tier it could not hold (2026-12-22).**
After the A13 began passing, the nightly kept failing on the A53 (SC-53C,
Mali-G68), on map 1 alone, 7 to 15 fps at the median on most nights. Test Lab
installs fresh, so map 1 is always where auto quality learns: the A53 started
on 3D "low", the governor judged the first window badly slow, and stepped to
"minimal" at the NEXT map, dropping only the 3D resolution meanwhile. The rest
of map 1 ran at "low". Now a badly slow window (over `SEVERE_FRAME_MS`)
rebuilds at the cheaper tier straight after the frame
(`ThreeRenderer.rebuildAfterFrame`): one shader compile mid-map, in exchange
for the map. The governor keeps judging, so a "minimal" that is still too slow
sends the next board to 2D as before. Merely over budget still waits for the
next map.

**The A53 still failed map 1, so a badly slow phone now swaps to 2D during the
map (2026-12-25).** The rebuild above landed on "minimal", which the A53 cannot
hold either: "low" at 66 ms, "minimal" at 42 ms nineteen seconds later, and the
2D board, which it does hold, only from the next map. Two changes. Past
`SKIP_MINIMAL_MS` (55 ms) on the tier above it, "minimal" is not tried at all
(`slowStep`, `three/quality.ts`). And when no 3D tier is left and frames are
badly slow, the renderer raises `wants2d` and GameCanvas swaps in the lean 2D
board within the same map, at the first moment with no finger down, no fence
growing and no strike playing out. The map carries on where it was: balls,
bricks, clock and shields are untouched, and the loop waits for the new board
to be able to draw. It is learned, so it happens once per device. Merely over
budget still waits for the next map. A phone that is not slow can be made to do
it: Admin's renderer card, "Play the next 3D board as a slow phone". The report
now names both renderers when a map used two ("3d low, then 2d lean"), read off
the board's canvas instead of the settings.

**The first night with the swap: it fired, and the A53 still failed map 1
(2026-12-26, 29c7058).** Median frame rates:

| Phone | Map 1 | Map 6 | Map 9 | Map 27 | Board |
|---|---|---|---|---|---|
| Galaxy A53 (failed) | 17.1 | 59.5 | 119 | 59.9 | 3D low, then lean 2D during map 1 |
| Galaxy A13 | 30 | 29.9 | 20 | 29.9 | lean 2D |
| Pixel 6a | 59.9 | 59.9 | 59.9 | 59.9 | 3D low |
| Galaxy S22 | 119 | 119 | 119 | 119 | 3D low |

The A53 read 77.6 ms on "low" and went straight to 2D, but 21 seconds after the
check started, late in map 1. And 2D did not run at its later speed right
away: only 147 frames came in the 12 seconds, with a stall of about a second.
Whether that is the swap, a cold phone or the late decision, one median cannot
say. The report now carries each map's frames second by second and the moment
the board was swapped (`timeline`), printed for a map that failed or swapped,
so the next run can. Nothing else was changed on a guess.

**The frames second by second: 3D never held on the A53, so its GPU now starts
on 2D (2026-12-27, c527379).** The night passed, the A53 only just: map 1 ran
at exactly 20 fps. Median frame rates:

| Phone | Map 1 | Map 6 | Map 9 | Map 27 | Board |
|---|---|---|---|---|---|
| Galaxy A53 | 20 | 40 | 59.9 | 59.9 | 3D low, then lean 2D during map 1 |
| Galaxy A13 | 20 | 20 | 29.9 | 30 | lean 2D |
| Pixel 6a | 59.9 | 59.9 | 59.9 | 59.8 | 3D low |
| Galaxy S22 | 119 | 119 | 119 | 119 | 3D low, then minimal |

The A53's map 1, frames each second: `10 10 6 10 11 0 3 24 4 3 23 26`, the board
swapped at 4.7 s. Both halves cost: 3D ran at 10 fps, and the 2D board stalled
as it started. Its measuring also began 15.6 s into the check, against 5.4 s on
the A13, which starts on 2D. So the swap is the safety net, not the answer: a
phone whose GPU the lab has measured too slow (`SLOW_GPUS` in
`render3dSettings.ts`: Mali-G52 and Mali-G68) starts on the lean 2D board
without trying 3D. Memory could not decide it, the Pixel 6a reports the same
4 GB. A pinned quality still gets 3D, and Admin's renderer card says why. Expect
the A53's renderer column to read "2d lean" on all four maps.

Also seen, not changed: the S22 learned "minimal" from one window at 22.2 ms in
its slow first seconds (21, 50, 53, 65 frames, then 120), and keeps that plainer
board for good though it runs at 120 fps. A phone still starting up is judged
as if it were slow.

**A phone's first seconds are not judged (2026-12-27).** The answer to the S22
above: the first 3D board after the app starts runs `STARTUP_SETTLE_MS` (6 s)
before its frames count (`settleMsAt` in `three/quality.ts`); later boards and
rebuilds wait 1.5 s as before. The price is that an unlisted slow phone gets its
cheaper board about 4.5 s later, once per launch. The 2D board's own resolution step is
unchanged: only phones already found slow are on it. A phone that learned
"minimal" this way before the fix keeps it until Admin's "Reset learned quality".

**Both fixes held; the A13 failed map 9 (2026-12-28, c430335).** Median frame
rates:

| Phone | Map 1 | Map 6 | Map 9 | Map 27 | Board |
|---|---|---|---|---|---|
| Galaxy A53 | 29.9 | 40 | 40 | 59.9 | lean 2D |
| Galaxy A13 (failed) | 20 | 20 | 15 | 30 | lean 2D |
| Pixel 6a | 60 | 60 | 60 | 60 | 3D low |
| Galaxy S22 | 119 | 119 | 119 | 119 | 3D low |

The A53 started on 2D and its map 1 went from 20 to 30 fps. The S22 stayed on
"low" and learned nothing.

The A13's map 9 is open. It read 20, 29.9 and 15 fps on three nights with no
change to the 2D board between them. On the two slower nights the render took
42 to 44 ms a frame there, against 20 on the good one and 15 to 20 on the other
maps, and physics rose with it. Ruled out or not supported: the map's moving
wall (profiled in Chromium, map 9's JavaScript per frame is level with map 6's),
heat (the phone was as warm on maps that ran well), and a background job (none
stands out in its log).

What the check plays matters here: its four maps are the ARCHIVE's (map 9 is
"Regression Suite"), not the ladder's, so this failure is on a map a player
only meets in the Playground.

**The interface redrew with every frame on a slow phone (2026-12-28).** Found
looking for what the A13 spends outside the board's render. The interface is a
second full-screen canvas, at 2 pixels per CSS pixel with antialiasing, and it
draws only on change (`src/ui/onDemand.ts`). But the lives heart in the top bar
breathes for the whole map in 20 steps a second, and 20 steps a second is every
frame of a phone that draws 20: the slower the phone, the larger the share. On
the lean 2D board the heart now holds still (`TopBarFlash.tsx`). Counted over
the check in Chromium, software drawn: interface draws in a quiet second went
from every frame to 4, the heartbeat, and board frames from about 9 to 14 to 18.
It speaks for every map, not for map 9's own spike above, which stays open.

A hand-started run on the real A13 the same afternoon (abb746d) passed: 29.9,
20, 29.9 and 30 fps, 994 frames over the four maps against 939, 955 and 835 on
the three nights before. One run is not proof: it is only 4% over the best of
those, and map 6 is still at 20. The next nights say whether it holds.

**The check plays the ladder now (2026-12-28).** It had stayed on four archive
maps after the brick pivot, which a player meets only in the Playground. It now
plays maps 1, 9, 11 and 16 of `public/map.yml` (`DEVICE_CHECK_LEVELS`), picked
by measuring all sixteen on the 2D board in Chromium: 11 cost the most to draw,
9 has the moving door, 16 the most bricks and the tipping room, 1 is where every
install learns its renderer. Map 6 is left out because its bombs empty the board
while it is measured. The ladder's maps bring no balls, so the check brings two
plain ones (`DEVICE_CHECK_ROSTER`, capped by a map's `maxBalls`) under the tree
rules, and puts back what a run on the phone had. **Frame rates from before this
do not compare with those after it**, map 1 excepted; "map 9" above is the
archive's Regression Suite, below this date it is Merge Window. The pass mark is
unchanged. The A13's spike on the archive's map 9 was never explained.

The first push of this failed in CI: the check's three fixed places to start its
fence all landed on a brick, a wall or captured ground on some of map 9's random
quarter turns. It now tries up to fifteen (`FENCE_STARTS`), lifting at once where
the board refuses the finger; taken on all 16 deals tried, 11 of them map 9.

**The first night on the ladder's maps: all four phones passed (2026-12-29,
e94722e).** Median frame rates, the baseline for these maps:

| Phone | Map 1 | Map 9 | Map 11 | Map 16 | Board |
|---|---|---|---|---|---|
| Galaxy A53 | 29.9 | 40 | 40 | 59.5 | lean 2D |
| Galaxy A13 | 30 | 29.9 | 29.9 | 20 | lean 2D |
| Pixel 6a | 59.9 | 59.9 | 59.9 | 59.9 | 3D low |
| Galaxy S22 | 119 | 119 | 119 | 119 | 3D low |

The A13's map 1, the one map that compares, drew 260 frames, against 205 to 226
on the nights before the still heart and 229 in the run after it. Its thin spot
is map 16, at the limit: the render took 32 ms a frame there against 16 to 22 on
its other maps. The Pixel 6a and the S22 also spend most on map 16's render, so
it is the map's cost, not that phone's. Why is not looked into yet.

**A steady 20 fps failed on jitter (2026-12-22).** A screen shows a frame only
on a refresh, so on a 60 Hz phone the rates are 60, 30, 20, 15 fps: 20 fps is
every third refresh, a median of 50 ms give or take a fraction. The bar was a
median over 50 ms, so the same A13 build read "20 fps" and failed on some
nights (50.1 ms) and passed on others. The bar is now 55 ms
(`PLAYABLE_MEDIAN_MS`): past that jitter, short of four refreshes (66.7 ms,
15 fps), and the same at 90 and 120 Hz. It still reads "playable is 20+".

**The governor's step-down threw on every slow device.** When a 3D board ran
too slow, the quality governor stepped down mid-map and re-allocated the 3D
frame. It did so from inside the 2D layer's render, after that layer's sprites
had taken this frame's textures, so the frame drew destroyed textures and threw
`Cannot read properties of null (reading 'alphaMode')`. The resize now waits
for the frame to finish (`ThreeRenderer.resizeAfterFrame`).
