# `worker/update-pass.ts`

**Purpose.** The order in which one `update` answers: the scored areas first,
the houses last. Out of `demo-worker.ts`, which a test cannot import.

## Public API

- `publishPass(pass): Promise<PassReply>`: runs the end of a pass.
  1. When the heights of the place are still on their way (`groundIsDue`), the
     snapshot goes out alone: the flat map stands on nothing.
  2. `groundStands()` is awaited. It rejects for a place the user has left, and
     then nothing more is drawn or built and the promise rejects.
  3. `scene()` puts the areas on that ground.
  4. A pass that builds sends them as a step, then calls `build()`, which holds
     the worker for seconds, and returns only the city.
  5. A pass that builds nothing returns the scene: one message, no step.
- `buildsWithThisPass(radius, widestCells, isHeld): boolean`: whether the pass
  of this radius builds the city or leaves it to a wider one.

## Invariants & assumptions

- **Nothing is sent twice.** The areas' buffers are moved to the page with the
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
ground, the single answer of a pass that builds nothing, nothing after a
rejected wait, and which passes build.
