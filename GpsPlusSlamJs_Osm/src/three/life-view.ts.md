# `life-view.ts`

## Purpose

What moves in the city, as a 3D view holds it: one clock, one shader, and an actor for each kind of life.

## Public API

- `new LifeView(parent)`.
- `show(life, shift?)`: undefined shows none. The same object again only moves.
- `setSun(x, y, z)`: the unit vector to the sun. Below the horizon it is night. `setGain(gain)`: the city's noon brightening.
- `follow(camera, atMs, isWanted)`: once per frame, before it is drawn. `isWanted` is false in AR.
- `wantsFrame()`: whether something that moves was near and in the last picture.
- `drawn`: draws, copies and triangles of the last frame. `dispose()`.

## Adding a kind

A file with a `LifeActor` and a line in `LIFE_ACTORS`. `choose` keeps what is near and is called again after 12 m of the camera; `act` puts the copies of a frame through the stage (`seconds`, `night`, `awayM`, `sees`, `isNear`, `put`).

```ts
export const flagActor = (): LifeActor => ({
  choose: (life, stage) =>
    void (near = life.flags.filter((f) => stage.isNear(f.x, f.y, f.z, 2, 200))),
  act: (stage) =>
    near.forEach((f) => stage.put(FLAG, { ...f, phase: stage.seconds * 3 })),
});
```

## Invariants & assumptions

- The clock goes on by 0.1 s a frame at most: after a hidden page or a pause everything goes on from where it was. A hidden page draws no frame, so it does no work.
- It never asks for a frame for what stands still, is out of the picture, or is beyond its model's `movesM`.
- A model's swarm is made when its first copy is put, so a city without water has no draw for ducks.
- The actors set the order, nearest first: when a model is full, the far copies are left out.

## Tests

`life-view.test.ts`: frames, distances, AR, pauses, circles and heights, night, shift, clicks.
