# Follow-up: the sky's level clamp sends steep views to the horizon

## Context

The sky-view lookup in `src/visualization/atmosphere/atmosphere-glsl.ts` lifts a
view below the horizon to a height just above level before it reads the table.
The clamp at the level horizon sets the height and then normalises, so a view
steeply down keeps little of its flat part and ends far above the horizon, in
the sky overhead. The clamp at the true horizon (`trueHorizon`) had the same
fault from high up; it now keeps the height and scales the flat part.

This is read from the code. How much it shows on a page is not measured: the
level clamp is only read below the horizon, where ground mostly covers the sky.

## Why not now

The level clamp is the default of every page with a sky. Changing it changes
their pixels, which needs its own before and after comparison.

## Proposed change

- Show the sky below the horizon without ground, looking 30 to 90 degrees down,
  with the level clamp and with the flat part scaled instead.
- If the second looks right, use the same construction for both clamps, so that
  only the height differs.
