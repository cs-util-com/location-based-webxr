# `recording/unfinished-recordings.ts`

## Purpose

The recordings whose zip is not known to be complete, and the one way their browser copy (the session folder in OPFS) is ever deleted. Pure over its dependencies; `unfinished-recordings-app.ts` binds them to the page.

## Public API

- `loadUnfinished(deps)`: `{ entries, unlisted }`, after the load-time repair.
  - `entries`: the list entries (`pending-exports.json`) whose folder exists, none released.
  - `unlisted`: the recording folders without an entry (an older version's recording, the legacy flat `sessions/` layout), each with the start its name carries or null.
- `releaseUnfinished(ref, proof, deps)`: `{ kind: 'released' }`, `{ kind: 'refused', reason }` (nothing was deleted) or `{ kind: 'interrupted' }` (the entry was marked released, then a later step failed: part of the folder may be gone, and the next `loadUnfinished` deletes the rest). Never rejects.
  - `proof` `verified-write`: `{ bytes, sizeReadBack, filesInZip }`, a complete zip written to a picked file.
  - `proof` `matched-zip`: `{ identity, filesChecked, filesFound, endMarkerOnly? }`, a picked zip on the phone whose `actions/000001.json` matched (`identity === 'same'`) and which holds every session file checked with equal size (`filesFound === filesChecked > 0`), or misses only the highest-numbered `actions/NNNNNN.json` when `endMarkerOnly: true` and `filesFound === filesChecked - 1` (verified against the folder's highest-numbered action being a bare `{ type: endSession.type }` marker with no extra keys). Subject to the same `grown`, `no-metadata`, `locked`, and `recording` refusals as `verified-write`.
  - `zip` in both proofs: how to look at the zip again (`ZipToCompare`), or `'compared'` from the writer that has just read all of it back. Needed only when something is kept beside the folder (`storage/zip-only-entries.ts`; looked for twice, as the folder is, before "not found" is believed): the zip may then have been written to a second time, and every byte of the browser copy has to be in it (`rewritten-zip.ts`).
  - `proof` `accepted-loss`: `{ confirmed: true }`, the user confirmed the loss.
  - `reason`: `unproven` (size differs, nothing written, no confirm), `grown` (the folder holds more files than when the zip was built), `no-metadata` (a verified write of a folder without a non-empty `session.json`: its zip would be refused when read), `locked` (another page holds the folder's Web Lock), `recording` (this page is recording into the folder right now), `storage-failed` (a step before the mark failed: the folder could not be read or the list not saved, or it could not be asked whether something is kept beside the folder), and for a zip that may have been written to a second time `zip-differs`, `zip-only-unreadable` or `not-compared` (`rewritten-zip.ts`).
- `UnfinishedDeps`: `appDir`, `list` (the list store), `locks`, `ownLockKeys` (this page's own folder locks), `handles` (kept file handles), `isCurrentSession`, `resetSessionHandles`, `isRecordingActive` (whether this page is recording now), `now`.

## The release order

1. Check the proof, that this page is not recording into the folder, the lock, the folder's file count, and last the bytes of a zip that may have been written to a second time.
2. Mark the entry of exactly this recording released (`markReleased`, adding one for a recording that had none). The entry is found by scenario and session name together: another scenario's session of the same name is never marked.
3. Drop this page's storage handles when the folder is the current session.
4. Delete exactly the session folder, then the file beside it with what only its zip has (`deleteSessionFolder`).
5. Remove the entry; forget the kept file handle (by the `sessionLockKey`).

Each step runs only after the one before it succeeded. A failure up to and including step 2 is a `storage-failed` refusal; a failure after step 2 is `interrupted`, which the load-time repair finishes as it finishes a crash after the mark.

## The load-time repair

- A released entry: the release is finished (steps 3 to 5); its proof was given before the mark.
- An entry whose folder is gone: removed with its kept file handle, so no card stands for nothing. The file beside the folder goes too, but only when a second look right before does not find the folder either, since it may be the only copy of what only the zip had. Never a folder: one that is there after all is listed without an entry.
- A folder that cannot be read keeps its entry listed.

## Invariants and defensive measures

- A folder whose Web Lock another page holds is a live recording there: never listed, never repaired, never deleted. This page's own locks do not hide its folders.
- A crash after any step leaves either the folder with its entry, or a released entry the next load finishes; never a dead card and never a deleted recording listed as unknown.
- The delete scope is one session folder and the file beside it with what only its zip has (`storage/zip-only-entries.ts`): never `refPoints/`, the scenario folder, the Tour Viewer's `tour-viewer/` or the list files.

## Tests

- `unfinished-recordings.test.ts`:
  - entries and unlisted folders of both layouts listed;
  - a locked folder neither listed nor touched; an entry whose folder is gone dropped with its kept handle;
  - exactly the session folder deleted, the kept handle forgotten;
  - refusals without proof, after growth, under a foreign lock, for the folder this page is recording into, and for a verified write of a folder without `session.json`;
  - a killed recording completed through `repairSessionFolder` zips a rebuilt `session.json` and still releases;
  - a release in one scenario, with a crash after the mark, leaves the same-named session of another scenario listed;
  - a crash between delete and entry removal, and one before the delete, finished by the next load; a crash after the mark answered `interrupted`, a failed mark `storage-failed` with the folder and entry unchanged;
  - the current session's handles dropped before its delete;
  - a folder that one look did not find, still there after the repair with the file beside it;
  - nothing kept beside the folder: the matched zip is never opened; a look for it that fails is a refusal of the storage;
  - after a second write into the zip: released on equal bytes only, also when one look does not find the folder or the file beside it, each way to refuse, and a completion whose kept entries cannot be read, up to the refused release.
- `unfinished-recordings.property.test.ts`: random sequences of starts (both layouts, locked or not), completions (good, truncated read-back, another recording's zip), accepted losses, crashes at each release step, unlocks and reloads over the fake OPFS. After every step: a folder is gone only after a verified write of that recording or a confirmed loss; a locked folder is never gone or shown; every other folder is shown exactly once; `refPoints/`, `tour-viewer/` and other files are unchanged. With the size check removed from the proof, or the identity guard removed from `complete-zip.ts`, it fails (each guard's counterexample is also an explicit example).
