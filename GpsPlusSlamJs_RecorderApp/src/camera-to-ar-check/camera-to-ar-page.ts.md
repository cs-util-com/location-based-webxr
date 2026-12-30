# `camera-to-ar-page.ts`

## Purpose

Shows the state of the camera to AR check in `camera-to-ar-check.html` and
wires its buttons.

## Public API

- `createCheckPage(document)` returns the elements the entry needs
  (`overlayRoot`, `video`, `still`, `copyButton`), `render(state)`,
  `showText(text)` and `connect(flow)`. Throws when an element is missing.
- `CAMERA_MESSAGES`: the sentence per camera state.

## Invariants

- The still picture shows from the tap until the first drawn pose, and only
  then.
- One main action per step. End is disabled from its tap until AR has ended.

## Tests

`camera-to-ar-page.test.ts`, against the real markup.
