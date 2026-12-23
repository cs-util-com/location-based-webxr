# replay-playback.ts

## Purpose

The start order of a desktop replay, its play/pause state and its teardown.
Playback starts only once the physics engine is loaded and the physics is wired:
a replay store keeps only its newest depth sample, so a sample replayed before
the occupancy view listens would leave a hole in the reconstructed room.

## Public API

- **`createReplayPlayback(deps): ReplayPlayback`**
  - `start(controller): Promise<void>`: releases the previous replay, then loads
    the engine, wires the physics and plays. Resolves when it plays, failed to
    start, or was replaced meanwhile. Rejects only when a disposer or a `deps`
    callback throws.
  - `toggle()`: pause or resume. Does nothing while loading or without a replay.
  - `setSpeed(factor)`: passes the speed to the active replay, if any.
- **`ReplayPlaybackDeps`**
  - `loadEngine()`: resolves once physics can be created. Called for every
    replay, so it must be cheap when already loaded and try again after a
    failure (`initRapier` does both).
  - `wirePhysics(controller)`: returns the disposer of what it wired.
  - `speed()`: read when playback starts, so a change made while loading counts.
  - `onPhase(phase, controller)`: `loading`, then `playing` and `paused`.
  - `onStartFailed(message)`: the engine did not load or the wiring threw. The
    replay is released right after the call.

## Invariants & assumptions

- `controller.play()` is never called before `wirePhysics` has returned.
- A controller that was replaced while its engine loaded is never wired or
  played, and its late failure is not reported.
- At most one replay is active; the previous one is disposed before the next
  starts. This guard is a property of the module: the demo's page offers no
  second recording while a replay is active.
- The phase is held here, not in a store: only the play/pause button and the
  status line show it, both from the one `onPhase` call, and it belongs to the
  controller, an imperative resource.

## Example

```ts
const playback = createReplayPlayback({
  loadEngine: initRapier,
  wirePhysics: (controller) => startReplayPhysics(controller, controls),
  speed: () => 1,
  onPhase: (phase) => showPhase(phase),
  onStartFailed: (message) => showError(message),
});
void playback.start(controller);
```

## Tests

- `replay-playback.test.ts`: with the real replay engine, store and occupancy
  view and an engine promise settled by hand, every depth sample reaches the
  grid however late the engine is ready; the button does nothing while loading;
  a speed changed while loading is the one played;
  a replaced replay is neither wired, played nor reported; a failed load or
  wiring is reported, released, and the next recording starts; a new start
  releases the previous replay.
