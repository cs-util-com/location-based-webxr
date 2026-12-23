# `city-parts.ts`

## Purpose

Brings the three.js objects under the city's root to a `PlacedCity`
(`held-city.ts`), touching only what changed: a part that arrives adds its own
objects, and the objects of the others keep their buffers.

## Public API

- `new CityParts(root)`
- `draw(city, { layers, context, looksOf })` - returns the objects it `added`
  and the `stats` of the cells still held. `looksOf(part)` is the look mix the
  part draws on, undefined for a fixed scheme's build.
- `clear()` - removes and disposes everything.

## Invariants & assumptions

- **Every object is a direct child of the root.** The AR sight limit and the
  picking walk the root's children.
- The whole change happens in one turn: no frame shows a hole or a part twice.
- When an object cannot be made, `draw` throws and the drawn city stays as it
  was: what was already made is removed again, so every object under the root
  is known here and `clear()` takes it.
- A layer's `scope` (`mesh-layers.ts`) says who owns its objects:
  - `part` (buildings, roads, plates): each part its own, moved by the part's
    shift, which is ADDED to the lift the layer gave them.
  - `joined` (trees, furniture, markers): one set over all parts, so the number
    of draws does not grow with the cells. Each placement is moved by its
    part's shift, a marker together with the hosts it can stand on. Built anew
    when any part, shift or host layer changed.
  - `pass` (region slabs): drawn anew every time, because their colour scale
    changes with the view. Their materials are kept, one per recent colour
    (`sharedMaterial`): a slab that freed its own took the shader program with
    it, and the next frame waited for the same link again.
- While a scheme change is under way the trees are two sets: the library packs
  a set's looks only when every tree has them.
- Geometry and material an object owns are disposed with it. Shared resources
  (`sharedResources`), a slab's lent material (`sharedMaterial`) and a borrowed
  AR shell are not.
- A layer that is on again after being off is built again, so its objects come
  after the ones that stayed. Only exact depth ties depend on that order, and
  the layers have different lifts.

## Examples

```ts
const parts = new CityParts(group);
const { added, stats } = parts.draw(placed, { layers, context, looksOf });
```

## Tests

`city-parts.test.ts`: adding a part leaves the others' objects untouched,
removing disposes exactly its own, parts on two reference heights and two
frames stand at the same absolute place (tree, lamp, markers on ground and
roof, plates and roads with their lift), a draw that throws leaves the old
city whole and removable, slabs drawn on kept materials, and the counters.
