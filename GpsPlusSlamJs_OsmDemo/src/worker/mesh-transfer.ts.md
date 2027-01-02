# `worker/mesh-transfer.ts`

## Purpose

The transfer list of a worker reply: which buffers move to the page instead
of being copied. Its own module so the list is testable without a worker.

## Public API

`transferablesOf(kind, value) -> Transferable[]`

- `update` and `cityPart` with a city part or border squares: every chunk's positions, normals,
  indices, the shell attributes and, for a time-of-day build, every
  `lookColours` buffer; the eight buffers of the exact water
  (`positions`, `waves`, `shoreM`, `surf`, `flow`, `wake`, `indices`, `blocks`), and
  whatever typed arrays the details near the camera hold, each buffer once.
- `update` in any case: the three buffers of every area's tiles, also when no
  city part was built.
- `forestTile` with an `ok` reply: the tile's `words` buffer, the reply's own
  copy (the provider's cache keeps its buffer).
- Anything else (terrain, init, explain, a `cityPart` reply without either, a forest
  reply without a tile): `[]`.

`transferablesOfStep(step) -> Transferable[]`: the areas' buffers of a step that
goes out ahead of the reply; none for a step of the snapshot alone.

## Invariants & assumptions

- Only buffers the worker does not keep are listed: transferring detaches them.
  The terrain `heights` stay in worker state and are never listed.
- **The details near the camera are not listed by name,** so a new field of `CityDetails` is
  moved without an edit here. All of them must be built anew for each reply: one that the
  worker keeps would be empty after the first.
- `colors` is deliberately not transferred (the comment in the code says why).
- Each listed buffer is distinct in a real reply: buildings and roads are
  different chunks with their own buffers.

## Examples

```ts
self.postMessage(reply, transferablesOf(kind, result));
```

## Tests

`worker/mesh-transfer.test.ts`: every typed array of the details near the camera, a field
nobody knows yet among them, and a shared buffer once.

`worker/worker-round-trip.test.ts`: the look buffers are listed and `colors`
is not, `structuredClone` with the list delivers them intact, and the source
buffers are detached afterwards; a forest tile's words are listed, delivered
intact and detached, and a forest reply without a tile lists nothing; the
areas' tiles are listed, also without a city part; the far
land's mesh is moved, and a reply without one lists nothing.
