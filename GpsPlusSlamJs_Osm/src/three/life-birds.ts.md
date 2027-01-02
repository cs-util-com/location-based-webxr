# `life-birds.ts`

## Purpose

The birds of a city in motion, the first actor of `life-view.ts`.

## Public API

`birdActor() -> LifeActor`.

## What it shows

- Flocks over water, each bird on a loop of its own; pigeons as one cloud that flies up from a square and comes down again.
- Birds on the ground walk about their perch and pick. Groups swim, rows of ducks follow a canal, some of them a mother with ducklings.
- At night those of the squares are gone, and about a fifth of the gulls is left.

## Invariants & assumptions

- A flying bird stays in its flock's circle and over its height; on the way up it is on the straight line from its perch.
- A bird on a bank turns so slowly that it asks for no frame.

## Tests

`life-view.test.ts`.
