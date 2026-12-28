# `house-colours.ts`

## Purpose

Mapped building colours as a house wears them, for a colour scheme with
`houseColours: true`: colour words become the tone of the paint, brick or stone
they stand for, and loud numbers are calmed without turning their hue. One house
in screen blue pulls the eye out of a whole old town.

## Public API

- `houseColour(raw) -> Rgb | undefined`: a `building:colour` or `roof:colour`
  value. A word from the table gives its tone; anything `parseOsmColour` reads is
  `calmed`; the rest (absent, empty, `multiple`, `#gggggg`) is `undefined`, and the
  building takes the seeded palette. Never throws.
- `calmed(tone) -> Rgb`: the colour with its CIE chroma bent under 45. At a chroma
  of 20 or less the tone itself, byte for byte.
- `roofMaterialTones(raw, wall) -> readonly Rgb[] | undefined`: the tones of a
  `roof:material` for a roof with no colour, the palette picks one per building.
  Stone and its kinds give the wall's own colour; an unknown or absent material
  gives `undefined`.
- `houseColourWords()`: the table, for the palette checks.

## Invariants and assumptions

- **The words** are those used five times or more on the building and roof tags of
  22 city centres (map data of 2026-12-23), and their near relatives: `white` 1278,
  `lightyellow` 1034, `red` 609, `brown` 604, `beige` 193, `maroon` 128 and so on.
  Spelling does not matter: `light_gray` is `lightgrey`.
- **`darkgrey` is darker than `grey`**, as mappers mean it. In CSS it is lighter.
- **The bend**: a chroma `c` above 20 becomes `20 + (c - 20) / (1 + (c - 20) / 25)`.
  So a tile roof at 60 comes to 35 and pure red at 104 to 39, and of two colours the
  louder stays the louder. About 80 % of the mapped wall numbers are at 20 or less
  and stay as they are.
- Hue and lightness stay, but for what clamping to sRGB moves (under 1 L*).
- **Roof materials**, by how often they stand on a roof without a colour in the same
  data: `roof_tiles` 6129, `concrete` 4224, `metal` 414, `glass` 373, `copper` 303,
  `tar_paper` 147, `stone` 93, `slate` 68 and their relatives. Copper is the pale
  green of an old roof, a guess that fits the churches and theatres it is mapped on
  and not a new roof.
- A building that really is loud becomes calmer too; the data cannot tell the two
  apart.

## Example

```ts
houseColour("blue"); // 0x6c859b, a dusty tile blue
houseColour("#726555"); // 0x726555, stone stays
houseColour("#ff5500"); // the same orange, as clay
```

## Tests

`house-colours.test.ts`: no word is loud, the words stay apart, spellings, the
words the plain table lacks, nonsense; `calmed` over every colour (property), quiet
colours untouched, the hue of loud ones. Roof materials: `building-palette.test.ts` ("a mapped
roof material under house colours").
