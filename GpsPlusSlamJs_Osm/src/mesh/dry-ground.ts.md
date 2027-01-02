# `dry-ground.ts`

**Purpose:** in dry country the ground a colour scheme paints as lawn and green
open land is sand, gravel, sage and straw. By climate (`region/climate.ts`),
never by city.

## Public API

- `dryGroundLook(look, dryness): GroundTintLook`: the ground colours of a scheme,
  `dryness` (0..1) dry. At 0 it is the look itself, the same object.
- `dryNeutral(ground, dryness): Rgb`: the same for the ground no land use covers,
  for a page that mixes that colour itself between two looks.
- `drynessOfWindow(window): number`: how dry the middle of a build window is.

`RangeError` for a dryness outside 0..1.

## Invariants & assumptions

- Only green moves (Lab a below 0, fully from -10 on), and only in hue and
  strength: the lightness stays within a few steps, so an evening look and a
  muted one stay what they are. Brown, grey and water are untouched.
- Open land withers to straw first and is bare sand only towards a full desert:
  green that fades straight into sand passes through the colour of mud.
- What people water keeps most of its green: `park`, `grass` (golf courses are
  painted as it) and, fully, `pitch`. Farmland dries half.
- One dryness for a window: it changes over tens of kilometres, a window is a
  few wide.
- Joined in `city.ts` `groundTintOf`, for every look of a build. The amount
  travels as `GroundTint.dryness`.

## Tests

- `dry-ground.test.ts`: damp places unchanged, what dries and what does not,
  steadiness for any colour (property), refusals, the painted ground of a dry and
  of a damp city.
