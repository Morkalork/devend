# Guest balls

The plan and build record for the guests: balls the MAP deals, on top of
whatever the player brings, so that the line-up at map start is the puzzle
statement, as the birds are in Angry Birds. Decided 2026-12-09.

## Why

The tree made the balls the player's (BALL_TREE_PLAN.md rule 1: the map
brings no balls), which gave every upgrade an owner and made the roster a
build. It also made every map open the same way: the same balls, the same
plan. The old colours were a roll (balls.yml `unlockLevel`, `spawnChance`)
and changed a number, which the sweep found inside the noise. What Angry
Birds gets right is that you never know which birds a map hands you, and the
line-up changes your tactics at once.

## The rule

- **A map may name one guest** (`guest:` in map.yml, a catalogue id from
  balls.yml with `guestOnly: true`). One ball of that type spawns on top of
  the roster, under every rule set. It counts against no cap, wears no rungs
  and pays like any lock, so it is never a tax. Its id is `guest-<type>`.
- **A guest is dealt by name, never rolled.** `guestOnly` keeps it out of the
  eligible list, the per-map roll and the rainbow's spit.
- **The brief shows it** before the clock starts (MapBrief, a GUEST row with
  the ball in its colour wearing its mark; hold it for its sentence). So it
  changes the plan rather than surprising it.
- **Each guest is a rule you can see on the board**, never a number, and each
  makes a kind of map possible that was not before.
- **Admin:** the Map Builder picks the guest from the catalogue's guests;
  the Playground's Guest select deals any guest to any map, or none. The
  gallery shows the brief with a guest (`MapBrief-guest`).

## The three guests

Picked from a longer list for how much map design each unlocks. Tether (two
balls on a cord) was on the list and dropped: the chained-ball gift and the
boss-20 rope (`src/lib/physics/chain.ts`) were that idea already, and it did
not play well.

### Payload (built)

Locks with a bang. Two seconds after it is locked its fuse runs out and it
goes off where it sits: the bricks and slabs in reach break (struck as a
bomb strikes them), the claimed ground round the pocket takes a crater with
a rim (`carveBlast`), and the balls in reach are thrown. The lock still
counts and pays; the crater is the price. So the player locks it close to
what they want broken and in as small a pocket as they dare.

- `public/balls.yml` `payload`: fuse 2 s, blast radius 120 (a shard bomb's is 100: the lock's pocket puts the ball a pocket's half-width from the wall it is pressed to, and the blast still has to reach the brick column behind that wall), lock x2, density
  1.2, pattern bands, colour `#ff8c42`.
- `src/lib/physics/payload.ts`: `armPayload`, `fuseLeft`, `tickPayloads`,
  which lights the fuse at the lock (`wonTime`, sim clock) and queues the
  blast on `game.pendingBlasts`; the destroy pass (`processDestroysFn`)
  carves, strikes (`blastTargetsAt`) and throws (`blastBalls`) with the
  bombs, and the ground it opens settles with the rest.
- Drawn: the fuse as a ring over the locked ball, unwinding clockwise from
  twelve, red and blinking over its last third (sleek ballLayer, which draws
  over the 3D board too); the ability mark is a charge with a spark.
- Maps it enables: a brick vault behind slabs where the only hammer is a
  lock pressed against the wall; a core that needs two blasts from two
  sides; a timer map where the Payload is the fastest route to the shard
  count but costs the clear percent.
- Tests: `src/test/guestBall.test.ts` (dealt by name and never rolled, the
  fuse's timing, the blast's bricks, crater, rim and standing lock, the
  brief, the Admin knobs, the locales).

### Plow (built)

Does not bounce off a brittle brick: it breaks it and keeps going along the
line it arrived on, losing a step of speed per brick down to its minimum,
until it crawls in the rubble. The player lines it up rather than fencing
it, and the fence they draw is the one that catches it where it comes to
rest. Everything that is not a brittle brick it meets as any ball does.

- `public/balls.yml` `plow`: speed 300, floor 110, a step of 45 per brick
  (`plowSpeedLoss`, scaled as the speed is), density 1.6, lock x2, pattern
  quarters, colour `#c4ccd6` with `finish: chrome`: polished steel, the one metal ball, drawn as a mirror on both boards (`balls3d.ts` shell, `ballLayer.chromeTexture`), so it reads as strong before its colour does. It was gold `#c9a227`, which read as the yellow ball, then briefly bronze.
- `src/lib/physics/plow.ts` (`plowsThrough`, `plowSpeedAfter`); the one hook
  is updateBall's punch-through branch, which the Plow takes at any speed
  against a brittle brick and pays its step in.
- The mark is a plough's blade, one open V. The brief action `plowThrough`
  drives through three bricks, each a little later than the last.
- Maps it enables: a brick wall between the ball and the pocket where the
  Plow is the only door; "breaking is a path, not a goal"; a vault the
  Plow's line and the Payload's blast each open half of.
- Tests: `src/test/plow.test.ts` (the rule, the whole row at speed and at a
  crawl, the ordinary ball's bounce beside it, the mark and the brief).

### Trailblazer (built)

Leaves a thin fence behind it that stands four seconds and fades. The trail
is a fence in every way but two: the ball that laid it passes through it,
and it fades. Other balls bounce off it, a cut stops at it, and the capture
flood treats it as the wall it is, so a pocket closed by trail plus one cut
captures. A piece that borders claimed ground when its time is up hardens
into an ordinary fence instead (the claimed area's edge is always walled,
DEMOLITION_PLAN.md); the rest fades and gives its band back. The tactic is
reading its path and spending the one cut that anchors the trail at the
right moment.

- `public/balls.yml` `trailblazer`: `trailSeconds` 4, speed 230, lock x2,
  pattern stripe, colour `#b2ffd9` (was `#7ef0b2`, too near the green ball).
- `src/lib/physics/trail.ts`: `tickTrails` lays a piece every 18 units of
  travel, from the last piece's end to a gap behind the ball (its radius
  plus 6, so the ball never stands on its own band), rasterized into the
  grid as a cut is, with `trailOf` and `trailUntil` on the wall; a bounce
  that puts the last end ahead of the ball starts the trail afresh.
  `expireTrails` runs once a frame with the fence breaks: a piece whose
  time is up fades where `isBreakSafe` says both sides are live, and loses
  its `trailUntil` (hardens) where one side is claimed. The owner skips its
  own trail in updateBall's wall loop and in the region-ownership check,
  which would otherwise read a ball that had just looped as cut off from
  every sample point and throw it back across its own line.
- Drawn: the 2D wall layer draws a trail live, fading with its life; the 3D
  board sinks it into the floor as it fades and never caches while one
  stands. The mark is two dashes with the ball ahead of them. The brief
  action `layTrail` arcs the ball over the board with its trail fading
  behind it, then one cut from the top claims the pocket above the arc.
- Maps it enables: a wide board with a fence budget of one; a corridor
  where the trail is a moving door for the other balls; a brick field the
  trail herds shards through.
- Tests: `src/test/trail.test.ts` (the pieces behind the ball and never
  under it, the fade and the band given back, the hardening beside claimed
  ground, the owner passing and another ball bouncing, a pocket closed by
  trail and one cut captured with the trail along it hardened).

## The maps

Each guest Meets on a map of its own, in the order they were built: map 10
Hotfix (the Payload), 11 Bulldozer (the Plow), 12 Tracer (the Trailblazer).
The boards, their premises and their measurements are in BRICKS_PLAN.md
with the rest of the ladder, and `ladderTenToTwelve.test.ts` pins them.
Each has two answers, the guest's and the slow one, as MAP_DESIGN_CARD.md
asks. The brief shows the guest and plays its action.

The bot does not play a guest on purpose: it fences as it always has, so a
sweep measures the map with the guest as one more loose ball, not the
guest's tactic. On 10 the loose Payload is locked wherever the bot's fence
happens to pen it; on 11 the loose Plow breaks bricks on its own; on 12 the
bot spends the fence budget on its timer in three seconds and cannot be
read at all. A bot that aims a guest is open.

## Open

- A bot player for each guest's tactic (lock the Payload against the wall,
  line the Plow up, cut onto the trail), so the three maps can be measured
  as they are meant to be played.
- Teaching the guests' rules on the board itself: the brief says it once;
  a hold on the guest ball in play could say it again.
- Whether a guest should ever be a choice (two offered, one taken), which
  is Sprint Planning's shape rather than the map's.
