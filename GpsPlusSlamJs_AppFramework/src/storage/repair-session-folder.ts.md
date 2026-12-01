# `storage/repair-session-folder.ts`

## Purpose

Makes a killed recording's browser copy (OPFS) whole before its zip is built. A tab killed while recording leaves no up-to-date `session.json` and may leave empty files from writes it never finished. The Tour Viewer refuses a zip without `session.json`. Both apps run this one repair:

- the Recorder, as the `prepare` of an unfinished-zip completion (`complete-zip.ts`), for "Complete" and "Save as a new file" alike;
- the Tour Viewer, when it saves an orphan recording (`packOrphanRecording` in `recording-folders.ts`).

## Public API

- `interface SessionRepair { sessionName, environment, chooseTag, rebuild }`:
  - `sessionName`: the folder's `recording-<UTC timestamp>[-N]` name, the source of the start time;
  - `environment`: the saving page's user agent, query-free url and build stamp;
  - `chooseTag`: the app's tag rule over the folder's evidence;
  - `rebuild`: `'when-missing'` keeps a `session.json` with content (the Recorder: Stop wrote it), `'always'` rebuilds it (the Tour Viewer: an orphan's file is from an earlier save, and the recording went on).
- `earlierTagOr(fallback)`: the tag rule "the tag an earlier save wrote, else `fallback`"; an empty or non-string earlier tag counts as none.
- `repairSessionFolder(session, repair)`: `Promise<void>`.
  - Drops the empty `.json` files in `actions/`, the empty files in `images/` and an empty `session.json` (`dropEmptyFiles`, which never rejects).
  - Then writes `session.json` built by `buildOrphanSessionMetadata`, as `rebuild` says, when the folder name carries a start time (`recordingStartOf`). The frame count is the number of files left in `images/`.
  - Rejects when the rebuilt file cannot be written; the empty file that write leaves is dropped first.

## Invariants and defensive measures

- Only empty files are dropped; a file with content is never touched, except a `session.json` that `'always'` replaces.
- A folder whose name carries no start time gets no `session.json`. The Recorder's release then refuses its proof as `no-metadata`, so the browser copy stays until the loss is accepted. The Tour Viewer refuses such a name before it calls the repair.

## Tests

- `repair-session-folder.test.ts`:
  - the empty files are dropped and a missing `session.json` is rebuilt with the fallback tag, the start from the name and the frames left;
  - `'when-missing'` keeps an existing `session.json`, `'always'` rebuilds it with the earlier tag;
  - a name without a start time gets no `session.json`;
  - a refused write rejects and leaves no empty `session.json`;
  - `earlierTagOr` keeps an earlier tag, else the fallback.
- The callers' tests: the Recorder's `unfinished-recordings.test.ts` "completing a killed recording" and the Tour Viewer's `recording-folders.test.ts` orphan saves.
