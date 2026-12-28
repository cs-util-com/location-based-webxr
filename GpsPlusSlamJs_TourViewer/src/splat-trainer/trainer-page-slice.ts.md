# trainer-page-slice.ts

## Purpose

The one Redux slice of the splat trainer page: the phase of the page, the
recording's census, how far its read is, every stretch's status, stage
and verdict, the person's choices, the questions that are open and the save
status. A stretch is a piece of the walk that is trained at once; the page does
not show it as a result of its own. Reducers enforce
the rules; the view (`trainer-page.ts`) only reads it, and the store's
listeners (`trainer-page-store.ts`) carry out its side effects. Files,
pictures, splats and the running job live outside it, keyed by its ids.

## State

- `phase`: `start | reading | census | training | stopped | done | refused`.
- `refusal`: `{ kind: no-webgpu | no-adapter | recording, reason, code? }` or
  null; `code` is the reader's refusal code (`no-depth`), so the page
  never guesses the kind from the sentence.
- `gpu`: `{ status: probing | ready | integrated | no-webgpu | no-adapter, accepted,
recheck }`; `recheck` is `idle | checking | unchanged`: "Check again" runs
  (`checking`) while the status stays what it was, and a probe that finds
  the same again says so (`unchanged`).
- `trainer`: `practice | gpu` (from the adapter).
- `read`: `{ done, total }` text entries read while a recording is read
  (`total` 0 until the reader knows it), else null.
- `recording`: `{ id, name, census, line }` or null. `line` is the walked
  line (`walked-line.ts`), null until the recording is read. It is state
  and no side table: it is small and plain, and the saved file is built
  from the state alone, whether the line came from a recording or from the
  kept stretches of one.
- `linesUp`: a sharper version first corrects its photos' positions. Nobody has
  measured how long that takes on this device, so no time is told that would leave
  it out.
- `windows`: one `WindowState` per stretch - the `StretchSummary` fields
  plus `status` (`waiting | training | stopped | queued | done`),
  `holdouts` (photos held out, the weight of its score), `attempt` (every
  try), `lessMemory` (this try is the second one after a failure), `timeScale`
  (doubled each time the person asks for the piece again), `memoryRanOut` (the
  try that failed said so), `progress`, `secondsLeft`, `previewEveryS`, `stage`
  (`loading | lining-up | preparing | training | checking` while it trains, else
  null), `previews`,
  `outcome`, `metrics`, `judgement`, `trainingS`, `decision` (`keep` once a piece that is not
  good enough is kept all the same; `discard` is only read from what was kept
  on a device before).
- `current` (the training stretch), `queue` (the order of the rest), `run` (the
  stretches of this run, for how far it is).
- `askAgain`: the question whether to train a walk that is not good enough again
  is open; `looked`: the person has looked at the splat they have.
- `stopDialog`: the id the stop dialog was opened for, or null; `held`:
  true while a stretch finished under the open dialog and the next start
  waits for the person's answer.
- Each window also has `timing` (`{ stepsS, otherS }` of the first version),
  `stepGain` and `sharper` (`sharper-version.ts`, null until asked for).
- `sharpen`: `{ current, queue, asked, run, stopped }`, the sharper version being
  made, stretch by stretch. The phase stays `done` meanwhile, so the first ones stay savable.
  `run` tells a stopped run's late answer from the next run.
- `save`: `{ status: idle | saving | saved | failed, error, download, left }`; `download` is true when the last save only
  started a download, whose end no page is told; `left` is the sentence about a picked file a failed
  save did not write (it may now be empty), or null.

## Actions

- Probe and page: `probeFinished(kind, detail?)` (no WebGPU and no adapter
  refuse the page, with `detail` as the reason; ends a running recheck), `recheckRequested` (only marks the recheck
  running), `integratedAccepted`.
- Recording: `readingStarted({ id, name })` (from start or census; the
  read starts at `{ 0, 0 }`), `readProgressed({ id, done, total })` (only
  for the read that runs, only forward, clamped to `total`, non-finite
  values ignored; the read ends null on `readFinished` and `readRefused`),
  `readFinished({ id, census, line, windows })` (ignored for a stale id; an
  empty plan refuses the recording), `readRefused({ id, reason, code? })`,
  `anotherRecordingChosen` (keeps the probe result; also after a run that gave
  no splat).
- Run: `trainingStarted` (needs a census and a ready graphics card, or
  built-in graphics accepted), `progressed` (with the trainer's stage;
  the fraction clamped to 0..1, never backwards, non-finite values
  ignored), `previewed`. A stretch that starts training is `loading`
  until the trainer says otherwise; a finished, stopped or queued one
  has no stage.
  `windowFinished` (ignored unless that stretch and attempt is the one
  training; a finished stretch makes a saved run unsaved, since the file
  no longer holds everything). One that failed or lost the card goes to the front of the queue once more with `lessMemory`,
  unless its judgement says `retryHelps: false`; after the second time it is
  done without a splat (`isMissing`) and the run goes on.
- Stop: `stopAsked`, `stopDismissed` (starts a held stretch),
  `stopConfirmed({ id })` (acts only when `id` is the dialog's stretch; a
  stretch still training becomes `stopped`, loses its progress and goes to
  the front of the queue).
- `continued`.
- `missingAsked` - tries the stretches without a splat again, with twice the time
  and no more memory than their last try had; the rest of the walk stays.
- `trainAgainAsked`, `trainAgainDismissed`, `trainAgainConfirmed` - a walk that is
  not good enough: only the yes to the open question lets go of its poor
  stretches and trains them again, with twice the time. A save that
  succeeded keeps them; one that was cancelled decides nothing.
- `lookedAt`.
- Sharper versions: `sharperAsked` (where `sharperOffered`: every stretch that has
  none, in the walk's order), `sharperProgressed`,
  `sharperFinished` (`ready`; a failure once more with less memory, then
  `failed` with `why`; then the next),
  `sharperStopped` (forgets the unfinished ones; the finished ones wait for
  the rest), `versionChosen({ version })` (for the whole walk; makes a saved run unsaved only when the
  file would hold another version). None changes a first version's field.
- Save: `saveStarted`, `saveSucceeded({ download? })`, `saveFailed({ message, left? })`,
  `saveCancelled`. Any change to what goes into the file makes a saved run
  unsaved again.

## Selectors

- `currentWindow`, `windowsInFile` (every finished stretch), `isMissing`,
  `stretchNo` (for the log, the file and the viewer's address).
- `canTrainAgain`, `needsDecision` - the walk's verdict (`walk-verdict.ts`) is
  poor, and nobody said to keep it.
- `sharperOffered`, `sharperTakes` (its seconds, null when unknown, and always with
  `linesUp`).
- `canChoose`, `mustChoose`, `chosenVersion` - two versions of the walk, and the
  choice. Not while the rest of a stopped sharper run waits.
- `runFraction` - how far the run is over all its stretches; each trains the same
  steps, so each counts the same.
- `secondsLeftInRun`, `secondsLeftInSharpening` - the training stretch's own
  estimate plus the waiting ones' average; null until measured, never NaN.
  With `linesUp` the second is the training stretch's own estimate, and null while
  another waits.
- `wouldBeLost` - closing the page would lose something.

## Invariants (held by the property test)

- At most one stretch trains, and it is `current`; `current` is never in
  the queue; the queue holds no duplicates and no finished stretch.
- A first version and a sharper one never train at once, and no action on a
  sharper version changes a first one or, but for `versionChosen`, the file.
- `done` means no current stretch and an empty queue.
- Progress stays within 0..1; decisions exist only on poor stretches.
- **A finished first version is only gone after an answered question.**
- One choice stands for the whole walk.

## Tests

`trainer-page-slice.test.ts` (each action's rules and refusals) and
`trainer-page-slice.property.test.ts` (random sequences of every action, checked
against the invariants above). Shared
fixtures: `src/test-support/splat-trainer-fixtures.ts`.
