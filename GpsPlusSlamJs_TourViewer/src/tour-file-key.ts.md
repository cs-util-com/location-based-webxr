# tour-file-key.ts

## Purpose

The key a tour opened from a FILE is known by, in place of a link: the
draft store's namespace, the open tour's `archive.url`, and the comparison
key a scanned code is checked against. Tour kit plan K0
(the tour kit stations scenes quiz and signed tours plan,
cold-review G3: "open a file" needs its own cache and draft key).

## Public API

- `tourFileKey(entries): Promise<string>` - `local-file:` plus the first
  32 hex digits (128 bits) of the SHA-256 of the entry list: one line per
  file entry, `name NUL unpacked size NUL CRC-32`, sorted. Directory
  entries and macOS metadata (`__MACOSX/`, `._` files) are skipped; names
  are relative to a folder EVERY entry shares;
  a name listed twice counts once (its last occurrence); the tour kit's
  own files (`tour.json`, `qr/<id>.json`, `content/*`) and the photo
  positions calculated after a recording (`photo-positions/`) are left out
  whenever anything else remains. Rejects where WebCrypto is missing (an insecure
  origin); the open reports that like any failure.
- `tourSeriesFileKey(seriesId)` - `local-file:series:<seriesId>`, the key
  of a file-opened tour that carries `manifest.json` (tour kit plan K1).
- `tourIdFileKey(tourId)` - `local-file:tour:<tourId>`, the key of a
  file-opened tour whose `tour.json` carries its own id and no
  `manifest.json` names a series (debug-captures plan, Q-I).
- `newTourId()` - a new tour id: 128 random bits as 32 hex digits
  (`crypto.getRandomValues`), within the manifest's id rule. The tour
  document's open mints one for a tour without an id (`tour-document.ts`).
- `isTourFileKey(key)` - true for a key made here (all three forms).
- `isTourContentKey(key)` - true for the bare content key only (neither
  `series:` nor `tour:`). It names the recording, not the tour, so a
  refusal never deletes a draft by it (B2a review 4).
- macOS metadata (`__MACOSX/` or a `._` resource-fork file) is left out
  of the content key by `isMacOsMetadataName`, imported from the
  framework's `storage/zip-reader`: the same rule its `isActionEntryName`
  applies to actions, so the key never counts an entry the parser skips.
- The prefix (`"local-file:"`) is module-private; `isTourFileKey` reads it.
- `interface TourFileKeyEntry { filename; directory?; uncompressedSize; crc32? }`
  (zip.js `Entry` satisfies it).

## The decision: a content key from the central directory

Candidates weighed (2026-10-03):

- **File name + size + modification time** - free, but a phone saves a
  second download of the same tour as `tour (1).zip` with a new time, so
  the creator's draft would be orphaned by the most ordinary action there
  is; and two different tours could share all three.
- **SHA-256 of the whole file** - exact, but WebCrypto has no streaming
  digest: a 270 MB recording would sit in memory on a phone just to name it.
- **SHA-256 of the central directory's entry list (chosen)** - the names,
  unpacked sizes and CRC-32s ARE the content's identity, the directory is
  read to open the tour anyway, and hashing a few thousand lines takes
  milliseconds. The compressed size is left out, so the same files re-zipped
  at another level keep their key; the order is sorted, so a re-zip that
  reorders entries does too.

Consequences:

- Same entries, any file name or date: same key, so the draft reattaches.
- **A Finish keeps the key** (K0 milestone review R7, which found the draft
  orphaned on every Finish and on any re-zip). The first version keyed on
  every entry, so a finished tour (a changed `tour.json`, a new level, new
  photos) got a new key and the creator's draft - work placed after the
  Finish, and its storage - was left behind under the old one; this
  sidecar then claimed the draft was judged "exactly as for a link", which
  was not true: a link stays the same across a re-upload, the key did not.
  Now the files a Finish writes or removes are left out, so the recording
  a tour is built on names it, and a re-zip into a wrapping folder keeps
  it too.
- **Photo positions added later keep the key.** They can be written into a
  recording's zip after it was opened once, and change no photo and no
  action; the draft and the kept splats of the zip before must be found.
  Only the folder of exactly that name (`PHOTO_POSITIONS_DIR`) is left out.
- **A tour with `manifest.json` is keyed by its series id** (tour kit
  plan K1, the K0 review's R7 follow-up): `local-file:series:<seriesId>`
  (`tourSeriesFileKey`), read in `tour-session.ts` before the session is
  built. The series id is the same for every version, every Finish and
  every re-zip, so the creator's draft stays attached across all of them.
  It is not verified at that moment; tier 1 checks the manifest (and its
  signature) when the session is built and fails the open if it lies. A
  manifest that does not parse falls back to the content key (tier 1 then
  reports it).
- **A tour whose `tour.json` carries its own id is keyed by it**
  (debug-captures plan, Q-I): `local-file:tour:<tourId>`
  (`tourIdFileKey`), read in `tour-session.ts` after the series id and
  before the content key. A tour of the tour kit's files alone had a key
  that every save changed (the fallback above), and with a walk-free save
  a recording tour's copies lose the walk that named them too. The id is
  minted once, at the open of a tour without one (`newTourId`, random so
  two tours made from the same starter file never share one), and every
  save writes it: from the first save on, every copy has one key. A file
  without an id keeps its content key; the save that writes the id takes
  the draft to the id's key once (`editor-draft.ts` `landed`/`moved`,
  `creator-draft.ts` `follow`), and a download leaves the opened file's
  draft as it was. Named cost: the opened id-less file, opened again after
  that save, offers only what its draft held then.
  - **Two copies of one tour share one draft on one browser** (r901
    review #8): the id is the tour's, not the file's, so every file that
    carries it - a duplicated template, a co-author's copy, a backup next
    to the working file - opens under the same key and offers the same
    draft. The draft is offered against the open manifest (only what it
    does not already carry), never applied silently, so an edit made in
    one copy can be offered in the other; nothing is lost, but a creator
    who keeps two copies apart on one browser sees both copies' work.
    Filed for a decision if it bites (the debug-captures plan's
    follow-ups).
  - **One gap until K2:** a Finish drops `manifest.json` (the rewritten
    files would no longer match it), so the FINISHED zip opened from a
    file is keyed by content, and the draft made under the series key is
    not offered for it. K2's signed export writes the manifest again and
    closes the gap; until then this is one lost reattachment per Finish of
    a listed tour, and no listed tours exist outside the test fixtures.
- **Every other tour keeps the content key.** `manifest.json` and
  `manifest.sig.json` are among the tour kit's own files (a Finish drops
  them, K1), so the content key does not move when they come or go.
  - a hand-built tour (nothing but the tour kit's files) falls back to
    every entry, so a Finish still changes its key;
  - two tours built from the SAME recording on one device share a draft
    namespace. The draft is offered against the open manifest (only
    objects it does not already carry), never applied silently.
  - two tours that claim the same series id share one too; a forged
    claim is local (this device's own drafts) and tier 1 still has to pass.
- No cache entry: a file is already on the device (saved tours are K3).
- The Drive replace step reads `hostedFileName()`, which for a file is the
  file's own name; `isDriveUrl` is false for a `local-file:` key, so the
  finish step offers the plain download.

## Tests

`tour-file-key.test.ts`: the key's shape and prefix, order and folder
entries not mattering, any changed CRC, size, name or file count changing
the key, and a property that two lists differing only in size never share
a key (over names the key reads: a lone macOS metadata file such as `._`
is left out, so its size cannot reach the key, which a named test pins);
stable across a Finish (a new `tour.json`, a level and photos) and
a re-zip into a folder, photo positions added flat and inside a folder (a
look-alike folder still counts), a Finder re-zip (wrapping folder plus `__MACOSX/`
and `._` files) keeping the key, two recordings still apart, and the fallback for a
tour of only the tour kit's files (K0 milestone review R7); the id key's
shape apart from the other two, and a property that minted ids are
distinct and follow the manifest's id rule. The id key read from a file:
`tour-session.test.ts` (`openTourFile`); the series key winning over it:
`tour-integrity.test.ts`.
