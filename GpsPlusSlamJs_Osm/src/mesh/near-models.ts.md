# `near-models.ts`

## Purpose

Packs small models that stand in many places near the camera (cars, tables, signs) into
plain buffers, in the worker. `three/near-model-layer.ts` draws them.

## Public API

- `NearModelBuilder`
  - `kind(name, { reachM, most, castsShadow?, isOnRoad? })` gives back a function that adds a
    model: it hands a `NearDetailBuilder` to draw into, foot at 0, front to the north, in
    metres. RangeError for a reach that is not positive or a limit below 1.
  - `put(model, { x, y, h }, { facing?, size?, tint? })` stands a copy. `facing` is where its
    front looks, `size` the factors across, along and up. A copy with a number that is not
    finite or a size that is not positive is left out.
  - `build() -> NearModels | undefined`: undefined when nothing stands anywhere.
- `COPY_TINT` (white): a face painted in it takes the copy's `tint`.
- `NearModels`: kinds, models as runs of `corners` (`NEAR_CORNER_FIELDS` numbers each), and
  per copy `places` (`NEAR_COPY_FIELDS` numbers), `modelOf` and `tints`.

An extra gets the builder as `to.models` from its line in `near-extras.ts`
(`near-extras.ts.md`), and nothing else has to know of it:

```ts
// "parked-cars": (to, features, options) => addParkedCars(to.models, features, options)
const car = models.kind("car", {
  reachM: 180,
  most: 600,
  castsShadow: true,
  isOnRoad: true,
});
const shapes = [car(drawHatchback), car(drawVan)];
for (const { p, along, id } of bays) {
  models.put(shapes[pickOf(id)]!, p, { facing: along, tint: paintOf(id) });
}
```

## Invariants & assumptions

- **A kind is what shares a reach and a limit.** Models of one thing belong to one kind, so
  that a crowd thins out alike.
- Choose by the object's id (`mixedUnit`), so that a copy is the same at every visit.
- The builder does not know the ground or the box: the caller gives the height and leaves
  out what lies outside (`isInBox`).
- A face is seen from its front only. A thin sheet needs its back too.
- At most 65,536 models.

## Tests

`near-models.test.ts`: runs, the turn, broken numbers, refused kinds.
`near-models.property.test.ts`: buffers in step for any copies.
