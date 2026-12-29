# `src/mesh/bridge-clearance.ts`

## Purpose

How high a bridge must lie to leave the street or track under it free. A bridge
takes its height from its two ends ([`bridge-decks.ts`](bridge-decks.ts.md)). In
a flat city those lie at street level, since the height data has neither the
embankment behind the bridge nor the dip of the street, so trains crossed a
street as on a level crossing. The map says which of the two is on top.

## Public API

Inside `mesh/` only.

- `clearancesOf(decks, streets, { frame, groundHeightM })` - for each piece of a
  deck that crosses a street, both its ends with the least height they need:
  the ground at the crossing and 4.5 m. `rampsAt`
  ([`bridge-ramps.ts`](bridge-ramps.ts.md)) carries that along the ways.

No error modes: ground without a known height gives no reason.

## Invariants & assumptions

- **The street stays where it is, the bridge gives way,** also where in truth
  the street dips under it: a dip needs a hole in the terrain.
- **On both sides it comes down by the slope of the way**, 4 % for a track, 15 %
  for a road. So a track rises from 113 m before the bridge, a road from 30 m,
  on walls where that is over the ground. Ways that join there rise with it.
- **Both ends of the piece above a street** lie as high as the street needs.
- Counted as streets: roads and tracks on land. Not a footway, a path or a
  cycleway, which need less and would lift every footbridge in a park; not what
  is raised itself or in a tunnel, nor a way that shares the node.
- A bridge over another bridge is not looked at: both keep what their ends say.
- **4.5 m** is the height German roads are built for, and a truck may be 4 m
  high. At 3 m half of the crossings keep less than 4 m.

## What it does

Ten cities, one map cell each (Rome, Hamburg, Cologne, San Francisco, Prague, New
York, Paris, Bern, Los Angeles, Zürich), 1,437 crossings:

- With less than 2 m of air: 697 before, under 15 after. Less than 4 m: 981 and
  under 26.
- Land raised by more than 1 m is nearly all track: 7.4 of 7.8 km in Hamburg,
  1.8 of 1.9 in Rome, 2.2 of 2.4 in Cologne. Of streets it is at most a few
  hundred metres in a city.
- 0.1 to 0.2 s more for a dense map cell in Node on a server CPU, for the longer
  ramps.

## Examples

```ts
const needs = clearancesOf(decks, streets, { frame, groundHeightM });
const { leastAt } = rampsAt(joints, ways, isDeck, ground, needs, []);
```

## Tests

`bridge-clearance.test.ts`: the room over a street, the way down on both sides,
a cutting that has room already, what asks for none, unknown ground, and three
map cells of which only one has the street.

`bridge-clearance.property.test.ts`: the search by squares finds the crossings that
comparing every pair finds, and no other.
