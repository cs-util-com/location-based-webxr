# `recording/rewritten-zip.ts`

## Purpose

Says whether a zip that was written to a second time still holds a recording, byte for byte. A page that dies in or after that write leaves a zip nobody read back, and one wrong byte in it changes no name and no size. The browser copy is the only thing that can show it, and it goes after this look.

## Public API

- `rewrittenZipFault(session, kept, zip, mayMissEndMarker) -> Promise<RewrittenZipFault | null>`: null when `zip` holds every file of the recording's folder `session` and everything that was `kept` of the first zip (`storage/zip-only-entries.ts`). **Never rejects.**
  - `zip-differs`: a file is missing, has another byte or is there twice, or the zip cannot be read.
  - `zip-only-unreadable`: what only the first zip had cannot be read back from the browser, so nobody can say what this zip lacks.
  - `not-compared`: `signal` stopped it, or there was no zip to look at.
- `ZipToCompare`: `file()` opens the zip, `signal` stops the comparison, `onStep()` is called at the start and after each file, so a caller can tell a slow comparison from one that hangs.
- `mayMissEndMarker`: one action may be missing: the bare end marker that a match by names left out.

## Invariants & assumptions

- **Who asks:** `releaseUnfinished`, when something is kept beside the recording's folder. That is so exactly when the zip may have been written to a second time, or was found damaged by the page that recorded. For every other recording nothing is read here.
- Eight files at a time, so the memory holds eight photos or actions, not the zip.
- Stored files are read straight from the zip, at the place its directory names, with the mark and the name in front of them checked; packed ones go through zip.js. Its streams made the same comparison four to five times slower. The checksum in the directory is checked as well, since other programs go by it.
- A wrong time or flag of an entry is not looked for: the recording does not rest on it.
- `refPoints/` and a `sparse/` that was not kept are not compared: the browser copy does not hold them as they are in the zip.
- A read that never answers is left behind when `signal` aborts.

## Cost

Both copies are read whole, but only for a zip that may have been written to twice. In desktop Chromium, on files that were just written and so came from memory: 1.0 s for 100 MB in 400 files, 2.3 s for 109 MB in 1700, 3.5 s for 395 MB in 1000. That is about 1.1 ms for each file and 6 ms for each MB, so **about 11 s for 400 MB in 8000 files**. A phone and its flash storage have not been measured and take longer. The time grows with both, so no size makes it free; a drive slower than 20 s for one file would keep the copy (the sheet's time limit).

## Example

```ts
const fault = await rewrittenZipFault(folder, kept, { file }, false);
if (fault !== null) keepTheBrowserCopy(fault);
```

## Tests

`rewritten-zip.test.ts`: whole zips, stored and packed; another byte at each place of every file, its name, its checksum and its place in the directory; each file missing; the steps.
`unfinished-recordings.test.ts`, "the release after a second write into the zip": equal bytes, another byte in a file of the recording and in what was kept, a missing one, a zip that cannot be read or shown, a read that never answers, the end marker, and kept entries that cannot be read, up to the release. `playwright-tests/photo-positions.spec.js` has the page that dies right after the write in a real browser.
