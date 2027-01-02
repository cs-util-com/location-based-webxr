# visit-alignment-picks.ts

## Purpose

One-line: for the running authoring visit, the alignment each object, the
measured code and each sighting of the code in hand is settled through - the
FIRST MATURE alignment at or after its own moment (40 m of session GPS
extent), else the latest usable one.

Why: the settle used to compose every object through the visit's alignment
at its END, so a note placed early and walked away from inherited all the
SLAM drift after it: 8.4 m p50 at 500 m with 1 % and 1 degree per 100 m, 18 m
at 2 %; a stored code seen again at the end of an out-and-back put start
notes 11 m off; and the correction's bound, judged through the drifted end
alignment, refused correct codes on long meanders
(`visit-settle.left-behind.test.ts`). The store keeps only the current
alignment, so the picks are folded here while it evolves.

The rule is the framework's (`gps-plus-slam-app-framework/state/alignment-maturity`,
shared-helper rule: the Recorder's QR mint and the GPS anchor's `'mature-alignment'`
start-up fold the same pick). This module keys it by object, measurement and
sighting and keeps each event's time and walked distance; `visit-settle.ts` decides what to do
with them.

**Why a tracker and not the GPS anchor object** (D33 asked for "a new
start-up mode of the framework's GPS anchor so every entity uses one
mechanism"): the rule IS the anchor's - the same `MATURE_GPS_EXTENT_M` and
the same `openMatureAlignmentPick` / `advanceMatureAlignmentPick` that
`createGpsAnchor`'s `startup: 'mature-alignment'` folds - but an anchor is
one live object that moves a scene node from its own placement on, while
the settle needs, per visit, one pick per object, per measurement and per
sighting, read together at the visit's end and then thrown away, with the
sightings' times for "the sighting nearest each note". So the rule is
shared and applied through this per-visit tracker; no copy of it
lives here.

## Public API

- `SIGHTING_SPACING_MS = 1000` - sightings of one code within a second of the
  first of a run are one entry (the newest). Rests on: walking pace and 1 %
  drift, about 1 cm per second; it would matter only above tens of seconds.
  A run also ends when the walked distance changed since it began (a GPS
  fix moved it): an entry never claims a walked distance its merged
  sightings did not have (R3 of D33 picks by walked distance). The run is
  per code (M4 milestone review #6): a sighting merges with ITS code's
  latest entry, not only the very last one, so two codes seen in turn keep
  one entry per second each instead of one per detection.
- `createVisitAlignmentTracker(): VisitAlignmentTracker`
  - `noteAlignment(now)` - the alignment as it stands now
    (`{ alignmentMatrix, zero, gpsExtentM, alignmentInfo?, walkedM? }`,
    `PickedAlignmentMoment`, module-internal); every open pick follows it, a mature one
    stays. `alignmentInfo` (the mint gate's fix count and accuracy) travels
    with the pick, so a code re-minted through it records that alignment's
    quality block. `walkedM` is how far the author has walked in the visit
    (`walked-distance-tracker.ts`); each event noted after it is stamped
    with it.
  - `notePlacement(id, atMs)` - an object placed (re-opens it at the
    alignment last noted).
  - `noteMove(id, atMs): ParkedPick` - an object moved: its entry re-opens
    as for a placement, and the entry it had (or "none") is parked for an
    undo of the move. `restore()` puts it back in place of the move's,
    `forget()` drops it (the move can no longer be undone); each is
    harmless after the other and after a `reset`.
  - `noteStation(stationId, itemId)` - a station anchored at an item just
    placed: a copy of the item's entry under `stationKey(stationId)`
    (`station-key.ts`), which the item's later moves leave alone. Nothing
    for an item without an entry.
  - `noteMeasurement(atMs, levelId?)` - a code measured in this visit;
    with `levelId` it is also kept per code (`picks().measurements`, code
    book plan M4c-2), and `measurement` stays the latest one.
  - `noteSighting(sighting, atMs)` - a stable sighting of the code in hand.
  - `picks(): VisitAlignmentPicks` - copies: `objects` (by id),
    `measurement`, `sightings` (oldest first), each
    `{ atMs, walkedM?, alignment, alignmentInfo?, gpsExtentM? }` with
    `gpsExtentM` the session GPS extent of the alignment the pick froze at
    (the D31 marker of a code re-minted through it, R7), `alignment` null
    when no usable alignment was noted since, and `walkedM` the walked
    distance at the event's OWN moment (not at the alignment its pick froze
    at), absent when the caller never passed one. The settle reads it for
    "near a code event" (reviews R1 and R3 of D33).
  - `reset()` - a new visit.
  - `forgetCode(levelId)` - its printed size was adopted: its measurement
    pick goes (M5a milestone review #1), and its sightings stay, marked
    `otherSize: true` in `picks()`. They were solved at the old size, an
    error of about the size change times the camera's distance to the code
    (centimetres), so they still place the visit's objects - a pin moved
    through one settles through it - while the code is decided from none of
    them (the 2026-10-08 field test, F2; owner decision D-F2). A sighting
    after the adoption is unmarked.
- `picksHeldAt(then, now, through)` - `now`'s picks once a zip holds what was
  settled through `then`: an event `then` had (the same id or code and the
  same `atMs`) keeps the pick it had. A later one in the odometry frame of
  `then` goes through `through` (an alignment with its quality) and is marked
  `joinsZip`; one in another frame keeps its own pick, as `through` says
  nothing of it. Walked distances stay `now`'s. Pure.

## Invariants & assumptions

- **Caller order.** Each `note*` opens at the alignment last passed to
  `noteAlignment`, so the caller syncs first (`creator-setup.ts`'s
  `syncAlignmentPicks`, also run on every store change).
- **The measurement opens when the measure resolves, not at the tap.**
  `creator-setup.ts` notes it after the level's id is derived and the hosted
  zip is checked (milliseconds, at most seconds); `atMs` is the tap's, the
  opening alignment the one current then (accepted 2026-10-04: the pick is
  the first mature alignment at or after a moment a few seconds late).
- **Fallback.** A pick that never matures follows the alignment to the
  last usable one, which at the settle IS the end-of-visit alignment (the
  caller syncs once more before reading).
- **A parked entry still advances** on every `noteAlignment`: an item whose
  move was undone settles through the first mature alignment after its own
  placement, also when that alignment came while the move stood. `picks()`
  never lists a parked entry.
- **No persistence, no dispatch.** A replay re-solves the same alignments; a
  killed tab keeps the tap-time geo as before.
- **Nothing visible.** Only the settle reads the picks; previews stay rigid
  under the world group as placed.
- **Bounded enough.** One sighting entry per second of looking; an hour of
  looking is 3,600 small entries.
- **Each pick belongs to the odometry frame it was opened in**
  (`odometryFrame` of `noteAlignment`, the count of origin moves). A tracking
  reset gives the odometry a new origin, so the alignment of the new frame is
  no better version of an old pick: the pick stays as the last alignment of
  its own frame left it. `picks()` hands out each event's frame and the frame
  now, and the settle looks for a code event in the same frame only
  (`visit-settle.ts.md`). A caller that passes no frame has one.
- **No tracking restart or loop closure in the store.** The Tour Viewer
  neither dispatches `odometryTrackingRestarted` / `arLoopClosureDetected` nor
  wires the framework's live loop-closure handler. The session hook
  `onRestarted` is wired in `ar-mode.ts` only, and only tells the app (the
  mesh cursor clears its raw-WebXR grid): it drops the restart's payload, so
  no action can be built from it. Guarded by
  `visit-alignment-picks.no-segments.test.ts` (a source scan): a loop closure
  rewrites poses of a frame that goes on, which the walked distance here does
  not model.

## Examples

```ts
const picks = createVisitAlignmentTracker();
picks.noteAlignment({ alignmentMatrix, zero, gpsExtentM });
picks.notePlacement(pin.id, Date.now());
// ... at the visit's end:
planVisitSettle({ ...input, picks: picks.picks() });
picks.reset();
```

## Tests

- `visit-alignment-picks.test.ts` - frozen at the first mature alignment
  after the placement, or its own when already mature; follows to the latest
  usable alignment otherwise; a move re-opens; a move's replaced entry parked,
  advanced, put back (or none), dropped alone and gone with a reset; a placement before any
  alignment; one sighting per second of looking with its own time and pick;
  a run split where the walked distance changed;
  two codes never merged, and two codes seen in turn merged per code; the mint info and the GPS extent travel with
  their pick; each event
  stamped with the walked distance of its own moment; reset; copies; a property test against the search
  over the alignment history.
  A pick stands still once its odometry frame is over.
  `picksHeldAt`: earlier picks kept, later events through the end, those of
  another odometry frame through their own pick, nothing
  changed when nothing came since, and a property test over random visits
  split at a zip, held once and twice.
- `visit-settle.test.ts` ("each object at its own moment") and
  `visit-settle.left-behind.test.ts` (the shipped path at three sweep
  cells, and the `SHIPPED` sweep columns).
- `authoring-settle.test.ts` - the wiring through the real creator setup.
- `visit-alignment-picks.no-segments.test.ts` - no Tour Viewer source
  dispatches a tracking restart or loop closure or wires their hooks.
