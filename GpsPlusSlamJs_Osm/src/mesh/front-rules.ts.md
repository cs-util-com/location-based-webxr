# front-rules.ts

## Purpose

What the front of a building looks like: one table of about 45 front types and
the choice of a row for a building from its tags, size, height, neighbours,
age and [region](front-regions.ts.md). Everything drawn on a wall starts from
this choice, so a house keeps one character.

## Public API

- `chooseFront(subject) -> FrontChoice | undefined` - the type with its sizes
  drawn for this building; undefined for a building without windows. No error
  modes; a tag it cannot read counts as missing.
- `GLAZING`, `FRAME_COLOURS`, `FRONT_LIGHT` - the packed values of a window's
  make, its frame's colour and who switches the light on.
- `FRONT_TYPE_COUNT` - the number of rows.

## Rules

- **The map decides first:** `building`, `building:use`, `amenity`, `office`,
  `start_date`, `building:levels`, on the part and then on its outline.
- **What is missing is guessed** from size, height and whether it touches a
  neighbour, seeded from the building's key.
- **No windows** for garages, roofs, tanks, towers, monuments, huts, a hall the
  map does not name, a third of the towers above 14 floors of unnamed use, and a
  round building that is old.
- **Round and modern** always gets bands of glass.
- **Without a year the age is a guess** from height, size and neighbours; a roof
  the map names counts: under slopes a house in a row is hardly ever modern.
- **The period gives way before the use does,** and a building too tall for its
  use takes flats or an office, so no named building stays bare by a hole in
  the table.
- Every table row names its regions: `home` makes it five times as likely there,
  `onlyHome` and `not` are strict.

## Invariants

- The same subject gives the same choice on every device.
- No city, country or single building is named in code.
- `widthM` may be more than `bayM` allows; the layout narrows it.

## Examples

`chooseFront({ key: "way/1", tags: { building: "apartments", start_date: "1890" },
heightM: 15, areaM2: 200, attached: true, region: "europe" })` is a `tenement` or
an `old-town` house.

## Tests

`front-rules.test.ts`: what stays bare, same front twice, neighbours differ,
use, age and region tell, every named use at every height.
