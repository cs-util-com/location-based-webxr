# `life-view.ts`

**Purpose:** a trial of what moves in the city: birds, boats, trams and trains,
cars, people, bicycles, animals, flags and wind turbines, near the camera only.
Off without the link key `try=`; no unit test covers it yet.

## Public API

- `lifeKindsAtBoot(search)`: the kinds in `try=birds,cars`; `life` is all of
  them, an unknown name is ignored.
- `new LifeView(parent, kinds)`, then `show(built, shift)` with the
  worker's `CityLife`, `setSun`, `setGain`, and `follow(camera, atMs, isWanted)`
  before each frame.
- `wantsFrame()`: something that moves is in the picture, so the page goes on
  drawing (up to 30 frames a second, which costs battery).
- `stats`: draws, triangles, things and CPU time of the last frame; also in
  `globalThis.__lifeStats`. `globalThis.__lifeTime = <seconds>` holds the clock.

## Invariants and assumptions

- Where a thing is follows from the clock and its seed alone.
- One draw per model that is in the picture, and one for all shadows on the
  ground. `DRAWN` caps how far and how many.
- Things on different routes do not know of each other: at a crossing a car can
  drive through another one.
- They throw a soft shadow of their own and none into the city's shadow maps,
  which are not drawn anew for them.
