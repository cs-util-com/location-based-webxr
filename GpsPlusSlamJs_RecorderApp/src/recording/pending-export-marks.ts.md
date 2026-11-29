# `recording/pending-export-marks.ts`

## Purpose

The two moves on the durable recovery list (`storage/pending-exports.ts`)
that the live recording flow makes: put a recording on it, and take it off
when its zip is safe. One place, so the rule of when a recording counts as
safe is written once.

## Public API

- `noteRecordingNotDelivered(entry)`: add or refresh the entry
  `{ sessionName, scenarioName, recordedAt }`. Called right after the
  recording's folder is created (Start) and again at Stop with the end time.
  Never rejects.
- `releaseRecording(sessionName)`: lift the leave-page warning and remove
  the entry. Synchronous; the removal runs in the background.

## When a recording is released

- A share or download of its zip resolved as delivered (the summary's Share
  button).
- Its zip was written to the save file the user picked (desktop).

Not on "packaging finished" alone: a zip that only lives in the page is lost
with the page (Android discards a backgrounded tab holding a large Blob), so
the recording stays listed and the warning stays on until one of the above.
A summary the user leaves (after a failed packaging, or with a zip that was
built but never shared, both only after a confirmation) keeps the recording
listed: the zip never left the device.

## Invariants and defensive measures

- A failed list write is logged and shown as an error toast (visible over
  the summary and the recording controls, unlike the HUD status line), and
  never stops Start or Stop: the recording's files are written either way.
- A failed removal is only logged: the row shows once more on the setup
  screen, where it can be removed.
- The warning is lifted before the removal is attempted, so a broken list
  never leaves a released recording guarded.

## Examples

```ts
await noteRecordingNotDelivered({ sessionName, scenarioName, recordedAt });
if (await shareSessionZip(blob, filename)) releaseRecording(sessionName);
```

## Tests

- `pending-export-marks.test.ts`: forwarding, the failure toast, the
  warning lifted even when removal fails.
- `pending-export-marks.property.test.ts`: for any entry and any store
  outcome, listing resolves and toasts exactly on failure; releasing always
  lifts the warning.
- The callers' rules are pinned in `recording-session-handlers.test.ts`
  and `main.test.ts` (`leaveSummary`).
