# `crc32.ts`

## Purpose

The one CRC-32 of the webxr packages: the standard IEEE 802.3 checksum
(reflected polynomial `0xEDB88320`, initial value and final inversion
`0xFFFFFFFF`) that ZIP entries and PNG chunks carry.

## Public API

- `crc32(bytes: Uint8Array): number` - total, never throws.
  - Returns the checksum as an unsigned 32-bit number (`0` to `0xFFFFFFFF`),
    ready to write into a 32-bit field.
  - Reads only the view's own bytes, so a `subarray` of a larger buffer
    checksums just that range.

## Invariants & assumptions

- The 256-entry table is built once at module load (1 KB).
- Deep-imported (`gps-plus-slam-app-framework/utils/crc32`), never through
  the `/utils` barrel, so it does not join the package's root export
  surface.

## Examples

```ts
import { crc32 } from '../utils/crc32';

crc32(new TextEncoder().encode('123456789')); // 0xCBF43926
```

## Callers

- `storage/zip-append.ts` (each appended ZIP entry).
- `GpsPlusSlamJs_RecorderApp/src/experimental-burst-lab/burst-lab-export.ts`
  (PNG chunks of the burst export).
- `GpsPlusSlamJs_TourViewer`: PNG chunks (`src/characters/png-text.ts`,
  `src/editor/picture-metadata.ts`), and the file a draft holds against the
  opened zip's entry (`src/editor/editor-draft.ts`).

## Tests

`crc32.test.ts`: the standard check value (`"123456789"` gives
`0xCBF43926`), the empty input, an unsigned result and a `subarray` view,
and a `fast-check` property against Node's `zlib.crc32` on arbitrary bytes.
