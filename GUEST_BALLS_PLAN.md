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

- `public/balls.yml` `payload`: fuse 2 s, blast radius 90, lock x2, density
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
  quarters, colour `#c9a227`.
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

### Trailblazer (planned)

Leaves a thin fence behind it that lasts a few seconds and fades. The trail
counts as a fence: a pocket closed by trail plus one cut captures. A trail
segment that borders claimed ground when it would fade hardens into a wall
instead (the claimed area's edge is always walled, DEMOLITION_PLAN.md). The
ball passes its own trail; other balls bounce. Maps: a wide board with a
fence budget of one; a corridor where the trail is a moving door; a brick
field the trail herds shards through.

## Open

- Which maps deal which guest (a map each on the ladder, measured with the
  bot and the sweep).
- Whether a guest should ever be a choice (two offered, one taken), which
  is Sprint Planning's shape rather than the map's.
