# `area-colours.ts`

**Purpose:** the colours of the game areas in the 3D view while a look of
`areas=` is on: violet, pink, coral, orange, pale yellow, low score to high.

**Public API:** `areaColour(score, scale)` gives `0xrrggbb`; `scale` is the
`HeatScale` of the flat map. Never throws: a score that is no number is the low
end, one beyond the scale the high end.

**Invariants**

- No blue, cyan or turquoise, which are taken for water, and no green, which is
  lost on grass.
- The luminance rises with the score, so the order does not rest on the hue.
- The flat map, its legend and the shipped sheet of `areas=0` keep the ramp of
  `heat-colours.ts`.

**Tests:** `area-colours.test.ts`.
