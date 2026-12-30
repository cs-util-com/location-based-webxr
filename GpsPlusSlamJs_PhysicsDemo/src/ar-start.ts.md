# ar-start.ts

## Purpose

The feedback of the Start AR button: in progress while the physics engine
loads and the session starts, and a message with a usable button when either
fails. It takes the elements, so it is unit-tested without a browser.

## Public API

- **`startArWithFeedback(elements, start): Promise<void>`**
  - Disables the button, shows "Starting AR…" and runs `start(showError)`.
  - `start` may reject, or call `showError(message)` and resolve
    (`startArMode` does this for a declined permission). Both show the message
    and enable the button.
  - Never rejects. A rejected start is logged as an error, which the page's
    error reports carry.
- **`ArStartElements`**: `startArButton`, `capabilityMessage`. Structural, so
  tests pass plain objects.

## Invariants & assumptions

- On success it changes nothing: `start` hides the mode screen that holds the
  button. Until then the button stays disabled, so AR is not started twice.
- A retry needs a `start` that can run again. `initRapier` keeps no failed load
  and the framework's `initAR` leaves nothing behind when it rejects.

## Example

```ts
button.addEventListener("click", () => {
  void startArWithFeedback(elements, async (showError) => {
    await initRapier();
    await startArMode({ ...deps, onError: showError });
  });
});
```

## Tests

- `ar-start.test.ts`: the in-progress state, a rejected start and its retry,
  and a failure reported through `showError`.
