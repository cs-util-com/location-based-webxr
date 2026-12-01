# `recording/repair-session-folder.ts`

## Purpose

Makes a recording's browser copy (OPFS) whole before the unfinished-zips sheet builds its zip. A tab killed while recording leaves no `session.json` and may leave empty files from writes it never finished. The Tour Viewer refuses a zip without `session.json`, so the completion runs this as its `prepare` (`complete-zip.ts`), for "Complete" and "Save as a new file" alike.

## Public API

- `repairSessionFolder(session, ref, environment)`: `Promise<void>`.
  - Drops the empty `.json` files in `actions/`, the empty files in `images/` and an empty `session.json` (`dropEmptyFiles`, which never rejects).
  - When `session.json` is missing and the folder name carries a start time (`recordingStartOf`), writes one built by `buildOrphanSessionMetadata`:
    - the tag is the one an earlier save wrote, else the scenario name;
    - the frame count is the number of files left in `images/`;
    - `environment` is this page's user agent, its query-free url and its build stamp.
  - A folder that already has a `session.json` keeps it unchanged.
  - Rejects when the rebuilt file cannot be written; the empty file that write leaves is dropped first.

## Invariants and defensive measures

- Only empty files are dropped; a file with content is never touched.
- A folder whose name carries no start time gets no `session.json`. The release then refuses its proof as `no-metadata` (`unfinished-recordings.ts`), so the browser copy stays until the loss is accepted.

## Tests

- `unfinished-recordings.test.ts` "completing a killed recording": a folder without `session.json` and with an empty action file is completed into a new file through this `prepare`; the zip holds a `session.json` with the scenario as tag and the start time from the folder name, no empty action, and the write's proof releases the folder.
