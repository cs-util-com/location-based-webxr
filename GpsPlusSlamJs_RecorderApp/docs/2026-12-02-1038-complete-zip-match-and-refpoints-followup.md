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

## refPoints/ and the in-place append

- `filterContributorsForExistingZip` in `src/recording/complete-zip.ts` keeps only the zip's own `sparse/`.
- `refPoints/` is written again from the scenario's shared ref points with this session's observations. A ref point observed after the zip's last sync, or renamed to a name of another length, changes the entry's size, and the append falls back to the full rebuild.
- A rename to a name of the same length keeps the entry's size. The append then takes the entry as present, so the zip keeps the old name; only a content check could see it.
- That keeps the newer data, but it costs the rebuild's space (3x instead of 2x of the zip size) exactly for a killed recording.
- Options to weigh:
  - write a changed `refPoints/` entry as a new entry and leave the old one, if readers take the last entry of a name (they do not today);
  - keep the recorded `refPoints/` like `sparse/` and lose the late observations (not wanted while the browser copy is the newer one);
  - measure first how often a killed recording has refPoints changes after its last sync.
