# `storage/same-bytes.ts`

## Purpose

Compares two files byte by byte. A size and a time do not show a wrong byte, and the only copy of a recording must not go on their word.

## Public API

- `sameBytes(a, b, signal?) -> Promise<boolean>`: whether all of both is the same.
- `sameStart(a, b, length, signal?) -> Promise<boolean>`: whether both begin with the same `length` bytes; false when one is shorter.
- `sameArrays(a, b) -> boolean`: the same for bytes already in memory.
- The first two **reject** when a file cannot be read, and once `signal` is aborted. The caller must take a rejection as "not proven".

## Invariants & assumptions

- Read in parts of 4 MiB from each file, so the memory does not grow with the file.
- A stop is looked at after each part, so it takes at most one part's read.

## Example

```ts
if (!(await sameBytes(onDisk, built, stop.signal))) keepTheBrowserCopy();
```

## Tests

`same-bytes.test.ts`: another byte at the edges of the parts, lengths, empty files, a stop.
