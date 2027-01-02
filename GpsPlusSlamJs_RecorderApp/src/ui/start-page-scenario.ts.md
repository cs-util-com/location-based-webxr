# `start-page-scenario.ts`

## Purpose

The page "Scenario and notes": choose the place a recording belongs to or name a new one, write a note, and get reference points back from older recordings.

## Public API

- `createScenarioPage(root, { store, useScenario, nameScenario })`: a `StartPageView`.
  - `useScenario(name)` loads an existing scenario with its reference points.
  - `nameScenario(name)` files the next recording under a new name.

## Invariants & assumptions

- Choices count only with "Use this". Back leaves everything as it was.
- A new name is trimmed. An empty one, and one that the browser's storage refuses as a folder (a slash or backslash in it, `.` and `..`), keeps the button off, with the reason. One that exists already is taken as that scenario, so there are never two of one name.
- A new scenario starts without reference points: those of the one before leave the store.
- "Use this" on the scenario that is shown already loads it again, so that its row shows what is saved now.
- The current scenario is always listed, also before it has a recording.

## Example

```ts
createScenarioPage(root, { store, useScenario, nameScenario });
```

## Tests

- `start-screen-mount.test.ts`: an existing, the shown and a new scenario, an empty, a refused and a known name, the notes, and reference points.
- `playwright-tests/setup-modal.spec.js` in a browser.
