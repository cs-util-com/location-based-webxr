# `life-swarm.ts`

## Purpose

The copies of one model, written anew for every frame, and the shadows below all of them.

## Public API

- `LifeSwarm(model, material)`: `clear()`, `add(copy) -> boolean` (false when full), `flush()`, `count`, `triangles`, `dispose()`.
- `LifeShadows(material)`: the same for shadows, 1000 at most. What is over that has none.
- `LifeCopy`: place, heading, four colours, and optionally pitch, roll, scale, phase, beat, shape, seen and glow.
- `pickOne(list, seed, salt?)`: one of a list that is not empty.

## Invariants & assumptions

- An empty swarm is no draw call. Only the filled part of a buffer is uploaded.
- The phase is wrapped at 100 turns, or a clock that ran for hours would stutter.
- The meshes cannot be clicked and are left out of the ambient occlusion's normals, whose pass does not know their shader.

## Tests

`life-swarm.test.ts`: the limit, what is written where, the shadow's size, picks.
