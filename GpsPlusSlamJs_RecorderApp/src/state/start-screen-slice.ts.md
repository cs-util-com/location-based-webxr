# `start-screen-slice.ts`

## Purpose

What the start screen knows, in the recorder's store: which of its two lists it shows (`record` or `splat`), the answers to the permission questions, the file of the next recording, the notes and the known scenarios, the opened folder with its recordings, and which second-level page is open. The incomplete recordings and the chosen scenario have slices of their own.

## Public API

- `startScreenReducer`, `initialStartScreenState`, and one action per event:
  - screen: `startScreenOpened({ mode, firstVisit })`, `scanBegun`, `scanGivenUp`, `startPageOpened(page)`, `startPageClosed`, `needsUnfolded(bool)`;
  - what a recording needs: `storageOpened`, `storageFailed`, `permissionsAsked`, `permissionsRead`, `permissionsAnswered`, `permissionQuestionFailed`, `saveFileSettled`, `arOpening`, `arOpened`, `arFailed(reason)`, `replayLoading`, `replaySettled`, `startProblemShown(text or null)`, `nextRecordingPrepared`;
  - scenario and notes: `scenariosFound`, `scenarioAdded`, `notesWritten`;
  - the folder: `folderReading`, `recordingsCounted`, `recordingRead`, `folderRead`, `folderFailed`, `folderForgotten`, `pointsImportMoved`, `mapDataMoved`, `olderNarrowed`, `recordingChosen`, `loopClosuresIgnored`.
- `selectStartScreen(state)`.
- `selectListedRecordings(older)`: narrowed by place, scenario and name, newest first.
- `selectChosenRecording(older)`: the chosen one while it is listed, else the newest listed one, else null.

## Invariants & assumptions

- Plain values only. File handles and a running read stay in `ui/older-recordings.ts`, keyed by a recording's `id`.
- Whether the device has AR is decided by the check (`permissionsRead`) alone. An AR session that fails for the question (`permissionsAnswered`) sets `arProbeFailed` and can be tried again.
- `scanGivenUp` sets `recordingGivenUp`, and from then on `permissionsRead` keeps the first answer about AR until a reload. The check also says "no AR" when AR was only slow to answer, and by then the page has dropped the scan's surface and settings.
- `asked` stays true after the first answers, so a scan does not ask for its optional location twice.
- The slice outlives a recording (`RECORDER_KEEP_ON_RESET` in `recorder-store.ts`): the folder, the notes and the permissions stay. `nextRecordingPrepared` clears what belongs to one recording: its file and how AR opened.
- `problem` is one sentence about the last failed tap. The next attempt, another page or another choice clears it.
- `replay` is `loading` from the tap on "Replay" until the replay stands or failed. Meanwhile neither AR nor another replay may start.
- Opening another folder drops the recordings and the narrowing of the one before, and keeps "Ignore loop closures".
- Nothing is validated here: names, dates and cells come checked from `ui/recording-index.ts` and `storage/recording-discovery.ts`, and the views show names as text.

## Example

```ts
store.dispatch(startPageOpened('older'));
const chosen = selectChosenRecording(selectStartScreen(store.getState()).older);
```

## Tests

- `start-screen-slice.test.ts`: the transitions, what a new recording clears and keeps, narrowing, order and the chosen recording.
- `recorder-store.test.ts`: the slice survives the reset.
