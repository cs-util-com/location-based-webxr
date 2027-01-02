# The kinds of natural ground (`kinds/*.ts`)

One file is one kind, and changing it changes no other. This page is the
sidecar of all of them.

## To improve one

Edit its file. `GroundPlace g` (in `blend.ts`) has all it may use: its colour
`g.tone`, the noise of four sizes (`g.broad`, `g.mid`, `g.small`, `g.fine`;
each channel even from 0 to 1, so a threshold is a share of the ground),
`g.damp`, `g.steep`, `g.seen` (metres a pixel covers) and `g.relief` (the light
on tufts). `groundLife` and `groundTufts` are shared.

- Sample no texture: the function runs inside a branch. A test holds it.
- Keep `g.tone` as the average, or the ground changes with the distance.
- Fine structure leaves by `g.seen` before it is smaller than a pixel.
- A threshold narrower than about 0.3 draws hard flecks from 50 to 150 m.

## To add one

A new file, its line in `kinds/index.ts`, and its bytes in `tones`.

## What each draws

- `meadow`: long grass, and land the map says nothing about. Lush in hollows,
  pale on crests, herbs in patches.
- `lawn`: parks, grass, pitches, graveyards; shorter and more even.
- `field`: a colour a parcel, rows along the field near by, soil that changes
  across it.
- `scrub`: dark clumps in paler grass; wetland and field margins.
- `wood`: leaves and moss near by, the canopy's green from afar.
- `garden`: each house its own lawn or gravel, beds, paving at the walls.
- `sand`: beaches, playgrounds and pebbles, with ripples.
- `rock`: mapped rock and every steep slope, in beds and runs.
- `earth`: building sites, mud, flower beds, and what walkers wear bare.
- `paved`: towns, yards, squares, in the colours of the city's scheme.

## Tests

`tones.test.ts` (each class once, the function is there, no texture) and
`natural-ground.test.ts`.
