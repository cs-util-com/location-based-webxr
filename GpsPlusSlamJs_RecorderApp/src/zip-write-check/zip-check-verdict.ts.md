# `zip-check-verdict.ts`

## Purpose

Reads the test zip from disk and says what a cut write left behind.

## Public API

- `checkZipFile(handle, { old, oldBytes, added }, onProgress?)` resolves to a `Verdict`:
  - `old-whole`: every old entry is right, the added one is absent, and the size is `oldBytes`.
  - `new-whole` (with `bytes`): every old entry and the added one are right.
  - `broken` (with `problems`): anything else that can be opened, an empty or cut-off file included.
  - `gone` (with `reason`): `getFile()` failed.
- `messageOf(err)`: name and text of an error, for the page's lines.
- Rejects only with the browser's `NotAllowedError`: a refused permission says nothing about the file.

## Invariants

- The file is untrusted input. Two independent readers must accept it: the append's own directory check and zip.js, under `RECORDING_DIRECTORY_LIMITS`. Each entry's bytes are compared with the zip's checksum and with the remembered one.
- Entries that belong to neither the old nor the new file make it broken.
- The file is only read. One entry at a time is in memory.

## Example

```ts
const verdict = await checkZipFile(handle, { old, oldBytes, added });
if (verdict.kind === 'broken') console.log(verdict.problems);
```

## Tests

`zip-check-verdict.test.ts`: whole old, whole new, cut off at several lengths, a cut tail, one changed byte, wrong new bytes, missing and foreign entries, another size, a missing file, a refused permission. `zip-check-verdict.property.test.ts`: no cut-off length and no changed payload byte is ever called whole.
