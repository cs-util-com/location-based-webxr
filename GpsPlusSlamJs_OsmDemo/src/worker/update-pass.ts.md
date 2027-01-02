# `worker/update-pass.ts`

**Purpose.** The order in which one `update` answers: the scored areas first,
the houses last. Out of `demo-worker.ts`, which a test cannot import.

## Public API

- `publishPass(pass): Promise<PassReply>`: runs the end of a pass.
  1. When the heights of the place are still on their way (`groundIsDue`), the
     snapshot goes out alone: the flat map stands on nothing.
  2. `groundStands()` is awaited. It rejects for a place the user has left, and
     then nothing more is drawn or built and the promise rejects.
  3. `look()` levels the ground and names the city's cells, `areas()` puts the
     areas on that ground.
  4. A pass that builds sends them as a step, then calls `build(send)`, which
     holds the worker for seconds (with rests), and returns only the city. What
     the build gives to `send` (the houses of a cell that nothing is drawn of)
     goes out as one more step, without areas. When
     `ground.version` has moved meanwhile, the areas come again on the new
     heights.
  5. A pass that builds nothing returns the scene. That is one message without
     a step when the heights stand already; when they were still on their way,
     the snapshot has gone out as a step before it (1).
- `buildsWithThisPass(radius, widestCells, isHeld): boolean`: whether the pass
  of this radius builds the city or leaves it to a wider one.

## Invariants & assumptions

- **Nothing is sent twice** while the ground stays as it is. The areas' buffers are moved to the page with the
  step, so a reply that carried them again would carry empty ones.
- **The houses come with the last pass,** because the wider rings are scored in
  a fraction of a second and a cell is built in several. **Except behind a
  download:** when the widest ring needs a cell that is not held, every pass
  may build, and the first one does.
- The steps have one shape (`UpdateStep` in [`protocol.ts`](protocol.ts.md)),
  matched to their call by its `id`. A further step needs a field there and no
  second kind of message.

## Tests

`update-pass.test.ts`: the order of the events with and without a wait for the
ground, the houses ahead of their cell, a pass that builds nothing with and without that wait, nothing after a
rejected wait, the areas again after better heights, and which passes build.
