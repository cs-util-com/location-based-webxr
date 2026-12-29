# `building-palette.ts`

## Purpose

The seeded palette every building without a colour tag takes
(the V2 "closed roofscape" city look,
`GpsPlusSlamJs_DesignSystem/labs/city-look/v2-closed-roofscape/`). `buildCity`
draws it.

## Public API

- `WALL_TONES` - six warm plaster and sandstone tones.
- `PITCHED_ROOF_TONES` - five clay tones, then two slate greys.
- `FLAT_ROOF_TONES` - four bitumen and gravel greys.
- `seededBuildingColours(tags, outline, key, pitched, colours?, heightM?, flatTown?, nearbyRoofs?) → { wall, roof }`
  - `wall`: `building:colour` (the part's, then the outline's), else a wall
    tone picked by `key`.
  - `roof`: `roof:colour` (the same order), else a pitched tone (`pitched`) or a
    flat one, picked by `key`; from `nearbyRoofs` when given
    ([`roof-colours-nearby.ts`](roof-colours-nearby.ts.md)).
  - `key` is the building's feature key, or its OUTLINE's for a
    `building:part`, so all parts of one building share both colours.
  - Never throws; a non-string key reads as the empty string.
- `allPaletteColours()` - every tone (walls, tower walls, material walls,
  the three roof lists, before any jitter), for the chroma check.

## Invariants & assumptions

- **Deterministic per key**: the picks come from `mixedUnit(key, salt)`
  (`stable-jitter.ts`, FNV-1a with a fmix32 finaliser), salts `wall`, `roof`
  and `lid`, so the same house has the same colour on every device and reload.
- **Wall and roof picks are independent**: without the finaliser (plain
  `unit`) they were correlated over sequential ids (chi-square 140-230
  against the p = 0.001 bound 74.7); with it at most 59.2 (pitched) and 29.8
  (flat) over the property test's nine id ranges. The V2 prototype picked with
  its own `seededRandom`, so the tones match V2 but which house gets which tone
  does not.
- **`building:material` is not read under the default palette**; a scheme opts
  in with `honourMaterialTags`.
- **Every tone is muted**: chroma (max minus min channel, 0-255) at most 58,
  the first clay, against the affordance heat ramp's floor of 80. The tones
  are sRGB; `buildCity` converts building chunks to linear light.

## Brightness (measured 2026-11-08)

A slightly lighter palette was tried, with the June-noon lit-surface floor
(61.47 = 0.95 x 64.7, `scene-3d.spec.js`) as the bar. Every tone was lifted in
OKLab, L' = L + f(1 - L), chroma unchanged (all stay below 80). The heat
grid's margins do not depend on the palette (identical for every f).

- June-noon lit luma by lift f (e2e, Cologne fixture), then Heidelberg
  2026-11-08 13:00 at 1440x900:
  - f 0 (these tones): 48.8; 36.5
  - f 0.1: 51.3; 39.1
  - f 0.2: 53.9; 41.9
  - f 0.3: 56.8; 44.8
  - f 0.4: 59.7; 47.9
  - f 0.5: 62.6, clears the floor; 51.3
- The floor is first cleared at about f 0.46, and f 0.5 turns the walls
  near white (f3e6d1 ...) and the clay roofs pale salmon, so no lift was
  committed: the tones above are unchanged.
- The cause of the June-noon red is not this palette but the linear-light
  conversion of building chunks (`linearChunkColours` in `city.ts`): with
  that conversion bypassed, June noon reads 62.6 with these tones,
  above the floor. Whether the floor or the
  conversion is re-judged is open.

## Examples

```ts
const { wall, roof } = seededBuildingColours(
  { building: "house" },
  undefined,
  "way/42",
  true,
);
buildCity(features, ground, { window }); // draws it
```

## Tests

- `building-palette.test.ts`: list sizes, determinism, every tone reached,
  roof list by shape, colour-tag precedence (own then outline), material
  ignored, unparsable tags ignored, a non-string key.
- `building-palette.property.test.ts`: chroma below 80 with the maximum at
  58; any key and colourless tags draw from the lists, deterministically; a
  part passing its outline's key gets the outline's colours. The wall-by-roof
  cells over 2000 sequential ids (nine id ranges) stay below the p = 0.001
  chi-square bound (74.7 pitched, 49.7 flat).
- Through `buildCity`: `city.test.ts` ("buildCity's seeded palette", incl.
  a pitched tag drawn as a prism taking a flat grey, and "Heidelberg under
  the seeded palette").

## Colour schemes

- `seededBuildingColours(..., colours?)` and `allPaletteColours(colours?)`
  take an optional `PaletteColours`; absent, `DEFAULT_PALETTE_COLOURS` (the
  three tone lists above, which stay exported for `ar-building-material.test.ts`).
- `honourColourTags` false ignores `building:colour` and `roof:colour`, so a
  stylised scheme paints every building from its own tones.
- Tested in `colour-scheme.test.ts` and `colour-scheme.property.test.ts`.

## Height, use and material aware walls (city look exploration 2026-11-15, direction B)

- `seededBuildingColours(tags, outline, key, pitched, colours?, heightM?)`:
  `heightM` is the building's height for the tower rule (`buildCity`
  passes its tallest volume); absent, NaN or infinite reads as not a tower.
- `PaletteColours` gains five fields, all off in the default:
  - `towerWalls` - wall tones at or above `towerFromM` (default: `WALL_TONES`).
  - `towerFromM` - metres (default: infinite).
  - `honourMaterialTags` and `materialWalls` - a tone per `building:material`
    value (default: false, empty). The tag is read the part's first, then the
    outline's, as its first `;` entry, trimmed and lower case; a value the
    map does not name falls through.
  - `wallJitterL` - the largest seeded CIE L* shift of a wall, either way
    (default: 0).
- **Precedence of the wall**: colour tag (when `honourColourTags`), then
  material (when `honourMaterialTags`), then the tower list (at or above
  `towerFromM`), then `walls`. The roof is untouched by all of them.
- **The jitter comes last**, on whichever tone won, a mapped colour tag
  included: L* is shifted by `(2u - 1) x wallJitterL` with
  `u = mixedUnit(key, "wallL")`, in CIE L*a*b* (`cielab.ts`), and converted
  back to the nearest 8-bit sRGB colour (out-of-gamut channels clamped). So
  the shift is stable per building key (parts share their outline's), within
  `wallJitterL` plus at most half an L* unit of 8-bit rounding (sampled by
  the property test up to the cap of 20, not proven), and a
  jitter of 0 returns the tone itself without the Lab round trip.
- **The default stays byte-identical**: with the rules off the pick is the
  one before them; the golden digests of `colour-identity.test.ts` hold.
- Material tags do not steer the default palette; a scheme opts in, like the
  colour-tag flag.
- Tests: `building-palette.test.ts` ("under scheme rules": the default's
  values and its indifference to height and material, the tower boundary at
  exactly `towerFromM`, a missing or unreadable height, material over height
  and the part over its outline, tag normalisation, an unnamed material, the
  flag off, colour tag over material, the roof untouched, the jitter on
  every rule's pick and on a colour tag); `building-palette.property.test.ts`
  (the jitter within `wallJitterL` + 0.5 L* and stable per key for any key,
  tone, jitter 0-20 and height; a jitter of 0 byte for byte).

## Mapped colours as house colours

- `houseColours` (default false) reads both colour tags through
  [`house-colours.ts`](house-colours.ts.md): words as house tones, loud numbers
  calmed. A roof without a colour takes the tones of its `roof:material`, stone the
  wall's colour. The part's colour, its material, then the outline's colour and
  material. False takes colours as written and reads no roof material. `tagSoftening`, when a scheme sets it
  too, comes after.
- Tests: `house-colours.test.ts`, `building-palette.test.ts` ("mapped colours as
  house colours", "a mapped roof material under house colours").

## Softened tags and the roofs of a flat town

- `tagSoftening` (default 0) pulls a tagged wall or roof colour toward the
  list the building would draw from without its tag: the tower list for a
  tower, the flat town's list for a roof of such a town.
  `softenTagged(tone, list, strength)` does it in CIE L*a*b*:
  - L* moves `strength` of the way to the list's mean L*.
  - A chroma above the list's mean moves the same share down to it; one below
    stays, because raising it would invent a hue for a grey.
  - The hue stays, but for colours sRGB cannot show, which are clamped: with
    the palette's lists at most 9 degrees (cyan toward clay at strength 1).
    Strength 0 returns the tone itself, byte for byte.
  - Only colour tags: a material tone is the scheme's own already.
- `flatTownRoofs` (default empty: off) replaces both roof lists where the
  caller says `flatTown`, pitched roofs included: the few slanted and gabled
  roofs of a tower district stood out as red patches otherwise. `buildCity`
  takes the answer from `townRoofsReadFlat`
  ([`roofscape-rules.ts`](roofscape-rules.ts.md)): one for the whole town,
  from the tags, never from a place name.
  - With the list set, `towerWalls` too are drawn only in a flat town. What
    stands over 40 m among pitched roofs is a steeple, a town hall or a
    palace with a dome (Vienna's university), and would get walls of
    grey-blue glass. A place of worship (`amenity=place_of_worship` or a
    `building` value such as `church`, `cathedral`, `mosque`, `temple`, on
    the part or its outline) is no tower in a flat town either.
- **So the order of a whole building** under a scheme with every rule on is:
  mapped colour, mapped material (walls), height (walls), the town
  (roofs), the scheme's own lists.
- Tests: `building-palette.test.ts` ("softened colour tags"),
  `building-palette.property.test.ts` (for any colour: untouched at 0, the
  hue, lightness and chroma never further off at a higher strength),
  `city-town-roofs.test.ts` (the town through `buildCity`).
