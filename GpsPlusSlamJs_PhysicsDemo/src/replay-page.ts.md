# replay-page.ts

## Purpose

What the page shows around a desktop replay: the recording input, the switch
between the mode screen and the replay panel, the play button and the status
line. It takes the elements, so the states are unit-tested without a browser.

## Public API

- **`createReplayPage(elements): ReplayPage`**: changes nothing until called.
  - `showLoadingRecording()`: disables the file input, "Loading recording…".
  - `showReplay()`: hides the mode screen, shows the replay panel.
  - `showLoadError(message)`: the way back from either state above. Shows the
    mode screen with the message and takes a recording again.
  - `showPhase(phase, actionCount)`: the play button is disabled and reads
    "Loading…" in `loading`, then "Pause" or "Play"; the status line says what
    happens.
- **`ReplayPageElements`**: `modeScreen`, `replayPanel`, `fileInput`,
  `capabilityMessage`, `playPauseButton`, `replayStatus`. Structural, so tests
  pass plain objects.
- No call throws.

## Invariants & assumptions

- The file input is disabled from the choice of a recording until a failure:
  the framework allows one replay scene at a time.
- A failure also empties the file input. Browsers fire no `change` when the
  same file is chosen again, so a retry with the same recording would do
  nothing.
- It keeps no state; the phase belongs to `replay-playback.ts`.

## Example

```ts
const page = createReplayPage(elements);
page.showLoadingRecording();
page.showReplay();
page.showPhase("loading", controller.getActionCount());
page.showLoadError("The physics could not start");
```

## Tests

- `replay-page.test.ts`: no other recording is taken while one loads or
  replays; after a failure the input is enabled and empty and the mode screen
  is back; the play button is disabled while loading, then follows the phase.
