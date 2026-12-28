# `zip-check-blocks.ts`

## Purpose

The content of the test zip of `zip-write-check.html`: blocks of 1 MB whose bytes follow from their number.

## Public API

- `MB`: 1024 * 1024. `ExpectedEntry`: `path`, `size` and `crc` an entry must read back as.
- `blockBytes(number)`: the block's pseudo-random bytes; the same number gives the same bytes.
- `blockEntry(path, number, onExpected)`: a `ZipAppendEntry` that makes its bytes when it is read and reports their checksum then.
- `blockPath(number)`: `blocks/000001.bin` and so on.
- `emptyZip()`: the 22 bytes of a zip without entries.

## Invariants

- A block is made only when it is written, so a large file never sits in memory whole.
- No input is validated: the callers are the page's own modules. Numbers are read as unsigned 32-bit seeds.

## Tests

`zip-check-blocks.test.ts`.
