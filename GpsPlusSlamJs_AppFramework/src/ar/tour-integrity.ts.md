# tour-integrity.ts

## Purpose

Import `gps-plus-slam-app-framework/ar/tour-integrity` to check a ZIP
against its `manifest.json`. Three tiers check a range-streamed archive
as its bytes arrive, even if the full download never finishes. The format and
its canonicalisation rules live in `ar/tour-signed-manifest.ts`; this module feeds it the archive.

## Public API

- `openTourIntegrity(entries, readBytes, context?): Promise<TourIntegrity>` - TIER 1
  at open. Without `manifest.json` it returns `{ kind: "none" }`; with one
  it reads the manifest's bytes through `readBytes` (the session's capped
  reader), decodes them as strict UTF-8, parses them and checks every file
  entry's name and declared size, returning `{ kind: "listed", signature,
manifest, manifestEntry, signatureEntry, manifestSha256, records }`.
  Throws `TourIntegrityError`.
  - The SIGNATURE is checked first (`manifest.sig.json` in the manifest's
    own folder, `ar/tour-signature.ts`): nothing the manifest says is
    believed before it is known to be the signed one. `signature` is null
    for an unsigned tour, `{ kind: "valid", author }`, or
    `{ kind: "unsupported", author }` where the browser cannot check
    Ed25519 - shown as "not checked", never as valid. A signature that does
    not verify fails the open (`bad-signature`), and so does a signature
    with no manifest (`malformed-signature`: something was removed).
- (module-private) `checkEntryBytes(integrity, filename, bytes)` - TIER 2: one entry's
  decompressed bytes against its size and SHA-256. Every entry of a tour
  without a manifest passes. In a listed tour a name WITHOUT a record is
  `unlisted-file`: tier 1 saw every file, so an
  unknown name came from another directory. The two reserved names are the
  only exceptions: the manifest must be the exact bytes tier 1 checked
  (`manifestSha256`, else `hash-mismatch`), the signature was verified at
  tier 1. Throws `unlisted-file` or `hash-mismatch`.
- (module-private) `checkWholeArchive(blob, limits, context?)` - TIER 3: a
  complete copy opened through the framework's one capped open
  (`withCappedZipEntries` under the caller's `limits`), tier 1 run on
  it, then every listed entry hashed. Returns the copy's own tier-1 result.
- `checkArchiveCopy(blob, limits, integrity, context?): Promise<void>` - TIER 3 on
  demand: `blob` checked as a whole and required to carry the manifest
  `integrity` came from (else `hash-mismatch`, "the archive changed").
  The session runs it on what the creator's Finish rebuilds from.
- `integrityIdentity(integrity): string | null` - the manifest's hash, or
  null without one: two copies of one tour have the same identity.
- `class TourIntegrityGuard` - a session's latch for LATE failures:
  `checked(filename, blob)` runs tier 2 on a read's blob, `fail(err)`
  keeps the FIRST failure and reports it once, `assertIntact()` throws it,
  `failure` reads it. Once latched, every read rejects with it.
- `new WholeArchiveCheck(limits, context?)` - tier 3 for one open: `accept(blob)` (what
  `openRemoteArchive` calls as `acceptLocalCopy`, and what the session calls
  for a saved copy or the file) checks a complete copy and rejects when it
  fails or cannot be read, so the copy is never used or cached;
  `bind(expected, onFailure)` hands it the session's tier-1 identity (a
  copy accepted before - an eager download is checked inside the open - is
  compared then, and a copy that FAILED before is reported to `onFailure`
  then: before `bind` nobody listens, so the failure is kept); `notChecked()` when no complete copy will come; `done`
  resolves `checked | failed | not-checked`.
- Types `TourIntegrity`, `WholeArchiveOutcome`.

## Invariants & assumptions

- A tour without a manifest is not an error:
  it opens as before, its reads are not hashed, and the page calls it
  unsigned. Tier 3 on such a copy is a directory read and finds nothing.
- `records` is keyed by each entry's OWN filename (`./x` stays `./x`), the
  name every later read looks up.
- Tier 3 compares IDENTITIES: a complete copy must carry the same manifest
  bytes the session opened with. A host that swapped the archive mid-
  session (same size, other content) is a late failure even when the new
  copy is self-consistent.
- A copy that cannot be read whole (a cap, a broken zip) is refused for
  the cache but is not an integrity failure (`not-checked`); tier 2 still
  guards every read.
- Invalid UTF-8 in the manifest is `malformed-manifest`, never a lossy
  decode: the signature covers bytes, the parser reads text.
- Cost: hashing holds one entry at a time in memory (WebCrypto has no
  streaming digest), bounded by the per-entry cap; tier 3 hashes the
  whole archive once per complete copy, in the background for a saved
  copy or a file, inside the warm download for a link.

## Example

Use the same context for the open and every complete copy. The caller
chooses the expected UTF-8 prefix independently of the archive. Omitting
it uses `TOUR_SIGNATURE_CONTEXT`. An unsigned archive stays unsigned, but an
unusable context (its form: `ar/tour-signature`) is a `RangeError` there too,
at the open, at `checkArchiveCopy` and at `new WholeArchiveCheck`.

```ts
const integrity = await openTourIntegrity(entries, readBytes, context);
const whole = new WholeArchiveCheck(limits, context);
whole.bind(integrityIdentity(integrity), onFailure);
await whole.accept(download);
await checkArchiveCopy(savedCopy, limits, integrity, context);
```

## Tests

Framework `ar/tour-integrity.test.ts` checks matching and mismatched
signature contexts in both directions at open and on both complete-copy
paths, and the refusal of an unusable context on an unsigned archive.
It also checks that a failure before `bind` is reported at `bind`.

Tour Viewer `src/tour-integrity.test.ts` covers the session paths.

- tier 1: a listed tour opens and exposes its manifest; a tour without one
  opens as before; a wrapped `./` tour opens; an extra file, a missing
  file, a changed size, a repeated name (byte-patched, as zip.js will not
  write one), the same file under two spellings and a malformed manifest
  each fail the open with their kind - over a link and over a file;
- the signature: a signed tour names its key; a listed tour has none; a
  signature naming another key, a list re-made after signing (every hash
  right, the signature over the old list) and a signature with no list
  fail the open; a browser without Ed25519 opens it as `unsupported`;
- tier 2: a changed entry fails its read, is reported once, and every
  later read fails too; honest entries read through; any single flipped
  byte fails (property); the recording's action entries are hashed;
  the recording is read from the directory tier 1 checked, not from one
  the host serves later (a switching source adds an action entry); a
  read of an unlisted name fails, the manifest re-read must be its checked
  bytes;
- tier 3: a matching warm copy is checked and cached; a mismatching one
  fails late, is never cached and stops every read; a whole download at
  open is checked inside the open and never cached; a saved copy is
  re-checked in the background and dropped; a file is checked as a whole;
  a tour without a manifest is `checked` with a cache and `not-checked`
  without one; the whole archive handed to Finish is checked and refused
  when a host now serves other bytes, an honest one is handed over
  unchanged.

Mutation check (2026-10-04): unhooking `acceptLocalCopy` turns four tier-3
tests red; skipping the tier-2 hash turns three tier-2 tests red.
