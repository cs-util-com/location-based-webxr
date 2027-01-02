# creator-alignment-picks.ts

## Purpose

The running AR visit's per-moment alignments for the creator (owner
decision D33): each object placed or moved, the code measured and each
sighting of the code in hand is settled through the first mature alignment
after its own moment (`visit-alignment-picks.ts`), not the drifted end one.
Split out of `creator-setup.ts` unchanged. Once sightings are kept per
code, this is where they will live.

## Public API

- `wireCreatorAlignmentPicks({ arStore, codes, alignmentInfo }): CreatorAlignmentPicks`
  - `alignmentInfo()` - the mint gate's view of the alignment
    (`creator-setup.ts`'s `authorAlignmentInfo`), recorded with each
    alignment the picks see.
- `CreatorAlignmentPicks`:
  - `sync()` - hand the picks the alignment as it stands now, but only
    when the alignment, the zero or the fix count changed (references
    compared, so an unchanged store costs nothing). Called on every store
    change and before every noted moment.
  - `notePlaced(id)` - an object placed now.
  - `noteMoved(id): ParkedPick` - an object moved now; the pick it had is
    parked for an undo of the move (`visit-alignment-picks.ts` `noteMove`).
  - `noteStation(stationId, itemId)` - a station anchored at the item just
    placed: it settles at that moment, wherever the item goes later.
  - `setSighting(sighting)` - the visit's sighting of the code in hand
    changed: kept by `creator-codes.ts` and noted now.
  - `noteSighting(sighting)` - a stable sighting of a code NOT in hand
    (one measured in this visit, or a stored one; M4c-2): that code's
    event for the settle, never the code in hand's sighting.
  - `noteMeasurement(atMs, levelId)` - a code measured in this visit (its
    own pick per code since M4c-2), at the tap's
    moment (the caller syncs first, once the level's id has resolved).
  - `picks()` - the picks so far; `gpsExtent()` - the session's GPS
    extent bounded by the device's odometry extent (the picks mature at
    40 m; a re-minted code stores it with its alignment, so a later visit
    can tell how settled that alignment was).
  - `reset()` - a new visit's picks start empty.
  - `forgetCode(levelId)` - a size adoption: that code's measurement pick
    of this visit goes and its sightings are marked `otherSize` (kept for
    the objects, owner decision D-F2).

## Invariants & assumptions

- Nothing visible depends on the picks: the previews stay rigid as placed;
  only the settle at the visit's end (or at a Finish) reads them.
- Every noted moment syncs first, so a pick never opens at an alignment the
  tracker has not seen yet.
- The walked distance (R1, R3 of D33) is the device fixes' and odometry's,
  stamped on each alignment, and so is the odometry frame
  (`selectOdometryFrameMoves`): a move of the origin is noted even when no fix
  and no new alignment came with it.
- The extent reads the raw stored odometry within one odometry frame
  (`updateFromState`), the walked distance the revisit-corrected poses. Both
  are folded once per fix and never revisit a pose a later correction
  rewrites: the raw poses are never rewritten within a frame, so the extent
  folded from them stays exact, while the walked distance keeps each step
  as corrected when it was folded (`walked-distance-tracker.ts`).

## Tests

Composed, through `wireCreatorSetup`: `authoring-settle.test.ts` (each
object settled through its own moment's pick, the measured code's pick, the
end-alignment fallback; GPS fixes spread over 100 m with the device standing
still are not mature; a mature per-moment pick ties a pin to the stored code
beside it, which the immature path does not).
`creator-alignment-picks.test.ts`: `gpsExtent()` is the session GPS extent
bounded by the device's own movement. The tracker itself:
`visit-alignment-picks.test.ts`.
