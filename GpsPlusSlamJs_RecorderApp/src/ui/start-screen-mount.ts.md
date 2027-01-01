# `start-screen-mount.ts`

## Purpose

Puts the start screen on the page: makes its pages, notes the first visit, and starts the drawing. `main.ts` hands in what the taps do.

## Public API

- `mountStart(deps)`: the `StartScreen`, or null when the page has none of its sections (tests with a minimal page).

## Invariants & assumptions

- The first visit is one without `gps-recorder-help-seen` in `localStorage`; the key is written then. When the storage throws, every visit is a first one.
- The settings and the incomplete recordings draw themselves (`settings-modal.ts`, `unfinished-sheet.ts`); here they are only pages that open and close.

## Example

```ts
mountStart({
  store,
  mode: 'record',
  readOptions,
  actions,
  recordings,
  useScenario,
  nameScenario,
  replay,
});
```

## Tests

- `start-screen-mount.test.ts` for the whole screen.
