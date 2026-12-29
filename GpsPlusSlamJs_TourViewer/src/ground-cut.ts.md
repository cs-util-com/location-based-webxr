# ground-cut.ts

## Purpose

Cuts the drawing of an item where the ground meets it, so that an item pushed into the ground looks as if it stood in it. A visitor sees nothing of the part under the ground; the creator sees it faintly, to find it again and pull it out.

## Public API

- `cutAtGround(item, groundM, under)`:
  - `item`: the object that stands at the item's pose. Its folders' scale is read from it (`inheritedScaleOf`).
  - `groundM`: how high over that pose the ground stands, in the item's own metres (the record's `groundM`). `null`: nothing is cut. Called again with another height while a finger pushes the item.
  - `under` (`UnderGround`): `"hidden"` or `"faint"`. The first call for an item settles it.

## How it cuts

- It needs no scanned mesh, for most visitors' phones give none. The mesh would also be the worse knife: it reaches 6 m, comes once a second, and cuts into items that only stand on the ground.
- **One patch for every kind.** The height of a vertex over the ground is a linear function of its clip position (`dot(uGroundClip, gl_Position)`), and every shader writes that: three.js's own, a sprite's, a skinned model's and the kinds' own shaders. The patch runs after the shader's `main` and changes nothing before it.
- A fragment shader in GLSL 3 has an output of its own name; the faint part is written to that.
- The plane is told in `onBeforeRender`, where the camera is known, after whatever the mesh does there itself.
- A small object hung in the item looks after its drawing whenever the scene brings its matrices up to date. So a model that loads late and a look that changes its material are cut as well, on every page, without a call per frame.
- The faint part has 0.3 of its opacity. Its material is drawn see-through meanwhile, and as before once the item is out of the ground.

## Invariants & assumptions

- **An item that only stands on the ground is not touched**: no patch, no other program, not a pixel less.
- A material belongs to one item. Two items in the ground that shared one would be cut at the height of the one drawn last.
- The ground is level across the item. On a slope it is right in the item's middle and wrong at its sides, by half the width times the slope's tangent: too much hidden on the one side, as much too little on the other.
  - 0.3 m wide: 1 cm at 5 degrees, 4 cm at 15, 9 cm at 30.
  - 1 m wide: 4 cm, 13 cm, 29 cm.
  - 3 m wide: 13 cm, 40 cm, 87 cm.
  - The ground's tilt beside its height would mend an even slope. The drawing could take it as it is (the plane is any plane). It is left out because the record would have to turn it with the station's frame and measure it again after each turn, from a mesh whose single faces are off by more than such slopes.
- Two items in the ground do not hide each other's faint parts in any special way.
- The first cut of a material compiles its shader once.

## Example

```ts
cutAtGround(object, block.groundM ?? null, "hidden");
```

## Tests

- `ground-cut.test.ts`: the height from the clip position over random places, what joins late, what is put back, what is left alone.
- `content-placement.test.ts`: an item of every kind is cut, and none that is in no ground.
- `../playwright-tests/ar-in-the-ground.spec.js`: pixels, on the creator's and on the visitor's page.
