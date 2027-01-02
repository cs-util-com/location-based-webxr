# copy-places.ts

## Purpose

Where the moving copies stand, and what this device remembers of the page.

## Public API

- `copyPlaces(moved, size, aspect)`: all of them, those that a person moved where they were put. `drawingPlaces(count, size, aspect)`: where the drawings of a sheet stand, `DRAWING` how large they are. `aroundAll(places, aspect, drawings?)`: the box around everything.
- `copyAsked(search)`: the copy that `?show=` asks for, or `null`.
- `keptPage(storage)`, `keepPage(storage, page)`, `readKeptPage(text)`: places, turns and the strength.

## Invariants & assumptions

- Upright, three to a row above and below; sideways, beside the still figure and behind it.
- Strike, cast and guard are the highest row, with room for a line of words under them. A device that knows eight copies from before keeps their places.
- The drawings stand outside of all copies as these are at first, half of them on each side: one column each upright, two sideways. A copy that a person drags there lies over them.
- The walking copy goes 48 degrees to the side at first: straight at the viewer its steps are hidden. A person's own turn stays, 0 as well. In places of version 1 the movement itself turned the walk, so a walking copy in them is turned by 48 degrees when it is read, unless it says just 48: then its place turned it already; what is written has version 2, so that happens once.
- Places are in heights of the figure, so they hold for every figure and screen.
- What is damaged in the storage is as new, the rest holds. Nothing throws.

## Tests

`copy-places.test.ts`.
