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
- `clear()` - removes and disposes everything, the spare materials included.

## Invariants & assumptions

- **Every object is a direct child of the root.** The AR sight limit and the
  picking walk the root's children.
- The whole change happens in one turn: no frame shows a hole or a part twice.
- When an object cannot be made, `draw` throws and the drawn city stays as it
  was: what was already made is removed again, so every object under the root
  is known here and `clear()` takes it.
- A layer's `scope` (`mesh-layers.ts`) says who owns its objects:
  - `part` (buildings, roads, plates): each part its own, moved by the part's
    shift, which is ADDED to the lift the layer gave them. The buildings hang on
    the part's own list of them, so houses that came ahead stay as they are when
    the rest of their part comes.
  - `joined` (trees, furniture, markers): one set over all parts, so the number
    of draws does not grow with the cells. Each placement is moved by its
    part's shift, a marker together with the hosts it can stand on. Built anew
    when any part, shift, `held` or host layer changed. A marker that a part names
    in `settledPoi` takes the place of the drawn one, the last such part's before
    the others'; it never adds one. A part that is no longer `held` (its cell left
    or failed) settles nothing: it stands last and is of an older build.
  - `pass` (the areas): drawn anew every time, because their colour scale
    changes with the view.
- While a scheme change is under way the trees are two sets: the library packs
  a set's looks only when every tree has them.
- **A redraw links no shader program again.** three.js deletes a program with
  its last material, and a redraw removes the old materials before the next
  frame compiles the new ones; that link blocks the page, for many seconds on a
  loaded machine. So of the retired materials the one compiled last is kept,
  undisposed and undrawn, as the SPARE of its kind, until a later compiled one
  retires or `clear()`.
  - A kind is a layer, and what a part built for the time of day draws is a
    kind of its own, because its buildings and roads have another program. That
    bounds the spares: one for the slabs, at most seven in all.
  - Only a material a renderer has compiled becomes a spare. One that was out
    of view, or was replaced before a frame came, holds no program and must not
    push out a spare that does. A patch without shader code
    (`chainShaderPatch`) notes the compile, whichever renderer did it: AR draws
    with another one.
  - Objects of one kind may share a material: it is noted once, so its program
    key does not grow, and removing them all keeps it as the spare. Removing
    only some of them while the others stay drawn is not handled: a later
    retirement would dispose a material still in use. No layer does either
    today.
  - The spares also outlast draws with nothing in them: no region, no pass, a
    layer switched off, no city.
  - Compiled last, not retired last: a change of the render state (lights,
    environment, tone mapping) gives a new program only to what is in view.
    Kept by retirement, each outdated material leaving later could cost
    another link; the newest compile holds the program drawn now.
  - Not covered: a program is one renderer's own, so the first redraw after AR
    starts or ends can link once more.
  - Not covered: "compiled last" is not "holds the program drawn now". When the
    render state goes back to an earlier one, nothing in view compiles again,
    and a material first drawn in between can be the spare. The next redraw
    can then link once more, at most once per kind and state change.
- The geometry an object owns is disposed with it, and its material when it is
  not the spare. Shared resources (`sharedResources`) and a borrowed AR shell
  are left alone.
- A layer that is on again after being off is built again, so its objects come
  after the ones that stayed. Only exact depth ties depend on that order, and
  the layers have different lifts.

## Examples

```ts
const parts = new CityParts(group);
const { added, stats } = parts.draw(placed, { layers, context, looksOf });
```

## Tests

`city-parts.test.ts`: adding a part leaves the others' objects untouched, and
the rest of a cell its houses,
removing disposes exactly its own, parts on two reference heights and two
frames stand at the same absolute place (tree, lamp, markers on ground and
roof, plates and roads with their lift), a draw that throws leaves the old
city whole and removable, and the counters.

`city-parts-programs.test.ts`: over a model of three.js's program bookkeeping,
the slabs' program is linked once over redraws, redraws without a frame
between, slabs out of view and every state without a slab; a replaced only part
links its programs once, also when the look goes back and forth; one spare for
the slabs, none after `clear()`; a material several slabs share keeps its
program and its program key; outdated buildings that leave after a change of
lights cost no further link. `layers-and-ground.spec.js` counts the real
links in the browser.
