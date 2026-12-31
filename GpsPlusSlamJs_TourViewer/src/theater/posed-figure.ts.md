# posed-figure.ts

## Purpose

A figure as a three.js object whose one mesh is bent to any moment, with its shadow.

## Public API

- `createFigureLook(sheet) -> FigureLook`: its pictures as textures. Takes a moment. `dispose()` when no figure uses it any more.
- `geometryOf(skin, limbs, look) -> SkinGeometry`: the mesh for three.js, shared by all figures that wear it.
- `createPosedFigure(look) -> PosedFigure`: `wear(geometry)`, `update(moment, loud)`, `dispose()`. Its height is 1.
- `createShadow()`, `figureMaterial(map)`: for a still picture beside them.

## Invariants & assumptions

- One texture on one mesh. The picture from behind and the mouths are other textures on the same mesh; without a picture from behind one is painted from the front, as in the theater.
- Where a mesh has `legLayers`, those say how far behind the body its legs lie, and `front` counts for the arms only.
- `front` only decides the depth where the mesh lies over itself. It has an effect where an arm hangs free and swings over the body, or where legs cross. On an arm that lies on the body it has none.
- What a hand holds lies a little further from the body than its arm, on the same side of it.
- Triangles are drawn from the back to the front, since their edges blend. Seen from behind the order turns round; the head stays before the body.
- The shadow stays on the floor.

## Tests

`playwright-tests/theater-skeleton.spec.js` runs it. How it looks was judged by eye.
