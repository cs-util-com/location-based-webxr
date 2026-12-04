# scenario-slice.ts

## Purpose

Recorder-app Redux slice owning the currently-selected scenario name. Carved out of the framework's `recording-slice` in Iter 1D of the AppFramework / RecorderApp boundary migration so the framework's recording lifecycle has nothing scenario-specific in it.

## Public API

- `scenarioReducer` — RTK reducer; mounted under the `scenario` key in `createRecorderStore`.
- `setCurrentScenarioName(name: string)` — action creator. Action type: `scenario/setCurrentScenarioName`.
- `resetCurrentScenarioName()` — action creator. Clears back to the empty-string default.
- `ScenarioState` — `{ currentScenarioName: string }`.

## Invariants & assumptions

- Empty string means "no scenario selected"; this is the initial state and the post-reset state.
- The slice does not persist itself to OPFS — it is read by the recorder when stamping `SessionMetadata.contextTag` at start-recording and stop-recording. The framework's persistence middleware stays scenario-agnostic.

## Examples

```ts
import { configureStore } from '@reduxjs/toolkit';
import { scenarioReducer, setCurrentScenarioName } from './scenario-slice';

const store = configureStore({ reducer: { scenario: scenarioReducer } });
store.dispatch(setCurrentScenarioName('Park Walk'));
store.getState().scenario.currentScenarioName; // → 'Park Walk'
```

## Tests

- `scenario-slice.test.ts` — initial state, set / reset behaviour, action-type stability, persistence across `recorder/startSession`.
