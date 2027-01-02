# `bare-ground.ts`

## Purpose

Bare ground that the land-use classes have no name for: rock, pebbles and open
earth. It is written into the class raster (`GroundTint.classes`) as three
bytes of its own. Only a natural ground asks for it; the painted ground keeps
its classes byte for byte.

## Public API

- `BARE_GROUND` - the bytes `rock`, `shingle`, `earth`, directly after the
  palette of the painted ground (44, 45, 46).
- `bareGroundOf(tags)` - the byte an area's tags name, or `undefined`:
  `natural=bare_rock|rock|scree` is rock, `natural=shingle` pebbles,
  `natural=mud` and `landuse=flowerbed` earth. A building is none of them.
- `paintBareGround(input)` - writes them into `input.classes`.

## Invariants & assumptions

- The smaller area lies on top, and equal ones go by their byte: the order of
  the data never shows.
- Water, paving and sports grounds (class tiers from 2 up) stay as mapped.
- Areas below the surface paint nothing.
- Called before the shore is marked, so a byte of 128 or more never meets it.

## Example

`buildGroundTint(features, { ..., detail: naturalGroundDetail })` calls it.

## Tests

`bare-ground.test.ts`: the tags, the order, water and paving kept.
