# `life-model.ts`

## Purpose

The models of what moves, made of a few dozen flat faces each. Nothing is downloaded.

## Public API

- `LifeKit`: collects the faces of one shape: `tri`, `quad`, `sheet` (both sides), `loft`, `spindle` (a body along z), `tube` (a neck, a leg).
- `LifePaint`: the colour, whose tint it takes (`LIFE_TINT`), what glows at night (`LIFE_GLOW`), and how it moves (`LifeMove`: limb, wing, nod, turn).
- `LifeModel`: `name`, up to `MOST_SHAPES` shapes, `reachM`, `movesM`, `most`.
- `lifeGeometry(model)`: the buffers without copies. Throws an `Error` for no shape, too many, or shapes with other faces.

## Invariants & assumptions

- A model looks along -z with its foot at the origin, in metres.
- Several shapes, one draw: all shapes of a model have the same faces in the same order, so a copy can also be one between two of them.
- Faces are counter-clockwise from outside.

## Example

`{ name: "box", shapes: [(kit) => kit.quad(a, b, c, d, { rgb: 0xffffff })], reachM: 100, movesM: 50, most: 20 }`

## Tests

`life-model.test.ts`: missing shapes, refusals, and the birds' models (outwards, symmetric, on the ground, colours).
