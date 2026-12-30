# `recording/pending-export-marks.ts`

## Purpose

The moves on the durable recovery list (`storage/pending-exports.ts`)
that the live recording flow makes: put a recording on it, lift the
leave-page warning when its zip left the page, and release it when its
whole zip was written to the picked file. One place, so the rule of when a
recording counts as safe is written once.

## Public API

- `noteRecordingNotDelivered(entry)`: add or refresh the entry
  `{ sessionName, scenarioName, recordedAt }`. Called right after the
  recording's folder is created (Start) and again at Stop with the end time.
  Never rejects.
- `recordingDelivered()`: a share or download of the zip resolved as
  delivered. Lifts the leave-page warning only: the zip left the page, but
  nothing proves it reached a file, so the recording stays listed and its
  browser copy is kept.
- `recordingWrittenToFile(ref, proof)`: the zip was written to the save file
  the user picked. Lifts the warning, then releases the recording
  through `releaseRecordingFolder` (`unfinished-recordings-app.ts`), which
  checks the proof (size read back, no file added since) before it deletes
  the folder. The release runs in the background; the promise says what came
  of it (`ReleaseOutcome`) and never rejects.
- `releaseWrittenRecording(ref, proof)`: that release alone, for a recording
  whose warning was lifted before: when the browser copy had to wait for a
  second write into the same file (`photo-positions-job.ts`). It leaves the
  warning as it is, since another recording may run by then. Resolves when
  the release is over, with its outcome.

## When a recording is released

Only after a verified write of its whole zip to a picked file, or after the
user confirmed the loss (`recording/unfinished-recordings.ts`). Not on
"packaging finished" alone: a zip that only lives in the page is lost with
the page (Android discards a backgrounded tab holding a large Blob). Not on
a share either: a share target can drop the file.
A summary the user leaves (after a failed packaging, or with a zip that was
built but never shared, both only after a confirmation) keeps the recording
listed: the zip never left the device.

## Invariants and defensive measures

- A failed list write is logged and shown as an error toast (visible over
  the summary and the recording controls, unlike the HUD status line), and
  never stops Start or Stop: the recording's files are written either way.
- A refused release is only logged: the recording stays listed, and its
  folder stays. A release that fails after its mark (`interrupted`) is
  only logged too: part of the folder may be gone, and the next load
  deletes the rest and the entry.
- The warning is lifted before the release is attempted, so a broken list
  never leaves a written recording guarded.

## Examples

```ts
await noteRecordingNotDelivered({ sessionName, scenarioName, recordedAt });
if (await shareSessionZip(blob, filename)) recordingDelivered();
```

## Tests

- `pending-export-marks.test.ts`: forwarding, the failure toast, a share
  releasing nothing, a write releasing with its proof, a refusal only
  logged, a release cut short after its mark logged as finished by the
  next load.
- `pending-export-marks.property.test.ts`: for any entry and any store
  outcome, listing resolves and toasts exactly on failure; a delivery or a
  write always lifts the warning, and only a write releases.
- The callers' rules are pinned in `recording-session-handlers.test.ts`
  and `main.test.ts` (`leaveSummary`).
