# `start-screen-model.ts`

## Purpose

The start screen as plain data: which rows it lists, what the line above its one main button says, and what that button does. The normal recorder and a scan for a splat are two lists for this one model.

## Public API

- `startView(input)`: a `StartView` for the state of the start screen, the incomplete recordings, the scenario with its number of reference points, and the options. `justSettled` names needs that were settled a moment ago and still show their row.
- `settledNeeds(start)`: the needs that are settled, for the drawing to tell which just became so.
- `cannotRecord(start)`: this device can replay but not record.
- `spaceText(unfinished)`: the space warning, or null.
- `UNFINISHED_HINT`, `UNFINISHED_CHECKING_HINT`, `REPLAY_LOADING_HINT`: why a start is refused.

## The step that is due

The first that applies decides the main button:

1. Incomplete recordings need a decision: look at them.
2. The list of them could not be read: try again.
3. The device is still being checked: wait.
4. The device cannot record: open a folder and replay.
5. A scan whose two steps were not read yet: start scanning.
6. The browser's storage cannot be opened: reload.
7. A permission is refused or missing: try again.
8. A permission is open: allow access.
9. No file yet: choose where to save.
10. The check for incomplete recordings still runs: wait.
11. Open AR.

## Invariants & assumptions

- A new recording can start only at step 11. The rule behind steps 1, 2 and 10 is `selectStartBlock` of `state/unfinished-sheet-slice.ts`; this module only words it. `main.ts` checks it again at the tap.
- "Open AR" is off while a recording is loaded for a replay.
- A list that is being loaded again counts as "checking": its old cards may be about a zip that is complete by now.
- Every state has words for the button and for the line above it. When the button is off, that line is the reason, and a `problem` waits.
- A mode lists the same rows in every state; `gone` folds them away. So a row can fold in and out without the others moving in the list.
- For a scan, a location that was refused, dismissed or did not come in time counts as left out once the questions were asked. For a recording it is in the way.
- The storage is a row only when it fails: nothing is asked about it.

## Example

```ts
const view = startView({ start, unfinished, scenario, refPoints, options });
view.go; // "Allow access"
```

## Tests

- `start-screen-model.test.ts`: each step and its words, the rows, the signs, both modes.
- `start-screen-model.property.test.ts`: for any state, AR only opens with everything settled and nothing incomplete, and there is always a button with words, a reason and the same rows.
