# What bridge decks leave open (follow-up)

**Status: filed, NOT fixed.** Decks run straight from bank to bank
([`bridge-decks.ts.md`](../src/mesh/bridge-decks.ts.md)). These things do not
follow yet.

- **Walking people use the terrain.** The router lets them cross
  (`bridgeDeckLines` in [`nav/obstacles.ts`](../src/nav/obstacles.ts)), but
  their height is the ground's, so they cross on the water under the deck.
  - A fix gives the column model of `obstacleLevelsAt` a level at the deck's
    height, and the agents' ground the same `heightFor`.
- **Stairs end below a raised deck.** They stay draped, so the top step can be
  more than 1 m under the deck they climb to: 3 of 20 to 22 of 55 joints per
  city that has any. The landing between two flights stays on the ground too.
  - A fix lets the last node of a stair take the deck's height and spreads the
    rise over the stair.
- **A bridge that is itself a flight of stairs** (`highway=steps` with a
  `bridge` tag) is no deck and stays on the water.
- **5 % of the corners of mapped bridge plates** lie over 15 m from the bridge's
  nearest way and stay down (`DECK_REACH_M`).
- **A footbridge reached only by stairs lies at its own ends.** Where those are
  on the ground, so is the bridge. A footbridge over a street in Prague, 5 m
  up, is the clearest case in ten cities where stairs tagged as a bridge led to
  another deck and could have told its height.
- **A road that joins in the middle pulls the deck down** to the ground there,
  up to 3.8 m, at 22 joints in ten cities. Mostly ramps mapped without a
  `bridge` tag. Letting such a joint float would lift roads that are really on
  land; it needs a sign in the data that tells the two apart. Only what its slope
  proves is raised ([`bridge-ramps.ts.md`](../src/mesh/bridge-ramps.ts.md)).
  - A short ramp that has the `bridge` tag pulls the same way: it is part of
    the deck, and its foot is held where it meets the quay.
- **Three or more raised pieces in a row between two bridges** stay on the
  ground, with the spans held there. One and two are carried.
- **A wall or railing beside a bridge can be lifted wrongly.** None was found
  in the measured cities.
  - A quay wall right beside a viaduct that runs along the river over its water
    looks like the wall of the viaduct.
  - A barrier taken for a bridge's wall is lifted at every deck within 15 m of
    it, also at one it only passes under.
- **A thing in the water within 15 m of a deck is lifted**, also one on a moored
  ship, a pontoon or the foot of a pier: a node in mapped water counts as lying
  on the bridge.
- **A cell whose data lacks the water** (a large water area that was left out
  of its download) leaves the untagged walls and lamps of its bridges down.
- **Lamps on land beside a deck stay on the ground** when they carry no
  `layer`: the data does not say whether they stand on the ramp or under it.
- **The feet of the piers in a mapped outline end level with the deck.** They have a
  pier under them now ([`bridge-piers.ts.md`](../src/mesh/bridge-piers.ts.md)), but a real
  one ends lower, with a sloped top. One over a street on land still has none.
- **Towers that the map does not name as a bridge's support stay solid** over the
  road ([`tower-passages.ts.md`](../src/mesh/tower-passages.ts.md)): the towers of
  Tower Bridge, whose `bridge:support` is on the pier below them, and gate towers
  at a bridge's end. Openings have a flat top, not an arch.
- **A way that crosses a bridge inside its outline** keeps its own height and can
  lie under the surface: one footway in Hamburg, 2 m under it.
- **The surface has creases near the banks**, where ways side by side end at
  different heights. Most on wide railway bridges: at the west bank of the
  Hohenzollern Bridge the terrain differs by 4 m from the first track to the
  last. The slope of the tracks now evens out most of it.
  - In Munich the road and the tram of one bridge end over the bank, where the
    heights fall by 2.5 m within 12 m. Each end is held up by the slope its kind of way
    may have, 15 % and 8 %, so they lie 1 m apart, and the surface between them folds
    into pale triangles.
  - Holding the common height up to the end makes a step of up to 2 m to the
    tracks on land. A fix has to fade on the land, so it lifts or lowers roads
    and tracks that are no part of the bridge.
- **Two pale patches lie over the tracks** at the east end of Cologne's main
  station: a small one at the hall, and one of about 3 by 10 m where a track way
  ends. The large one was there before the
  ends were raised, and a build of the same cells outside the app does not show
  it; the cause is not known.
- **What stands beside a raised way behind a bridge stays down**: stairs that end
  on it, squares it crosses, lamps, and barriers without a bridge near them.
- **Ways side by side behind a bridge each keep their own slope.** In Cologne the
  road beside the Deutz Bridge's tram lies about 1 m lower than its tracks, with
  a creased strip between them. Holding them together raised far too much.
- **A lane can end under the edge of a wide raised road.** Its slope begins at the
  middle of the road, so where it leaves the road's edge it is lower, with the
  road's wall across its mouth. Of 423 raised joints in eight cities 18 differ by
  more than 0.2 m there and 4 by more than 0.5 m, 0.9 m at most.
  - Letting each slope begin at the edge of the wider way was tried. It ended
    the steps but raised three times as many joints in Hamburg and Prague, and a
    tram there by 3.4 m in place of 1.4 m: on a hill each crossing gave away some
    height. A fix has to level the mouths after the heights are settled.
- **A way that joins behind a bridge can be unknown to the cell that has the
  bridge.** Where only another cell has it, and that cell has no bridge itself,
  the first cell does not take its height as a reason. The two then differ in the
  height of the bridge's end until one cell holds both.
- **A steep hill at a bridge can still be taken for an error**: the bridge over
  the castle moat in Heidelberg rises by 4.9 m where its street is steeper than
  15 %, and 16 footways in Hamburg by up to 4.3 m.
- **Funiculars and monorails get no ramp**: their drops behind a bridge stay, 4.3
  m in Heidelberg and 6.4 m in Prague.
- **Drops a way of its kind can have stay**: roads and footways lose up to 5 m in
  the first 30 m in Hamburg and Heidelberg. Nothing in the data tells them from
  true ones.
- **A corner of the surface can lie over a footway** where that bends away from
  the road at a bridge's end (Pont Neuf in Paris, 0.4 % of the area of its ways).
- **An outline shorter than half a piece (6 m)** can miss the way that crosses it.
- **Surfaces cost most where bridges are widest**: a map cell in New York takes
  12 to 25 % more processor time than without them, Cologne 12 to 16 %, a
  town 5 to 10 %. What is left is the cutting of the outlines, the headroom over
  streets, and drawing 60 % more road triangles in New York.
- **Only a road on land keeps a surface open.** A square under a low bridge, or
  a road of another bridge under it, can be covered.
- **Two bridges without outlines, less than 6 m apart, become one.** Pairs of
  motorway bridges stand like that; none is among the ten measured cities. In
  those, ways of two outlines with open ground between them are 0.2 % of all
  that lie side by side.
- **A lamp or wall whose own map cell lacks the bridge beside it** stays on the
  ground: a cell gets the ways of its own bridges and those beside them only. It takes a bridge that
  runs within 15 m of a cell's edge without touching the cell.
- **A square mapped as a relation does not hold a bridge** that ends on it,
  only one mapped as a way does. How often that occurs is not measured.
- **A zebra on a bridge exactly above a road on land** is painted on the road
  below. The paint asks for a height by position (`roadsGround` in
  [`city.ts`](../src/mesh/city.ts)), and the road on land goes first so a zebra
  under a bridge stays down. A fix hands the crossing's own road to the paint.
- **An approach road can open a surface for one piece**: the ways a bridge lands
  on are found among the cell's own bridge ways, so a road that leads to a way
  another cell holds counts as one that passes under it.
- **Two close bridges are joined when only one of them has an outline.** The
  rule that keeps bridges apart needs an outline around each.
- **Cells with bridges are built more often while the seven cells arrive one by
  one**: 16 to 18 builds in place of 13 or 14 in Cologne, 12 to 14 in place of 9
  to 11 in New York, as many as before to two more in London, Hamburg and
  Heidelberg. About half of it is a street of
  another cell near a bridge, the rest a way beside one. Comparing the streets
  with each piece of a bridge, not with its box, saved no build in five cities;
  a reach of 20 m in place of 40 saved one in Cologne, and is too short for a
  wide road beside a wide bridge. The ways raised behind the ends cost
  between none and three more builds.
- **Four versions of one box test** (`isOverlapping`, `isNear`, `isBeside`,
  `isFar`) could be one.
