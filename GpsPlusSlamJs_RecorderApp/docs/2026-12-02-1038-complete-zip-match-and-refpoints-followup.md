# Complete zip: match ranking and refPoints follow-up

Two improvements found while hardening the in-place append of a picked zip. Neither loses data today; both cost space or invite drift.

## One "is this match better" rule

- Three predicates rank zip matches:
  - `isBetterZipMatch` in `src/recording/match-picked-zips.ts`;
  - `isStrictlyBetterMatch` in `src/recording/unfinished-sheet-actions.ts`;
  - `isBetterCardMatch` in `src/state/unfinished-sheet-slice.ts`.
- They agree today because a full `complete` match always has `filesFound === filesChecked` and an end-marker-only one has one file fewer, so a plain `filesFound` comparison orders them like the explicit `endMarkerOnly` branch.
- A new kind of `complete` match would need the same edit in all three.
- Proposal:
  - one exported ranking function (evidence first, then the writable-handle preference as a tie-break) in one module;
  - the three call sites use it;
  - one table test over the match kinds.
- Ties: the slice lets a match of equal evidence replace the earlier one, so a rescan refreshes the size (test "lets an equal match replace the earlier one, so a rescan refreshes the size"). A different zip of equal evidence also replaces it; the shared rule should decide whether that is wanted.
- A finished scan does not go through this ranking: it sets the match of every session it compared to this scan's result, also a worse one or none, so the ranking only orders matches within one scan and the single-card matches.
- Within one scan the two predicates do different jobs. The slice's `isBetterCardMatch` keeps a new match only when it is at least as good, for every match. `recordCardMatch` applies `isStrictlyBetterMatch` before it, and only when the new outcome has no writable handle while the card already keeps one: then an equal outcome is refused, so the kept handle is not dropped for a match it cannot write to. The kept handle changes only when the card's match changes. A shared rule must keep both conditions, or the kept handle differs from today's.

## refPoints/ and the in-place append

- `filterContributorsForExistingZip` in `src/recording/complete-zip.ts` keeps only the zip's own `sparse/`.
- `refPoints/` is written again from the scenario's shared ref points with this session's observations. A ref point observed after the zip's last sync, or renamed to a name of another UTF-8 byte length, changes the entry's size, and the append falls back to the full rebuild.
- A rename to a name of the same UTF-8 byte length keeps the entry's size (the JSON writer does not escape non-ASCII, so `ab` to `é` keeps 2 bytes, though the character count changes). The append then takes the entry as present, so the zip keeps the old name; only a content check could see it.
- That keeps the newer data, but it costs the rebuild's space (3x instead of 2x of the zip size) exactly for a killed recording.
- Options to weigh:
  - write a changed `refPoints/` entry as a new entry and leave the old one, if readers take the last entry of a name (they do not today);
  - keep the recorded `refPoints/` like `sparse/` and lose the late observations (not wanted while the browser copy is the newer one);
  - measure first how often a killed recording has refPoints changes after its last sync.

## A test for the kept handle after a scan that found no zips

- A finished scan that found no zips settles the compared cards to `none` in the slice (tested in `unfinished-sheet-slice.test.ts`), and `runMatch` drops their kept writable handles in the same step.
- The handle half has no test: "keeps matched writable handles aligned with the latest scan match across scans" in `unfinished-sheet-actions.test.ts` only scans folders that hold zips.
- Proposal: add a last step to that test that scans an empty folder and expects the card to show `none` and the next `complete(key, 'same-file')` to carry no `storedHandle`.
