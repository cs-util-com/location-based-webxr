# `bird-models.ts`

## Purpose

The birds as models, one in the air and one at rest, each in four shapes, and the colours of every kind.

## Public API

- `BIRD_IN_AIR` with `IN_AIR` (gull, pigeon, crow, soarer), `BIRD_AT_REST` with `AT_REST` (pigeon, duck, swan, egret).
- `BIRD_LOOKS[bird]`: shapes, sizes and colours. One of the looks is picked for each bird.

## Invariants & assumptions

- Every look has four colours: in the air body, wings, tips, bill; at rest body, folded wings, head, bill and legs.
- Gulls and terns are about a third larger than life in the air: a real one is a few pixels wide from 60 m.
- Swimmers have their waterline at 0, the others their feet.

## Tests

`life-model.test.ts`.
