# `latest-only.ts`

## Purpose

Serialises an async action and coalesces waiting requests down to the most
recent one, so a slow fetch cannot be overtaken by a newer click.

## Public API

- `latestOnly<T>(run, onFailed, options?): LatestOnly<T>` — returns a callable
  wrapper. Calling it either starts `run` immediately or replaces the single
  queued input.
- `onFailed(error, input)`: told of every error of a run that was not
  superseded, with the input it ran for. **Required**, so no caller can lose an
  error unknowingly.
- `LatestOnly<T>` — the wrapper: callable as `(input: T) => Promise<void>`, plus
  a readonly `busy` boolean.
- `LatestOnlyOptions.onBusyChange?(busy: boolean)` — called on each TRANSITION
  of `busy`, never in between.

## Invariants & assumptions

- **A superseded run is now ABORTED, not merely ignored.** The runner receives an
  `AbortSignal` as its second argument, and it is aborted the moment a newer input
  arrives. Originally the in-flight run was left to finish and only its result was
  discarded, because on the main thread there was nothing to cancel. Since the
  pipeline moved into a worker there is: a superseded position keeps pulling tiles
  at ~21 MB each for ground the user has left.
  - **Each run gets a FRESH controller.** Reusing one would leave it aborted
    forever after the first supersession, so every later run would start cancelled
    and nothing would complete again.
  - **A superseded run's rejection is silent**, and must be: a cancelled
    run has nothing to report and its replacement is already queued, so surfacing
    it would turn every supersession into an error.
  - The user-visible behaviour is unchanged and slightly better — the newest input
    still wins, and now starts sooner because it no longer waits behind a fetch
    whose result was going to be thrown away.

- **At most one `run` is in flight.** The demo's `refresh` drives one
  `AffordanceIndex` and one `MapView`; two concurrent runs mutate shared state
  and let the earlier one write the final status line.
- **Only ONE input waits, and the newest replaces it.** Everything between the
  active run and the newest input is work whose result would be overwritten
  anyway — so it is skipped, never queued up to run in turn.
- **No request is ever refused.** A plain lock would also serialise, at the cost
  of an 18 s dead zone after every click; the demo's only interaction is
  clicking around the map, so refusing clicks is not an option. What gets
  dropped is intermediate work, never the user's final intent.
- **The returned promise settles when the wrapper goes idle**, not when the
  caller's own input finishes. For a superseded input the latter would be a lie
  — that input never ran.
- **Never rejects.** A runner that throws leaves the wrapper ready for the next
  call: turning a transient Overpass 429 into a permanently dead demo would be a
  worse failure than the race this replaces.
  - **Its error goes to `onFailed`.** The aborted signal tells a superseded run
    apart, not the error's type, which does not survive the worker boundary.
  - **A throwing `onFailed` is swallowed**, for the reason below.
  - **A throwing `onBusyChange` subscriber is swallowed for the same reason.**
    Callers `void` this wrapper, so an exception escaping here becomes an
    unhandled rejection that takes the demo's only interaction with it.

- **`onBusyChange` fires on TRANSITIONS ONLY, and supersession is silent.** A
  queued input continues the same busy stretch, so a subscriber acting on the
  rising edge is told once per wait rather than once per click. It always agrees
  with the `busy` getter at the moment it runs: `true` is announced after the
  run is registered and `false` after it is cleared.
  - **This is the only honest source for "a refresh is running", and the
    obvious alternative is wrong.** The demo's store has a `loading.phase`, but
    `refresh-cycle.ts` dispatches `fetchStarted` once, before the ring loop, and
    every ring's `snapshotReady` sets the phase back to idle. With
    `PROGRESSIVE_RADII` spanning five radii the phase is idle for four fifths of
    the run — including the later rings that straddle new res-7 tiles and pull
    fresh 15–90 s fetches. An indicator driven by the phase switches itself off
    in the middle of the wait it exists to describe.

## Examples

```ts
const refresh = latestOnly(doRefresh, (error) => report(error));
mapView.map.on("click", () => void refresh());
if (refresh.busy) status.textContent = "still fetching…";
```

## Tests

`latest-only.test.ts` — the first call running immediately, never two at once,
the latest queued input running while superseded ones are skipped, the last
input being the one the view ends on, surviving a rejected run, and `busy`
tracking the in-flight state.

Its block on failed runs covers the error and its input reaching `onFailed`, the
silence of a superseded run whatever it rejects with, and an `onFailed` that
throws.

Its `onBusyChange` block covers the transition pair, silence across a
supersession, agreement with the getter, the falling edge after a runner that
threw, and a throwing subscriber not breaking the never-rejects contract.

Tested here rather than through the DOM because `main.ts` is wiring with no unit
tests, and the Playwright suite serves a canned fixture that resolves instantly
— the overlap window that makes the bug possible does not exist there. That is
the same coverage gap the `?lat=&lng=` guard fell into on the previous PR.
