# colour-scheme-looks.ts

## Purpose

The ten colour schemes beside today's look: nine preset looks and `URBAN`, the
real-albedo grey ladder. They are selectable through
the `#colour-scheme` dropdown and the session tunes them. `colour-schemes.ts`
puts them into the table after `today`.

## Public API

- `ARCHITECT`, `BLUEPRINT`, `MEDITERRANEAN`, `NORDIC`, `PASTEL`, `MAP`,
  `NIGHT`, `MONO`, `CONTRAST`, `URBAN`, `GOLDEN`, `DUSK`, `BLUE_HOUR`,
  `PAINTED`, `OLD_TOWN`, `WARM_WORLD`: one `ColourScheme` each (label, city colours,
  ground colours, brightness trim). Nothing else is exported; read them
  through `COLOUR_SCHEMES` in `colour-schemes.ts`.

## Invariants and assumptions

- Every scheme is `{ ...DEFAULT_CITY_COLOUR_SCHEME, overrides }`, so a field
  nobody overrides stays today's.
- **Every map is today's map with its values replaced** (`recolour`).
  The library's `validateCityColourScheme` refuses a missing or an unknown
  key, so a hand-written list would break the moment the default gains a road
  class or a land-use class; rebuilding from the default's keys cannot.
- Road classes are grouped by the role a map gives them: major (motorway,
  trunk, primary and their links), middle (secondary, tertiary), paths
  (pedestrian, footway, path, steps, cycleway, platform, track, bridleway),
  and minor (everything else). `primary` may take its own colour (the map).
- Colour tags: `URBAN` honours the tags but colours roads by class
  (one asphalt family). `MEDITERRANEAN` and `NORDIC` honour `building:colour`,
  `roof:colour` and barrier colour tags and colour roads by surface, like
  today; the seven stylised schemes paint over the tags and colour roads by
  class only (`roadsBySurface: false`), and set every surface to the minor
  road colour so a stray surface read cannot leak today's colours in.
- The slope treatment keeps today's colours in every scheme (no scheme
  retunes it yet); the plates are each scheme's own and lighter than its
  ground.
- Trims: `NIGHT` 1.4 (reads at noon), `ARCHITECT` 0.9 (no glare), `URBAN`
  1.6 (its walls' mean reflectance is about 0.25 against today's 0.59), the
  rest 1.
- `CONTRAST` keeps its hues on the blue-orange axis, which the common
  red-green deficiencies keep apart, and separates vegetation from the ground
  by lightness rather than by hue alone.
- The module imports only the library and `ground-slope-colours.ts` (no
  three.js): the worker reads it.

## The lightness check and its sweep

`colour-schemes.test.ts` demands that buildings (the mean CIE L* of the wall
tones), roads (the mean L* of the car road classes) and the ground keep a
least pairwise distance of `MIN_LIGHTNESS_DISTANCE` = 8 L* units. Measured
least distances (2026-11-10): today 9.3, architect 9.8, blueprint 14.5,
mediterranean 10.0, nordic 11.9, pastel 9.7, map 9.1, night 19.9, mono 14.4,
contrast 39.0; urban (2026-11-15) 13.1 (walls 55.2, car roads 12.3, ground
42.1).

- Swept over floors 4, 6, 8, 9: every scheme passes.
- At 10: today, architect, pastel and map fail; at 12 also mediterranean and
  nordic.
- **What reverses the verdict:** a floor above 9.1 fails the map; above 9.3
  it fails today's look itself, so no floor above that can be a rule.
- Parameters the check rests on: walls stand for the buildings (roofs are
  not counted); road classes are weighted by count, not by length on the
  ground; the two surface-coloured schemes are judged by their class colours,
  while on the ground their roads mostly take today's surface colours (L*
  about 65-75), which this check does not see.

## Painted land cover (`PAINTED`)

Today's city spread with the library's painted city palette
(`PAINTED_CITY_PALETTE` and its `PAINTED_TONES`, `osm-h3`; the tones are
tuned there): a green-olive base
(`0xa9b56a`), warm land-cover tones per land-use class (each class takes the
painted-ground prototype's tone of its nearest kind: meadow `0x9cbc5c`, field
`0xc9b45a`, forest `0x3c5528`, village `0xc8b89a`, water `0x4f8088`, and the
built, scrub, orchard, pitch and pale-field tones), and village-tone plates.
Its field parcels take the prototype's ten field tones, its meadows four
greens around the meadow tone (`0x9cbc5c`, `0xa4c262`, `0x8fb457`,
`0xb0c46a`), and its field boundaries the prototype's stroke over the field
tone (`0x928843`). Every other scheme derives its parcel tones and boundary
from its own farmland and meadow colours (`landUseOf`, through the
library's `deriveFieldTones`, `deriveMeadowTones` and
`deriveFieldBoundary`). Car roads have the tones of real
ones (`withRoadTones`: asphalt `0x4f5054` to `0x5b5c60`, concrete, setts, gravel), a
little different from street to street. Every other city field is today's by reference.
The page opens in it, paired with the painted ground appearance.

Mapped building colours are read as house colours (`houseColours`, the library's
`house-colours.ts`): `blue` is a dusty tile blue, a loud number keeps its hue and
loses what is loud in it. The other looks that honour the tags take them as
written; AR draws today's look, so it does too.

- **Exempt from the land-use chroma cap** the library holds its default scheme
  (Today) to:
  this look's land cover is meant to be read as colour.
- **Exempt from the lightness rule's roads-against-ground pair, and only
  from it:** today's grey roads (car roads mean L* 68.4) lie on a base of
  about the same lightness (L* 71.2), so the roads differ from the ground by
  hue and chroma, not lightness. Walls against roads (12.6) and against the
  ground (9.8) still meet the floor of 8. In place of the dropped pair,
  `colour-schemes.test.ts` holds EVERY car-road colour (class and surface)
  at least `MIN_ROAD_GROUND_CHROMA_DISTANCE` = 15 CIELAB a*b* units from the
  base. Measured: class colours 41-47, surfaces from 15.3 (grass) and 20.2
  (sand). Swept: 10 and 15 pass; 16 fails the grass surface, 21 sand too, 30
  eight surfaces; no floor up to 40 fails a class colour. What reverses the
  verdict: a surface colour tinted toward olive, or a base moved toward grey.
  The test also pins that the pair really fails, so a retune that restores
  the lightness gap ends the exemption.

## Warm old town (`OLD_TOWN`)

A trial of how far colours and light alone carry a warm, hand-tinted old town
seen from above. Its daylight is the framework's `OLD_TOWN_LOOK`
(`light-settings.ts.md`); its fields are cut into toned parcels
(`worker/city-options.ts.md`).

- **Roofs** are picked per building from a list by the building's id, as in
  every scheme, so a reload gives the same town. The share of blue is the
  number of blue entries: 2 of 16 pitched roofs, 1 of 8 flat ones. Seen on the
  rendered town at 1, 2 and 5 of 16: with 1 the blue reads as chance, with 5
  the town turns into a patchwork.
- **Walls** are six creams close together; **streets, lanes and squares** lie
  within 3 L* of each other (L* 84.1, 84.5 and 81.8), so a square reads as one
  surface with the lanes into it.
- **Ground:** homes 0xe9dab3, the base between the towns 0xb2be85. The painted
  ground comes out darker than a building of the same colour, so both are
  lighter here than they look on the page. The base is as light as the
  lightness rule above allows: 0xb6c289 leaves 7.8 L* to the roads, under the
  floor of 8.
- **Fields** have ten tones from ochre to green, meadows four pale greens, the
  **water** one dark blue, 0x3c6482.
- Colour and material tags are painted over and roads are coloured by class:
  one mapped grey roof would be the only one outside the look.
- **A building with a pitched and a flat part picks each roof colour on its
  own** (the library's salts "roof" and "lid" differ), so about a fifth of
  such buildings get one blue and one red roof. Known and kept: one shared
  salt would repaint every town in every scheme.

## The warm town for every city (`WARM_WORLD`)

`OLD_TOWN`'s ground, streets, fields, trees, water and daylight, with another
choice of wall and roof colours: the old town paints every tower cream and
every roof red, which reads as wrong in New York, and hides what the map says.

- **Per building the first hit wins:** the mapped colour, the mapped material,
  the height (`towerWalls` from 40 m, in a flat-roofed or tall town only: in
  a pitched one the tall buildings are steeples and palaces), then the town's cream and clay. The
  rules are the library's (`building-palette.ts`).
- **A mapped colour is softened** (`tagSoftening`): hue kept, lightness and
  chroma pulled toward the tones around it. `tagsoft=` in the link sets
  another strength (`url-state.ts.md`).
  Swept at 0, 0.25, 0.5, 0.75 and 1 over Manhattan and the City of London from
  650 m: at 0 and 0.25 black and dark grey blocks stand in the light town like
  holes, from 0.75 the mapped colours go pastel and at 1 a dark and a light
  grey are the same. Hence 0.5.
- **Roofs** are clay where the whole town reads as pitched, and gravel, stone
  or membrane (`flatTownRoofs`) where it reads as flat-roofed or tall, also
  the few pitched ones there. Why a whole town and not the houses nearby:
  `roofscape-rules.ts.md` in the library.
- **Barrier colour tags stay painted over** (`honourBarrierTags` false), as in
  the old town: one bright fence would be outside the look.
- **Every tower and material tone keeps the lightness floor** on its own, like
  urban's. Ground (L* 75) and streets (L* 84) lie close together, so a tone
  has to be lighter than both or darker than both.
- **Where it is still wrong:** a town of low houses with flat roofs and no roof
  tags (Marrakesh) keeps red clay, because nothing in its data speaks against
  it. A table of countries could fix that and was left out on purpose.

## Examples

```ts
import { COLOUR_SCHEMES } from "./colour-schemes.js";
COLOUR_SCHEMES.night.brightnessTrim; // 1.4
COLOUR_SCHEMES.map.city.roads.get("primary"); // 0xf2a65a
```

## Tests

- `colour-schemes.test.ts`: the ten schemes in order then `urban`, `golden`,
  `dusk`, `bluehour`, `painted`, `oldtown` and `warmworld`; the warm world
  equal to the old town except its walls and roofs, each of its tower and
  material tones clear of ground and streets; the old town's link name, its
  share of blue roofs, a roof that depends on the building's id alone, its
  streets near its squares and its dark blue water; painted's city equal to today's except
  the ground, the land use and its parcel tones, its tones the prototype's
  (its parcels, meadows and field boundaries too), and its roads, each of them
  held by hue and chroma too; the urban
  ladder's hex proxy (walls mean L* 53-57 spanning at least 30, car roads
  10-14, ground 40-44) and its flags, validation, the lightness
  distance, plates lighter than the ground, the tag rule, only Today on the
  library's default city colours, the two trims.
- `colour-scheme-painted-identity.test.ts`: the painted scheme's value and
  its ground tint palette, pinned as digests, so a library palette change
  that alters a byte the page draws fails.
- `colour-schemes.property.test.ts`: every name resolves from a link to
  itself; every scheme has every road and land-use class.
- `playwright-tests/scene-3d.spec.js` ("the colour schemes"): the switch
  repaints, says Applying until the echo, writes and boots the link.

## Low-sun looks (`GOLDEN`, `DUSK`, `BLUE_HOUR`)

Three looks moved toward a measured dusk reference (its sky and horizon
band colours). Each spreads `URBAN.city`, so the real-albedo
ladder, the tower and material rules, the wall jitter and the tag rule
stay; what changes is what a low sun shows.

- `GOLDEN` "Golden hour": honey limestone, sandstone and warm render under
  aged clay and slate, warm-grey asphalt, dry autumn land use. For a sun a
  few degrees up.
- `DUSK` "Dusk after rain": urban's walls and roofs, wet dark asphalt,
  deep greens, slate water. The closest to the reference by measurement.
- `BLUE_HOUR` "Blue hour": lighter, cooler stone and render (walls still
  read in the dim light), slate and zinc roofs, dark asphalt.

Their light is in `light-settings.ts` (`SCHEME_LIGHT`): the sky balance
and veil do most of the work. The ground stays near urban's L* 42, the one
band that keeps both the dark glass towers (L* 27-30) and the brick
material tone (L* 54) 11 L* away (the tower and material tests found a
darker wet ground and golden's first ground too close).

## Zebra paint (`markings`, city objects M4b, 2026-11-11)

Every scheme names its zebra paint in `roadsOf` (`RoadTones.markings`): a
near-white on light and dark streets, a dark ink in blueprint, map and
pastel, where the streets are light. `colour-schemes.test.ts` holds the paint
at least 15 L* from every car-road colour the scheme can draw (class, and
surface where `roadsBySurface`). Measured distances: today 16.4 (its paint is lighter than O3's 0xd6d3ca,
which sat 5.5 from the light motorway grey), architect
18.6, blueprint 58.2, mediterranean 19.4, nordic 18.8, pastel 20.0, map 25.5,
night 18.6, mono 23.0, contrast 75.6. Swept: a floor of 10 or 15 passes all
ten; 20 fails today, architect, mediterranean, nordic and night (pastel sits
on it);
25 fails mono and pastel as well. A hex proxy: paint and roads both render
raw, but fog and the light are not in it.

## Railway tracks (`trackBed`, `trackRail`)

Every scheme names the ballast and the rails in `roadsOf`. A rail is dark where
the streets are light and light where they are dark, because a tram's rails lie
in the street without a bed. `colour-schemes.test.ts` holds the rail at least
15 L* from its bed and from every car-road colour the scheme can draw.

## Urban greys (`URBAN`, 2026-11-15)

A value ladder at real facade albedos (limestone and cream, sand, light
concrete, granite, cool blue-grey, brick and salmon, brownstone, dark stone
or glass; 20 walls, L* 34-76, mean chroma about 8, 5 of 20 warm), bitumen,
gravel and membrane flat roofs, slate, muted clay and zinc pitched roofs, one
aged-asphalt family for the car roads (L* 11-14) and a neutral ground (L*
42). Paint distance to the darkest street: 69 L*. Values the verdict rests on,
to be swept on the rendered look rather than here: the trim (1.6; above
about 2 the roads blow out, they take the trim too), the ladder's depth (if
it reads dirty, shift it up 6-8 L* before trimming further), the warm share
(25%; 10-40%) and the cream chroma (8-13).

### Height, use and material aware (direction B, 2026-11-15)

- `towerWalls`: glass blue-grey `0x40484c`, `0x7d858b`, `0x3c4146`;
  stone `0x484744`, `0x828487`; light limestone `0xb1aaa0`, `0x9d9b96`;
  steel grey `0x838789`, drawn by every building of `towerFromM` = 40 m or
  more. A tower draws ONE tone of the list on all its walls, so EVERY tone
  is held 11 L* (the floor of 8 plus the wall jitter of 3) from the ground
  (L* 42.1) and the roads (`colour-schemes.test.ts`, "keep EVERY tower wall
  tone ..."). The exploration's mid greys (L* 40-50) sat inside that band,
  so the glass and stone tones were split into a dark pair (L* 27-30) and a
  light pair (L* 55), hue and chroma kept; a mean check had passed while
  two tones sat within 2 L* of the ground.
- `honourMaterialTags` with `materialWalls`: glass `0x3d474d`, brick
  `0x9f786c`, concrete `0x979692`, stone `0xb3aa9d`, sandstone `0xb39c87`,
  granite `0x86807d`, metal `0x888c8e`, plaster `0xbeb5a7`, wood
  `0x977c6a`, each at or near its real albedo; a colour tag still wins, a
  material beats the height. A material building draws its ONE tone on
  every wall, so each tone is held ON ITS OWN, not by a mean, 8 L* from
  the ground and the roads PLUS the wall jitter (3 L*, below): a tone
  exactly at 8 would render a building jittered toward the ground at 5.
  Four were moved in L* for it, hue and chroma kept in Lab: glass from L*
  40 (the exploration's 36 was too close as well) down to 29.5, 12.6 below
  the ground (42.1) and 17 above the roads (12.2); brick (48), wood (46)
  and granite (52) up to 54, 12 above the ground, the low end of the brick
  and salmon facades lit in the reference (L* 49-69), where real brick
  albedo alone (L* 38-47) would sit on the ground.
- The ordinary `walls` are exempt from that floor on purpose: eight of
  urban's tones (a mid grey, a cool blue-grey, brick, brownstone and
  dark stone) sit 2-9 L* from the ground, and holding them clear would
  empty that band of the ladder; walls are lit differently from flat
  ground, and the look was judged as it is.
- `wallJitterL` 3: every wall shifted by a seeded amount of up to 3 L*.
- The rules live in the library (`building-palette.ts`); the default has
  them off. Values to sweep on the rendered look: `towerFromM` 25-60 m (at
  25 m low walk-ups start to draw tower tones) and the jitter.
- Tested in `colour-schemes.test.ts` ("tells towers from walk-ups ...").
