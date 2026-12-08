# PNG text chunks keep their own CRC-32

Status: open. Filed 2026-12-08.

- `src/characters/png-text.ts` exports its own `crc32` (a lazily built table)
  for the PNG chunks it writes and checks.
- The framework now holds the one shared CRC-32,
  `GpsPlusSlamJs_AppFramework/src/utils/crc32.ts` (deep import
  `gps-plus-slam-app-framework/utils/crc32`), used by the ZIP appender and
  the recorder's burst lab export.
- What closes it: `png-text.ts` imports the framework's `crc32` and drops
  its copy (re-exporting it only if a caller outside the file needs the
  name); its tests stay green. Then `crc32` can join the name list of
  `tests/repo-config/duplicate-helpers.test.js`, so a fourth copy fails a
  gate.
