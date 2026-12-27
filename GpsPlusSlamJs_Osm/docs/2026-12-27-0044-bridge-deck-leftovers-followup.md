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
  city that has any.
  - A fix lets the last node of a stair take the deck's height and spreads the
    rise over the stair.
- **A road that joins in the middle pulls the deck down** to the ground there,
  up to 3.8 m, at 22 joints in ten cities. Mostly ramps mapped without a
  `bridge` tag. Letting such a joint float would lift roads that are really on
  land; it needs a sign in the data that tells the two apart.
- **Lamps on land beside a deck stay on the ground** when they carry no
  `layer`: the data does not say whether they stand on the ramp or under it.
- **Railways are not drawn**, so a railway bridge shows its footways, walls and
  plate only.
- **A lamp or wall whose own map cell lacks the bridge beside it** stays on the
  ground: a cell gets the ways of its own bridges only. It takes a bridge that
  runs within 15 m of a cell's edge without touching the cell.
- **A square mapped as a relation does not hold a bridge** that ends on it,
  only one mapped as a way does. How often that occurs is not measured.
- **A zebra on a bridge exactly above a road on land** is painted on the road
  below. The paint asks for a height by position (`roadsGround` in
  [`city.ts`](../src/mesh/city.ts)), and the road on land goes first so a zebra
  under a bridge stays down. A fix hands the crossing's own road to the paint.
