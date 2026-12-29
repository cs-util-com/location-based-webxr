# `roof-colours-nearby.ts`

## Purpose

The colour of an invented sloped roof, from the mapped roofs around it. Without it
every such roof took the clay and slate list of the scheme, so London and Hamburg,
whose mapped roofs are grey, got red ones.

## Public API

Inside `mesh/` only.

- `roofTonesNearby(volumes, tagsByKey, frame)` returns a function from a volume to the
  tones its roof is picked from, or to `undefined` where too few roofs are mapped. The
  picker is `seededBuildingColours` (`nearbyRoofs`), so neighbours still differ.
- `roofKindOf(tags)`: `"clay"`, `"slate"`, `"grey"` or `undefined`, by `roof:colour`,
  else `roof:material`.
- `ROOF_KIND_TONES`: three or four tones per kind.

No error modes.

## Invariants and assumptions

- **The reach is that of the roof's shape** (`roofscape-rules.ts`): at least
  `priorMinEvidence` roofs within `priorRadiusM`, else within `wideRadiusM`. The most
  frequent kind wins; of two as frequent, clay before slate before grey.
- **Who votes:** outlines with a mapped sloped house roof (`isHouseRoof`) that name a
  colour or a material of one of the three kinds. Not pieces of a building, not flat
  roofs, vaults and domes. Green and blue have no vote: copper lies on churches and
  theatres.
- **Only for a scheme with `houseColours`,** and only for a roof that is invented and
  sloped. A house's own colour or material wins.
- A map built cell by cell knows only the roofs of its own download, so at the edge of
  a cell the answer can differ from one build.
- **How often it is right,** on roofs whose colour is mapped, each judged by the others
  (map data of 2026-12-23, one resolution 7 cell), against always clay:
  - London 84 % against 3 %, Hamburg 50 against 10, Munich 70 against 63.
  - The same, within 2 points: Prague 90, Venice 95, Porto 98, Lisbon 97, Berlin 82,
    Budapest 79, Amsterdam 62.
  - Too few to say: Paris 25 such roofs (12 clay, 8 grey), 9 of 17 right against 10;
    Vienna 23, 7 of 15 right against 7; Cologne 6, New York 3, Tokyo 1.
- **So Paris stays red.** Its roofs are zinc, but among the few mapped ones clay is
  the most frequent. No rule over this data can tell.
- **Swept:**
  - Reach 200, 400, 600, 900 m and least count 3, 5, 10: London 76 to 95 %, Munich 69
    to 74, the rest within 5 points. No value turns the order of the rules round
    where more than 30 roofs are mapped.
  - The limits of a kind (chroma 6 to 15, L* 42 to 56): at most 26 of 1 412 mapped
    roofs change their kind.
- Cost: none in triangles, under 0.2 s for 6 500 roofs in Node on a server CPU.

## Example

```ts
const tonesOf = roofTonesNearby(volumes, tagsByKey, frame);
const { roof } = seededBuildingColours(
  tags,
  undefined,
  key,
  true,
  scheme,
  height,
  false,
  tonesOf(volume),
);
```

## Tests

`roof-colours-nearby.test.ts`, through `buildCity`: grey and slate towns, the majority,
too few roofs, the wider reach, who has no vote, the house's own colour, a scheme that
reads colours as written; the kinds of the usual tags.

`roof-colours-nearby.property.test.ts`: the same tones in any order of the houses,
and whatever stands far off.
