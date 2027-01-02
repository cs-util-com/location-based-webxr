# `layers.ts`

## Purpose

How the noise picture lies on the Earth: five sizes of it from 1130 m to 2.9 m,
each turned its own way.

## Public API

- `NOISE_LAYERS` - the sides and turns.
- `groundLayersAt({lat, lng}) -> GroundLayers` - for a scene whose metres count
  from there: per layer cosine and sine over its side and the offset, and
  `eastScale`. `RangeError` beyond 85 degrees north or south, or for no number.

## Invariants & assumptions

- **Fixed on the ground.** Counted from a fixed point of the globe, so a meadow
  looks the same from every link, and nothing slides when the scene moves its
  origin. Measured in bands of 0.25 degrees of latitude: across a band's edge
  the pattern is another one, and nobody sees both.
- Measured with the scene's own ruler (`metresPerDegreeAt`). On a sphere the
  pattern would slide by 3 m for each kilometre the origin moves.
- No side is a multiple of another, so no two layers repeat together.

## Tests

`layers.test.ts`: one spot from two origins, the sides, the refusals.
