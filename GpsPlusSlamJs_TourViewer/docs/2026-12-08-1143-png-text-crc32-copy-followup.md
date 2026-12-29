# PNG text chunks keep their own CRC-32

Status: done, but for the guard. Filed 2026-12-08.

- `src/characters/png-text.ts` and its callers use the framework's
  `crc32` (`gps-plus-slam-app-framework/utils/crc32`); the copy is gone.
- Still open: `crc32` in the name list of
  `tests/repo-config/duplicate-helpers.test.js`, so that a new copy fails a
  gate. Two tests of the recorder app define one of their own, and have to
  use the shared one first.
