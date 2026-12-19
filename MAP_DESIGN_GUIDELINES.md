# MAP_DESIGN_GUIDELINES.md

How to design the Dev/End ladder: what each of the 35 maps is *about*, how a
mechanic is taught, and how two mechanics are combined into a map that is more
than the sum of them.

Supersedes **LEVELDESIGN.md**. Companion to **ARCHITECTURE.md** (systems and
data model) and the map schema in `src/types/level.ts` (consumed from
`public/map.yml`).

---

## 1. The one principle, and the genre trap

**A map is only as good as the decisions it forces.**

Everything fun in Dev/End is one thing: risk and tempo decisions around the
**lock economy**. Trap balls in truly sealed pockets for money, on a shrinking
clock, where a *superior* lock pays more but demands a tighter, riskier seal.
So the test for every element you place is: *does it change a decision the
player will remember making?* An obstacle that does not is noise. Cut it.

### The genre trap

JezzBall had exactly one progression axis: **one more ball per room**. Same
room, more hazard, forever. Qix and Volfied added power-ups and a boss and
stopped there. That is the ceiling of the genre as it was left, and it is worth
naming because it is the cheapest thing to reach for whenever a map is boring:
*add a ball, add a mover, shrink the timer*.

Dev/End has five axes instead, and a good ladder moves along a different one
each map:

| axis | what changes | example |
|---|---|---|
| **Topology** | the shape of the sealing problem | two big chambers vs five small ones |
| **Economy** | what a lock is worth and where | a `dark` pocket at 2x; a chest; a delivery box |
| **Mechanic** | a new verb on the board | a mirror, a portal, a gravity well |
| **Tempo** | when you may act | a WIP limit, a deadline, a mover's cycle |
| **Constraint** | what you may not do | fence ground at 45%, a thread lock, a pinned mutator |

**Ball count is the axis of last resort.** If the only difference between map N
and map N+1 is a ball, one of them should not exist.

### The difficulty contract

Section 1 says what makes a map *good*. This says what a map is allowed to do
to be *hard*, and it is the rule the built ladder breaks most often - level 9
passed every other check in this document and is still the worst map on the
ladder.

> **A map is hard because the board poses a problem with MORE THAN ONE ANSWER,
> and the player's build decides which answer is CHEAPEST - never whether they
> can answer at all.**

Three kinds of difficulty are ruled out by that sentence. Each is easy to author
by accident, and each produces a map that is unpleasant in a different way.

**Not hard by precision.** The core verb is irreversible and partly blind: a
completed cut permanently removes space, there is no undo, and the player cannot
see what a cut will cost before committing to it. A map that demands the right
cut every time is not testing skill, it is charging for a guess. Difficulty has
to live somewhere the player can *see* at decision time.

**Not hard by build.** If the build decides the outcome, the map was decided in
the shop, before the player pressed start. Losing then teaches nothing they can
act on: the fix is not available this run, and the only response is to come back
better equipped - which is a grind, and it is the thing the meta-progression
exists to avoid. A build should change *how* a map is solved, never *whether*.

**Not hard by hidden fail state.** A map that can be quietly made unwinnable by
a legal move is not difficult, it is broken with extra steps. See the slack rule
below, and anti-pattern *No slack on a counted clause*.

Build-gating has no legitimate home on the ladder. It used to be allowed in
**ascension**, where the player opted into the difficulty; Ascension has been
removed, so a map that needs a particular build is simply wrong.

#### The slack rule

> Every clause that counts objects must have **more objects on the map than it
> counts**.

`smashed: 2` needs at least three breakables. `terminals: 2` needs at least
three terminals. A clause with exactly as many objects as it requires makes
every one of them load-bearing, so a single cut that buries one ends the map -
usually with no sign on screen, and often many cuts before the game admits it.

Counted **per class** for `smashed`: `2 of monoliths` on a board of thirty
shards and two monoliths has no slack at all, whatever the total says. See
section 1.1.

This is not a style preference. Measured across the ladder as it was when the
rule was written, every map the bot lost to `objectiveBuried` had zero or one
spare, and slack was the cheapest repair available: one entity per map, no code,
and it converts *requires perfection* into *requires competence* without touching
a single threshold.

Act I has since been rebuilt on runs of one-touch bricks rather than single
slabs, and its counts raised to about half of what each map carries (L5 asks 2
of 4, L6 and L7 ask 6 of 12, L9 asks 6 of 11). By the count above that is slack
five or six, which is the opposite of the problem this rule was written for.


#### 1.1 Shards and Monoliths

> A map's breakables are **two** things, and a clause that counts them together
> makes one of them pointless.

| | Shard | Monolith |
|---|---|---|
| flag | `brittle: true` | `breakable: true` |
| costs | any single contact | three hits of accumulated damage |
| reads as | pale glass | warm amber |
| authored | 4 to 34, in runs and squares | 1 to 4, as structure |

The rule is the break **cost**, not the size: a shard is something a ball does
to you on its way somewhere else, a monolith is a plan. `lib/destructibleClass`
owns that rule, and it is the only place that decides.

Why the split exists, in the words it was reported in: *"if you have to smash
five objects and there are six small bricks and one large yellow object, why
would you ever go for the big one?"* You would not. Against one counter the
monolith is strictly the worse buy, so a mixed map was really a shard map with
decoration.

**So a clause says which:**

```yaml
- kind: smashed
  count: 6
  of: shards        # shards | monoliths | any
```

`of` may be omitted, and then it means `any`, which is what every clause
authored before the split meant. **On a map holding BOTH classes it may not be
omitted** - `winSpecProblems` refuses that spec, because it is exactly the one
in the question above. A map that wants both carries two clauses and both are
independently reachable: the cut refusal, the stranding check and the markers
all ask per class, so a fence that orphans the last monolith is refused even
with every shard still in reach.

**Monolith is a singular word.** "Break the monolith" reads; "break three of
the monoliths" does not, quite. Prefer `count: 1` on a monolith clause and put
the volume in the shard clause, which is what 12 and 13 do.

**A shard square is not a free swap for a monolith.** Converting one is a
geometry change before it is a content change: a 130x24 bar is a barrier the
cutting plays around and a 62x66 square of four shards is not. Measured on
level 18, that swap alone cost 6/8 wins to 4/8 on the eight-seed sweep with the
clause held equivalent, and the conversion was reverted. Convert the redundant
object, never the structural one, and sweep before and after.

**How the ladder uses them** (after the split):

| shape | maps | what it teaches |
|---|---|---|
| shards only | 5, 6, 7, 9, 17 | the cheap break, in volume |
| monoliths only | 8, 11*, 13*, 18 | the deliberate break |
| both, one billed | 11 | they are different: the square is there and unwanted |
| both, both billed | 12, 13 | two bills, neither pays the other |

\* 11 and 13 carry a shard square as well; the entry above says which of their
clauses bills it.

#### When the map has only ONE monolith

> A clause naming a class needs **a spare of that class**. The slack rule is
> per class, and it is strict: more than it counts, not as many as it counts.

Asked as a design question about level 17, which carries thirty-four shards and
one yellow monolith: would it not make sense to require the monolith? It reads
as an oversight, and the instinct is right in general - see level 19 below,
which does exactly that.

On 17 the sweep says no, and loudly. Adding `1 of monoliths` took it from **5
wins of 8 to 1**, and five of the seven losses were `objectiveBuried`. One
object with no spare, embedded in the middle of the wall the launcher is firing
at, is the load-bearing shape this rule exists to forbid: the refusal stops the
cut that would bury it, but a capture cascading off a legal cut elsewhere still
can, and then the map is simply over.

Nothing caught it before the sweep did, which was the real finding. The gate
only refused a count ABOVE the available, so zero spare was legal, and the YAML
slack test that does demand a spare was not class-aware. Both are strict and
per class now.

**Two ways to make a monolith matter on a one-monolith map**, when you want to:

| | |
|---|---|
| give it a sibling | a second monolith is the cheapest fix, and it is what 11, 12 and 13 do. Sweep after: a monolith is usually structure, so adding one changes the board before it changes the content. |
| let the object pay for itself | a **chest** already does. See below. |

#### The chest pays its own way - and that was not enough

The chest is a monolith by the rule (amber, three hits), and it is the one
monolith that pays for being broken: smashing it grants a run reward. The
argument this section used to make was that the reward alone answers "why
would you ever go for the big one", so a chest on a map with no spare could
stay out of the win.

**Played, it did not.** The review of level 7 said it in as many words: "has
both shard and monolith, but only shards in the AC, so why go for the
monolith". A reward the player only learns about after breaking the thing is
not a reason to break it. So 7 and 9 now count a monolith, and pay for the
slack the honest way - a second monolith on the board (7 has two chests, 9 a
chest and a plain slab) - rather than by leaving the line out.

Level 17 is the one exception, by decision rather than by rule: its lone vault
chest across the wall of shards was asked about directly and kept out, because
one monolith has no spare (5 of 8 became 1 of 8 with it required). It is that
map's greed hook, and it is listed by name in `everyObjectIsInTheWin.test.ts`.
**Level 19 requires two of its four chests**, which is the shape to reach for:
four of a thing is slack, and "open two of the four" is a real choice.

#### Slack is in LANES, not in objects

And it did not behave like slack. Raising those counts alone, on eight seeds:
L6 fell from 7 wins to 3, L7 from 7 to 4, L13 from 8 to 3, and every single loss
was `objectiveBuried`. Twelve bricks stacked into one divider share one pair of
lanes, so a single ordinary fence can orphan the lot - nine spare objects and
nothing to spare at all.

Two things follow, and the second is the one worth remembering:

- **Count the ways in, not the things.** A run of twelve behind one doorway has
  the slack of one object. Spread the same twelve across two walls the balls
  reach from different sides and it has real slack.
- **A buried objective is now a refused cut, not a lost map.** `applyCut`
  refuses a fence that would put the smash clause out of reach, exactly as it
  already refuses one that would orphan a ball: nothing is spent and the board
  is unchanged (`smashReach.cutWouldBurySmashes`). That is what makes counts at
  half playable, and it is worth more than slack was: on the same sweep it took
  L17 from 2 wins to 5 and L18 from 5 to 6 with their counts untouched.

#### How to give a map a second answer

The answer count is not a mood, it is a property you can count while authoring.
A map has N answers if there are N independent routes to its hardest clause.
The three levers, cheapest first:

1. **Slack** - more objects than the clause counts, so no single one is fatal.
2. **Topology** - at least two approaches to each objective, so walling one off
   is a cost rather than an ending.
3. **Build affinity** - at least two archetypes that shortcut the map in
   *different* ways. If only one build helps, the map is build-gated; if none
   does, the map has no reason to sit where it does on the ladder.

Write all three down in the map's premise before placing an entity. If you
cannot name two answers, the map has one, and one answer plus an irreversible
verb is the definition of *requires perfection*.

### 1.2 Every object is a promise

> **Anything a map puts in front of the player is in its win, is a hazard,
> or is that map's named greed hook. Nothing else.**

The rule a play review of the whole built ladder came down to. The maps rated
weakest all had the same fault, and it is not one the checklist below used to
catch:

| map | verdict | what was on the board and out of the win |
|---|---|---|
| 3 | not good | a light syntax box, on a map otherwise identical to 2 |
| 4 | so-so | a patrol, guarding a doorway for a win that never involved it |
| 5 | ok | two bonus boxes on the map that introduces the shard |
| 7 | not good | a chest ("why go for the monolith") |
| 9 | bad | a box and a chest on the act's skill check ("weird win conditions") |
| 13 | ok | 12's bumpers, slabs and shards, and a mirror nothing needed |
| 15 | weird | four bouncy walls, and two wells a player could ignore |
| 16 | strange | phasing pillars that could not be passed (a bug) and a bonus box |

A bright object on the board reads as an objective. When the win ignores it,
the map has made a promise with nothing behind it, and the player spends
attention on it and learns nothing. The maps rated well (1, 2, 10, 12, 14, 17,
18) are the ones where every object either IS the win or is plainly in the way
of it. 14 was called "fantastic" for introducing gravity "without
distractions"; 18 "innovative" because its windmill turns inside the room the
map pays for.

**Three corollaries**, each of which a map in the table broke:

1. **The new mechanic is needed to finish.** A Meet that the win routes around
   is decoration. 13's mirror now bends the only fence that closes its box;
   15's well now feeds the cup the win asks for; 4's guard now walks across
   the box's door.
2. **Every class of breakable shown is counted, per class.** Shards and
   monoliths are two things (section 1.1); a map showing both asks for both.
   A reveal is exempt: breaking it is how the zone behind it is reached.
3. **A bonus zone is a greed hook or nothing.** Only 11 (the pocket behind the
   curtain the shot opens) and 18 (the room the windmill turns in) keep one.
   In act I every box is a gate: the teaching band cannot afford a symbol that
   sometimes matters.

`everyObjectIsInTheWin.test.ts` pins corollaries 2 and 3, with the exceptions
listed by name; `mapHookPlacement.test.ts` pins act I's gates. Corollary 1 is
not lintable, which is what the map's written premise is for: a premise that
names the new mechanic and not the win, or the win and not the mechanic, is
the finding.

**The harshness this rule could cause is handled where it happens.** Putting
the box in level 3's win would have put a lost life on the map that teaches
the box, because a fence that sealed it empty used to fail the map on the
spot. That fence is refused now, with a message (`areaReach.cutWouldBuryArea`),
exactly as a fence that would bury a slab the win needs already was.

### Case study: why level 9 is the worst map on the ladder

Level 9 is the last map before the first boss. It is level 7's map with five
knobs turned in the same direction, two maps later, with no new mechanic taught
in between:

| | L7 | L9 |
|---|---|---|
| clear target | 22% left | **16%** left (claim 84%, not 78%) |
| balls | 2 | **3** |
| obstacles | 4 | **8** |
| the reachable breakable | `partition`, 26x455, spanning half the board | `seam`, 26x180, tucked at x=130 |
| the vault | open (`vault-lip` only) | **closed** - `vault-jamb` walls the chest into an alcove |
| mover | 150, open floor | **175**, patrolling the doorway at x=437 |

Both objectives sit at opposite ends (`seam` at x~130, `chest-9` at x~700-810),
the clause is `smashed: 2`, and the map carries exactly two breakables. So it
asks the player to **claim 84% of the board while keeping two far-apart objects
reachable, with no spare on either** - using a verb whose whole job is claiming
space. The main action is the thing that loses the map, and nothing on screen
says which cut did it.

Against the contract: one answer, no slack, and the failure is invisible until
long after the mistake. The bot goes 0/4 and dies faster here than on any other
map on the ladder - 7.3 cuts with 66% of the board still standing.

It is not a hard map. It is a map with a hidden fail state.

---

## 2. The grammar: 27 mechanics in 5 families

The engine supports 27 headline mechanics. That is a large vocabulary for 31
non-boss maps, and for a long time it showed: `coloredArea` was on 19 maps while
`cage`, `latch` and `rotor` were on none. All three are placed now (18/29, 26/31,
13/22), and `mechanicSpread`'s unused list is empty - but the pressure that
produced that gap has not gone anywhere. The easy mechanics keep winning, which
is what the ledger below is for.

Grouping them into families is what makes the vocabulary affordable. **A
family's first member costs a full teaching map. Its siblings cost a third of
one**, because the player already has the family's grammar: once you know a
mirror, a one-way membrane is a half-step, not a new idea.

| family | members | the family's grammar |
|---|---|---|
| **A. Solids that change** | breakable, chest, reveals, deformable, phasing, latch | *this wall will not be the same wall in a minute* |
| **B. Solids that redirect** | mirror, bend, one-way, ball gate, portal | *this wall changes where a thing goes, instead of stopping it* |
| **C. Machines that move balls** | mover, rotor, launcher, bumper, gravity well | *this thing acts on its own schedule, not yours* |
| **D. Rules on the ground** | syntax area, fence ground, WIP limit, thread lock, pinned mutator | *the board is not uniform; where and how you cut is priced* |
| **E. The scripted board** | terminals, cage, data stream, charge, delivery box, pickup spots | *something happens that you did not do* |

Family order across the ladder is deliberate: **A and D first** (they change the
sealing problem without changing the physics), **B and C next** (they change
where balls go, which is harder to read), **E last** (the board acting on its
own is the least predictable and needs the most literacy).

### The mechanic ledger

Every mechanic gets a status, and the status decides what it costs.

- **Meet** - earns a full teaching map where it is the only new thing.
- **Compressed** - a family sibling, taught in half a map alongside an older
  mechanic's development beat.
- **Seasoning** - never a map's subject. Texture, or a tuning knob. Must still
  appear on at least 2 maps (`mechanicSpread`'s floor) or be marked
  `headline: false` in `src/lib/admin/mechanicSpread.ts`.

| mechanic | family | status | meet | use | also on |
|---|---|---|---|---|---|
| syntax area | D | Meet | 3 | 4 | 8, 9, 10 (boss), 11, 13, 15, 18, 20 (boss), 24, 28, 29, 30 (boss), 33, 35 (boss), 37, 40 (boss), 42, 45 (boss) |
| mover | C | Meet | 4 | 7 | 8 (a sliding door), 9, 10 (boss), 17, 18, 19, 23, 29, 41 |
| breakable | A | Meet | 8 | 11 | 12, 13, 18, 21, 25, 29, 32 |
| chest | A | Compressed | 7 | 9 | 11, 13, 15, 16, 17, 19, 23, 27, 32 |
| reveals | A | Compressed | 8 | 11 | - |
| pickup spots | E | Seasoning | 8 | 9 | - |
| launcher | C | Meet | 11 | 12 | 17, 42 |
| bumper | C | Compressed | 11 | 12 | 16 |
| deformable | A | Compressed | 16 | 25 | - |
| phasing | A | Meet | 16 | 28 | 20 (boss) |
| brittle | A | Meet | 5 | 6 | 7, 9, 11, 12, 13, 17 |
| shard bomb | A | Seasoning | 5 | 6 | 7, 9, 11, 12, 13, 17 |
| box blast | A | Seasoning | 11 | - | - |
| rotor | C | Compressed | 17 | - | - |
| mirror | B | Meet | 13 | 36 | - |
| terminals | E | Meet | 22 | 38 | - |
| portal | B | Meet | 21 | 33 | 37 (Break), 39 |
| WIP limit | D | Meet | 32 | 34 | 35 (boss), 44 |
| cage | E | Compressed | 22 | 29 | - |
| thread lock | D | Seasoning | - | - | `headline: false`: a lock count in an authored win is the `locks` clause, asked from map 1 |
| gravity well | C | Meet | 15 | 21 | 28, 29, 43 (Break) |
| one-way | B | Meet | 23 | 31 | - |
| delivery box | E | Meet | 23 | 38 | 39, 44 |
| fence ground | D | Meet | 24 | 27 | 41 (Break) |
| charge | E | Meet | 25 | 32 | 44 |
| latch | A | Compressed | 26 | 34 | - |
| data stream | E | Meet | 26 | 27 | - |
| ball gate | B | Compressed | 33 | 42 | - |
| pinned mutator | D | Seasoning | 14 | 19 | - |
| live outer walls | D | Meet | 14 | 19 | - |
| syntax area (gate) | D | Meet | 3 | 4 | 8, 9, 10 (boss), 13, 15, 20 (boss), 24, 28, 30 (boss), 33, 35 (boss), 37, 40 (boss), 42, 45 (boss) |
| bent shape | B | Seasoning | - | - | `headline: false` |
| polygon shape | - | Seasoning | - | - | `headline: false` |
| the second ball | - | roster | 2 | - | - |

This table is **checked against `public/map.yml`** by `ladderLedger.test.ts`. It
was wrong for a long time - it described a plan, and the maps were built to a
different one - so it is now a claim the suite can falsify rather than a note
someone has to remember to update.

**Four rules the shipped ladder breaks, recorded rather than quietly fixed:**

1. **Level 16 debuts two at once**, phasing and the deformable. That one is
   deliberate and is the compressed-sibling rule working rather than breaking:
   they are the same family read from opposite ends, so meeting one against the
   other is cheaper than meeting either alone. It is still worth listing,
   because "deliberate" is what every violation claims.
2. **Ball gate debuts at 33**, inside the act that is supposed to introduce no
   new primitives.
3. **The launcher appears on 11 and 12 only**, and portal, delivery box, thread
   lock and pinned mutator on one map apiece. A Meet with no Use is a mechanic
   the player sees once and never has to understand. (The bumper came OFF this
   list: 12, 13 and 16.)
4. Phasing used to debut on the level-20 BOSS, which is the worst place on the
   ladder to learn anything. That one IS fixed: it meets at 16, with its family
   beside it, and the boss is no longer anyone's first encounter with it.

5. **Level 17 took the slot the plan had given portal, WIP limit, rotor and
   terminals**, and spent it on brittle bricks instead (the first Demolition
   map, section 11). Their rows moved to 18 without anyone deciding what 18 is
   actually about, so 18 was over-booked on paper: four Meets in one row is not
   a map, it is a queue. Whoever authors 18 picks one and moves the rest, and
   the ledger will say so when they do.

   **The rotor is the first one taken back.** 17 now carries one (the wiper
   sweeping the airspace over its barrel), so the row reads 17 and 18's queue is
   three rather than four. It went there rather than waiting for 18 because a
   sweeping arm is Demolition's own idea: the archetype's premise is that the
   balls are the player's hammer as well as their enemy, and an arm that bats a
   rising serve back into the glass is that sentence as a machine. It had also
   been implemented in the engine and authored on zero maps for its whole life,
   which is the one state worse than being late.

   **18 then took none of the remaining three, and that was a measurement
   rather than a preference.** It was drafted as Meet WIP limit and the budget
   was swept at four values against the map's own par of 8:

   | budget | bot wins | what it means |
   |---|---|---|
   | 10 | 0 of 8 | every seed `outOfFences` at 31-56% remaining |
   | 14 | 0 of 8 | seven of eight `outOfFences` |
   | 20 | 2 of 8 | |
   | 26 | 4 of 8 | 3.25x par: a counter in the HUD that never binds |
   | none | 5 of 8 | |

   The bot needs 21-36 cuts to win this map and 17-27 to win level 17, both
   against a par in single figures, because it does not plan cut economy at all
   - it cuts on a timer. So on THIS ladder any budget tight enough to teach a
   WIP limit reads as an unwinnable map in the sweep, and any budget the sweep
   survives is not teaching anything. That is a fact about the pairing, not
   about level 18: **a WIP limit wants a map with a high threshold and a short
   board**, where par and the budget can sit close together. 19 is a better
   home for it than 18 was, and the row moved there rather than shipping the
   first fence-budget map on the ladder at 0 of 8.

   So 18 carries **no new mechanic**, which is not a gap: eleven of the
   thirty-one planned maps carry none, and they are where the combinations
   live. It is the rotor's second map, which is the thing act II actually owed
   after 17 introduced one.

Rule 1 replaced an older entry that said level 11 debuts THREE at once
(launcher, bumper and deformable). That was the pre-rebuild plan, not the map:
the 11 that shipped carries a launcher and nothing else new.

**20 debuts across 31 playable maps**, so 11 maps carry no new mechanic at all.
Those 11 are not filler: they are where the combinations live, and they are the
reason the vocabulary is worth having.

Introduction rate: **10 new things across maps 1-15**, **10 across 16-34**. The
back half was meant to introduce faster, on the argument that by map 16 every
new mechanic is a family sibling of something already known. It does not: the
rate is flat, and the tail (33's ball gate, 34's mutator) arrives in the act
that is supposed to be pure combination. That is a real finding about the
shipped ladder, not a target to edit this number toward.

---

## 3. The teaching unit: Meet, Use, Fight, Break

A mechanic is not introduced, it is **developed**. This is kishotenketsu, the
same four-beat structure Nintendo uses to teach a mechanic, develop it, twist it
and discard it inside a single Mario stage; here the four beats are spread
across an act instead of a level.

| beat | name | what the map does |
|------|------|-------------------|
| 1 | **Meet** | The mechanic alone, safe, legible. Nothing else on the map is new. |
| 2 | **Use** | The mechanic **is** the greed hook. You must operate it deliberately to get paid. |
| 3 | **Fight** | The mechanic as a hazard, crossed with an **older** mechanic, under space or fence pressure. |
| 4 | **Break** | The mechanic inverted, so the lesson it taught is turned against you. |

**Only beat 1 is solo, and "solo" means nothing else is NEW.** A Meet map may
freely be the Fight beat of an older mechanic; that is how 18 teachings fit into
31 maps. What a Meet map may not do is ask the player to learn two things at
once.

### The rules

1. **Every mechanic is a greed hook at least once.** One that is only ever a
   hazard never becomes interesting, it just becomes tax.
2. **Every act ends with a skill check before its boss.** No new toys on that
   map. The boss is never the first test of the act's content.
3. **The inversion is mandatory** for anything with a Meet map. A dormant well,
   a `reveals` that frees balls instead of gifting space, an obstacle whose
   *absence* is the hazard.
4. **The difficulty spine is independent of features.** Thresholds and cuts
   follow the spine below, whatever happens to be on the map.
5. **The code gates are part of the schedule.** See section 7.
6. **A safe first contact.** A Meet map must let the player get the mechanic
   wrong without losing the map. Wrong should cost tempo, not a life.

---

## 4. The combination matrix

This is the tool the back half of the ladder is built from. Lay every mechanic
against every other; each cell is a candidate premise. Most cells are empty or
dull. The interesting ones are worth writing down, because *nobody finds them by
authoring one map at a time* - which is precisely how the ladder ended up with
19 colored-area maps.

### What makes a combination legible

A combination map is only worth building if all three hold:

1. **The player can name both mechanics.** Both have had their Meet, at least
   two maps earlier.
2. **The pair produces a behaviour neither has alone.** If you can describe the
   map without mentioning one of them, it is not a combination, it is a map with
   a decoration on it.
3. **The chain is at most three links.** A breakable hiding a portal into a
   `const` room is three (conceal + transport + price). Four is soup: the player
   cannot attribute an outcome to a cause, and an unattributable outcome teaches
   nothing.

### The filled cells

Read as *row mechanic acting on column mechanic*.

| combination | the behaviour neither has alone | map |
|---|---|---|
| breakable **conceals** portal | a shortcut you must pay to discover, into a room priced at 2x | 15 |
| breakable **supports** reveals | smashing the floor resizes the bonus box you already sized a pocket for | 8 |
| mirror **bends** the only fence line to a chest | the vault whose approach cannot be drawn straight | 12 |
| portal **poisons** a pocket | the cheapest-looking seal on the board pays nothing, because a region holding a live portal cannot lock | 14 |
| launcher **fires into** a mirrored lane | speed is permanent and the lane aims it at you | 16 |
| bumper **brakes** a launched ball | the map's own answer to its own wager, paid for out of a fixed bank | 12 |
| launcher **fires into** a brittle wall | the pull is also the hammer: power buys pay, speed and damage at once, and the wall opens where the shot lands | 17 |
| deformable **taxes** a launched ball | the wall that never breaks is the only thing that takes speed back | 25 |
| gravity well **aims** into a pocket you cannot reach straight | the well becomes the aiming device, not the hazard | 22 |
| one-way **drains** into a sealed room | a pocket that fills itself, and then you cannot get out either | 23 |
| terminals **wake** caged balls mid-seal | the fence you spent wiring is the fence you needed for the neck | 18 |
| phasing **uncovers** a charge fuse | the slab will not be there in 1.4 seconds, and neither will the wall you anchored on | 27 |
| fence ground **prices** the cheapest chamber | the easiest pocket on the board is the longest stand-still | 24 |
| WIP limit **vs** a syntax area | the bonus is affordable or the map is, not both | 13 |
| ball gate **sorts** a launcher's roster | the barrel fires four types and only one may enter the paying lane | 34 |
| latch **opens** on your own progress | the wall you were using as an anchor leaves when you succeed | 31 |
| data stream **crosses** fence ground | the one lane you must cross is the one that builds slowest | 28 |
| chest **inside** a phasing shell | the vault is only reachable on the half-cycle | 32 |
| delivery box **replaces** the seal | a lock that only counts somewhere specific, and the trip is the map | 29 |
| gravity well **under** a portal mouth | what comes out does not go where it was aimed | 21 |
| mover **patrols** a portal pair | the shortcut is open on a schedule you do not control | 33 |

### Generating new cells

When a map has no premise, do not reach for a ball. Take two mechanics that
have both been met, and ask the four questions in order:

- **Conceal**: can A hide B, so finding B is the reward for operating A?
- **Transport**: can A move a ball into B's reach, or out of it?
- **Price**: can A make B expensive, or free?
- **Invert**: can A turn B's lesson against the player?

Most pairs answer one of the four. A pair that answers none is not a map.

---

## 5. The ladder

> **Acts II, III and IV were deleted and rebuilt one map at a time, and acts V
> and VI were added past 35.** The owner extended the ladder to 45 on
> 2026-10-29, with music for 41-45. `public/map.yml` is forty-five maps in six
> acts, every one built. Where a table records what an old map used to be,
> it is kept as a record of what was tried and where it went wrong (see the
> difficulty contract in section 1 and the case study on level 9), not as a
> specification to reproduce.
>
> The old maps themselves are in `src/test/fixtures/retired-maps.yml`, where
> they serve as engine-test fixtures and as worked YAML examples. They are not
> loaded by the game and nothing in them is owed a place on the new ladder.
>
> Two things track the rebuild automatically. `mechanicSpread.test.ts` pins the
> twenty mechanics the engine has and the ladder no longer places - that list is
> the rebuild's checklist, and a name comes off it when a map places it. It
> emptied with act IV. `featureSchedule.test.ts` keeps `MIGRATED_ACTS`, which
> holds all six acts and may only grow.

Space demanded is `100 - sizeThreshold`. It climbs within an act and may only
fall on the map straight after a boss, which is the breather. Bosses sit below
the map before them: a boss is about its objective, not about the clear.

```
Act I    60 -> 84    Act III  86 -> 93    Act V    94 -> 95
Act II   84 -> 91    Act IV   92 -> 95    Act VI   95 -> 96
```

Past 95% the spine flattens, and that is the honest reading of the board: at a
threshold of 5 there is almost no ground left to demand, and a map that asks for
96% is already asking for every ball sealed. So acts V and VI do not raise the
dial; they raise the stakes with the roster, the clock, and combinations of
mechanics the player has met twice.

`expectedCuts` (the archive's par; a ladder map has none since TOOLBOX_PLAN.md
step 5, its toolbox being the budget) is deliberately **not** monotone: it
says how many seals a map's topology is built around, so a map of fewer, larger chambers legitimately wants
fewer cuts than its neighbour. What is forbidden is a collapse, so a map may sit
at most one cut below its act's high-water mark.

### Act I - Onboarding (1-10)  *(built)*

*Owns: sealing, the bonus pocket, the solids that change, the first machine.*
Maps 1-3 never rotate. Power-up tokens begin at 8.

Authored at **variety 0 and randomShapes 0** throughout: see section 7.2 for
why, and change it back only once the runtime gap guard measures what ships.

| L | new | develops | premise |
|---|---|---|---|
| 1 | - (the doorway) | - | Two rooms, one doorway, one ball. Locking every ball wins outright, so the corner nook is a button marked "finish now". |
| 2 | the second ball, **split locks** | topology | The same doorway, two schedules, and a win that asks WHERE. One ball sealed in each half, so the doorway stops being scenery: it is the thing keeping the two balls apart, and you have to spend it at the right moment. |
| 3 | **Meet** syntax area | topology | The light syntax box is the win: clear the board and lock a ball inside it. (It was a bonus; a box the win ignored read as a promise with nothing behind it.) |
| 4 | **Meet** mover | **Use** syntax area | A guard walks across the box's door, so closing the box is "can I draw it NOW". (It guarded a doorway for a split-lock win that never involved it, and read as scenery.) |
| 5 | **Meet** brittle | - | One touch opens a slot in a short column, and the doorway beside it is already open. The verb, with nothing else attached (its bonus boxes and its patrol came off for contradicting that). |
| 6 | - | Fight brittle | Each room's best pockets are alcoves walled with the shards the win asks you to break: keep an alcove, or spend it. |
| 7 | **Compressed** chest | Use brittle, Fight mover | The chest is in the win: one monolith of two chests, plus four shards. The better chest sits behind the patrol, the other in the open. |
| 8 | **Compressed** reveals | Break syntax area, Break mover | The box is behind a curtain only a ball in its room can break, and a sliding door in the only doorway decides who gets in. |
| 9 | - skill check | all of act I | No new toys, and the win names each one: the box, four shards of ten, one monolith of two, at 81%. |
| 10 | BOSS | - | *(out of scope, taken separately)* |

### Act II - The Sprint (11-20)  *(built)*

*Owns: pressure, the machines that add speed, the redirectors.*
Procedural slots unlock at 11. Rainbow 11, white 12, green 13.

#### 11 "Sprint Planning" - Meet launcher, Use reveals, Compressed bumper  *(built)*

**Revised after the play review:** at full throttle the balls were impossible
to lock, so the top of the pull was a trap rather than a wager. Two green
bumpers now sit off the barrel's line, each a pure brake: five percent a bump,
ten bumps deep, and once spent they only redirect (`bounceKick: 1`), never the
pop bumper that speeds a ball up. Measured at full throttle with no cuts, the
balls hold 2.8x base speed without them, and fall to 2.5x, 2.1x and 2.0x at 5,
15 and 30 seconds with them. Its four shards (the square that replaced the old
sump) are in the win too, two of four. 14 of 16 on the sweep.

**You commit to a scope before you know how the sprint goes.** The barrel holds
the whole roster and is the first thing you touch, and the pull sets two numbers
for the rest of the map: the launch power multiplies the map's base pay AND the
ball speed, one to three times. There is no safe default. Fire hard for the
money and play a fast map, fire soft for a calm map at base pay, and you choose
before a single fence exists - you cannot even cut until the barrel is empty.
The moment it is, the barrel dematerializes, section by section from the muzzle
back, and its footprint is ordinary floor. A launcher is therefore never a
piece of furniture: it does not shape the board after the shot, and a design
that wants a wall where the barrel stood has to put one there.

The line is the second half of the same decision, and it is the map's rather
than the player's: the barrel sits in one corner and the curtain over the paying
pocket is in the far one, 3 degrees off the barrel's axis, so the shot opens the
pocket. What the pull decides is how fast the roster arrives there and what the
map is bought at. The aim cone that used to sit here (35 degrees either side)
was removed with the fan it justified: see the launcher row in section 7.1.

**The greed hook is the reveal, and it is the Use beat it was owed.** Level 8
met `reveals` as the map that hides its own board; here it is the thing you
operate to get paid. The cells behind the curtain start REMOVED - already
counted as cleared - so breaking it *adds* board and the space target gets
harder, while the `var` pocket inside pays 1.5x on a lock. That is the trade
stated in one object: pay in board to be paid in multiplier.

| | opening the curtain | leaving it shut |
|---|---|---|
| space to clear | more, by the whole corner | less |
| the pocket | lockable, pays 1.5x | never |
| what the shot bought | the pocket | position and tempo |

Three breakables (`slab` centre, `sump` lower right, `curtain` top right) against
`smashed: 1`, so the requirement has slack two ways: it can be answered wherever
the roster ends up, and no single seal can bury it. The `deadline` beat breaks
the slab at 22% remaining rather than the 45% act I uses - low enough that a
player who engages with the map never sees it, and high enough that a board
cleared without smashing anything cannot end in silence.

**The Turn** is the `crunch` spike at 30% remaining: the map takes back some of
the calm a soft shot bought. It is the map's own idea turned on the player,
which is what a Turn is for.

**What it does NOT do**, deliberately: no procedural `slots`, though the gate
opens at 11 - a partly random board is the wrong ground for a Meet. No rainbow
ball, though `balls.yml` unlocks it at 11: rainbow spits out a new ball every
ten seconds, which is a second thing to learn arriving by accident, so the
roster is pinned to `[red, blue]`, the two types with no ability at all, and the
speed the player sees is the speed they chose. And one Meet only - the map it
replaces debuted launcher, bumper and deformable at once, against the one-Meet
rule, and is the only map that ever did.

**Bot sweep, 8 seeds:** 7 wins, average 17 cuts against par 7. The loss is an
`objectiveBuried` at 45% remaining, which takes burying all three slabs. Act I's
own smash maps score 0-2 of 4 on the same bot, so this is the strongest content
map on the ladder by that measure. The board was flat at first and the bot ran
out of clock on it; the `rafter` is what fixed that, and it is why an open square
is not a topology.

#### 12 "Velocity" - Use bumper, Fight launcher  *(built)*

**Revised after the play review:** the bumper now meets on 11 as a brake that
never accelerates, so this is its development beat: the bank, and the red pop
bumper it turns into once the bank is spent. The rest of the entry stands.

**The same wager as 11, one layer down: the board will buy your speed back, and
it has a fixed amount of money.** The launcher returns - this is its Use beat,
so it is no longer the new thing - and it now fires into bumpers.

A bumper is two machines wearing one coat, and the player can see which is which
(green with hours, red without):

| | what it does | what it costs |
|---|---|---|
| **green** | pays an hour AND takes 5% off the ball | one hour out of a fixed bank |
| **red** | the pop bumper: kicks the ball FASTER | nothing, and nothing left to pay you |

Five hours a bumper, one per bump. So a hard launch is a *bigger* harvest - the
faster the ball, the more braking it wants, and every brake is an hour banked -
right up to the point where the cluster is drained and the same objects start
accelerating a ball you already made too fast. **The Turn is not scripted here.
It is the moment the player spends the last hour**, and they choose when it
happens.

The map asks `space 15` and `smashed 1` against three slabs, so the requirement
survives wherever the balls end up and no single seal buries it. The `deadline`
beat breaks the centre slab at 21% remaining, the same low rescue level 11 uses.

**Bot sweep, 8 seeds:** 7 wins, average 19 cuts against par 8. The loss is the
clock at 2% remaining, not a dead end.

#### 13 "Code Review" - Meet mirror  *(built)*

**Someone else decides where your work goes.** A fence that meets the mirror
reflects and keeps going, so one drag becomes a bent line, and the syntax box
sits where no straight fence closes it. The box is the win: clear to 86% and
lock a ball in the box the mirror is for.

**Rebuilt after the play review ("too similar to the previous one").** It was:
12 and 13 carried the same bumpers, the same monolith strut and sump, the same
square of shards and the same win (one monolith, two shards), with a mirror
added to 13 and its box a bonus nothing asked for. The mirror, the thing this
map introduces, was never needed to finish it. All of 12's furniture came off,
and the box became the win, so the mirror is how the map is finished rather
than an ornament beside it.

`ballSpeedScale: 0.75` stays, so a bent cut can be planned; a 12% speed spike
at 35% remaining is the Turn, charging for planning too long.

**Bot sweep, 16 seeds:** 13 wins, three `areaUnreachable`.

#### 14 "Downtime" - Meet gravity. The board itself is the mechanic  *(built)*

**Everything falls, the floor throws it back, and the side walls will not let a
ball hide in a corner.** Asked for as "gravity on the whole board, with bouncy
outer walls". Two things had to change on the way in, and both are worth reading
before authoring another map like it.

**"Bouncier" cannot mean what it usually means.** Gravity here is a STEERING
force: the heading bends toward the pull and the magnitude is never touched, so
a ball loses nothing on a bounce and can never come to rest. Nothing was taken,
so nothing can be given back - a livelier wall can only mean a FASTER ball. The
axis that carries the idea is therefore **direction**, and the four edges read:

| edge | behaviour | why |
|---|---|---|
| bottom | `kick: 1.15` | a trampoline that keeps the sideways component, so a ball leaves still travelling across the board |
| left / right | `bearing: right` / `left` | anything that reaches a side is thrown back across, so no corner is a hiding place |
| top | `kick: 0.85` | a lid. The floor's kick has to go somewhere, and a damping ceiling is what stops the map ending at the speed cap |

**A pure `bearing: up` on the floor would have been the bug.** It reads like the
obvious way to say "bouncy" and produces a ball in a vertical orbit inside one
column: it stops touching the board, and a board the balls do not touch is
captured wholesale. The floor takes a kick, the SIDES take bearings. That is the
section 9 rule again, from a fourth direction.

**It never rotates, and that is not a shortcut.** Gravity pulls screen-down and
does not turn with the board (section 7.3), so a dealt-sideways version has its
trampoline on a side wall and its lid on the floor: correct in one deal out of
four. `neverRotates` is new and deliberately narrow - rotation is most of this
game's replay value, and a map that opts out is spending it to buy something
specific.

It pins `steady_gravity`, a new pin-only mutator (`weight: 0`) whose sequence is
just `[down]`. The shipped `gravity_well` turns the pull through all four
directions, which is the right feel for a map about being pushed around and the
wrong one for a map whose floor answers the pull.

**Superseded.** Level 14 now pins `tipping`, and both mutators named above are
gone. Gravity comes in two kinds only: gravity **wells** (local, `gravityWells`
on a map) and **full-map gravity** (a `behavior: gravity` mutator). Full-map
gravity is never rolled at random (`isRollable` in `mapMutators.ts`), always
tilts (its sequence turns through more than one direction) and always gets a
bouncer on all four sides (`resolveBoardEdges`), filled in for any side the map
does not author.

The greed hook is the `var` pocket in the TOP left: under a downward pull, high
ground is the expensive ground.

**Bot sweep, 8 seeds: 7 wins**, average 22 cuts against par 8.

**A split lock was tried here and taken back** (act II review, "fence off a
percentage and lock a ball"): `splitLocks: 1, axis: horizontal`, one ball
high and one low under the pull. It sweeps 5 of 8 against 8 of 8, and four
pinned tests hold this map at `locks: 1` on purpose (`botBanksTheWin`: a
prompted map is won on every seed; `splitLockWin`: the clause is spent across
the ladder, not twice in three maps; `level14`: a map with nothing operable
asks only what it honestly can). What the review was asking for turned out to
be the map's IDEA, which the player was never told: the premise is now the
ticket's summary (AcceptanceTicket).

**These rows describe the maps that shipped BEFORE the rebuild.** They used to describe
a plan - mirror at 11, WIP limit at 13, portal at 14, launcher at 16 - and the
act was built to a different order. Both tables read as authoritative and
neither said which was stale, which nearly cost act II a ground-up rebuild to
match a document that was itself the artifact. `ladderLedger.test.ts` now checks
these numbers against `map.yml` so this cannot happen twice.

**Rows 11-13 were rewritten to match what shipped**, and it is worth saying what
they used to say, because it is the same failure this section opens with. They
described the pre-rebuild plan - launcher plus bumper plus deformable all on 11,
phasing at 12, rotor at 13 - while the maps that were actually built are
launcher at 11, bumper at 12, mirror at 13. Two authoritative-looking tables
disagreeing about the same five maps is exactly what `ladderLedger.test.ts`
exists to stop, and it only checks the LEDGER, so this table drifted unwatched.
The per-map entries below and the ledger above are the authority; this table is
now a summary of them rather than a rival to them.

| L | new | develops | premise |
|---|---|---|---|
| 11 | **Meet** launcher | Use reveals, Fight breakable | You commit to a scope before you know how the sprint goes: the pull sets the pay AND the speed, and the aim can buy the pocket or buy position, never both. *(built)* |
| 12 | **Meet** bumper | Fight launcher | The machine that pays you is the machine that speeds the map up. *(built)* |
| 13 | **Meet** mirror | Use bumper | A cut that banks. Where you start a fence stops being where it ends. *(built)* |
| 14 | **Meet** real gravity, a turning room, live outer walls (symmetric) | Use pinned mutator | An empty board, four identical bouncy walls, a pull that actually accelerates and a quarter turn every ten seconds. Catch one in flight, on a floor that will be a wall before you finish. *(built)* |
| 15 | **Meet** gravity well | Use live outer walls | Two patches that pull, on a board where nothing else does. 14 is the pull you cannot escape; this is the pull you can walk around, and choose not to. *(built)* |
| 16 | **Meet** phasing, **Compressed** deformable | Use bumper | Three objects that disagree about how fast the balls are: two that hand speed out, one that drinks it and keeps the marks, and two pillars that are not always there. *(built)* |
| 17 | **Compressed** brittle | Fight launcher, Use chest | The launcher fires the roster at a wall that breaks on touch, and the win wants eight of its fifteen bricks gone. Fire hard and the wall goes fast, and so does the map. *(built)* |
| 18 | *(none)* | **Fight** rotor, **Use** const area | A windmill owns the middle of the board, and the room it turns in is the pocket that pays triple. Its two doors are corner necks the arm closes in turn, and a fence grown into a mover costs a life, so every cut across the centre is a bet on where the arm will be. *(built)* |
| 19 | *(none: the skill check)* | **Fight** mover, **Use** pinned mutator, Use chest | A pinwheel of four patrol bars on a board that turns a quarter every ten seconds. The layout has the same symmetry as the tilt, so every turn deals the same room with a different floor, and the pull brings the balls to a chest every phase. *(built, ladder ends here)* |
| - | *(displaced from 19)* **Compressed** cage, **Compressed** thread lock, and the WIP limit, terminals and portal Meets | - | Moved to act III (21+): act II's skill check is gravity with movers now, and a skill check introduces nothing. Portal landed on 21, terminals and the cage on 22; the WIP limit and the thread lock went on to act IV (see 21). |
| 20 | BOSS | - | The chained pair: two commits on a chain that shreds fences, each taking two traps, and both halves shipped into the box. *(built)* |

#### 15 "Standup" - Meet gravity well  *(built)*

**A well hangs over a cup on the floor, and the win is a ball in the cup.** The
well pulls down into the cup's mouth, so it is not terrain to route around: it
is the thing doing the aiming, and the read is when to trust it - let it drop a
ball in, then close the lid across the cup's mouth before the ball bounces back
out through the well. This is the combination cell "gravity well aims into a
pocket" (section 4), spent as the well's Meet because it makes the well
necessary to the win rather than beside it.

**Rebuilt after the play review ("bouncers on all sides, but no general
gravity; should introduce gravity wells by better design").** It was a bare
board with two wells a player could ignore, four bouncy sides carried over from
14 - where they exist to keep a falling board alive, and with no global pull
here were only noise - and a `locks: 2` win that never mentioned a well. The
sides are plain now; the bouncy walls stay on 14 and 19.

**Measured that the well does the job.** Eight seeds, twenty seconds, no cuts:
balls spend 13.2% of their time in the cup with the well and 6.2% without. On
the sweep the win rate is 15 of 16 either way, and the well saves a third of
the cuts (median 14 against 20). A helper, not a gate, which is right for a
Meet.

#### 16 "Tech Debt" - Meet phasing, Compressed deformable, Use bumper, Fight split locks  *(built)*

**Three objects that disagree about how fast the balls are.** 14 and 15 were
terrain maps, bare boards where the whole read was a pull. 16 puts the furniture
back and picks all of it to argue about one quantity: two bumpers hand speed out
and pay for it, one deformable slab takes speed away and keeps a permanent mark
of how much, and two phasing pillars vanish on a nine-second cycle and shove
everything within 220 units 35% faster as they go. The map's difficulty is not a
threshold, it is a number that will not sit still.

**Why two debuts on one map.** Phasing MEETS here and the deformable is
COMPRESSED beside it, which is the one shape the ledger allows a two-mechanic
map (level 8 does the same with reveals and the colored-area gate). They are
both family A - *this wall will not be the same wall in a minute* - read from
opposite ends: the pillars are never the same wall twice and forget everything,
the slab is the same wall forever and forgets nothing. Meeting one against the
other is cheaper than meeting either alone, and it is the whole argument for
compressing a sibling.

**The divider is the map.** The middle is a wall in three pieces - pillar, slab,
pillar - and only the middle piece is permanent. So the board is two rooms for
about five seconds and one room for about four, over and over, and that sentence
is the entire premise. Both pillars run the same cycle in phase, deliberately:
two different cycles gives four states and a board nobody can read, and a MEET
gets one relationship stated as loudly as possible.

**The asymmetry that is the tactical content, and will look like a bug.** A
fence always terminates on a pillar, whatever phase it is in - phasing governs
BALLS, not cuts (`castRayWithReflections` reads `game.walls` and never consults
the phase; `phasing.ts`'s header says "balls / fences / chains pass through",
which overstates what the code does). So the divider is a reliable thing to cut
AGAINST and an unreliable thing to trap against. That is worth having, and it is
why both pillars sit out in the open with a clear neck to the frame: a pocket
should never want one as a side.

**What the sweep can and cannot tell you.** 16/16 wins, 22.8 bot cuts, 8.8%
left, par 9 (ratio 2.53, against 13's 2.62, 14's 2.59 and 15's 2.81). Then the
variant sweep, and it is worth reading as a lesson about the harness rather than
about the map:

| variant | wins | bot cuts |
|---|---|---|
| shipped | 16/16 | 22.8 |
| pillars permanent (phasing off) | 16/16 | 23.9 |
| pillars removed entirely | 16/16 | 23.4 |
| slab not deformable | 16/16 | 23.7 |
| no bumpers | 16/16 | 21.2 |
| 4s cycle | 16/16 | 22.6 |
| 16s cycle | 16/16 | 23.3 |

**The bot cannot tell any of them apart**, and that is not evidence the map is
flat. The bot cuts on a fixed cadence and never waits for anything, so a
mechanic whose whole content is WHEN you act is invisible to it - the same
finding level 15 recorded about the tilt, arriving from a different direction. A
sweep can tell you a map is winnable and what it costs in cuts. It cannot tell
you whether a timing mechanic is interesting.

**So the divider was measured on the balls instead**, with no reference to the
bot's cut policy, counting how often a ball crosses x=450 in a fifteen-second
run:

| | crossings per run |
|---|---|
| no pillars at all | 9.3 |
| pillars permanent | 5.8 |
| **shipped (9s cycle)** | **3.3** |

The phasing divider separates the board MORE than a permanent one, which is the
opposite of what it was built to do and the most interesting thing the map
turned up. The likely cause is the phase-out shockwave: the doorway opens and
shoves everything near it away in the same instant, so the window that looks
like an invitation mostly is not one. Stated as a hypothesis, because the
measurement establishes the ordering and not the reason.

**The hypothesis was wrong, and the real cause was a bug.** Reported from play:
"balls can never pass through a phasing object". Both collision systems
skipped a phased-out pillar, but the region check after them threw a ball
straight back out of its footprint, so a pillar was solid in every phase. With
that fixed the same measurement reads **7.9 crossings per run** (5.9 with the
pillars permanent, 7.4 with none): the pillars now open the board, which is
what the map was built on. The review also found the map "doesn't use" them;
it did not, because they could not work. Its bonus box, which the win never
mentioned, came off. The sweep reads 12 of 16 now that balls really cross
sides; the losses are split-lock strandings the bot cannot see coming.

#### 17 "Deprecation" - Compressed brittle, Fight launcher, Use chest  *(built)*

**A wall of glass along the top edge, three rows deep with the vault set into
the back row, and a serve fired up into it from the bottom. Every strip you
seal from the bottom shortens the bounce, so clearing the board is how you
chew the wall faster.** The first map of the Demolition archetype (section
11); the plan it was built from, the two layouts it went through first, and
the sweeps, are in `DEMOLITION_PLAN.md`.

**What is new is the brick, not the smash.** Every act II map already asks
`space + smashed`, so a smash clause teaches nothing here. What the map adds is
a breakable that goes on one touch, thirty-four of them in three rows with
8-unit seams, so only the front row is exposed and the wall is chewed layer by
layer: the chest in the back row is genuinely hidden behind it. Brittle is
family A's compressed sibling (breakable met at 5, fought at 6), which is what
leaves room for the launcher's third beat on the same map.

**The verbs line up, which is the design.** The balls rain off the wall and
cross the whole board on the way back. A horizontal cut below the lowest ball
captures a strip of floor (space) and shortens the bounce (smash), so the
ordinary way to clear this map is also the fast way to break it, and a player
who understands that seals from the bottom up. The serve is the launcher's
Fight beat: the pull is the opening volley straight up into the front row (the
barrel's line runs through brick-b6 dead centre), and the roster then falls back
onto a board you have not cut yet.

**The one rule, and it is visible.** A horizontal cut ABOVE every ball
captures the wall's region with the wall in it, and the map ends as
`objectiveBuried` on the spot, one life, named on the overlay. That is
Arkanoid's "do not drop the ball" turned upside down, and it is the read the
map is built around: the bricks ring as required, the balls are where they
are, and the line you draw is either under them or over them. The random bot
has no such read and buries the wall on five of eight seeds, most above 50%
remaining, which section 9 would normally call a layout smell; here it is the
rule doing its job on a player who cannot see it. A *vertical* cut with every
ball on one side buries about half the wall and must stay survivable, which
is what sets the count.

**The clause names less than half the wall, and the wall is the slack.**
`smashed: 16` against thirty-five breakables is slack nineteen. It is a tempo
lever, not a gate, and that was measured: with no cuts at all, accidents alone
break sixteen bricks in three to fourteen seconds, twenty-four in eight to
twenty-nine, and the whole wall inside the clock on a third of seeds, because
a one-touch wall the balls fall back onto is hit constantly. A player sealing
the floor makes every one of those numbers smaller. The reach guard refuses
any pocket around an unbroken brick while smashes are outstanding, so the
map's lockable ground - the superior pocket under the corner shelf - sits at
the bottom, away from the wall, and the order of play is smash first, seal
second.

**Greed hook: the vault**, three real hits in the back row, reachable only
once the two rows under it are gone. The cost is the fast ball you fired hard,
which is the one that gets there and the one you least want loose. **The Turn
is the `crunch` spike at 30%**: faster balls hit harder and more often, so the
wall goes faster late, and the strips you have not yet sealed are crossed
faster too.

**A serve aimed at a seam.** The barrel first sat centred on the board, which
put its straight shot on the 8-unit seam between two bricks; the first ball
struck two brick corners at once and logged "no valid region" on six of eight
seeds. Moved 34 units so the shot lands on a brick's centre: zero afterwards.
Worth knowing for any launcher pointed at a brick grid.

**Shard bombs are met here.** One brick in ten carries one from this map on
(`shard_bombs.start_level: 17`), and this is the wall built to be blown up:
three rows deep with 8-unit seams, so a bomb in the front row takes the bricks
round it more than one deep, and one near the vault opens the back row early.
The armed harness wins 7 of 8 at 22.9 cuts against 6 at 27.3 disarmed (section
8): the bombs are tempo, which is what this map's clause already is.

**Bot sweep, 8 seeds, 60s:** 3 wins at 19 to 20 cuts against par 9, 5
`objectiveBuried` (the horizontal-cut rule above), no violations, one benign
ownership recovery. Level 11 on the same harness reads 8 of 8, so the bot is
not broken, it is blind to the rule.

**Both of those numbers were measured on a harness that was not playing this
game**, and they are kept above only as the record of what was believed. The
sweep had no Scope Creep, no beat speed spike, no ball-to-ball collisions and no
rolled mutator (see section 8). On the corrected harness:

| | wiper at 55 deg/s | wiper at 30 | no wiper |
|---|---|---|---|
| bot wins, 8 seeds | 2 of 8 | 4 of 8 | 4 of 8 |

So the claim this paragraph used to make - that the rotor made the map BETTER,
3 of 8 to 5 of 8 - was an artefact. **A fast arm made it markedly worse**, and
the honest reading is the ordinary one: an arm sweeping the lane the serve
climbs is a hazard, and on a map whose losses are already three quarters
`objectiveBuried` it buries the objective faster. The wiper now runs at 30
deg/s, which holds the map at the same 4 of 8 it has without one, so the
mechanic costs the map nothing and a full traverse takes four seconds instead
of two - slow enough to read, which is what a timing hazard wanted anyway.

#### 18 "On Call" - Fight rotor, Use const area  *(built)*

**A windmill owns the middle of the board, and the room it turns in is the
pocket that pays triple.** No new mechanic: this is the rotor's second map, the
development 17 owed it, and the first map built around something the player can
take hold of rather than only time.

Two L-walls make a room 220 across with a neck at the NE and SW corners, 70
units each. A 200-long arm turns inside it at 70 degrees a second, pivoted at
its own middle, reaching 100.5 - which is 9.5 short of every inner face, a seam
no ball fits through. So the arm never touches a wall and never leaves the room,
and twice a revolution it swings across a corner and squeezes that neck to about
25 units a side. **The room has two doors and they are never both properly open
at the same moment.**

The prize is a `dark` bonus area painted on the room's floor (2x, `required:
false`). Sealing it costs two cuts, both across a corner the arm periodically
fills - and a fence grown into a mover costs a LIFE, which is the level-4 rule
the wiper on 17 restated. That is the whole map: **every cut across the centre
is a bet on where the arm will be.**

**Two answers.** Seal the room for the 2x and accept two bets, or ignore it
entirely and work the outer board - three slabs in three different quadrants
carry the `smashed: 2` clause (four breakables on the map, so the count has
slack), and a superior-sized nook in the bottom-left corner pays 2x for one
cheap 75-unit cut. Skipping the room costs nothing but the multiplier.

**The Turn** is the room's south wall: a breakable that the beat force-breaks at
26% remaining, or that the balls break themselves at three hits. Either way the
room stops being a room, its SW neck widens into most of a side, and the pocket
that was two cuts becomes a much longer one. The player who took the prize early
is paid for it; the one who was saving it for later finds it gone.

**Control Freak is aimed squarely at this map and is not needed by it.** Brake
the arm and the bet becomes a decision; crank it and you choose which door is
shut; a bumper flings a ball off the arm into the outer slabs. None of it is
required - the sweep below ran with no upgrades at all - which is the
anti-pattern about build-gating being honoured rather than argued with. The bot
cannot use the upgrade either way, which is the stricter reason nothing on the
map may depend on it.

**Bot sweep, 8 seeds, 60s: 5 of 8**, 20 to 30 cuts against par 8, no
violations; two `lockedOut` and one `objectiveBuried`. Measured on the corrected
harness (section 8), with Scope Creep running, the balls colliding and the
mutator rolled from the run seed as a player's would be.

The windmill is neutral to the bot: the same map with the arm deleted also
sweeps 5 of 8. That is the right result rather than a disappointing one - the
room is a BONUS, so a player who ignores it should be able to clear the map, and
the bot ignores it by construction. What the arm costs is the multiplier, and
the bot never goes for multipliers.

**It was drafted with a fence budget and shipped without one.** See rule 5 under
the mechanic ledger for the four-budget sweep that settled it; the short version
is that this ladder's bot needs 21-36 cuts against a par of 8, so no budget can
be both teaching-strength and survivable, and the WIP limit moved to 19.

#### 19 "Hotfix" - Fight mover, Use pinned mutator, Use chest  *(built, skill check)*

**A pinwheel of four patrol bars on a board that turns a quarter every ten
seconds.** Act II's skill check, so nothing on it is new: the accelerating,
turning pull from 14, the mover from 4, the chest from 17 and four bouncy walls.

**It has the tilt's symmetry, on purpose.** `tipping` turns the room a quarter
every ten seconds, so the layout is four-fold symmetric: one bar in front of
each wall, all four sweeping the same way round, and a chest on each floor.
Turn the board a quarter and it lands on itself. A tilt therefore deals a
different floor but never a different map, and the read you made before the
turn is still the right shape after it. A lopsided board would make each of
the four phases its own map and turn the tilt into noise.
`level19Pinwheel.test.ts` pins the symmetry, so an edit that breaks it fails.

**The eye is safe and empty.** No bar patrols into the middle square, so a cut
there never meets a mover, but the pull keeps the balls out of the middle too.
They fall to the ring, where the bars sweep and a fence grown into one costs a
life. Cutting safely and cutting where the balls are are two different places.

**The win is two chests of four.** The pull brings the balls to a chest every
phase, so the smash comes to you; the other two are the greed hook, and each
one means fencing next to a bar. Chests (monoliths) rather than plain
breakables, because act II already has breakable, brittle and syntax areas on
four of its maps each and a fifth would let one idea own the act.

**Turn:** a 12% speed spike at 40% remaining, announced.

**Bot sweep, 8 seeds, 60s: 6 of 8**, 15 to 26 winning cuts (median about 20)
against par 8. Level 18 sweeps 7 of 8 on the same harness. The two losses are a
timeout with the space already cleared and a run whose cuts kept dying on the
bars. A 4-seed, 40s soak with the bars moving found no ball stopped for a
quarter second.

It displaced the drafted 19 briefs (cage, thread lock, WIP limit, terminals,
portal): those Meets moved to act III in the ledger, since a skill check
introduces nothing.

#### 20 "Merge Conflict" - BOSS  *(built)*

**Two commits tangled by a chain that shreds every fence it sweeps across, and
both halves have to be shipped into the box.** Each half takes two traps: the
first can be anywhere and costs no life (the half tears free, faster and
smaller, and reverts one of your fences), the second has to be inside the light
syntax box, and both halves have to end up there. Nothing is new, which is the
boss rule: phasing met on 16, the gate box on 8 and 10, and the chain is the
boss's own weapon rather than a mechanic anyone has to learn. The two phasing
pillars are the mitigation: the chain drapes over a standing pillar and snags
the pair, which is the window to cut in, and when the pillar phases out it
shoves the pair free again, so the window is on a clock the player can read.

**Bot sweep, 8 seeds, 60s: 1 of 8** at hp 2, five `lockedOut` (the bot traps
both halves outside the box) and two stalls. At hp 1 it reads **0 of 8**, so
the second trap is not what costs the bot; the box is, twice over. Level 10
reads 4 of 8 on the same harness with one boss, and a pair whose every half
must be zoned compounds that. A boss sweep is a floor (section 8): the bot
aims for a zone only when a ball is already inside it, and nothing on this
board drives one there.

### Act III - Legacy Code (21-30)  *(built)*

*Owns: the board acting on its own schedule.*
Board tilt unlocks at 21. Lodestone 21, black 25. Default clock 40s.

**What moved on the way in.** The brief queued five Meets on 21 (portal,
terminals, cage, WIP limit, thread lock), which rule 5 under the ledger already
called a queue rather than a map. The portal took 21, terminals and the cage
took 22, and the WIP limit and the thread lock went on to act IV (32 and 31):
the bot spends two to four times par on every map of this ladder, so a budget
tight enough to teach reads as an unwinnable map in the sweep (the level-18
record), and a Meet nobody can measure should not be the first thing an act
does. Wells sit on 21, 28 and 29 rather than 21, 22, 28 and 29, because the
schedule caps a mechanic's spread at its owed count until its act is complete
(`featureSchedule`: four maps, owed at 30), and 29 is the one that needs the
well for the tilt. 22 lost its rotor to the same arithmetic the other way: a
Meet with two family siblings beside it had no room for a third machine.

Space demanded climbs **86 -> 93** (thresholds 14 -> 7), cuts 8 -> 9.

| L | new | develops | premise |
|---|---|---|---|
| 21 | **Meet** portal | **Use** gravity well | A portal drops balls on the other branch, and the well under its mouth throws them at the slabs. The breather after the boss, and the first map past the tilt gate. *(built)* |
| 22 | **Meet** terminals, **Compressed** cage | - | Three balls asleep at three terminals; a fence past a terminal boots its ball so you can trap it, and the pen is where you put the one you just woke. *(built)* |
| 23 | **Meet** one-way, **Meet** delivery box | Fight mover | Balls fall through a membrane they cannot climb back over, straight at the mouth of the box below, and the win is one delivered. *(built)* |
| 24 | **Meet** fence ground | Break syntax area | The box is the cheapest pocket on the board, and the ground under it builds fences at half speed. *(built)* |
| 25 | **Meet** charge | Use deformable, Break breakable | A fence over a fuse blows a plug nobody could break by hand, and the blast fractures your own fences. Black ball unlocks here. *(built)* |
| 26 | **Meet** data stream, **Compressed** latch | - | A fence drawn along the seam harvests it, and the curtain across the seam lifts after your first lock. *(built)* |
| 27 | - | Use data stream, Use fence ground | The seam runs down a pipe of cold ground, and the fence that harvests it is the slowest one you will draw. *(built)* |
| 28 | - | Use phasing, Fight gravity well | The box's wide door is a wall that is not always there, and the well sweeps the balls at it either way. *(built)* |
| 29 | *(none: the skill check)* | Use cage, Use breakable, Fight mover, the tilt | Everything act III taught at once: a pen, two shields, a patrol and a room that turns. *(built)* |
| 30 | BOSS | - | A black build shatters every fence on the board every twenty seconds, so the one trap has to be built inside one window. *(built)* |

#### 21 "Cherry Pick" - Meet portal, Use gravity well  *(built)*

**A spine splits the board into two branches with one neck at the bottom, and
a portal pair joins the two top corners.** A ball into the near mouth comes out
of the far one, on the other branch, with no walk round the spine. The well
sits under the far mouth and bends every arrival down, so what comes out does
not go where it was aimed: it is thrown at the two slabs stacked under the
well (the combination cell "gravity well under a portal mouth", spent as the
portal's Meet because it makes the portal the fast way to the win). The slabs
are the win, one of two, and the long way round the neck is the safe answer
that costs tempo. A portal is solid to fences and open to balls, and a pocket
holding one cannot lock, so the top of each branch is ground you cut around,
which gives the map its order. Tilt chance 0.3: the first map past the gate.

**Bot sweep, 8 seeds, 60s: 6 of 8**, 18 to 24 winning cuts against par 8; the
two losses are the clock at 5% and 20% remaining, and one of those is the
stall heuristic firing on a run that made 43 cuts.

#### 22 "Cold Start" - Meet terminals, Compressed cage  *(built)*

**Three balls are asleep, one at each terminal, and a sleeping ball holds its
pocket shut.** A fence routed past a terminal lights it and boots its ball, so
wiring is the verb, and the win asks for two of three. The cage is family E's
compressed sibling and the answer to the question wiring creates - what do you
do with a ball you just woke while you draw the next fence.

**Slack is in lanes here, measured.** Drafted with both top terminals above
their sleepers, the sweep stranded a seed at 77% remaining after five cuts:
one horizontal fence across the top strip, with every sleeper below it,
captured both terminals' ground at once. Each terminal now sits on a different
side of its sleeper (above, below, to the right), so no single straight fence
can separate two of them from every sleeper, and a cut costs at most one.

**Bot sweep, 8 seeds, 60s: 6 of 8**, 14 to 32 cuts against par 8; one clock
and one stranding, late, at 45% remaining after fourteen cuts.

#### 23 "Backlog" - Meet one-way, Meet delivery box, Fight mover  *(built)*

**One design, two halves, and not split across two rungs** (the level-14
lesson): a divider across the middle with a membrane in its slot that balls
fall through and cannot climb, and the box straight under the slot with its
mouth facing up, so a ball that drops through the membrane is falling at the
mouth. A delivery is not a lock - nobody sealed it, it was taken somewhere -
which is the verb this map adds. The patrol sweeps the upper side of the slot.
The box reserves its interior, so feeding it does not calm the map; the win
wants one of its two deliveries, the second is the greed hook.

**The box first sat off to one side and the sweep read 1 of 8**: three
`lockedOut` and four clocks with the space already cleared. A mouth the
traffic never crosses is a box nobody fills by accident, and the bot has no
strategy for content, so that number was the layout and not the bot. Under
the slot: **6 of 8**, 13 to 24 cuts against par 8, two clocks at 5% and 12%.

#### 24 "Cold Cache" - Meet fence ground, Break syntax area  *(built)*

**The dark box in the corner is the win, and it is the cheapest pocket on the
board: two fences close it against the frame.** The ground under it builds
fences at half speed, so the cheapest pocket is the longest stand-still, and a
ball in the box while your fence crawls across is the whole read (cell "fence
ground prices the cheapest chamber"). Two posts make the rest of the board a
pair of chambers on ordinary ground, where the clear is done.

**Bot sweep, 8 seeds, 60s: 6 of 8**, 19 to 35 cuts against par 8; two clocks.

#### 25 "Blast Radius" - Meet charge, Use deformable, Break breakable  *(built)*

**The divider is two deformable bars with two forty-hit plugs set into the
middle: a breakable nobody breaks by hand**, which is the inversion of the slab
the player has been smashing since level 8. Under each plug is a fuse; a fence
over a fuse arms the charge, 1.4 seconds of telegraph, and the plug is blown
out of the wall, flinging the balls nearby and fracturing your own fences
inside the blast. One plug of two is the win, so there are two fuses and two
answers, and the reach guard refuses a cut that would bury a plug like any
other needed slab. The bars keep their dents and charge the balls for them
(the deformable's Use). The black ball unlocks here and is the other answer:
double damage against a plug. A `deadline` beat breaks plug-a at 22%.

**Bot sweep, 8 seeds, 60s: 8 of 8**, 18 to 28 cuts against par 9, with a blast
or two on every seed: the bomb inside each plug (lib/bombCore.ts) finishes it
once the balls have chipped the hull, which is what makes a forty-hit slab
survivable for a bot that cannot arm a fuse.

#### 26 "Telemetry" - Meet data stream, Compressed latch  *(built)*

**A seam runs down the middle of the board, and a fence drawn along it
harvests the spans it covers.** The curtain sits across the seam's middle span
and latches: it opens after the first lock and stays open, so before that a
fence down the seam stops at the curtain and harvests what is above it, and
after it the same fence takes the lot. That is the latch's whole lesson in one
object: the wall you were cutting against leaves when you succeed.

**Sized by the sweep.** At one span of two the bot stranded three seeds of
eight (`requirementUnreachable`: a cut that claimed the middle took both
spans). At one span of **three**, a cut costs a span and not the map:
**6 of 8**, 11 to 25 cuts against par 8, two strandings.

#### 27 "Throughput" - Use data stream, Use fence ground  *(built)*

**The seam runs the length of a pipe down the middle, and the pipe is cold
ground**: a fence along the seam builds at less than half speed for its whole
length, exposed in the one lane every ball crosses. Two spans are the win, so
a short trace in one half of the pipe and a second in the other is an answer,
and a single full-length trace is the greedy one. The four racks make the
halves chambers rather than open halls.

**Slack in lanes, again, and it took two rounds.** A cut across the pipe above
every ball claims every span above it. At two of three the bot stranded five
seeds of eight; at two of four, three. The seam is five spans now and asks for
two: **4 of 8**, 18 to 31 cuts against par 9, two clocks and two strandings at
6% and 7% remaining, which is a player fencing badly rather than the layout
(section 9: early and high is the map, late and low is the cut).

#### 28 "Race Condition" - Use phasing, Fight gravity well  *(built)*

**The dark box is the win and it sits in a room with a wide door that is not
always there**: a phasing wall, solid for most of a nine second cycle, gone
for the rest. The well in front of it pulls right, into the room, so the balls
are swept at the wall whether it is there or not. A ball goes in when the door
is down; the lid across the door is cut when it is up, since a fence
terminates on a pillar whatever its phase (the level-16 asymmetry, used).

**A room with no permanent way in is captured at load.** Drafted with the
phasing door as the only opening, the sweep read **0 of 8**, every seed
`areaUnreachable` on the first cut: section 7.6's rule, reached from a new
direction - the reach guard reads a standing door as a wall, and a box no
ball can reach is a box the first cut strands. A 60-unit slot beside the door
stays open always; it is the slow answer, the door is the fast one. With it:
**6 of 8**, 15 to 36 cuts against par 9, one clock, one `areaUnreachable`.

#### 29 "Postmortem" - the skill check  *(built)*

**Four balls, seven percent, two shields in the way and a pen in the far
corner.** Nothing new: the cage from 22, the shields from 8, the patrol from 4,
the well from 15, and the tilt the act unlocked (chance 0.35, so a third of
the clear tiers turn the room a quarter, and down stays down, so the well
lands on a different one of its four bearings each time). The vault in the
bottom-right pays double and is the greed hook; its lip is the lane the patrol
sweeps. One shield of two is the win.

**Bot sweep, 8 seeds, 60s: 6 of 8**, 16 to 32 cuts against par 9; the two
losses are the clock at 9% and 12% remaining.

**Every number above was taken at the 40s default clock** the act's maps play
at (mapTiming's ramp), on the corrected harness (section 8), with the bombs
armed and the mutator rolled from the seed. The clocks in the loss columns are
that clock, not the sweep's 60s budget.

#### 30 "Force Push" - BOSS  *(built)*

**Every twenty seconds the black builds stop, shudder and shatter every fence
on the board, finished or not.** Act III's subject - the board acting on its own
schedule - turned on the one thing the player owns. Nothing outlives the next
push, so each trap is built from scratch inside one window; the wind-up is the
tell, and a freeze held over it buys a second look.

**Two builds, one slow and one fast, and two light boxes** (bottom left and top
right), asked for as "the boss on level 30 should be harder". They are loose,
not chained (the chain is 20's and 35's), and either box takes either build.
`bossBall.speedScales` gives each its own speed, 0.9 and 1.6 against the old
single 1.25: the slow one is the build you can plan a trap around, and the fast
one is why it cannot be left for last. A trapped build stays trapped through the
next push, because the wipe takes fences, never a locked pocket. One post sits a
fence's length from each box's open side: the anchors a fast trap is built
against. The clock went from 80s to 110s (two traps), and the reward from 16 to 20.

Two engine changes came with it. The gate's 70% coverage rule pooled every gate
box together, so with two boxes a pocket that took one box whole covered half
the pool and did not count; it now reads each box on its own
(`regionCoversAnyArea`). And a boss trapped outside the boxes used to end the
map only through the lock-out, when nothing was left in play; with a second
boss still loose the map ran on to the clock, unwinnable. It now fails on the
trap (`bossOutside`, coloredAreas.bossTrappedOutside), on every boss map.

**Bot sweep, 16 seeds, on the map's own clock: 2 of 16** (the single-boss
version: 4 of 16), every loss a `bossOutside` (a build trapped outside the
boxes). Bosses are the bot's floor, not the map's: it has no plan for a zone it
must herd a ball into, and the board's chaos swings a boss sweep by several
seeds on a single radius.

### Act IV - Crunch (31-35)  *(built)*

*Owns: the budget. Every cut is priced.* The last two rules that put a price
on the cut itself arrive here, the WIP limit (D) and the ball gate (B's last
sibling), and each lands on an older mechanic's second map, which is how act
III's single-use list was paid off. Space demanded climbs **92 -> 95**, cuts 9
-> 10, and every map authors **45s**: the default clock would be 30 from 31 on
(mapTiming's ramp), which no act III pace survives with the seals this act adds.

**The thread lock is not a Meet, and finding that out was part of the act.**
It was briefed for 31. But `threadLockRequired` only shapes a DERIVED win, and
a lock count in an authored win is the ordinary `locks` clause, which maps 1, 2,
14 and 16 already ask for. So it is seasoning in the ledger (`headline: false`),
and 31 and 34 ask for locks as a price rather than as a lesson.

**The engine fix the act needed (section 7.6, the third bite).** A membrane, a
gate and a portal mouth were walls to the capture flood, so a room whose only
way in was one of them was captured on the first cut, and the ball that came
through later was thrown back. 31's drain did nothing after the first cut on
any seed, and 33's strip was captured before the compass could reach it. The
flood now crosses them, and the stranding checks ask where a ball could ever
get to rather than which region it stands in.

| L | new | develops | premise |
|---|---|---|---|
| 31 | - (two locks in the win) | **Use** one-way | Every ball drains through a membrane into the ward, and the win wants two locked before they all get there. *(built)* |
| 32 | **Meet** WIP limit | **Use** charge, **Use** chest | Twenty-six fences have to cover the board and the vault behind the plug, so you choose when the vault opens. *(built)* |
| 33 | **Compressed** ball gate | **Use** portal | Only the compass may cross the gate down to the box, and the portal is the way down for everyone else. *(built)* |
| 34 | *(none: the skill check)* | **Use** latch, **Use** WIP limit, two locks | Twenty-two fences clear the board and lock two balls, and the bar that saves you fences lifts at your first lock. *(built)* |
| 35 | BOSS | - | A chained pair wipes every fence every twenty-five seconds, so each half is worn down in one window and shipped in the next. *(built)* |

#### 31 "Triage" - Use one-way, two locks  *(built)*

**A wall down the board with a membrane in its middle that balls cross going
left and never coming back.** The right is the intake, the left the ward, and
the win wants two balls locked on top of the clear. The membrane is the map's
clock: every ball drains into the ward in its own time, the intake it leaves is
captured for free, and the cheap locks (the intake's, the superior nook under
the top-right lip among them) are only there while a ball is.

**Drained the wrong way first.** Drafted with the ward on the right, every
seed started with all three balls already in it: balls spawn round the board's
centre (initGame), and the centre was on the ward side, so the intake was empty
before the first cut. Flipped, the drain runs 30-45s, measured with no cuts.

**Bot sweep, 16 seeds: 16 of 16**, 12 to 31 cuts against par 9. A breather
after a boss, like 21 (14 of 16).

#### 32 "Story Points" - Meet WIP limit, Use charge, Use chest  *(built)*

**Twenty-six fences, and a vault in the top-left corner sealed by a plug no
ball breaks by hand.** The plug is in the win, and the vault behind it (a
`reveals` area) opens as new board the moment the plug goes, so every fence its
ground costs comes out of the same budget. A fence over the fuse blows the plug
when YOU choose, early, while the budget is fat; leave it and it goes by itself
at 25% remaining, when the vault is the last thing you can afford. The chest
inside is the greed hook.

**It first asked for the clear alone, with the vault as pure greed, and the
lock rush caught it** (`ladderWins`): a map that carries content its win ignores
can be finished by sealing every ball fast, and a fence budget makes that rush
cheaper, not dearer. With the plug in the win and a deadline as its slack (in
time, since there is one plug), the vault always opens; the choice is when.

**The budget is the bot's floor, and says so.** Unbudgeted the bot needs 25-36
cuts here (three times par) and wins 15 of 16. Swept at five budgets: 20 reads 1
of 16, 22 2, 24 3, **26 7 of 16**, 28 10. 26 ships; a human at par has a dozen
to spare, and only a playtest can say how far below 26 it should go (section 8,
"a WIP limit the bot cannot meet says nothing").

#### 33 "Access Control" - Compressed ball gate, Use portal  *(built)*

**A wall across the lower third whose only door is a gate the compass alone
may cross; below it is the box, and the win wants a ball locked in it.** The
compass walks down whenever it likes; every other ball needs the portal, whose
near mouth sits in the open left of the upper board and whose far mouth drops
it into the strip beside the box. Two answers, and they are different balls.

**0 of 16 before the engine fix**, every seed `areaUnreachable` on the first
cut: the strip was captured as unreachable while the compass stood a door away.
After it, a corner mouth still stranded six seeds (an ordinary cut isolated the
corner, then the compass locked somewhere else). Moved into the open board: **9
of 16**, the losses the bot locking every ball outside the box, which section 8
calls the expected result on a content map.

#### 34 "Code Freeze" - the skill check  *(built)*

**A bar across the middle, latched to open at the first lock, under a budget of
twenty-two, with two locks in the win.** The bar is the cheapest anchor on the
board and the first lock takes it away, so the order is the map: build against
it and lock afterwards, or lock early and redo the plan without it. Both ends
stand 120 clear of the frame, because a latch that sealed a room would have the
room captured on the first cut. Swept at five budgets: 20 reads 4 of 16, **22 7
of 16**, 24 11, 26 12, none 16.

#### 35 "Burn Rate" - BOSS  *(rebuilt; LATE_GAME_PLAN.md)*

**Act IV's subject as a fight: one build, three traps, twenty-six fences for
the whole fight.** It was "Hard Fork", the chained pair from 20 under the push
from 30, which once 30 became a pair under the push made 30, 35 and 45 one
fight. Now nothing wipes your work: every fence stays, and every one is one
fewer. The first two traps can be anywhere and the third must be in the light
box, top left (400 square, up from 335: at 335 the bot won 0 of 16, every loss
the last trap landing outside). Two plain posts are free anchors.
**Bot sweep, 16 seeds: 2 of 16**, the same as Hard Fork. It puts the WIP limit
on three of act IV's five maps, which `mechanicSpread.test.ts` now pins as
deliberate.

**Act IV states its win.** Two rules fall out of that:

- **A gate never replaces the clear.** Every authored map still requires
  `space`, so a gate is a second thing to do while doing the first, not a way to
  skip the map. This costs a `win:` block: a gate area with no authored win
  derives to `[{area, count: 1}]` and the space clause disappears entirely
  (`resolveWinSpec`), so "clear AND lock one in the box" has to be stated. Level
  8 is the first map outside act IV to state one, and that is why.
- **A win that names a ball must pin the roster.** Ball types are otherwise
  picked from `maxBalls` and unlock levels, so a `lockType` clause left to the
  roll can produce a map that is unwinnable through no fault of the player.
  `winSpecProblems` flags it and the map builder shows the flag.

### Act V - Scale (36-40)  *(built)*

*Owns: the inversions.* Rule 3 under the teaching unit says the inversion is
mandatory for anything with a Meet map, and the ladder through 35 spent its
Breaks on act I's and act II's mechanics. Act V turns the portal against the
player, and gives the last single-use mechanics their second map: the mirror
(13), the delivery box (23) and the terminals (22). Space demanded **94 -> 95**,
cuts 10, clocks authored at 45s.

| L | new | develops | premise |
|---|---|---|---|
| 36 | - | **Use** mirror | The only one-fence pocket in the middle of a wall is the V you bounce off the mirror. The breather. *(built)* |
| 37 | - | **Break** portal | A portal feeds the box, and the box will not lock until you cut the portal out of it. *(built)* |
| 38 | - | **Use** delivery box, **Use** terminals | Two sleepers have to be woken and two balls delivered, and the cheap wake is never the easy delivery. *(built)* |
| 39 | *(none: the skill check)* | Use portal, Use box, a spawned ball | A portal throws balls at the box, its mouths cannot lock, and the monkey adds a ball at the end. *(built)* |
| 40 | BOSS | - | The build takes three traps and leaks a minion every few seconds, so the board fills while the boss empties. *(built)* |

**Every act V map is a content map, and the bot reads like it** (section 8: it
has no plan for a superior lock, a portal, a terminal or a box). Swept 16 seeds
on each map's own clock: 36 **5**, 37 **6**, 38 **5**, 39 **8**, 40 **4**. The
losses are the kinds section 8 calls expected - `lockedOut` with no superior or
no delivery, `requirementUnreachable` after a terminal's ground was claimed -
and none is a stall: every run ends on the map.

#### 36 "Load Balancer" - Meet Autoscaler, Use mirror  *(built)*

**The Autoscaler arrives here (LATE_GAME_PLAN.md)**, in place of the white
ball: a ball as big as its room, so the first cuts are the dangerous ones.
Bot sweep 7 of 16, unchanged.


**A short mirror hangs below the middle of the top wall.** A corner closes with
one straight diagonal; the middle of a wall never does, because a straight
fence from it runs on to another wall. A diagonal that meets the mirror's top
face bounces back up to the wall, and the V it draws (about 1.8% of the board)
is the one mid-wall pocket a single fence can close. The win wants one
superior lock; the V is the answer for a ball crossing the busy middle of the
top, a corner's diagonal the answer for one that wanders.

**Fences run at any angle; the bot and the pocket probe do not.** Both draw
horizontal and vertical fences only, so neither can take the V or a corner
triangle, and `mapPockets` lists 36 with that reason. Its 5 of 16 are the bot's
accidental superiors. A dark bonus box sat in the V at first; it came off when
act V carried a colored area on four of its five maps (`mechanicSpread`'s
monopoly rule), and the V pays through the win instead.

#### 37 "Rollback" - Break portal  *(built)*

**The box is a room in the bottom-left corner, and a portal mouth stands
inside it.** The other mouth is in the open board, so the portal feeds the room
the win wants a lock in - and a region holding a live portal cannot lock. Seal
the doorway with a ball inside and nothing happens; the room pays only once a
fence has cut the mouth out of it. The shortcut you were taught is what stands
between you and the lock. This map could not have existed before the act IV
engine fix: the cut-off mouth's pocket is kept, not captured, while the far
mouth can still be reached.

#### 38 "Dead Letter" - Use delivery box, Use terminals  *(built)*

**Two sleepers, two terminals, a box that wants two deliveries.** One sleeper
lies straight over the box's open top, so it falls in nearly by itself once
woken, and its terminal is the far one, in the top-left corner; the other
sleeper's terminal is beside it. The cheap wake is the hard delivery.

**It found a stall in the stranding check.** With every awake ball locked or
delivered and a sleeper whose terminal's ground had been claimed, the map
neither won nor failed: a box's reserved interior reads as pending ground, and
a sleeper counted as in play whether or not it could ever wake. A sleeper now
counts only while its terminal can be lit, and with no ball left in play the
delivery is lost and the map says so (`deliveryStranding.test.ts`).

#### 39 "Chaos Monkey" - the skill check  *(built)*

**A portal's far mouth stands just off the box's open side**, so a ball that
finds the near mouth is thrown at the box (the portal used straight), while
its mouths are ground no lock can use (37's lesson). At 40% remaining the
monkey drops one more ball into play, announced. A mirror and a bonus V were
on it at first and came off with 36's; without them it sweeps 8 of 16, the
act's easiest, as a skill check that asks for nothing new should.

#### 40 "Memory Leak" - BOSS  *(built)*

**One build, three traps, and a minion every nine seconds or so**, up to three
at once, that stay until fenced in: the board fills while the boss empties. A
shape no other boss has (1 target, 3 traps, no wipe, minions). Tuned from 2 of
16 (speed 1.15, a minion every 7s, four at once) to **4 of 16** at speed 1.05,
every 9s, three, level with 30.

**Rebuilt as an Autoscaler (LATE_GAME_PLAN.md).** Act V's new ball is its boss:
`bossBall.autoscale`, huge on the open board (1.6x its HP size) and smaller as
its room is cut down, while HP still sets the size it shrinks to. Radius scale
2.0 -> 1.7 so the open-board size is not a wall. **Bot sweep: 2 of 16** (the
old map read 1 of 16 on the same sweep).

### Act VI - Release (41-45)  *(built)*

*Owns: everything under the clock, and the end.* The inversions act V left
(fence ground and the well), the ball gate's second map, the final skill check
and the last boss. Space demanded **95 -> 96**, cuts 10.

| L | new | develops | premise |
|---|---|---|---|
| 41 | - | **Break** fence ground, Fight mover | The ground that builds fences twice as fast is the lane the patrol sweeps, and the clock wants you quick. The breather. *(built)* |
| 42 | - | **Use** ball gate, launcher | The launcher fires the roster at a gate only the green ball can cross, straight into the box it has to be caught in. *(built)* |
| 43 | - | **Break** gravity well | The cheapest pockets on the board are the top corners, and a well over each throws every ball back out. *(built)* |
| 44 | *(none: the skill check)* | WIP limit, delivery, charge | One delivery, one smashed slab and the whole board have to fit inside twenty-eight fences, in any order. *(built)* |
| 45 | BOSS | - | Everything breaks at once: a chained pair, a wipe every twenty-five seconds, and leaks the whole time. *(built)* |

**43 was briefed as Break one-way and became Break gravity well.** Every
version of a membrane turned against the player came back to 31's drain under
another name. The well had the cleaner inversion: 15, 21 and 29 taught it as
the aiming device that puts a ball where you want it, and two wells pulling
balls out of the two cheapest corners is that lesson turned round.

Swept 16 seeds on each map's own clock: 41 **16**, 42 **8**, 43 **3**, 44
**6**, 45 **3**.

#### 41 "Fast Path" - Meet Feature Flag, Break fence ground, Fight mover  *(built)*

**The Feature Flag arrives here (LATE_GAME_PLAN.md)**, in place of the yellow
ball: off, it passes through a growing fence, and the fast lane builds fences
quickly enough to fit one inside its off window. Bot sweep 16 of 16, unchanged.


**A band across the middle builds fences at 2.2x, and the patrol sweeps it.**
24 and 27's ground priced a cut by slowing it; this ground is a gift in the
one place that can take it away, because a fence that grows into the patrol
costs a life as a ball does. The win adds a forty-second speed clear. 16 of 16
says nothing strands it; the bot cuts three times a second and clears it in
11-24s, so its times say nothing about a person's and the forty is set for one.

#### 42 "Canary" - Use ball gate, with the launcher  *(built)*

**The launcher fires the roster down a lane that ends at a gate only the green
ball may cross, and the box is the room behind it.** Two findings shaped it.
Fired dead level, the roster ping-ponged on one line between the gate and the
left wall for ever and green, stacked last, never reached the gate (section
7.3b's one-column orbit, from a barrel): the barrel is turned 24 degrees. And
with the gate as the only door, a green ball locked anywhere else stranded the
box on 7 seeds of 16, so the room has an ordinary doorway too, the long way
round for everyone; the gate is green's shortcut, not its only road. 0, then
6, then **8 of 16**.

#### 43 "Backpressure" - Break gravity well  *(built)*

**Two wells over the top corners pull down, out of them.** A top corner is the
cheapest superior pocket there is, and these throw back every ball that wanders
in (measured: no ball stays in either corner over 40s). The win wants one
superior lock; the answers are a diagonal timed against the pull, or a pocket
built in a bottom corner the wells cannot reach. `tiltChance: 0`, so the pull
stays one pull. 3 of 16, every loss the bot sealing everything without a
superior, which it cannot take without a diagonal.

#### 44 "Go Live" - the skill check  *(built)*

**A delivery, a smash and the clear, inside twenty-eight fences.** The plug on
the right has a fuse; the slab on the left has three hits and no fuse; the black
ball breaks either at double strength. It shipped first with one plug and
`winSpecProblems` refused it - one monolith for a clause that wants one is no
slack - so the slab joined. Without the deadline beat the bot read 2 of 16
(it never aims at a slab); with both the slack and the deadline, **6 of 16**.

#### 45 "Production Outage" - BOSS  *(built)*

**The last fight carries every idea a boss has had**: the chained pair (20),
the push (30) and the leaks (10, 40), with the box back in the top-right
corner where the first boss was fenced in, so the ladder ends where its first
fight began. 0 of 16 with a minion every ten seconds, three at most; **3 of
16** at every twelve, two at most, the hardest boss on the ladder.

---

## 6. Per-map craft

A map that fits the schedule can still be a bad map. These conventions are what
make any single map good, and **a strong non-tutorial map embodies all of them
at once.**

Conventions 1-3 keep their historical numbering, which is what the
cross-references scattered through `src/` and `public/map.yml` refer to.
Convention 4 was added after bot runs showed that 27 of the 35 maps could be
finished without engaging with anything on them.

### 6.1 Topology with intent  *(Convention 1)*

**The map is a sealing puzzle, not a field of noise.** Compose obstacles into a
small number of **chambers linked by narrow necks**, not scattered blocks.

- 2 to 4 chambers; each with 1 to 2 necks (see section 7 for legal widths).
- One safe/easy chamber and one greedy/tight one.
- At least one pocket must be superior-lock-sized.
- Leave open **drawing lanes**. Never wall the board into a maze with no room to
  draw a fence.

Every cut then becomes a *read*: "can I close that neck before the fast ball
reaches it?" That mastery loop is what a scatter-map can never give.

### 6.2 The greed hook  *(Convention 2)*

**Every map has exactly one headline opportunity** that pays big but costs risk
or tempo, *plus a legitimate safe way to skip it*. That single hook is the map's
identity.

- Place ONE focal reward at the map's visual centre of gravity.
- Guard it with a real cost: a breakable that spends time, a hazard lane to cut
  across, a long fence drawn over live ball paths.
- Always leave a real safe path, or it is not a choice.
- **Exactly one hook.** Two focal points equal no focus.

#### Syntax areas: bonus or gate

One primitive, two stakes, chosen with `required`:

- **BONUS** (`required: false`) - the optional greed hook. Pays, gates nothing,
  costs nothing to ignore. The early-game form; drawn faint with a dotted rim.
- **GATE** (default) - a **required win condition**. You win by locking a TARGET
  ball inside one, and locking the target *outside* fails the map. The late-game
  form; drawn solid and bright.

Teach in that order, so when a boss turns the same box into the only way to ship,
the symbol is already familiar. On the built ladder that is **map 3 bonus, map 5
charged for, map 8 gate** - three maps apart, with the same drawing, which is
what makes the third one read as a promotion rather than a new mechanic.

| kind | drawn as | multiplier |
|------|----------|------------|
| `light` | light-theme code box | 1.5x |
| `dark` | dark-theme code box | 2x |

The box paints a tiny syntax-highlighted snippet (`<lock ball>` / `pts x2` /
`</lock>`) in the kind's editor theme instead of a flat colour and a keyword.
There used to be three kinds (`var` 1.5x, `let` 2x, `const` 3x); the loader
still reads the old names, `var` as `light` and `let` / `const` as `dark`.

#### The 4x rung, and the sizing trap

Area kind and lock quality **multiply**: a superior lock (2x) inside a `dark`
area (2x) pays **4x**, the top of the curve. A map that offers both has a
three-rung decision (skip / take it loosely / take it tight), which is the most
interesting shape a greed hook has.

The trap is that "draw `dark` smallest" fights this. A `dark` box small enough
to *look* like the hardest kind is itself superior-sized, so every lock in it
grades superior automatically and the two multipliers collapse into one. Draw
the box **large enough to hold both a sloppy and a tight seal**, and let a shelf
or a back nook inside it create the tight option. Size each pocket against its
*worst* denominator:

- the roomy pocket must exceed **4% of the whole board** (else an early seal
  grades superior by accident);
- the tight pocket must fall under **4% of initial cells / ball count** (the
  smallest denominator the map can reach late).

The grade is `cells / denominator` where the denominator is
`max(active cells, initial / active balls)`, which swings about **2x** over a
map. A pocket sized by eye grades differently at second 5 and second 50.

### 6.3 The Turn  *(Convention 3)*

**Each map gets one scripted beat**: a state change at a threshold (space % or
seconds), so the endgame differs from the opening. Beginning (setup), Turn
(complication), End (scramble). This is the single biggest lever against
long-run boredom across 31 maps.

- **A Turn needs a plan to disrupt.** Maps whose job is teaching the base verb
  do not have one yet, so maps 1 and 2 are exempt; from map 3 on it is
  mandatory. A complication on a map where the player has no plan is just noise
  with a banner over it.
- One designed beat beyond ambient scope creep.
- **Telegraph it** (`announce` + `leadMs`, or a visibly cracking wall) so it is
  fair. `breakId` self-telegraphs.
- Make it *change the plan*: new space to claim, a chamber that opens or closes,
  a threat the player must have out-earned.
- **Only one turn.** Constant chaos is noise. Never a surprise that cheaply
  destroys an in-progress fence.

---

### 6.4 The map states its own win  *(Convention 4)*

> **Write this rationale HERE, not in `map.yml`.** The builder splices only the
> level it edited, re-dumping that entry from the parsed object - so any comment
> inside a level's own body is deleted the moment that level is touched from the
> editor, silently, because the game loads a comment-free map perfectly well.
> 319 comment lines currently sit inside level bodies and are exposed that way;
> the block below was one of them until a phone edit to level 5 ate it. File
> level comments at the top of `map.yml` are safe. Per-map reasoning belongs in
> this document, which no tool rewrites.

#### The shape every content map uses

**Space, plus one clause a lock cannot produce, and no lock count beside it.**

Sealing every ball writes the rest of the board off as unreachable, so a space
clause is met as a CONSEQUENCE of the last lock - which is why a lock count
closes nothing on its own, and why the smash is what actually ends the rush.
Locking everything leaves the smash unmet, and the lockedOut rule takes the
life.

Leaving the lock count off was also meant to keep maps open to the Ship It
assignment (clear without sealing a ball); assignments have since been cut, so
that half of the reason is gone. Maps 1-4 and the maps with
nothing operable still ask for locks, because with nothing to smash or light it
is the only honest ask they have.

#### A gate area on a map that authored its own win

`resolveWinSpec` returns an authored `win:` **before** it looks at gate areas.
So on a map with a `win:` block, an area left at its default `required: true`
is a gate that gates nothing - and worse, it is invisible:

| | |
|---|---|
| gates the win | no, the authored spec never asked for an `area` clause |
| pays its multiplier | yes, `areaForLock` does not read the flag |
| listed as a requirement | no, correctly |
| listed as a bonus | **no** - the criteria filter bonuses on `required === false` |

A pay pocket the game never mentions, which a player finds only by accident.
It is also a trap for later: delete that map's `win:` block and the area
silently becomes the map's SOLE win condition, replacing everything else.

**So on a map with an authored win, every area carries `required: false`
unless the win block also carries an `area` clause.** Pinned in
`winSpecAuthoring.test.ts`.

**Every map must ask for something its content can uniquely provide.** A map
whose win is only "clear to N%" is not a puzzle, it is a stopwatch, and it was
beatable two ways that ignored the board entirely:

- **The lock rush.** Sealing every ball ended the map. `resolveWinSpec` hands
  every derived map an `allLocked` ALTERNATIVE, so the last lock shipped it
  whatever the board looked like. Measured across acts I and II: `locks ==
  maxBalls` and `0.0%` remaining on every derived map.
- **Blind clearing.** Greedy cutting to the threshold with every ball still
  loose. Measured: maps 1-7 won 3/3 with **zero locks**, never touching a
  breakable, a zone or a mover.

The two are independent, and **removing the `allLocked` alternative fixes
neither.** `captureUnreachableCells` writes off the whole board the instant
nothing is in play, so `remaining` drops to ~0 and any `space` clause is met as
a *consequence* of the last lock. The shortcut does not live in the
alternative; it lives in the space clause.

So: author a `win:` block, and put in it at least one clause **a lock cannot
produce**.

| The map's content | The clause that makes it matter |
|---|---|
| a breakable, a chest | `smashed` |
| a gate syntax area | `area` |
| a delivery box | `delivered` |
| a circuit | `terminals` |
| a data stream | `harvested` |
| nothing but walls | `locks` (closes blind clearing), or `splitLocks` if the map has a real division |

The five clause families are exactly the five the Engagement axis measures, and
that is the rule for adding a sixth: **a clause must read a counter the game
already keeps.** `terminals` reads `lit`, `harvested` reads the per-segment
`harvested` flags.

**Two pulls on one board read as one pull, badly.** Level 15 shipped its
gravity wells on top of the global accelerating gravity it inherited from 14,
on the reasoning that a well is best read against a pull that turns. Played, it
reads as two gravities at once: the board is already dragging everything one
way, so a patch that drags things another is a second helping of the same idea
rather than a new one. A well's whole design argument is that it is LOCAL - "a
ball flies normally, bends while it is inside, and resumes ordinary motion on
the way out" (gravityWells.ts) - and none of those three phases exists on a
board that is pulling everywhere. The MEET map for a local pull has to be a
board with no global one.

**A mechanic's authored strength is relative to the board it sits on.** The
gravity well's engine default (2.6 rad/s) and every value the retired ladder
shipped (2.8 to 3.2) were set on STILL boards. Level 15 first placed its wells
on a board that also had a global pull, and there 2.6 is literally invisible:
measured as heading change per frame inside a well against outside one, it comes
out at 0.98x, where 3.2 is 1.35x and 3.8 is 1.61x before plateauing. So it
shipped at 3.8, above anything the old ladder used.

Then the global pull came off that map, and the number went **back down to 3.0**
by the same rule that had pushed it up: with nothing to compete against, the
value the mechanic was designed for is the right one again. The rule is not "a
well wants 3.8", it is that a constant borrowed from another map is a guess
until it is measured against this one - and it can be wrong in either
direction.

**Do not split one design across two rungs to keep "one new idea per map".**
The rule is a good default and it cost a map here. Level 14 was asked for in one
sentence - bare board, four bouncy sides, real gravity, a recurring tilt - and
got built as 14 without the turn and 15 with it, on the reasoning that a MEET
map should introduce one thing. The player met 14, found it was not the map they
had described, and reported the missing tilt. Splitting a design is a decision
about someone else's design, so it belongs to whoever asked for it.

**A MEET map for a physics change has to be empty.** Level 14 shipped its real
gravity with five obstacles still on it and was reported as "still not normal
gravity" with the physics working correctly: a ball on a board full of shelves
clips something within half a second, so the arc never finishes and there is
nothing to read. The rule generalises past gravity. A map teaching a change to
how things MOVE has to give the movement room to be seen, and the furniture that
makes an ordinary map interesting is exactly what hides it.

Its partner rule: **a live outer wall belongs on every side or none.** The same
map had a kick on the floor and nothing on the ceiling, and the first thing
reported after the board was cleared was that the bottom had no bouncers. Three
marked sides and one bare one tells the player the bare one is different, which
is a lie the board cannot take back.

`splitLocks` is the one clause that does not name a piece of content, and it is
the exception that shows what the rule is really for. It reads the lock event
every other lock clause reads and adds one thing the game was throwing away:
WHERE the ball was when its pocket closed. That is not a sixth mechanic needing
sixth-mechanic content, it is a second question about the oldest one, which is
why a bare map can ask it when a bare map can ask nothing else.

The clause carries its own division, so it is not tied to any one map's shape:

| field | means | default |
|---|---|---|
| `count` | locks needed on **each** side | required |
| `axis` | `vertical` (a left and a right) or `horizontal` (a top and a bottom) | `vertical` |
| `at` | where the line sits, in world units along that axis | the board's centre, 450 |

Levels 2, 4 and 16 all set `count` alone, because all three are divided on the
board's own midline. A map divided by a shelf asks for `axis: horizontal`; a map
whose divider is off-centre puts its own coordinate in `at` rather than being
told its geometry is wrong. `winSpecProblems` rejects a line outside the play
area, which is the one way to author this clause so it can never be met.

**The line turns with the deal, and the wording cannot.** From level 4 up a map
is dealt in one of four rotations, and two of them put a vertical divider on the
horizontal. Every other authored thing is rotated at load; a win clause is not
geometry, so for a long time nothing rotated this one - which is the whole
reason the clause shipped on level 2 and stayed there. `dealtSplit` turns it
now, and everything comparing a lock position or a grid cell to the line goes
through that; `splitLine` and `splitAxis` still answer what the MAP says, for
the authoring tools, which have no deal to read.

What cannot follow is the sentence. "Lock a ball on each side" is true of a
board split either way, and "top and bottom" is true of one deal in two, and the
"how to win" text is written before any deal exists. So on a map that turns,
`axis: horizontal` is not a second option - it is the same option with a wrong
caption, meaning only "vertical in the other two deals" - and `winSpecProblems`
refuses it. Author the default, or pin the map with `neverRotates`.

**The three maps, and why each is a different question.**

| map | the divider | what makes the clause new there |
|---|---|---|
| 2 | a masonry jamb | Meet. The doorway is on your schedule, so the only cost is deciding. |
| 4 | the same jamb, wider, with a patrol across it | Use. The trip across has a window rather than a price. |
| 16 | a column whose top and bottom thirds phase out | Fight. The two halves are only two halves some of the time, and three balls mean a spare - the first time the clause is not "seal everything you have". |

Measured against the bot at eight seeds, all three sit together: 6/8, 5/8, 6/8,
with the losses in `requirementUnreachable` (and one `lockedOut` on 4). Level 4
and 16 each cleared 8/8 with the plain `locks` clause they replaced, so that gap
is the clause's difficulty, not the placement's - and it is the stranding column
section 8 says to watch, which is the price this clause charges by design: its
fail state IS the decision it exists to create.

Two rules for using it:

- **The map has to be visibly divided.** On an open board this is `locks` with
  extra steps and a worse failure mode: a player can pay one side twice and only
  find out when the last ball is gone. The "how to win" sentence deliberately
  does not state where the line is, which only works if the board shows it.
- **The line goes where the map's own divider is.** The clause will happily
  split empty space, and a division the player cannot see is a rule they can
  only learn by losing. Mirrors, portals, gravity wells and one-ways get no clause
on purpose - they are terrain, there is no state saying whether you "engaged"
with a wall that bounced a ball, and they earn their keep by changing HOW you
satisfy `space`, `locks` or `area`.

Two rules on top of it:

1. **Never put a `limit` clause in `alsoWinIf`.** `underPar` and `speedClear`
   are met until they are *blown*, so as an alternative they fire before the
   first cut and the map wins instantly. `winSpecProblems` flags this now.
2. **Treat any `alsoWinIf` clause as a way to SKIP the space clear**, because
   that is what it is. It has to be harder than clearing, not merely different,
   or it is a new shortcut wearing a premium. Act I deliberately has none.

**Early breakables cost at most three hits.** `maxHits` is not a count of
contacts: the force model gives a standard ball striking head-on at nominal
speed ~1.0 damage and scales with the closing speed along the normal to the
power 1.6, so a glancing hit does a fraction of that and a crawling graze does
0.15. A slab authored at 6 is a good deal MORE than six touches in practice,
which is how the map that introduces breaking came to read as hardcore. Act I
stays at 3 or under and puts its Meet/Fight escalation inside that range; the
late-ladder set-pieces (level 25's 40-hit plug, which the black ball exists
for) are not covered by this.

**Everything the win requires is announced when the map opens.** The startup
pulse used to ring the floor markings only - syntax areas and delivery boxes -
which was right while a win was "clear the board" and became misleading the
moment a map could ask you to break something: on level 5 the slab the win
requires had no announcement while the bonus zone beside it pulsed, so the
board pointed at the optional thing and away from the mandatory one. The set is
derived from `resolveWinSpec` (see `lib/winHighlight.ts`), so it cannot promise
something the gate disagrees with, and required objects ring louder than plain
markings rather than in a second colour - a colour would be a language, and a
language needs more repetition than a 35-map run gives.

There are **two** effects, because they answer different questions. The opening
pulse says "here is what is on this board", once, for six seconds of active
play. The target marker says "this is the one you still have to deal with",
quietly, for as long as that stays true - the opening pulse alone was reported
as simply not noticed, which is what a one-shot flash gets while a player is
still taking the board in. The target set is recomputed every frame, so a
requirement drops out of it the moment it is met: a marker breathing over a
slab that is already rubble is worse than none, being an instruction to do
something already done.

A map that asks for something a lock cannot produce also gains a fail state:
locking every ball with that requirement unmet strands it, and the map ends as
a `lockedOut` failure costing a life. That is the tactical decision the win is
there to create - keep a ball alive to break with - so the top-bar chip turns
to a warning at one ball left, and the failure screen names what was missing.

### 6.5 Height says what an object is for  *(Convention 5, 3D board)*

The 3D board stands everything up, and how tall a thing stands is read before
anything else about it. So height follows one rule across the ladder
(`lib/objectRise.ts`), and a map authors `rise:` only where it has something
to say with it:

| | rise | why |
|---|---|---|
| shard | 0.6 (default) | glass a ball breaks on its way somewhere else; under a ball's own height |
| chest | 0.8 (default) | a box worth opening, not part of the building |
| plain wall | 1 (default) | the standard slab |
| monolith | 1.25 (default) | three deliberate drives: a plan, so it stands proud |
| membrane / gate | 0.35 (default) | some balls pass it, and a full wall a ball rolls through is the one thing height must never say |
| the map's architecture | 1.3 to 1.8, authored | the doorway, spine or room that IS the premise |
| lips and shelves | 0.75, authored | the invitation to seal, low enough to read as one |

Bumpers sit low (0.7) and movers a little proud (1.15) whatever the map. Floor
zones (syntax areas, wells, slow areas, fence-speed ground) are not furniture:
they are plates a couple of units proud of the floor, because a boxed region
reads as something a ball bounces off.

Height is rendering only. Physics is flat and a ball never goes over
anything, so height may say what an object is FOR but never that it can be
crossed. Every ladder map carries a one-line `# Heights` note above its map
entry (outside it, where the Map Builder's save keeps comments) saying what
its heights are saying; `mapHeights.test.ts` holds the rule, the range and the
notes.

## 7. Hard constraints the engine imposes

These are not style advice. A map that breaks one of them is rejected by a test,
or worse, ships and plays wrong. They are collected here because they were
previously spread across a dozen test files and comment blocks.

### 7.1 Geometry

| constraint | value | why |
|---|---|---|
| Board | 900 x 900 world units, playable inset to (45,45)-(855,855) | `boardConstants.ts` |
| Ball | radius 18, so **36 across**; the level-11 enlargement makes it **47** | `BASE_BALL_RADIUS` |
| Fence / wall thickness | 6 | `WALL_THICKNESS` |
| Space grid cell | 15 | `spaceGrid.ts` |
| **The gap rule** | a gap between two lined-up wall stubs must be **<= 12** (a seam) or **>= 60** (a neck). **Never between.** | `featureSchedule.test.ts` |
| Self-overlap | nothing a map authors may sit on top of anything else it authors | `mapHookPlacement.test.ts` |
| Launcher runway | **>= 225** units (25% of the board) clear ahead of a muzzle; breakables do not count as blocking | `MIN_LAUNCH_RUNWAY_FRACTION` |
| Reachability | **> 90%** of open cells must stay reachable with every ball loaded, across all deals | `launcherBarrel.test.ts` |
| Launcher shell | leaves the board the frame the barrel arms (`physics/launcherShell.ts`). Its slabs and walls go at once and its footprint comes back as capturable space, so a launcher adds to the board's space rather than subtracting from it; only the picture takes its time. | `launcherShell.test.ts` |
| Gate zone behind a reveal | allowed, and level 8 is one: its whole `var` zone sits behind the curtain. The reachability guard reads cells behind an unbroken reveal as pending, not claimed (`sealedPendingCells`), and it reads the DEALT zones (`game.coloredAreas`, rotated), never the authored rectangle. Both were wrong once: level 8 failed on frame one of the un-rotated deal and on the first ordinary cut of the other three, and the retry remounted into the same failure. | `gateZoneDeal.test.ts` |
| A win clause that names a PLACE can be stranded | `splitLocks`, `delivered`, `terminals` and `harvested` all need particular ground to still be usable, and the board can take that ground away: level 2's right-hand lock dies the moment the right half is captured with both balls on the left. `requirementReach.ts` asks the question for the whole union (can a ball still get there / is the ground still open to a fence) and fails the map as `requirementUnreachable`. Before it, level 2 simply ran forever - the tutorial band has no clock either. | `strandedRequirement.test.ts` |
| A launcher fires down its own line, every ball of it | There is no aim cone: the pull sets the POWER and the barrel sets the direction, so the runway a designer reads is the shot a player takes. The roster leaves together and comes apart because it is stacked down the bore, crossing the muzzle one after another. The fan that used to spread it across the cone made the launch preview draw one path for a shot that went several ways, which is what it was reported as. | `launcher.test.ts`, `launcherBarrel.test.ts` |
| A fast ball goes THROUGH what it breaks | At 420+ units/s along the contact normal, a ball whose hit destroys a breakable keeps its heading instead of bouncing, and stays intangible to that wreck for 120ms. Only on the killing contact, so a dent still bounces. It is what makes speed worth anything against a `brittle` brick (those go on any contact, so the damage curve never applies to them), and it means a run of bricks can be CROSSED by a fast ball rather than only chipped at. | `punchThrough.test.ts` |
| A cut that would bury the win's slabs is refused | Not failed: the fence does not land, nothing is spent, and the board is unchanged, exactly as for a cut that would orphan a ball. Without it a map asking for half its bricks ends on an ordinary early fence at 88% remaining, charging a life for an order-of-play mistake the board never showed. `objectiveBuried` stays as the backstop for the paths a cut does not own (a lock's capture cascade, a destroy-recapture). | `smashCutRefusal.test.ts` |
| Stranding checks wait for the first cut | `areaUnreachable`, `objectiveBuried` and `requirementUnreachable` never fire while `wallCount` is 0. A map cannot be stranded by a cut nobody has made, and a check that fires on an untouched board loops: fail, overlay, remount, fail. With the gate a wrong guard costs one map at most. | `gateZoneDeal.test.ts` |
| Launcher bore | a turned barrel needs a bore of **~110 or more**. Reachability is ball-size aware and works on the rasterised grid, so a narrow bore at an angle rasterises to a staircase that erodes into disconnected cells: at 84 the balls inside were sealed off from the board and `captureUnreachableCells` wrote off everything outside the barrel. From about 110 up it stays connected on every rotation. | `launcherBarrel.test.ts` |
| Tunnelling ceiling | ~5520 units/s; past it an 18-unit ball crosses a 6-unit fence between physics steps | `bouncer.ts` |

**The gap rule is the one that catches people.** A 26-unit slot looks like a way
through in YAML and is not: wide enough to read as a passage, narrow enough that
the ball never takes it, so the space behind it is neither reachable nor
sealable. It also silently changes meaning when the big-ball gift rolls. Both
bugs it was written for (a 26-unit slot on the old level 9, a 40-unit alcove
mouth on the old level 3) were invisible by eye and failed no other test.

### 7.2 Variety, and why authored gaps are not runtime gaps

`applyRectVariation` scales every non-mirror rect's width and height by up to
**+/-variety%** about its centre. So each facing edge of a neck moves by
`variety% x its own extent / 2`, and a neck between two stubs can close by the
sum of both.

Two 300-tall stubs at variety 10 move 15 each: an **authored 60-unit neck
arrives anywhere in [30, 90]**, and half that range is the band section 7.1
forbids. The authored-coordinate guard cannot see any of it.

This is not hypothetical. When it was first measured, **seven shipping maps**
landed in the band at runtime while passing the authored check - level 27 on
nearly every deal, and level 34's typed pipe, documented in map.yml as a
"66-unit corridor only grey balls may enter", measuring 51-60 in practice.

**It cuts both ways, and the seam side is easier to miss.** Level 32's chest
sits 6 units from its vault wall - a seam by any reading - and at variety 14 the
chest's own 156-unit width jitters that edge by up to 11, so the seam lands
anywhere between overlapping and about 18. A seam authored close to the 12-unit
cap drifts over it exactly as a neck authored close to 60 drifts under.

Two ways to author safely, and act I took the second:

1. **Budget for it**, at both ends. A neck must be at least
   `60 + variety% x (extent_a + extent_b) / 2`; a seam at most
   `12 - variety% x (extent_a + extent_b) / 2`. On a wide entity that second
   number goes negative, which is the honest answer: at variety 14 a 156-unit
   chest cannot hold a legal seam at all.
2. **Set `variety: 0`** on any map whose geometry has to be exact. A teaching
   map's job is legibility, and a doorway whose width is a dice roll is the
   opposite of it.

`runtimeGapRule.test.ts` builds each map on 24 **named** deals and measures the
result. Its unmigrated list may only shrink.

The deals are named rather than rolled, and that is not incidental. Both inputs
here - the rotation and the variety draw - key off the run rng, which falls
through to `Math.random` unseeded, so an unseeded sweep measures a different
board every run. For any gap sitting near a threshold that makes the test a coin
toss: this file shipped unseeded and flaked on CI within a day, on exactly the
level-32 seam above. **Any test that asserts on built geometry has to pin the
deal.** It is the same lesson as 7.3 and it has now been learned twice.

### 7.3 Rotation, and why authored coordinates are not runtime coordinates

From **level 4** up, a map is dealt in one of four rotations
(`ROTATION_MIN_LEVEL`). Consequences:

- **Conventions 6.1 and 6.2 are purely spatial and survive rotation**, gaining
  free variety per deal.
- **Gravity-dependent Turns do not.** Down is always the board bottom and
  rotation does not turn gravity, so on a rotatable map either avoid
  gravity-cascade topples or build the Turn from non-gravity beats.
- **Any test that asserts a coordinate must pin the deal**, either by using a
  level number below 4 or by seeding the rotation rng. This has caused two
  separate ~1-in-4 CI flakes; see `corridorNoFalseLock.test.ts`.
- **A win clause that names a PLACE has to be turned by hand.** initGame rotates
  the concrete geometry and "the rest of the engine never needs to know"
  (mapRotation.ts) - but a clause is authored text, not geometry, so nothing
  rotates it. `splitLocks` is the only one so far; `dealtSplit` turns its line
  and `readWinSnapshot` carries the deal on the snapshot so the HUD, the win
  gate and the stranding check cannot disagree about which side was paid. A
  future clause naming a zone or a coordinate inherits the same obligation.

### 7.3b Live outer walls, and the two ways they go wrong

A map may give each of the four board edges a behaviour (`boardEdges`, in SCREEN
space). Terrain, not a mechanic: no clause, no detector, no beat, it changes HOW
you satisfy the win the way a mirror or a one-way does.

| field | what it does |
|---|---|
| `bearing` | fire the ball along a fixed heading, keeping its speed |
| `kick` | multiply the speed, clamped up at `BOUNCER_MAX_SPEED_SCALE` |

**The clamp matters more here than on a bumper.** A bumper is met when a path
happens to cross one; a board edge is met constantly and cannot be avoided, so
the same multiplier compounds far faster. 1.25 on a floor under gravity pins
every ball at the ceiling within about ten bounces. Keep a floor near 1.15 and
put a damping lid opposite it.

**A `bearing` on the edge a pull points at is a trap.** `bearing: up` on the
floor of a gravity map gives a vertical orbit in one column, the ball stops
touching the rest of the board, and section 9's rule does the rest. The edge
FACING the pull wants a `kick` (which keeps the sideways component); the edges
ACROSS it want bearings.

**Screen space, so the map must not rotate.** Gravity does not turn with the
board, so any map whose edges answer a pull needs `neverRotates: true` or it is
correct in one deal out of four. Nothing enforces the pairing automatically -
`boardEdges.test.ts` pins it for level 14 by name.

**A live wall says so on the board.** `chromeLayer.drawEdges` gives every side
that actually does something a coloured rail where the ordinary green hairline
would be, a band, and chevrons pointing the way it throws - warm orange for a
side that gives speed (two chevrons), cool grey for one that takes it, mirror
cyan for one that only aims. Each side brightens as a ball comes at it and
flares as it is struck, which is the pass that teaches the rule: the band says a
wall is live, the flare says THIS wall is what just happened to your ball. What
follows from that, for an author:

- **A side that does nothing draws nothing.** `kick: 1` and an empty spec are
  both "ordinary", and a band on either teaches a rule the map does not have.
- **Loudness tracks the kick**, saturating a quarter off 1 (a bumper's own
  1.25). A floor at 1.02 is nearly invisible, correctly: it nearly does nothing.
- **Colour is the SPEED verdict, arrows are the direction.** A side that both
  aims and kicks takes its colour from the kick, because speed is the part the
  player cannot see happening.

### 7.4 The content gates

A mechanic debuting at level N needs its gate at or below N. **A gate below its
content is the worst case, because nothing throws.**

| gate | level | what it unlocks |
|---|---|---|
| `ROTATION_MIN_LEVEL` | 4 | map rotation |
| `pickups.start_level` | 8 | power-up tokens |
| `PROCEDURAL_MIN_LEVEL` | 11 | procedural slots |
| `TILT_MIN_LEVEL` | 21 | board tilt |

Ball roster, from `balls.yml`. A map's premise may not depend on a ball that
cannot appear on it:

| level | ball | ability |
|---|---|---|
| 1 | red | - |
| 2 | blue | - |
| 4 | yellow | variable speed |
| 7 | purple | slows others |
| 10 | grey | winds down |
| 11 | rainbow | rainbow |
| 12 | white | tappable |
| 13 | green | money ball |
| 18 | compass | turn timer |
| 21 | lodestone | attract |
| **25** | **black** | **breaks objects** |

The black ball is the reason "smash the mirror" and "fracture your own fence"
content cannot exist before level 25.

### 7.5 Lock economy numbers

| quantity | value |
|---|---|
| Lock threshold | region <= **10%** of the win denominator |
| Superior lock | pocket <= **40% of that**, i.e. ~4% |
| Superior multiplier | 2x |
| Denominator | `max(active cells, initial cells / active balls)`, swings ~2x over a map |
| Bumper | kicks 1.75x a bump, capped at 2.6x the ball's own base speed, charged or spent; bank 1 hour, a fifth per bump. `bounceBrake` (archive maps 11, 12, 16 only): brakes 5% a bump while charged instead |
| Deformable | 3% per contact, permanent dent capped at 7 units |

---

### 7.6 Two ways a sealed region bites

Both of these were caught by the bot audit while authoring act I, and neither
is visible in the YAML.

**A breakable that fully encloses a pocket hands it over for free.**
`captureUnreachableCells` writes off any region no ball can reach as
unreachable-hence-captured, so a vault sealed at load starts the map already
claimed. Worse, a ball driven in after the break lands in ground the player
already owns and locks itself with no fence at all. If a breakable is the only
way into a space, that space is not a prize, it is a gift with extra steps.

**A `reveals` area must be genuinely shut.** Its cells start REMOVED and belong
to no region, so a ball that can wander in has no region either - nineteen
"[OWNERSHIP] ball has no valid region" in one 24-seed sweep, against a baseline
of one or two. Seal it with board edges, a jamb and the breakable itself; a
12-unit seam is a wall to a ball and keeps the shape readable.

The two pull in opposite directions, and the difference is what happens to the
cells. A region that is merely unreachable gets captured. A `reveals` region is
explicitly locked and is handed over as new capturable board when it opens,
which is why it may - and must - be completely sealed.

**A room behind something a ball can go through is not unreachable** - and
until act IV the capture said it was. A membrane, a ball gate and a portal mouth
are obstacles in the space grid, so the capture flood read them as walls: a
ward behind a membrane with no ball in it yet was captured on the first cut, and
the ball that crossed into it later landed in captured ground and was thrown
back out ("escaped, recovered"). From the player's side the membrane went solid
after the first fence. The grid now carries these obstacles as links
(`spaceGrid.ts`, `GridLink`): the flood crosses a membrane in its own direction,
a gate for the types it names, and a portal to its other mouth; a ball-free room
the capture kept stays a region; and the stranding checks ask where a ball could
ever get to (`linkedReach`) rather than which region it stands in. What is
still true: a LATCH is a wall until it opens, so a room sealed by one is
captured on the first cut. Use a latch as an anchor or a divider piece with
balls on both sides, never as the only door.

---

## 8. Validation: make the bot play it

`src/lib/bot/runBot.ts` drives a bot through the **real** physics (the same
`updateBall`, `updateFenceWallFn` and `applyCutFn` the browser runs) and returns
`{ won, lost, cuts, locks, remainingPercent, frames, violations }`.

Every new map must be swept before it ships. The sweep answers questions that no
amount of staring at YAML will:

| signal | reading |
|---|---|
| `violations` non-empty | **Stop.** A hard invariant broke: a non-finite position, a ball outside the board, won and lost at once. Never a map-design problem, always an engine one. |
| won on 0 of N seeds | likely unwinnable, or a neck no ball ever takes. Check the gap rule and reachability first. |
| won on N of N seeds with `cuts` well under `expectedCuts` | too easy, or the topology is not the topology you think it is |
| `cuts` far over `expectedCuts` | the map is being brute-forced; the chambers are not readable |
| `locks` = 0 on a map with a greed hook | the hook is not reachable, or the pocket is mis-sized (see 6.2) |
| `remainingPercent` plateaus | a stall. Chase it, do not trust it: the bot's own caution has produced at least one false alarm. |

The bot is a *lead generator*, not a verdict. It cannot tell you a map is fun. It
can tell you a map is impossible, trivial, or shaped differently from how it
reads, and it does that across every deal in seconds.

### What the harness was not playing, and now is

Every sweep number recorded in this document before 2026-09-15 was taken on a
harness that diverged from the browser's loop in five ways, all silent, all
found by accident months apart. They are listed in
`src/test/harnessMatchesLoop.test.ts`, which now guards against a sixth. The two
that changed the ladder's numbers:

- **`game.creepFactor` was seeded to 1 and never moved.** It multiplies ball
  displacement in `updateBall`, so NO SWEEP EVER HAD SCOPE CREEP: the balls
  never sped up, on any map, in any run. It also disabled a beat's `speedSpike`
  and the crunch/overclock mutators' effect on balls, while the MOVERS felt
  those mutators (updateMovers reads `mutatorSpeedFactor` directly) - which is
  why pinning a mutator appeared to change a sweep and hid the fact that the
  balls were ignoring it.
- **`handleBallCollisions` was never called**, so balls passed through one
  another on every map past level 3.

Plus `tickCages`, `tickChains`, `updatePickups`, the freeze-release net, and the
whole `spawnTimedBalls` bundle - which means **a boss map had never been
playable headlessly**: the boss never changed phase, never spat and never wiped
the player's fences, so a boss sweep measured a stationary lump with a health
bar.

The harness also consulted only a PINNED mutator, on the argument that an
unpinned one is "weather" a sweep should not report. That was wrong in a way
worth keeping: the roll is a pure function of the run seed and the level id,
exactly like the obstacle variety and ball types the harness already takes from
that seed. From level 14 up, 22% of maps roll a gravity mutator and 55% a speed
one, so **more than three quarters of real plays of a late map sat outside
anything a sweep had measured.** It now rolls what the seed would give a player,
and `runBot`'s `mutator` option holds the weather still when you want the map
isolated from it.

**The corrected ladder, 8 seeds, 60s**, with what moved:

| L | was | now | |
|---|---|---|---|
| 1-4 | 8,6,8,8 | 8,6,8,8 | unchanged |
| 5 | 4 | 4 | |
| 6 | 5 | 4 | |
| 7 | 1 | 1 | |
| 8 | 1 | **0** | every seed `areaUnreachable`: see below |
| 9 | 2 *(1 violation)* | **3** | the violation is gone |
| 10 | 4 | 4 | boss: phases actually run now |
| 11-12 | 8,8 | 8,8 | |
| 13 | 8 | **6** | |
| 14-16 | 8,8,8 | 8,8,8 | |
| 17 | 5 | **4** | after slowing the wiper; 2 of 8 at its shipped speed |
| 18 | 5 | 5 | |

**Level 8 is the finding to act on.** It sweeps 0 of 8 with every seed failing
`areaUnreachable` - the gate area the win requires stops being reachable - and
the old harness hid it at 1 of 8. By the table at the top of this section that
is a STOP, and it is a shipped act-I map. Level 13's fall from 8 to 6 and level
6's from 5 to 4 are the same mechanism in a milder form: Scope Creep now runs,
so the back half of a long map is faster than anything previously measured.

### The bombs, and what they change  *(2026-10-12)*

**The harness was not blowing anything up.** Every slab and chest has carried
a bomb since the bomb boxes landed, and shard bombs rolled on every brick, but
`createBotGame` left both blasts null, so a sweep broke the boxes and never
carved a hole, reopened a crater or threw a ball. `runBot` now arms the
shipped tuning by default (`bombs: null` disarms it, for the comparison
below); `createBotGame` still defaults to off, like `bugs`, so a mechanic test
is not reshaped by a crater. `BotRunResult` carries `bombs` (detonations) and
`livesLost`.

**Shard bombs start at 17** (`shard_bombs.start_level`, ledger row "shard
bomb", seasoning on brittle). They used to roll on 5 and 6, the maps that
teach the brick, so a blast that reopens claimed ground was arriving before
anything had introduced it. A map overrides the gate either way with
`shardBombChance`.

**Reversed on 2026-10-20: shard bombs start at 5 again**, the owner's call:
they are a good randomizer, and the Chaos Engineering upgrade line now raises
their chance (and, at its Game Day fork, guarantees at least two per brick
map). The ledger row moved with it. The sweep below predates the change.

**Sweep, 8 seeds, 60s, armed against disarmed** (wins, mean bot cuts, mean
detonations per run). Maps with neither a box nor a shard are identical in both
columns and left out:

| L | armed | disarmed | bombs/run |
|---|---|---|---|
| 7 | 7, 19.8 | 7, 17.4 | 1.1 |
| 9 | 5, 48.9 | 6, 46.9 | 1.3 |
| 11 | 8, 20.8 | 7, 25.4 | 1.0 |
| 12 | 8, 21.8 | 8, 20.5 | 1.5 |
| 17 | 7, 22.9 | 6, 27.3 | 2.3 (shards now in) |
| 18 | 7, 26.4 | 7, 21.9 | 2.3 |
| 19 | 7, 22.3 | 7, 22.4 | 1.9 |

**Since then, box blasts start at 11** (`box_bombs.start_level`, ledger row
"box blast"): act I's chests and slabs keep their bomb and the hit that
finishes them, but blast nothing, so 7 and 9 now sweep exactly their
disarmed column (7 of 8 at 17.4, 6 of 8 at 46.9). A map overrides it with
`boxBombBlast: true/false`.

**Inside the noise of eight seeds, in both directions.** Blasts neither strand
maps nor hand them over; 17 is the only map with shard bombs and gains a win
and four fewer cuts, which is the wall coming down faster, as designed.
**Thrown balls into growing fences:** of 37 lives the armed runs lost on 7, 9,
12 and 17, 6 came within three seconds of a blast (32 lost disarmed), so the
kick is not a pattern worth a rule yet. Level 9's armed seed 1 flags
`progress-stalled`; both runs of that seed plateau at 10% remaining and the
disarmed one stops a cut short of the threshold, so it is the map's stall,
not the bomb's.

### Two things the harness learned in the play review

**The bot aims for zones now.** It was blind to the one objective that says
WHERE: it locked balls wherever its random lines closed, so every zone map
lost to `areaUnreachable` on most seeds and the sweep measured the harness.
Level 8, which the review rated good, swept 1 of 8. `planCut` now closes a
zone along an open side when a ball is inside it and waits for a mover to
clear the line, and the game refuses the fences that would leave no ball able
to reach the zone, so the bot runs into the same wall a player does. Level 8
reads 8 of 16. A zone map's sweep is still the bot's floor, not the map's.

**The shard stacks were helping.** The stack graph used to read a column or
wall of shards as stacked, so a ball clipping the bottom brick toppled the
rest, on two deals of four (rotation does not turn "down"). That was a bug and
is fixed, and the maps built on shard walls lost free smashes they had been
tuned against: 6 went from 11 to 6 of 16 (retuned to four of twelve shards,
12 of 16) and 17 from 11 to 8 (given an authored 60 s clock, 11 of 16). A
number measured before a physics fix is a number about the old physics.

### The measured ladder, as a calibration baseline

A full sweep - all 35 maps, 4 seeds, 7200 frames - reads like this. It is a
*floor*, not a human difficulty curve (see below), so use the shape and the fail
kinds, not the absolute rates.

**This is the ladder that was deleted**, and it is the reason it was: fifteen of
the thirty-five maps stranded the bot outright, and the maps that did are spread
across every act. Kept as the measurement to beat rather than as a description
of anything currently shipping - a rebuilt act that reproduces this table has
reproduced the problem.

> **These numbers are pessimistic, and were when they were taken.** The headless
> bot did not tick `tickMapBeats` - it was wired only into `GameCanvas`, the real
> render loop - so no scripted beat ever fired in a sweep. A `breakId` beat
> force-breaks a slab at a space threshold, which is exactly how a map guarantees
> its smash clause stays reachable, and act I maps 5, 6 and 8 all rely on one. So
> every sweep played a harsher map than any player gets and then reported
> `objectiveBuried` or `lockedOut` for it. Level 13 read 3 of 8 before the fix
> and 7 of 8 after, with no change to the board.
>
> Fixed on 2026-09-08. Treat any stranding figure recorded before that date as an
> upper bound: some part of those fifteen maps was the instrument. The reasons
> for the rebuild that do NOT depend on the bot - level 34 unwinnable by any
> route, the difficulty contract, nine of twelve smash maps with zero slack -
> stand unchanged.

| what killed the bot | maps | count |
|---|---|---|
| **stranded the map** (`objectiveBuried`, `lockedOut`, `areaUnreachable`) | L5-9, 11, 13, 19, 23, 25-27, 29, 34 | **15** |
| fence budget (`outOfFences`) | L17, L18, L32 | 3 |
| the clock (`timeUp`) | L15, L29, L31 | 3 |
| **a ball hit a growing fence** | none | **0** |

Two readings, and both matter for the rebuild:

**The ladder's teeth are not the action.** Not one death in 140 runs came from a
ball cutting a fence. Whatever difficulty the built ladder has is almost
entirely *you did an irreversible thing*, which is precisely what the difficulty
contract forbids.

**Maps 1-4 have no pressure at all.** The bot clears them 4/4 using 14-21 cuts
against a par of 3-5, so the fence budget is not a constraint there in any
sense. Only three maps on the whole ladder can run out of fences; only four have
a time limit.

Re-run the sweep after a redesign and compare the *fail-kind distribution*, not
the win rate: a healthy ladder should move deaths out of the stranding column
and into the tempo and budget columns.

### How bad the bot is, in numbers

**The bot spends two to four times par.** Measured over six seeds on maps with
no WIP limit: L14 (par 7) took 17-34 cuts, L24 (par 8) took 17-38, L19 (par 9)
took 25-32, L17 unlimited (par 7) took 13-31. There is no map on the ladder
where it plays anywhere near the designer's estimate.

That ratio is the single most useful thing to know before reading a sweep, and
it is why `cuts` far over `expectedCuts` in the table above means "look at the
map", not "the map is broken":

- **A WIP limit the bot cannot meet says nothing.** Every budgeted map (17, 18,
  32, all at par+3) loses 6/6 to `outOfFences`, and all three are won on every
  seed with the limit lifted. A budget set for a human is invisible to a player
  spending 3x par, so the bot cannot be used to argue a budget up or down. Only
  a human playtest settles that.
- **The bot has no strategy for content.** It does not aim balls at breakables,
  route them into circuit terminals, deliver into boxes, or arm a charge. Maps
  asking for those (5, 7, 9, 25, 31, 32) lose to `lockedOut` or the clock
  because it seals everything instead. That is the map's rule working, not a
  map that cannot be finished.
- **`lockedOut` on a content map is the expected result**, not a lead.

What IS a lead: an unexplained 0/N on a map with nothing but space and locks, a
`violations` entry, or a plateau on a map the bot should walk through.

### The bot banks a Push Your Luck offer, and used to not

A push prompt sets neither `levelComplete` nor `gameOver`. The bot loop breaks on
those two flags, so before `runBot` learned to bank, a prompted map left it
cutting into a board it had already cleared until the frame cap or the budget ran
out - and the run was reported as a **stall**, or an **outOfFences**.

This is worth knowing because of the direction of the error: it converted WINS
into failures, and it did it on exactly the maps that were going well. Level 14
reads 0/6 under the old harness and 6/6 under the fixed one, with no change to
the map. Two separate readings of "this map looks broken" in one session turned
out to be this and nothing else.

Any sweep result recorded before that fix is suspect and should be re-measured
rather than reasoned about.

### Test inventory, for the rebuild

55 test files read `map.yml`. They split in two, and the split matters when a map
is redesigned:

- **Structural guards** apply to every map and must keep passing:
  `featureSchedule`, `mechanicSpread`, `mapHookPlacement`, `mapPins`,
  `launcherBarrel`, `launcherMaps`, `mapBeats`, `winSpec`, `areasGatingWin`,
  `botSoak`, `mapTuning`.
- **Map-specific pins** assert one map's geometry and must be rewritten with the
  map they belong to: `codeFreezeMap`, `launcherRail`, `governorChain`,
  `portalPipe`, `oneWayDrain`, `strandedLock`, `level19Soak`, `loadBalancer`,
  `freezeStranding`.

When an act is redesigned, its map-specific pins are rewritten in the same
change, never deleted to make a failure go away. A pinned test is how a set-piece
stays a set-piece.

---

## 9. Anti-patterns

- **Obstacle confetti.** Blocks placed for texture, not to form necks or guard a
  hook. Every obstacle should shape a seal or a decision.
- **Two focal points.** The eye and the strategy need one centre of gravity.
- **Combination soup.** Four mechanics interacting, so no outcome can be
  attributed to a cause and nothing is learned. Three links, maximum.
- **The uninvited third mechanic.** A combination map that quietly needs a
  mechanic the player has not met. Check the ledger.
- **A family taught out of order.** A sibling before its family opener costs a
  full teaching instead of a third of one, and the player learns two grammars.
- **No slack on a counted clause.** `smashed: 2` with exactly two breakables.
  Every objective is load-bearing, so one legal cut ends the map, usually
  silently and long before the game says so. Nine of the twelve built smash maps
  do this. See the slack rule in section 1.
- **A fail state the board does not show.** The verb is irreversible and the
  player cannot price a cut before committing to it, so any way of losing that
  is invisible at decision time is a guess with a penalty, not a difficulty.
  Either make the consequence visible before the cut, or make the mistake
  survivable.
- **One answer.** A map with a single viable line is *requires perfection*
  wearing a premise. Name two answers before placing an entity.
- **Build-gated.** A map that cannot be beaten without a particular upgrade,
  fence type or certificate. That map was decided in the shop; it belongs
  nowhere (Ascension, the opt-in home it once had, has been removed).
- **Unfair surprise.** An untelegraphed Turn that wrecks an in-progress fence.
- **No safe path past the hook.** Greed is only a decision if skipping is viable.
- **Maze with no drawing room.** Walls so dense a fence cannot be drawn.
- **Same gimmick every map.** Modifiers are seasoning. Monotony is monotony even
  when it is hard.
- **Reaching for a ball.** If the only difference from the previous map is ball
  count, the map has no premise. Go back to section 4.

---

### Anything that gathers the balls writes off the rest of the board

Found twice while building act II, from two objects that look unrelated, so it
belongs here rather than in either map's notes.

`captureUnreachableCells` runs on every cut and removes every cell no live ball
can reach. A ball-free region is therefore not "the part you have not got to
yet", it is **board you have already lost**, and anything the win needs that
sits in it - a slab to smash, a zone to lock in - is buried before the player
has done anything wrong. The map then keeps running with no way to finish, which
is the silent failure the whole difficulty contract is written against.

Two drafts hit it from opposite directions:

| draft | what gathered the balls | what it buried |
|---|---|---|
| level 11, first pass | a spine with one neck: the launcher fires the WHOLE roster, so whichever half it misses is instantly ball-free | the smash target in that half, before cut one |
| level 12, first pass | three bumpers in a cluster: balls pinball locally and stop touching the edges | every slab outside the cluster, 3 losses in 8 |

**So: do not concentrate the balls unless the objective is concentrated with
them.** A launcher, a cluster of bouncers, a gravity well, a portal pair and a
one-way drain are all ball-gatherers. Either spread them so traffic stays
board-wide (level 12's fix: the same three bumpers, moved into three different
regions, took it from 5 of 8 to 7 of 8), or put the objective where the traffic
is.

Symptom to recognise: `objectiveBuried` early, at a HIGH remaining percent. Late
and low is a player fencing badly; at 30-45% remaining it is the map's own
layout doing it to them.

## 10. Authoring checklist

A map is not done until:

- [ ] Its **`premise:`** is written in map.yml, one sentence ("the one where..."),
      BEFORE anything is placed. If you cannot write it, the map has no
      identity yet. `mapPremise.test.ts` refuses a shipped map without one.
- [ ] **Every object is in the win, a hazard, or the named greed hook** (1.2).
      Walk the board object by object and say which.
- [ ] Its **new mechanic is needed to finish**, not merely present.
- [ ] Every **class** of breakable it shows is counted by its own line.
- [ ] It reads as **chambers and necks**, not scattered blocks.
- [ ] It **authors a `win:`** that names its own content, with at least one
      clause a lock cannot produce (section 6.4). A derived spec means the map
      is still beatable by sealing everything or by never sealing anything.
- [ ] You can name **two answers** to it, by different routes or different
      builds. One answer plus an irreversible verb is *requires perfection*.
- [ ] Every clause that counts objects has **slack**: more objects on the map
      than the clause counts.
- [ ] Every way of losing is **visible at decision time**, or survivable. No
      cut may quietly end the map.
- [ ] It is beatable with **no upgrades and no certificates**. A build makes it
      cheaper, never possible.
- [ ] There is **exactly one greed hook** with a real cost AND a safe skip.
- [ ] There is **one telegraphed Turn**, so the end differs from the start.
- [ ] At least one nook closes with **one fence** into a pocket that grades
      **superior at the start of the map**, or the map is on
      `mapPockets.test.ts`'s list with where its precision reward is instead.
      Measured, not eyeballed: **Measure pockets** in the Map Builder's Level
      Settings (lib/admin/pocketProbe) reports the smallest one-fence pocket, the
      superior bar at the start (4% of the board) and late in the map (4% over
      the ball count), and the share of open ground a 90+ fence runs through.
      The late bar is the stricter one the old wording asked for; when first
      measured only 1, 2, 6 and 8 met it.
- [ ] Every gap is **<= 12 or >= 60**.
- [ ] Nothing it authors overlaps anything else it authors.
- [ ] There are open **drawing lanes** everywhere a cut is expected: the probe's
      "room to draw" at 95% or more (every shipped map measured 99.9+).
- [ ] `sizeThreshold` matches the intended spine, and the toolbox's counts the
      intended seals (`expectedCuts` only on an archive map).
- [ ] Its new mechanic (if any) is the **only** new thing, and its ledger row is
      updated.
- [ ] Any mechanic it combines has had its Meet **at least two maps earlier**.
- [ ] The **bot sweep** is clean and the numbers read the way section 8 expects.
- [ ] If it replaces a map with a pinned test, that test is **rewritten**, not
      deleted.

---

## 11. Archetypes

A mechanic is a thing on the board. An **archetype** is what a map is *for*:
how it states its win, which grammar it leans on, the decision it exists to
force, and a four-beat plan for developing it. Section 4 finds premises one
cell at a time; an archetype is a row of cells that share a verb, so a map
built to it inherits its rules instead of rediscovering them.

An archetype map still passes the section 10 checklist. Nothing here is a
substitute for it.

### Demolition (the "Arkanoid" maps)

**Premise in one sentence:** *the balls are your hammer as well as your enemy,
and the map is about what you break, not only what you trap.*

**Status:** built at both ends of the ladder, and in the opposite order to the
one planned. The archetype's set-piece is level 17 "Deprecation" (section 5;
plan and build record in `DEMOLITION_PLAN.md`), but the one-touch brick it is
built from now MEETS in act I: 5, 6, 7 and 9 open their walls with runs of
them, so a player meets the verb on the gentlest material there is and meets
force later. The ball buffs are BUILT, as bugs (below). Drops and the targeted
clause are unbuilt.

**Why act I teaches on the brick, not the slab.** A slab asks two things at
once: that you aim a ball at it, and that you hit it hard enough. Act I's job
is the first of those, and pairing it with the second is how level 5 came to
read as hardcore on the map that introduces breaking at all. A brick asks only
the first. The slab, and the force it wants, now Meets on 8 and is developed
on 11-13, which is where the build can answer it.

It also removed a failure mode nobody had named. The required smash used to be
ONE object, so a single cut on the wrong side of it buried the win: the bot won
level 7 on none of eight seeds. Spread across eleven bricks there is no single
object to bury, and the same sweep reads 7 of 8. Levels 5, 6 and 9 moved 5-to-6,
5-to-7 and 4-to-8 on the same measurement.

#### What it adds to the ladder

Every act II map already asks `space + smashed`, so "break something to win"
is not new. What is new is the *role* of the smash. On 11, 12 and 13 the slabs
are furniture a ball happens to hit, the clause is `smashed: 1` against three,
and a `deadline` beat breaks one at 21% so a player who never engages is
rescued. The smash is a tax on the lock rush, and the maps are about their
launcher, their bumpers and their mirror.

Demolition makes the smash the subject, and it changes three things:

1. **The wall is many small objects, not one slab.** A breakable that goes in
   one touch, in a run of them. (Act I uses the same part in its simplest
   arrangement: a single column standing in for a divider, where 17 uses three
   rows standing in for a wall.) The wall opens *where the balls happen to hit
   it*, so the chamber it forms is a different chamber every ten seconds and
   the read a player took at second five has expired by second thirty. That is
   family A's grammar ("this wall will not be the same wall in a minute")
   pushed to where the wall's shape, not just its presence, is the variable.
2. **Hitting things is aimed, not incidental.** The clause asks for enough
   smashes that waiting for accidents is a losing plan, so the player has to
   put balls into the wall on purpose: a launcher's power and aim, a kicker
   lane, a fence drawn as a ricochet surface, a magnet. This game's one control
   is the fence; Demolition is the archetype where a fence is as often a bank
   shot as a wall.
3. **Force is a quantity the player trades in.** The force model already makes
   damage mass x closing speed^1.6, so a fast heavy ball is a better hammer
   and a worse neighbour. Demolition makes that visible and buildable: a
   launcher's pull, a bumper's kick, a ball buff, a slow build, all move the
   same number, and the number is legible because bricks are what it acts on.

The hammer decision (which ball do I keep loose, and for how long) is already
on every smash map through the `lockedOut` rule. Demolition is where it stops
being a footnote and becomes the premise.

#### What already exists (reuse, do not duplicate)

| need | already there | where |
|---|---|---|
| a thing balls break | `breakable` + `hitsToBreak` | `types/level.ts`, `physics/destructibles.ts` |
| heavier and faster breaks it sooner | the force model, capped per hit | `ballImpactDamage` |
| the win asks for smashes | `smashed: N` (counts breakables only) | `types/winSpec.ts` |
| a marked target worth more | `objective: true`, `game.objectivesBroken` | `destructibles.ts` |
| an instant reward on a smash | a `chest` (one ability charge) | `chests.ts`, `abilities.yml` |
| a reward you must earn *after* it appears | a pickup token: claimed by locking a ball in with it, wasted if captured empty | `pickups.ts` |
| lock every ball with the smash unmet | `lockedOut` fails the map | `mapFailure.ts` |
| wall off a needed slab | `objectiveBuried` fails it; a pocket sealed WITH a ball beside a needed slab is refused as a lock | `physics/smashReach.ts` |
| a player-side hammer | the drill fence: anchors on a breakable and chews through | `physics/drill.ts`, `fences.yml` |
| a wall that opens on smashes | `latchAfter` with `latchOn: smashes` | `types/level.ts` |
| the board points at what the win needs | `winHighlight.ts` rings required slabs | `winHighlight.ts` |
| smashing pays | break bonus, the demolition multiplier, `breakMultiplierBonus`, `destructibleHitsReduction` | `scoreAxes.ts`, `useActiveModifiers.ts` |

#### What is new

Four additions, in the order they should be built. Only the first is needed
for the Meet beat.

**1. Brittle bricks.** `brittle: true` on a breakable wall: any contact
breaks it. Today a graze deals a fraction of a hit (the model floors chip
damage at 0.15), so `hitsToBreak: 1` still wants a solid strike, which is
right for a slab and wrong for a brick. A flag rather than a fractional hit
count, so `hitsToBreak` keeps meaning hits everywhere else. Family A,
**Compressed** (breakable met at 5), drawn as a glass tile so "one touch" and
"three good hits" never read the same. Ledger row and `mechanicSpread`
detector land with the flag.

**2. Drops. BUILT, and they are how bugs arrive.**

The first version of bugs skipped this and spawned them on a timer, on the
grounds that a bug was a board event rather than something a wall paid out.
That was wrong twice over, and playing it showed both:

- **A timed bug is weather.** It appears somewhere, and steering a ball into a
  nine-unit target wandering a board this size is a lottery the player cannot
  set up. Reported as "a ball hits one of them almost never".
- **A timed bug has no author.** Nothing on the board says where it came from,
  so nothing about it can be aimed at, and the archetype's own verb - put a
  ball into that wall on purpose - had no bearing on it.

So a bug is carried by a breakable and released where it stood when that
breakable is smashed, which is this row, built. `bug:` on a wall entity names
the kind (or `true` for any, `false` to keep a shard out of the map's roll);
the map's `bugChance` fills the rest up to `max_per_map`. A carrier is DRAWN as
one from the first frame - a lit chamber in the material, in the bug's own
colour - because a shard that looked ordinary until it popped would be the
lottery again with an extra step.

That is also what makes the reward legible end to end: the brick glows amber,
the thing that flies out is amber, the splat it leaves is amber. No text
anywhere in that chain.

The original per-brick design, which this is:

`drops: { chance, effects? }` on a breakable: the smash rolls
the chance (through `getRunRng`, so Daily runs agree) and on a hit spawns a
**pickup token** at the brick's footprint, from the named subset or the global
pool. It then obeys every existing token rule. This is the whole reason not to
invent a third claim mechanism: "instant on the smash" (chest) and "lead a
ball to it and seal them in together" (pickup) are both taught by level 9, and
a drop that had to be tapped, caught, or that fell to a floor the player cannot
stand on would be a new rule on top of a new archetype. Bricks that pay on the
smash itself are chests, and exist.

**3. Ball buffs. BUILT, and not as pickup effects.**

Built as **bugs**: small flying things released by breaking the shard that
carries them (see Drops above), squashed by a ball running one over, paying the
ball that did it. Catalogue in `public/bugs.yml`, flight, carrying and
squashing in `physics/bugs.ts`, effects in `physics/bugEffects.ts`, the
auto-lock ring in `physics/bugRing.ts`. Opted into per map with `bugChance`,
today on 7, 9, 17 and 18, with level 17's `brick-a1` authored to hold Force
Push.

A loose bug **steps into the path of a ball that is already coming at it** -
within about 190 units, only while the ball is closing, at a turn rate well
under its own wander. Without it the mechanic was a lottery; with more of it
the bug would be flying at the ball, and what the player did with their fence
would stop mattering. A player can also **tap a loose bug to kill it** for
nothing, which is how a dangerous one is refused.

Three things about the shipped version differ from the sketch below, and each
was the request's own idea rather than a compromise:

- **A third claim rule after all.** This section argued against one, on the
  grounds that a drop you had to tap or catch would be a new rule stacked on a
  new archetype. That argument holds for a drop. It does not hold for this:
  squashing asks WHICH ball and WHERE YOU LET IT RUN, which is the hammer
  decision the archetype already turns on, now with a reason attached. It also
  answers the thing that ruled a falling drop out on this ladder, which is that
  most maps have no gravity, so nothing falls. A bug flies.
- **The buff lands on the squasher**, not on a ball that happened to be sealed
  in with a token. Same reason: the point is the ball you chose.
- **The pool is wider than the three below**, and every entry is double-edged
  because that is a property of the LIST. Bit Rot and Caffeine are the same
  speed axis in both directions; Deadlock holds the ball; Feature Bloat makes it
  bigger and worth exactly as much more; Branch splits it; Auto Merge rings and
  locks it for free in the worst-paying pocket there is; Big Bang Release does
  that to EVERY free ball and is the one marked `danger`; Force Push and All
  Hands are the two from the table below that survived.

`Force Push` is the `wrecking` row, built as written: triple damage, one-hit
slabs, and it fractures your own fences. `ballast` was dropped as redundant once
Feature Bloat existed, and `piercing` was dropped because punch-through already
does it for any ball fast enough to earn it.

The sketch this was built from:

New `PickupEffect` kinds that put a
timed state on one ball, the way `frozenUntil` does, applied to the ball that
was locked in with the token. The player-side hammer is the drill fence; these
are the ball-side one, and the two are the archetype's "two builds shortcut the
map in different ways". Every buff is double-edged, because here a better
hammer is a worse neighbour:

| effect | while it lasts | the cost |
|---|---|---|
| `wrecking` | density x3: bricks and slabs go in one hit | it also fractures your fences, like the black ball |
| `piercing` | passes through breakables, breaking them | the wall stops being a bounce surface for your reads |
| `ballast` | slower and bigger | easier to lock, useless as a hammer |

Recolour the ball's outline and reuse the compass ball's countdown ring, which
already means "something about this ball changes when the ring runs out". Each
is enhanced by `pickupPayoutLevel` like every token, so Benefits Package stays
one lane; each is forceable from the Playground, per CLAUDE.md.

**4. A targeted smash clause.** `{ kind: "objectives", count }`, reading
`game.objectivesBroken`, so a map can ask for the *marked* target rather than
any N breakables. It needs the reach guard taught to protect objectives only
when that clause is the outstanding one. Not for the Meet beat, and never with
one object: the slack rule applies to it exactly as to `smashed`, so "smash the
core" is authored as **two cores, `objectives: 1`**, which is also the
topology lever (two approaches) for free.

#### Rules

- **It never replaces the clear.** `space` stays in every Demolition win, per
  section 6.4. A smash is a second thing to do while clearing.
- **Slack, and lots of it.** A wall of fifteen bricks against `smashed: 8`
  has slack seven. The wall is the map's slack, which is what lets the clause
  be large enough to force aiming without ever being load-bearing.
- **Know what the reach guard will refuse.** While smashes are outstanding, a
  pocket that holds the strike cells of *any* unbroken breakable is refused as
  a lock (`regionHoldsNeededSlab` is per slab, deliberately). A brick wall in
  the middle of the board therefore makes the middle unlockable until the
  clause is met. Design with it: the wall is the hammer's ground, the pockets
  live elsewhere, and the order of play is smash first, seal second. A map
  that wants a lock *inside* the wall before the clause is met is fighting the
  engine and will read as a bug.
- **A brittle wall in traffic is gone in seconds, and out of traffic it is
  buried in one cut.** Both measured on level 17. One-touch bricks on a
  three-ball board fall to accidents at about one a second, so a `smashed`
  count on them is a tempo lever (an aimed shot buys it early) and never a
  gate; and a wall placed in a room the balls are not in is captured by the
  first cut that separates them from its neck (section 9). So a Meet beat
  keeps the wall in the traffic and sizes its clause under half the wall,
  so a side cut with the balls on one side stays survivable. The map that
  wants the smash to be genuinely *aimed* needs bricks a ball cannot reach by
  accident and a resident ball beside them, which is the targeted-clause
  Fight beat's problem, not the Meet's.
- **A wall on an edge is a clock the player winds.** Level 17's wall is the
  top edge; the balls fall back off it across the whole board, and every
  strip sealed from the bottom shortens the bounce. That lines the two verbs
  up (clearing is chewing) and gives the map exactly one fatal cut, the
  horizontal one above every ball, which is visible at decision time.
- **Steerable, never a waiting game.** Scope creep punishes waiting, and the
  bot cannot aim at all, so a sweep will tell you what accidents deliver.
  Every Demolition map names its aiming tool in its premise, and the sweep
  says how much the tool is worth in seconds.
- **Do not fully enclose anything with bricks.** Section 7.6: a space only
  reachable through a breakable is captured at load. A brick shell needs a
  legal neck (60 or more) somewhere in it, which is also its second approach.
- **Must and may never read the same.** Required bricks ring through
  `winHighlight` like any slab. A drop brick carries a small mark. A chest has
  its own look. Brittle looks like glass, not like a dented slab.
- **A buff that only helps is a lottery ticket.** Every ball buff costs
  something the player can see.
- **One sentence.** "The one where the launcher fires the roster at a wall
  that breaks on touch." "The one where the bricks drop tokens." "The one
  where the core is *yours* and the balls are eating through to it."

#### The four beats

| beat | premise | new on the board | win |
|---|---|---|---|
| **Meet** (17) | A wall of glass along the top edge, the vault in its back row, a serve from the bottom. Every strip you seal from the floor shortens the bounce. | brittle (Compressed) | `space` + `smashed: 16` of 35 |
| **Use** | Bricks that drop tokens. The greed hook is farming the wall versus sealing early, and a `wrecking` token sits behind it. | drops, the first ball buff | `space` + `smashed: N` |
| **Fight** | Two cores behind two shells, a mover in the lane you aim through, under a WIP limit. Every fence is either aim or seal. | `objectives` clause | `space` + `objectives: 1`, `fenceBudget` |
| **Break** | The inversion: the core is *yours*. The shell is its armour, the balls eat through it, and you must lock them before they reach it. A latch on `smashes` closes the exit when they get close. | nothing | `space` + `locks`; the core breaking fails the map |

Only the Meet is solo. Each later beat crosses an older mechanic, which is the
schedule's point. The Fight beat is the first to need the targeted clause; the
Break beat needs a "protect" fail state and is the furthest out.

#### Interactions

- **Launcher.** The natural aiming tool, and its wager (power buys pay and
  speed) is also a wager on hammer force. A launcher gathers the roster, so
  the wall goes where it fires (section 9's rule: put the objective where the
  traffic is).
- **Bumpers.** A kicker lane (`bounceBearing`) is the other aiming tool, and
  a bumper is a hammer-maker: one bump puts a red past punch-through, two put
  it where a slab goes in one hit. (The charged bumper as a brake is the
  archive's rule, `bounceBrake`, kept for the maps there that were built on
  it; on the ladder the answer to a hammer that got too fast is Ice.)
- **The drill fence.** A certificate-sourced hammer that ignores the whole
  question. Fine: it is the build affinity the contract asks for, and a drill
  still spends time in the hole it opens.
- **Descope.** Already refuses objectives and chests. Bricks stay descopable;
  they are the cheap layer.
- **Rotation.** Bricks are rects and turn with the map; a launcher turns with
  it too. Nothing in the Meet beat depends on gravity.
- **Scoring.** Every smash compounds the demolition multiplier. A large
  `smashed` clause pays a lot of break bonus by construction; price the base
  accordingly rather than letting a brick map out-earn its neighbours.
- **Slots.** From the Use beat on, a slot can decide which brick drops or
  where the door in the shell sits. Never the core: its position is the map.

#### Anti-patterns, on top of section 9

- **Brick confetti.** Bricks scattered for texture. A brick is a wall, a shell
  or a drop, or it is noise.
- **A wall the balls cannot reach on purpose.** No aiming tool means the
  clause is met by accident or not at all, and the clock decides which.
- **A pocket inside the wall.** Refused until the clause is met; see the reach
  guard above.
- **The smash as the whole win.** Without `space` it is a different game that
  shares a renderer.
- **Locking early as the safe play.** If keeping a hammer loose is never worth
  it, the clause is too small.
