# BRICKS_PLAN.md

The brick pivot: breaking bricks moves to the centre of the game. Status:
**started** (the ladder is restarted, nine maps in).

## Why

The card work (CARDS_PLAN.md, UPGRADE_SWEEP_REPORT.md) showed that a card is
felt when it changes something visible and countable, and bricks are both. A
ladder built around breaking gives cards three things to change: the tools,
the fences, and the bricks themselves.

The direction, as the owner set it:

- **Most maps revolve around breaking bricks**, on the win system the game
  already has. Locking balls, areas and sides all stay; new goals join them:
  clear the whole map, clear enough to reach an item.
- **Locking the board down is how bricks get broken.** A fence takes empty
  board away, so the balls come back to the bricks sooner.
- **The fence is the first tool, not the only one.** The next is pinch, draw
  and fire a ball (today the Redeploy fence's slingshot): lock the map down,
  then fire for speed, because damage grows faster than speed
  (`DAMAGE_EXP` in `src/lib/physics/destructibles.ts`). More tools and more
  fence types follow.
- **Tools and cards are separate layers.** A tool is something a finger does
  and it stays for the run; a card changes how a tool, a fence or a brick
  behaves.

## The ladder was started over

| File | What it is |
|---|---|
| `public/map.yml` | The new ladder, built one map at a time. What a run plays. |
| `public/maps-archive.yml` | The 45 maps from before the pivot, unchanged. Not played in a run. |

The archive is served, so **Admin > Playground > the level picker** lists it
under "Archive", below the ladder. An archived map opens and plays like any
other, and can be edited and restarted in memory, but is never saved: the two
files reuse ids (both have a `level-1`), and a save would write the old map
over the new one. The Level button says "Archive" while one is open.

Tests: `ARCHIVE` in `src/test/fixtures/maps.ts` is the old ladder, and the
engine's tests run on it (`ENGINE_MAPS` is the archive plus the older retired
maps). `LADDER` is the new one. Session tests that need a long run read the
archive as their ladder.

While the ladder is this short, a run is this short: it ends after the last
map. Everything keyed to a map number waits for the ladder to reach it
(Sprint Planning at 3, contracts at 4, bosses at 10, most cards' unlock
levels). A run saved on the old ladder resumes on the new one, clamped to its
last map.

## The maps

**1. Hello World.** The old first map, kept exactly: one ball, one doorway,
the corner nook that ends the map early.

**2. Unit Tests.** Nine one-touch bricks in a 3x3 block in the middle of an
open board, thirty seconds, seven of the nine to win (two spare), built for the
one ball a tree run starts with and paying 22 (BOT_PLAYERS.md tuned it to the
checklist: the Casual player wins 59% of attempts). The win is the bricks and
nothing else; space is not asked for. The clock is authored, so it runs
although map 2 is in the band that has no default clock (`getMapTimeLimit`
honours an authored `timeLimit` on any map).

It is the ladder's tutorial on bricks, and the teaching is in four layers,
each named in the map's notes against the lesson it lands:

1. **The board.** The ball spawns beside the block, so on most deals the
   first brick goes within seconds with no play (median 4 s over 32 deals);
   one deal in eight runs fifteen seconds on a shallow bounce that misses the
   block, which is the case the fence exists for.
2. **The Breaking Things card** (GameScreen) now shows on the first map with
   anything breakable on it. It waited for a wall flagged `objective`, which
   the ladder never sets, so it had never shown on the brick ladder at all.
   Its text says what a fence does to glass (runs through it) and to amber
   (stops), and that bricks fenced away from every ball are lost; the How to
   Play step says the same, in place of "you cannot fence against either".
3. **Hold a brick** and the explainer says a brick (one touch, a fence runs
   through it, fenced away from every ball it is lost) rather than the
   block's "takes a few hits" it used to borrow (`boardEntityInfo` kind
   `brick`).
4. **The win's slack** is the width of a mistake: a fence through the block
   with the ball on one side buries a column, and seven of nine survives a
   brick or two of that.

A glass box around the spawn was built and measured for this map, and
dropped. The idea was the first lesson playing itself: the ball starts
inside a closed ring of eighteen bricks and breaks out before the player has
done anything (every spawn landed inside, the first brick went within a
second). With the tree's one ball it was cleared with no fence at all in 14
to 16 deals of 16 at every count (10, 12, 14 of 18) and clock (30, 40, 50)
tried, so by the checklist it taught nothing; and with one ball every fence
through the box buried the half the ball was not on, which at any count that
meant something was the map lost to the fence the box invited. The box is
the wrong shape for a brick lesson under rule 4: the counted bricks have to
be compact, so a fence beside them is the natural one and a fence through
them the mistake. A slab in the box's walls was tried too and taken out
before that: the slab Meets on map 3.

Measured with the headless bot on the first version (nine of nine, two
balls, 16 seeds, 30 seconds): no fences 0 of 16, the bot's own fences 4 of
16. The one-ball retune and the six players' numbers are in the map's notes.

**3. Code Review.** The slab's Meet, rebuilt at the owner's word ("too open
and unguided for such an early map" of four slabs in the quarters of an open
board). Two solid teeth from each side wall make three alcoves a side, 250
deep and 254 tall, and the back of every alcove is a slab the full height of
the alcove; a corridor 310 wide runs between the rows. The win is unchanged:
one slab and a lock, or three slabs; sixty seconds (was 45); points 10.

The board says what to do with a slab. Shut the ball in with one fence across
the alcove's mouth and every crossing is a hit; when the slab breaks the
pocket (9.7% of the board) locks on its own, which needed rule 2 above
extended to slabs. Left alone, a ball between two rows of slabs breaks three
inside the clock on most deals.

Two shapes were tried and dropped on the way. One row of alcoves on the left
wall: a vertical fence in the open room with the ball on the far side buried
every slab at once, a one-fence loss the board did not show (and the bot
found it 5 times in 16). Three alcoves 180 deep: the bot's cuts near a ball
coming back down a corridor cost it 27 lives in 16 runs. Mirroring the
alcoves took the fatal fence away; the deaths are the bot's reading, below.

Measured, 16 seeds, the tree's one ball:

| Play | Cleared | Notes |
|---|---|---|
| The alcove play (fence the mouth once the ball is deep and heading in) | 11 to 16 of 16 | wins between 3 and 24 s |
| No fences at all | 11 of 16 | three slabs broken by the roaming ball, all past 11 s |
| The bot's own blind fences | 10 of 16 | the rest to the clock, one burial, one locked out |

The six players (BOT_PLAYERS.md, practice, par +60, 20 runs): Casual wins
35% of attempts and 85% of maps, Super Ball 66% of attempts (31 points over
Casual, so weight is tested), Fence Engineer 80% of maps, the clock is 60% of
losses, pay about 35h. Casual misses the 50% band, and the board is not why:
the bot cuts where the ball is not and never reads where it is going, and a
corridor brings the ball straight back into a fence it has just started.
Reading that is the one thing this map asks. The checklist's targets were set
on open boards; a guided one needs a player that looks.

**7. Race Condition.** MEET the mover. A solid wall splits the board with one
doorway, and a patrol 110 long sweeps the 230 gap at 80 a second, so the way
in is open about half the time and never where it was. Behind it a vault of
nine bricks; the win is six. A fence that touches the patrol costs a life, so
the door is the one line that cannot be drawn across: fence the ball into the
vault behind the door line, or wait for it to wander in. Tests control
(Feature Freeze, Breakpoint, Rate Limiter, Frost, Pace, Scrum Master), Weight
3's shove and Control Freak; Safe Hands buys out of the fence drawn too close.
Sixty seconds, points 40.

**8. Hot Path.** MEET the bumper. A bumper in each corner, 12 from the walls,
and four slabs in a diamond round the middle; three of the four to win. A
corner bumper kicks the ball back into the board faster than it came, and the
fast ball is a better hammer and a worse neighbour. Tests speed against
safety: Ice fences slow it, Guardrail, shields and Grace pay for the fence it
runs into, Fast Compile finishes the fence first, Afterburner pays triple for
locking it fast; the bumpers' banks are 20 hours for a player who lets them
ring. Sixty seconds, points 45.

*Retuned 2026-12-19: the bumper kicks whether or not it has hours.* Until
now a charged bumper braked the ball 5% a bump and only a spent one kicked, so
on this map, where every bumper is charged, "the corners kick the ball back
faster" was not true until a bank ran dry; reported as "the bumpers need to
give a lot more boost". Now every bump kicks, 1.75x (was 1.25x) capped at
2.6x the ball's base (was 2.2x): one bump puts a red past punch-through, two
put it where a slab goes in one hit, and a kick has its own pop and jolt. The
brake survives as `bounceBrake`, set on the three archive maps built on it.
Six players, 20 runs through map 8: Casual 85% of maps (was 80%), 50% of
attempts (was 43%), losses still out of tools (91%); the faster slab kill
outweighs the fences the faster ball eats. Maps 1 to 7 unchanged.

**9. Merge Window.** The combination, nothing new: the wall and the patrolled
door down the middle (faster than 7's), a cluster of nine bricks with a bomb
at its heart on one side, two slabs on the other, and the win needs six
bricks and one slab. One ball crosses the door (control, weight); two balls
take a side each (Fleet). Seventy-five seconds, points 50. The bomb is
pinned and the roll is off.

**10. Hotfix.** MEET the Payload, the first guest (GUEST_BALLS_PLAN.md). A
wall of three slabs down the middle, four hits each, a column of six bricks
twelve behind it, five to win in fifty seconds. The map deals the Payload,
which goes off two seconds after it is locked with a reach of 120: locked in
a tight pocket pressed to the slab wall its blast passes the wall and takes
the column; the crater in the claim is the price. The slow way is through
the slabs with a heavy ball. Points 55.

**11. Bulldozer.** MEET the Plow. Map 7's wall with its doorway plugged seven
bricks deep, seven columns of four; 25 of the 28 to win in thirty seconds.
The Plow drives through glass a step slower per brick, and a pass along the
plug's middle takes its two middle rows, so the win is two full passes on
different rows.

*More bricks, 2026-12-22.* It was three deep and ten of twelve, and the
owner's Plow started out aimed at the plug and won the map by itself. With no
fence drawn at all that board won 72% of 144 deals; this one wins 21%, and
the plain fencing bot 59% (was 75%). Six players, 20 runs through map 11:
Casual 55% of attempts (was 74%), Overtime Earner 55% (76), Fence Engineer
49% (76), Fleet 44% (91), Safe Hands 36% (63), Super Ball 35% (65). Nearly
every loss is out of tools, so if it reads too hard by hand the knob is a
fifth standard fence, and no build beats Casual here now.

**12. Tracer.** MEET the Trailblazer. A wide board with a lip a side, seven
fences in the budget and 80% to claim in forty-five seconds (55% until
2026-12-21, when the owner raised it: the six players' Casual won it every
time at 55%; `threshold: 20` is the space that may be left). The
Trailblazer's trail is a fence for four seconds, and a pocket closed by its
trail and one cut is claimed, the trail along it hardening. Points 65. The
bot players cannot read this map: they fence on a timer and spend the budget
in three seconds, so the sweep shows outOfFences whatever the board.

Measured on the six players (BOT_PLAYERS.md, practice, par +60, every player
through maps 1-9, 20 runs; map 7 again at 30):

| Map | Casual | Best | Top loss | Pay | Checklist |
|---|---|---|---|---|---|
| 7 Race Condition | 62% (65% at 30 runs) | Earner 76% (81%) | walled-off bricks 71% (60%) | 95h | meets all at 30 runs; the 20-run read sat a point off two targets |
| 8 Hot Path | 72% | Super Ball 95% | clock 63% | 87h | meets all |
| 9 Merge Window | 68% | Earner 91% | walled-off bricks 63% | 118h | meets all |

The guest maps, measured the same way on 2026-12-09 (every player through
maps 1-12, 20 runs), with the guest as one more loose ball since the bot
does not play a guest's tactic (GUEST_BALLS_PLAN.md):

| Map | Casual | Best | Top loss | Pay | Checklist |
|---|---|---|---|---|---|
| 10 Hotfix | 71% | Fleet 100% | walled-off bricks 57% | 111h | meets all |
| 11 Bulldozer | 70% | Fence Engineer 100% | walled-off bricks 68% | 102h | meets all, as swept at 45 s and nine of twelve; it ships at 30 s and ten of twelve (the plain one-ball bot: 12 of 16, from 14 of 16), to be swept again |
| 12 Tracer | 50% | Fence Engineer 55% | out of fences 100% | 59h | misses build and losses by construction: the players fence on a timer and spend the budget in three seconds; swept at a budget of five, ships at seven; read it by hand |

With the tree's one ball and no build, 16 seeds: map 7 is cleared without a
fence 4 of 16 and with the bot's fences 7 of 16; map 8, 8 and 15; map 9, 3
and 6. The vault, the diamond and the two sides are each reached by a loose
ball on some deals and not others, which is where the fence and the build
come in.

The toolbox (TOOLBOX_PLAN.md step 3, 2026-12-10) put every ladder map's
fences in a hand: standard fences at par plus two, maps 2, 4 and 9 at par
plus three, map 8 at par plus one, map 12 at seven. Measured on the six
players, each now counting its fences (practice, par +60, every player
through maps 1-12, 20 runs):

| Map | Casual | Best | Top loss | Pay | Checklist |
|---|---|---|---|---|---|
| 1 | 100% | Fleet 100% | - | 27h | meets all |
| 2 | 55% | Fence Engineer 64% | out of tools 80% | 29h | one knob: out of tools |
| 3 | 43% | Super Ball 91% | clock 75% | 32h | too hard by the clock, not the toolbox |
| 4 | 30% | Fence Engineer 60% | out of tools 56% | 47h | too hard; the bot wastes fences here, read again in step 4 |
| 5 | 44% | Super Ball 87% | out of tools 90% | 48h | one knob: out of tools |
| 6 | 68% | Fleet 91% | out of tools 95% | 45h | one knob: out of tools |
| 7 | 66% | Fence Engineer 83% | out of tools 66% | 49h | meets all |
| 8 | 59% | Fleet 95% | out of tools 86% | 52h | one knob: out of tools |
| 9 | 30% | Overtime Earner 74% | out of tools 96% | 59h | too hard; the bot wastes fences here, read again in step 4 |
| 10 | 60% | Fleet 87% | walled-off bricks 50% | 78h | meets all |
| 11 | 66% | Fence Engineer 80% | out of tools 94% | 86h | one knob: out of tools |
| 12 | 100% | Fleet 100% | - | 81h | too easy for a bot that locks the board without the trail; read it by hand |

Step 4 of the toolbox (2026-12-10) dealt each map its special beside the
standard fences and taught the bot one rule a tool. Measured the same way
(every player through maps 1-12, 20 runs):

| Map | Toolbox | Casual | Best | Top loss | Pay | Checklist |
|---|---|---|---|---|---|---|
| 1 | 7 standard | 100% | Fleet 100% | - | 27h | meets all |
| 2 | 5 standard, 2 Tripwire | 50% | Overtime Earner 66% | out of tools 83% | 29h | one knob: out of tools |
| 3 | 2 standard, 2 Flare | 73% | Super Ball 91% | clock 76% | 32h | one knob: the clock |
| 4 | 5 standard, 3 Flare | 63% | Fleet 76% | walled-off slabs 52% | 48h | meets all but the build gap (14 points) |
| 5 | 7 standard, 2 Freeze All | 39% | Fence Engineer 66% | out of tools 77% | 48h | in the boss band; one knob: out of tools |
| 6 | 5 standard, 2 Magnet | 71% | Fence Engineer 100% | out of tools 100% | 46h | one knob: out of tools |
| 7 | 4 standard, 2 Tripwire | 62% | Fleet 80% | out of tools 78% | 49h | one knob: out of tools |
| 8 | 4 standard, 2 Ice | 53% | Super Ball 83% | out of tools 94% | 65h | one knob: out of tools |
| 9 | 6 standard, 2 Guardrail, 1 Freeze All | 30% | Fleet 80% | out of tools 57% | 70h | too hard for a bot that does not cross the door; read it by hand |
| 10 | 4 standard, 1 Freeze All | 100% (70% the sweep before, unchanged) | Fleet 100% | out of tools 69% | 78h | too easy for a bot that locks the board without the Payload; read it by hand |
| 11 | 4 standard, 2 Flare | 80% | Fleet 95% | out of tools 94% | 85h | one knob: out of tools |
| 12 | 7 standard | 100% | Fleet 100% | - | 81h | read it by hand |

Par went with step 5 of the toolbox (2026-12-10): no ladder map carries
`expectedCuts`, the pay no longer scales by fences drawn, and the scissors
are gone from the ticket and the top bar's panel. The counts in the table
above are the budget now.

## Maps 13 to 16: four more Meets (2026-12-16)

Four maps after the guests, each the only new thing on its board, two of them
new to the engine and two brought over from the archive's grammar
(MAP_DESIGN_GUIDELINES.md section 2: a family's first member costs a teaching
map; its siblings cost less).

**13. Flaky Tests.** MEET the regrowing brick (`regrow: 12` on a wall entity,
`physics/brickTypes.ts`). Two rows of six bricks, one along the top of the
room and one along the bottom, the ball between them. A broken brick stands
again twelve seconds later, hits and all, and a regrown brick is not counted
(`smashCounts` reads the `destroyed` flag), so the win, seven of twelve, is a
count of bricks DOWN AT ONCE. A brick never grows back on claimed ground, so
the fence's second job here is to break a row and cut its ground off before
the twelve seconds run; the standing bricks on that side are buried, which
the five spare allow. The other answer is speed: two balls, or one fenced into a
short room. The regrowth rides the boss's Patch (`restoreBrick`: never on a
ball, never on the player's ground) with a timer per brick, set in the destroy
pass and ticked every physics step in both loops. Sixty seconds, points 70;
six standard fences and two Tripwires. Drawn first at ten seconds, eight of
twelve and five fences: the six players' Casual won 5% of attempts, out of
tools, because a counting bot claims both rows' ground before it has broken
them and is left with a strip of nothing to hit, which is the map's own
lesson misread, so the window, the count and the hand all gave a little.

**14. Read Only.** MEET the one-way membrane, a wall the archive already had
(`oneWay` on a wall entity, `physics/obstacleRules.ts`). Map 7's wall down
the board with a membrane for a door: a ball heading into the vault passes, a
ball heading out bounces. Nine bricks against the vault's far wall, seven to
win. The vault is a pocket that seals itself, so the fence's job is on the
near side: drive the ball at the door, or shrink the room until it finds the
door on its own. Sixty seconds, points 75; five standard fences and a Freeze
All (four read 38% for Casual, out of tools). Dealt in four rotations: the
membrane's bearing turns with the map.

**15. Fork Bomb.** MEET the hatching brick (`hatch: fork` on a wall entity,
`physics/brickTypes.ts`). A block of sixteen in the middle of an open board,
and the four at its heart hatch a ball each when they break: a plain loose
ball (`balls.yml` `fork`, a guest type no map deals), nobody's, born where the
brick stood with the breaker's size and speed, heading away from it. The
outer twelve are the way in, so the swarm arrives in the second half of the
map, when the fences are already drawn close. Fourteen of the sixteen in
thirty seconds, points 80; five standard fences and two Guardrails. Drawn
first as a checkerboard of eight hatchers at twelve of sixteen in fifty
seconds: the plain bot cleared it in eight seconds, and at four hatchers,
fourteen and forty it still took fifteen; the bot never runs a ball into its
own fence, which is the risk the map is about, so its read of this map is a
floor, and the clock was cut to thirty for the player who does.

**16. Memory Leak.** MEET the tipping room (`mutator: tipping`, full-map
gravity, the archive's map 14). Everything falls, and every ten seconds the
room tips a quarter while down stays screen-down. One block of 36 square
bricks in the middle, 22 to win, sixty seconds, four standard fences and two
Ice fences. See "Map 16 tips" below for what it was before and why.

Each map has a brief of its own (`regrowBrick` with the new how
`claimCleared`, `throughOneWay`, `hatchBall`, `tipOver`: `mapBriefScenes.ts`,
words in all four languages), and the brief's guess from the board names each
mechanic before the plain brick (`briefOf`). The Map Builder edits both brick
types (EntityPanel: "Regrows after", "Hatches a ball", the latter from the
guest catalogue). Tests: `brickTypes.test.ts`, `ladderThirteenToSixteen.test.ts`.

The plain bot (one ball with weight 1, then two balls; 16 seeds; freezes on):

| Map | One ball | Two balls | Losses |
|---|---|---|---|
| 13 | 7 of 16, wins at 29 s | 12 of 16 | out of tools, buried bricks |
| 14 | 10 of 16, wins at 30 s | 12 of 16 | out of tools, the clock |
| 15 | 14 of 16, wins at 15 s | 15 of 16 | one buried |
| 16 (the well, replaced) | 7 of 16, wins at 15 s | 14 of 16 | out of tools |

The six players (practice, no par, every player through maps 1-16, 20 runs),
after map 13 eased to twelve seconds, seven of twelve and six fences and map
14 got its fifth fence:

| Map | Casual | Best | Top loss | Pay | Checklist |
|---|---|---|---|---|---|
| 13 Flaky Tests | 18% of attempts, 45% of maps | Fleet 74% (100% of maps) | out of tools 79% | 95h | too hard for the Casual bot, which claims a row's ground before it has broken it and is left with nothing to hit; the build gap is the widest on the ladder, which is the map's claim; read it by hand before moving it again |
| 14 Read Only | 45% | Super Ball 64% | out of tools 69% | 104h | five points under the band; the bot herds nothing, so the door is luck for it |
| 15 Fork Bomb | 80% | Fleet 95% | out of tools 65% | 111h | meets all |
| 16 Memory Leak (the well, replaced) | 74% | Fleet 87% | out of tools 97% | 117h | one knob: out of tools |

Maps won per player over the sixteen: 13.9 to 15.6, Casual 14.3.

## The hour economy, rebalanced (2026-12-19)

Reported with a screenshot of the tree stage after map 8: 350 hours in hand
with upgrades already bought, every rank-one rung priced at 15h. The tree's
prices (tree.yml, BALL_TREE_PLAN.md section 11) are anchored on a map paying
about 16h ordinary, 34h good and 47h flawless, so a map buys one cheap thing
and a second ball at 100h is four maps saved whole. The ladder had drifted
off that anchor: a map's base pay (`points`) is added on top of the axes, and
while the archive's maps all carried 5h, the brick ladder's grew to 40h by
map 4 and 85h by map 16, so by map 8 a player had earned about 320h and the
tree had nothing left to make them choose. The per-map "points N" figures in
the notes above are superseded by the table below.

Measured first (six players, 20 runs, before the change): a bot's pay was the
base plus 7 to 20h from the axes on an ordinary build and up to 45h late with
Worth rungs and the office's multipliers; a run earned 880 to 1220h over
sixteen maps and the greediest buyers still ended with 120 to 540h unspent.
On a brick map the axes bank little (the win is smashing, which pays through
Engagement, and the lock lanes stay quiet), so the base carries most of the
pay and has to carry the ordering too.

The one lever: the base is the tree's scale again, 5 to 31 across the
ladder, shaped so pay follows difficulty with what each map's axes bank. The
tree's prices, the axes' ceilings, the Sprint Planning start of 30h,
interest capped at 10h and the certificates were already at this scale and
are unchanged. Map 1 is the archive's 5 again (pinned in
`brickLadder.test.ts`); with the lock pay the tutorial banks it pays about
19h, a Junior root and change.

| Map | Base | Pay (Casual) | Map | Base | Pay (Casual) |
|---|---|---|---|---|---|
| 1 | 5 | 19h | 9 | 19 | 28h |
| 2 | 12 | 19h | 10 | 19 | 27h |
| 3 | 10 | 27h | 11 | 20 | 29h |
| 4 | 13 | 21h | 12 | 20 | 20h |
| 5 | 17 | 25h | 13 | 23 | 35h |
| 6 | 15 | 21h | 14 | 24 | 40h |
| 7 | 18 | 27h | 15 | 25 | 41h |
| 8 | 18 | 25h | 16 | 31 | 49h |

After (six players, 20 runs, maps 1 to 16): a run earns 400 to 500h (Fleet
442, Super Ball 402, Fence Engineer 463, Overtime Earner 502, Safe Hands
410, Casual 435), about 170h by map 8, and every player ends within 50 to
90h of spent out. Fleet reaches its second ball and ends with 2.1 balls on
average (was 3.0 by map 16; the third ball at 150h is a late goal now), Super
Ball holds 5.8 rungs on its one ball (was 8.3). Difficulty did not move:
maps won 15.7 / 15.6 / 15.2 / 14.9 / 13.4 / 14.3 of 16 against 15.6 / 15.6 /
15.4 / 15.2 / 13.9 / 14.3 before, Casual 56% of attempts against 55%, and no
map pays less than an easier one. The checklist's other misses (maps 2, 3, 7,
9 and 13 under the band, 12 over it) are the ones already on the Open list.

## The balls are the player's

Decided 2026-11-22 (BALL_TREE_PLAN.md, the upgrade tree that replaces the
cards): **a map brings no balls.** The player's roster of one to three balls
rolls onto every map, and `maxBalls` is a cap on it, never a floor. So every
map on this ladder, map 2 included, has to be clearable and fair with ONE
ball and the standard fence, from today; a map that needs two balls to reach
its bricks in time is a map that needs a smaller board, a longer clock or a
lower count. Tools (the slingshot among them) are bought from the tree, so
the ladder places a map where a tool is worth buying, never one that
requires it. Bricks pay hours as locks do, by the map's goal. A boss is the
board, never a ball. The ladder's cards go with the tree; tools and the
things a card changed about a tool become its nodes. Since 2026-12-09 a map
may deal one **guest** on top of the roster (GUEST_BALLS_PLAN.md), shown in
the brief: a map's extra ball with a rule of its own, never a roll.

## Locks and bricks

Reported from play on map 2. The rule is about what is IN the pocket
(`brickHeldLock.test.ts`):

1. **A pocket with a standing brick in it does not lock**, whatever the win
   asks for (`regionHoldsStandingBrick`, asked by the brick's body: a cell
   touching it is in the pocket). The older rule only held while the win still
   owed bricks.
2. **Breaking can trigger the lock.** When the pocket's last brick goes and the
   pocket is lock-sized, it locks there and then, with no further fence
   (`settleBrickHeldLocksFn`, run after the frame's destroys; the lock pass was
   lifted out of the cut so both paths pay, capture and tint the same way).
   The same for a SLAB the win still needs: a pocket refused for one is
   re-checked when it breaks. Found on map 3's rebuild, whose premise ("shut
   the ball in beside a slab, break it, lock") assumed it: the slab broke and
   the ball bounced in a lock-sized pocket until the clock
   (`brickHeldLock.test.ts`, "a slab the win still needs").
3. **Any fence may be drawn.** No fence is turned away for the bricks. Both
   refusals that once did (one predicting the lock a fence would cause, and
   the older one for a fence leaving owed bricks out of reach) were taken out
   at the owner's word.
4. **Fencing bricks off with no ball beside them claims them, bricks and all.**
   If the bricks still in reach are enough for the win, the map goes on: on a
   map with bricks spread about, areas of them may be fenced away freely. If
   they are not enough, the map is lost there and then ("objective buried"),
   like any other requirement that can no longer be met
   (`brickBurial.test.ts`).
5. **Reach does not pass through a fence.** A brick counts as in reach only if
   a ball's open ground touches it with no player fence between
   (`canStillStrike`). Before, a ball in a sliver just across a fence from the
   block read as able to break it.
6. **The last ball stays free while bricks are owed.** A lock-sized pocket
   around the last moving ball does not lock while the win still needs bricks
   broken, so a brick map never ends "locked out" with bricks standing. If
   that ball cannot reach the bricks, rule 4 ends the map, and says bricks.
7. **A brick is never a wall.** Reported from play on map 2, twice over: a
   fence drawn at the block stopped at a brick as if it were a wall, and a
   room "shut" by a brick counted as sealed. Now a cut passes through a brick
   (`cuttableWalls`: the cut, its preview, the bot's look-ahead and the admin
   probe all cast past brittle walls), a brick is not sealed into the capture
   grid (the ground under it is one room with the ground beside it, so no
   fence can lean on it), and bricks fenced off with no ball beside them are
   buried with the ground (`buryClaimedBricks`: hidden, uncounted, out of
   reach, so rule 4 fires on them as before). Balls still bounce off bricks:
   it is the FENCE a brick is nothing to, not the ball. Breaking a brick
   rebuilds the sample regions even though it reopens no grid ground, or a
   ball rolling onto where it stood was "outside every region" and thrown
   back (`brickNeverAWall.test.ts`). Archive maps that used brick runs as
   partitions (7, 17) lost that sealing; the archive is Playground-only.

Measured on map 2 (60 bot runs, all nine bricks needed): 42 won, 15 ran out of
time, 3 buried a brick, none locked out. The bot now looks before it fences
(`lib/bot/lookBeforeFencing.ts`), as a player does by eye; a bot fencing
blindly buried the block in 52 of 60, which is the rule doing what it says.

A fence drawn ACROSS a brick does not bury it (2026-11-23, reported from play
on map 2: the top row vanished under a fence with the ball beside it). The
line takes the cells under itself, which can be every cell a brick has, so
burial now also asks that no ball can still strike the brick
(`canStillStrike`); `brickBurial.test.ts` holds it. Before, 159 of 300 random
four-fence games near the block erased a brick that was still beside live
ground; after, 63, each one behind a fence from every ball.

A fence lying ALONG a brick's face puts the brick out of reach (2026-11-23,
the same report, still happening after the fix above). A fence has a body:
drawn along the lower edge of the top row it covered the only face the ball
could hit, the ball bounced off the fence, and the three bricks behind it were
never touched. The reach test asked only whether a line to the brick's edge
crossed the fence's centre, so it called them breakable: no lock (bricks
owed), no loss (bricks "reachable"), 6 of 9 for good. `canStillStrike` now
also refuses a face the fence's body covers, checked against firing a ball at
the row for every fence height (`brickBurial.test.ts`). The map is then lost
when that fence lands, as rule 4 says.

**What the "pocket that will not lock" was all along** (2026-11-23). The
bricks were there and nothing drew them. Once the fences closed all the way
round the ball, claimed ground was one piece with the pocket as a hole in it,
and the 2D cover put every outline into one fill, which Pixi 8 fills rather
than punches. The pocket was painted over as taken ground, bricks included;
on the 3D board the same cover showed them as a faint flat picture. So the
count stuck short, the pocket looked empty, and it read as a lock that would
not fire. The cover now cuts its holes (`boardLayer.drawCover`,
`coverKeepsPocketOpen.test.ts`). The rule changes above were made chasing this
and stand on their own, but none of them was the cause.

A pocket also locks only at 10% of the board or less; the reports were 15 and
16%. With the bricks in view that no longer reads as a fault: the map ends on
the ninth brick, not on a lock.

## A fence outlives a break

Reported from play: "I draw a fence, release, then half-way through
completion it stops and disappears." Whenever a brick or slab broke, the
board's regions were rebuilt with fresh ids (`rebuildRegionsKeepAll`), and the
fence updater dropped any growing fence whose region id it could not find,
as if its ground had been captured: no life, no sound, no message, several
times a map on a ladder where something breaks every few seconds. The check
now asks where the fence's origin stands: on live ground it carries on,
re-homed in the region that holds that point; only a fence whose own ground
is gone is dropped (`fenceSurvivesRebuild.test.ts`).

## Open

- The 3 buried: the capture pass keeps a ball-less strip beside the block
  while a narrow gap reads as passable, and drops it when a neighbouring brick
  goes. No fence of the player's causes it.
- Nothing warns before a fence that will lose the map. A preview tint on the
  bricks a drawn line would cut off is the obvious help, if play asks for it.

- Whether "cut the board down to X%" stays a goal on most maps or steps back.
- The slingshot as a standing tool, and where on the ladder it arrives.
- Brick types: the regrowing and the hatching brick are built (maps 13 and 15); an armoured one, and cards for any of them, are not.
- Scoring: breaking as a main source of pay, not a side bonus.

## Map 16 tips (2026-12-25)

Reported: "Lvl 16 makes less sense when the board isn't tipping over every
once in a while." Map 16 was a gravity well over the lower half with twelve
bricks along the bottom, and it was pinned never to turn.

**Why not the sporadic tilt.** `boardTiltRoll` turns the board now and then on
maps with a well, from level 21. It turns the picture and the touches, and
nothing in the physics reads it: `wellStep` pulls in board space, so after a
tilt the well pulls sideways on screen. The notes say a well's pull stays
screen-down under a tilt; it does not. That still stands for the archive's
well maps from 21 up, and no map on the ladder is touched by it.

**So full-map gravity**, which does turn the pull with the room, and brings its
own warning, countdown bar and next-side edge. The well leaves the ladder with
this change: no ladder map has one now.

**Where the bricks go** was measured (one plain ball, then two; 32 to 48 seeds):

| Board | One ball | Two balls | Two balls, nobody playing |
|---|---|---|---|
| The well, as it was | 14 of 48 | 37 of 48 | 36 of 48 |
| Banks along all four sides, 16 of 24 in 50 s | 0 of 48 | 9 of 48 | 28 of 48 |
| Block of 36 in the middle, 22 to win in 60 s, five fences | 15 of 32 | 22 of 32 | 21 of 32 |

A falling ball meets the floor about once in three seconds, so edge banks lose
to any clock. On top of a block it lands again and again, and each tip brings
up a new top. Four fences or five made no difference, so it kept four.

The six players (practice, 16 runs each, the board as shipped), share of
attempts won: Casual 62%, Fleet 73%, Super Ball 80%, Fence Engineer 68%,
Overtime Earner 100%, Safe Hands 36% (nearly always out of tools). Wins take 29
to 40 seconds at the median, two or three tips.
