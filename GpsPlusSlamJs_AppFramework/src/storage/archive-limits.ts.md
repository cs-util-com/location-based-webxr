# archive-limits.ts

## Purpose

The caps that keep a crafted archive (a zip bomb: kilobytes that inflate to
gigabytes, or a central directory listing millions of entries) from crashing
the page that opens it. Pure values and arithmetic; the reads that enforce
them live in `capped-response-body.ts` (transport) and
`capped-zip-entries.ts` (entry count, inflated bytes). These are three
SEPARATE caps: transport bytes, entry count and inflated bytes.

## Public API

- `interface ArchiveLimits { maxArchiveBytes; maxEntries; maxDirectoryBytes; maxEntryBytes; maxTextEntryBytes; totalRatio; totalFloorBytes; maxTotalBytes }`
- `DEFAULT_ARCHIVE_LIMITS` (frozen): 1 GiB, 20,000 entries, a 16 MiB
  single read (the central directory, K0 milestone review R4), 256 MiB per
  entry, 16 MiB per text entry, total = 20 x the archive size, at least
  64 MiB, at most 2 GiB.
- `ZIP_APPEND_DIRECTORY_LIMITS` (`as const`): the directory caps of a
  recording's zip, 200 000 entries and a 32 MiB directory, in place of the
  defaults' 20 000 and 16 MiB. A recording holds one entry per action and
  per image (about 29 000 an hour at the Recorder's defaults, see
  `RECORDING_DIRECTORY_LIMITS` in `zip-reader.ts.md`), so the tour
  defaults would refuse one past about 42 minutes. It lives here, beside
  the defaults it widens, because the in-place append (`zip-append.ts`),
  every recording reader of `zip-reader.ts`, the Recorder's picked-zip
  matcher and the Tour Viewer's splat trainer all use this one object: a
  zip one of them accepts is never refused by another for its directory.
  The inflated-byte caps stay at the defaults.
- `resolveArchiveLimits(overrides?)`: defaults plus overrides; throws
  `RangeError` for a cap that is not a positive safe integer (ratio: a
  positive finite number) - a cap of 0, NaN or Infinity is a configuration
  mistake, never a way to disable a guard.
- `totalBytesAllowance(archiveSize, limits?)`: `min(maxTotal, max(floor,
floor(ratio x size)))`; an unusable size (NaN, negative, fractional,
  infinite) gets the floor.
- `type ArchiveLimitKind = 'archive-bytes' | 'entry-count' | 'directory-bytes' | 'entry-bytes' | 'total-bytes'`
- `class ArchiveLimitError extends Error { kind; limit; observed }` - the
  message is plain words a visitor can read ("The file is too large to open
  here (the limit is 1.0 GB).").

## The measurement behind the values (2026-10-03)

219 recording zips: the 211 of the primary repo's `TestDataJs` corpus plus
the example recordings. Central-directory metadata only, plus one re-deflate
pass for the ratio.

- Archive size: median 33 MB, p95 150 MB, **max 270 MB**.
- Entries: median 844, p95 2,063, **max 3,465**.
- Largest entry: **7.9 MB** (`sparse/0/points3D.txt`); largest image 516 KB;
  largest JSON 210 KB.
- Total inflated / archive: **1.0** as recorded (the Recorder stores
  entries uncompressed). Re-zipped with deflate throughout (what an OS
  "compress folder" does), the largest recording inflates **3.78x** overall
  and its JSON **10.4x**; smaller ones 1.05x-2.4x.
- Action stream (decompressed JSON the Tour Viewer parses): max **214 MB**.
- No tour content (`tour.json`, `qr/`, `content/`) exists in the corpus yet,
  so `maxEntryBytes` is sized for future video content, not measured.

## The sweep (margin over the measured maximum at each candidate)

- `maxArchiveBytes`: 512 MiB = 2.0x, **1 GiB = 4.0x**, 2 GiB = 7.9x. 512
  MiB leaves too little room for a long walk plus tour media; 2 GiB is past
  what a phone tab holds as one Blob. Reverses if a real recording passes
  ~1 GB (about 4 times the longest walk recorded so far). Hours per
  1 GiB, projected, not measured on a recording that long:
  - Parameters: the Recorder's defaults (an image every 1000 ms at half
    the camera's size and quality 0.7, the default depth rate and grid,
    revisit matcher `longEdgePx` 480) and the recorded cameras (1920 x
    823, and 1199 x 1080 in a few recordings).
  - Images: the recorded mean image size times 3600, about 56 kB each
    at half size (about 200 MB an hour) and about 194 kB at full size
    (about 697 MB).
  - Everything else: about 159 MB an hour (median of the recordings),
    the action stream modelled in `zip-reader.ts.md` (about 103 MiB,
    108 MB) plus about 50 MB of other entries at either size, not
    broken down here.
  - Totals: about 360 MB an hour at half size, so 1 GiB holds about 3
    hours (an upper estimate at the default depth settings; denser
    depth fills it sooner); about 856 MB an hour at full size, about
    1.25 hours.
- `maxEntries`: 10,000 = 2.9x, **20,000 = 5.8x**, 50,000 = 14x. Reverses
  if recordings start writing one entry per frame at a higher rate. The
  entry count does NOT bound the directory's bytes (corrected by the K0
  milestone review, R4; this line used to call 20,000 entries "about 2 MB
  of directory - cheap"): zip.js reads the directory its end record
  DECLARES, in one read, before a single entry is counted, so a crafted
  end record could make the page read up to the whole archive as
  "directory". `maxDirectoryBytes` bounds that.
- `maxDirectoryBytes` (K0 milestone review R4, measured 2026-10-04 over
  254 zips, the 219 above plus `TestDataJs-Other`, central directories
  only): the largest directory is **382,065 bytes** (3,465 entries, 110
  bytes per entry; the most per entry anywhere is 111). 8 MiB = 22x,
  **16 MiB = 44x**, 32 MiB = 88x. A directory at the full entry cap
  (20,000 x 111 bytes = 2.2 MB) still has 7.6x margin at 16 MiB (3.8x at
  8 MiB). Enforced as the largest single read the zip reader may make
  (`ByteSourceReader`'s `maxReadBytes`): zip.js reads the directory and
  each zip64 record in one read each and entry data in 64 KiB chunks, so
  only a structural read can reach it. Reverses if a real archive's
  directory passes 16 MiB: about 150,000 entries at 110 bytes (7.5x the
  entry cap, which would refuse first) or 20,000 entries with names
  averaging over about 790 characters.
- `maxEntryBytes`: 64 MiB = 8x, **256 MiB = 34x**, 1 GiB. Chosen for a
  minutes-long video entry (K4), not for recordings. Reverses with a tour
  needing a single video file over 256 MB.
- `maxTextEntryBytes`: **16 MiB = 80x** the largest JSON. Text sits on the
  JS heap, so it is the tighter cap.
- `totalRatio` (raised from 10 to 20): the
  binding case is not the 3.78x whole-archive ratio but a tour that is
  nearly all JSON, which re-deflates like the recording's JSON, **10.4x**.
  Against that: 10 = 0.96x (refuses it once past the floor - the old
  value sat below this sidecar's own number), 16 = 1.54x, **20 = 1.92x**,
  32 = 3.08x. Against the whole-archive 3.78x: 20 = 5.3x. The price is a
  larger allowance for a SMALL archive (a 50 MB zip may now inflate to
  1 GB, not 500 MB); the 2 GiB ceiling is unchanged, and since the capped
  reads stream into Blobs (R5) the total is no longer page memory. Floor 16 /
  **64** / 256 MiB: 64 MiB covers any small hand-made tour whose JSON
  deflates 20x or more. Ceiling **2 GiB** above every allowance a 1 GiB
  archive could need. Reverses if a real tour's whole-archive ratio passes
  20 (JSON deflating better than 20x, at more than 64 MiB inflated).

## Invariants

- The directory cap is checked BEFORE the read it bounds: `ByteSourceReader`
  refuses a read longer than `maxReadBytes` without asking its source, so
  a declared directory over the cap is never fetched nor allocated. It is
  enforced on the read, not by parsing the end record ourselves, because
  zip.js 2.11 chooses among end records (anchored, reachable, plausible,
  appended data, zip64 extensible data) and only the read itself is
  certain to be the one zip.js makes.

- Each cap closes its own door: the transport cap bounds the bytes
  fetched; the entry cap bounds the directory walk; the inflated caps bound
  what a deflated entry produces (deflate can reach about 1,000x, so the
  transport cap alone would still allow a terabyte).
- No cap is ever derived from a size the archive DECLARES about itself.

## Tests

`archive-limits.test.ts`: the defaults against the corpus numbers (at least
3x every measured maximum, the largest recording fits even re-deflated), the
allowance floor/ratio/ceiling and a monotonicity property, the default 64 MiB
floor with an archive just under and just over the size where the ratio takes
over, override
validation, and the plain-words messages; `ZIP_APPEND_DIRECTORY_LIMITS`
at least as wide as the defaults, with a directory at its full entry cap
(111 bytes a record, the most measured) inside its directory cap.
