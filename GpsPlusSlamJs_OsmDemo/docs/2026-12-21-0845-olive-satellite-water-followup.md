# Olive tint on hazed satellite water: follow-up

**Status:** filed, not acted on.

## What is there

- Under the ground haze (`?world`), satellite water takes on an olive tint
  rather than staying blue.
- Seen both inside and outside the city's ground square, for example around
  New York and along a coast.
- Because `world-ground.ts` (`paintSeaFromM` 10 km, `paintSeaToM` 30 km) and
  `ground-base.ts` now fade the painted water out between 10 and 30 km, the
  olive satellite water shows in more places where the painted water used to
  cover it.

## What to do

- Inspect why the hazed satellite water shifts olive (the water's base colour
  under `satelliteGain` in `world-ground.ts`, the globe surface material's
  water shading, and the atmosphere haze extinction and in-scatter colour
  between 10 and 80 km).
- Check both inside the city square (`ground-base.ts`) and outside on the
  globe tiles, at New York and at a coast, before changing any colour curve.
