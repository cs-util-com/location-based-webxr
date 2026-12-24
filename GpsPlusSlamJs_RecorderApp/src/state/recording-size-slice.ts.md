# `state/recording-size-slice.ts`

## Purpose

Counts the bytes the running recording has written to storage, so the user
can be warned before its zip grows past the size the splat trainer opens.

- The splat trainer refuses a zip above
  `DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes` (1 GiB, the framework's
  `storage/archive-limits.ts`). The recorder's own list and replay have no
  such cap. A larger zip is complete; it only cannot be opened there.
- The tour viewer and its editor have the same cap, but refuse a long
  recording for its number of files much earlier (20,000, about 42 minutes
  at the default settings), so no text here promises that they open it.

## Public API

- `recordingBytesWritten(bytes)`: add one written file. A count that is not
  finite, or negative, is ignored.
- `sizeWarningShown()`: the one warning of this recording was shown.
- `selectRecordingBytes(state)`: the sum; 0 for a store without the slice.
- `selectSizeWarningDue(state)`: true while recording (not once Stop has
  begun), from `SIZE_WARNING_SHARE` of the limit on, until
  `sizeWarningShown`.
- `SIZE_WARNING_SHARE`: 0.9.
- `recordingSizeReducer`, `RecordingSizeState`.

## Invariants and assumptions

- **Not persisted into the recording:** each count would be written as an
  action file and counted again.
- **One count per recording:** `startSession` and the store's reset for a
  new recording both start at zero with no warning shown.
- **The sum stands for the zip's size:** files are packed without
  compression. Not counted: the zip's list of contents (one entry per file),
  the COLMAP model, reference points, QR data and the log. The last tenth of
  the limit leaves room for them.
- **`SIZE_WARNING_SHARE` is a starting value,** not tried in the field. 0.9
  leaves about 100 MB: at most 17 minutes at the default capture settings
  (about 360 MB an hour), less by what is not counted, estimated at half of
  that room for a recording of this length, and less with the splatting
  preset. A depth cell size far below its default would reverse the value:
  the COLMAP model's points then outgrow the room, and only the summary's
  sentence tells. At 0.6 the warning
  would come more than an hour before the limit at the default settings, and
  end walks that still fit; at 0.95 the room is half as large, and a big
  COLMAP model could use it up.

## Example

```ts
store.dispatch(recordingBytesWritten(blob.size));
if (selectSizeWarningDue(store.getState())) {
  store.dispatch(sizeWarningShown());
}
```

## Tests

- `recording-size-slice.test.ts`: the sum and the share, one warning per
  recording, a fresh start for the next one, nothing due before, while
  stopping or after a recording, bad counts ignored.
- `recorder-store.test.ts`: the actions are never persisted.
