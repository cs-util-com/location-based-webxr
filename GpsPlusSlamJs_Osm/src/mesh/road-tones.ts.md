# `road-tones.ts`

## Purpose

The tones of real roads, for a colour scheme: dark asphalt, pale concrete, warm setts,
and streets that differ a little.

## Public API

- `withRoadTones({ roads, roadSurfaces })`: the road part of a colour scheme with car
  roads in real tones, `variedRoads` on. Classes of paths keep the base's tones.
- `streetTone(tone, tags)`: `tone` for one street, by its `name` (else `ref`) and
  `smoothness`.
- `mappedSurfaceColour(raw)`: what a `surface:colour` comes to: a colour, `"plain"`, or
  undefined for no tag.

## Invariants & assumptions

- **Road colours are drawn raw,** lighter on the screen than their hex on a wall
  (`colour-scheme.ts`): 0x56575b comes out as a middle grey.
- **Asphalt has the tone of its class,** mapped or not: half of all asphalt roads carry
  no `surface`, and a step where the tag begins would be a seam.
- The classes lie 3 L\* apart at most: a side street's rounded end lies on the road it
  joins, and on a slope it comes through.
- All pieces of a named street have one tone; one without a name does not vary.
- **Streets differ by 1.2 L\* at most.** On a slope two roads of one class lie through one
  another where they cross; at 2.2 the patches showed.

## Tests

`road-tones.test.ts`: every class kept, materials apart, no seam at a tag, kinds of a
surface, mapped colours, variation and wear.
