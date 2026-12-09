# gps-extent-tracker.ts

## Purpose

One-line: the GPS EXTENT of a session so far - the largest horizontal
distance between two of its device fixes, bounded by how far the device
itself moved between those fixes when their odometry is given - kept up to
date incrementally as the store's GPS list grows.

An alignment's yaw is unobservable until its fixes span a baseline, and the
fix COUNT does not say whether they do (a phone standing still for a minute
has sixty fixes). The extent does. The QR mint reads it as the maturity floor
of the alignment a code is composed through (`../ar/qr/qr-mint-alignment-tracker.ts`,
40 m, the shared `alignment-maturity.ts`) and as the uncertain-heading marker
of a minted level (`../ar/qr/qr-mint-level.ts`). The GPS anchor's
`'mature-alignment'` start-up and the Tour Viewer's authoring settle read it
for the same floor (D33).

Why the odometry bound: the GPS extent alone counts a jump of the first fix
as walked metres. A first fix 45 m off the true spot reads as 45 m of
extent with the device standing still, so the floor passed and the
alignment was fixed with a yaw of pure noise. The odometry of the same
fixes (where SLAM put the device at each fix) cannot be moved by a GPS
error, so the extent fed to the floor is the SMALLER of the two: a session
is mature only when the fixes AND the device both span the floor.

Why the extent of the odometry and not its path length: walking in a
circle or back and forth adds path but no baseline, and a baseline is what
makes the yaw observable. The extent is the same measure on both sides, so
the two numbers are comparable.

Why the floor stays at 40 m: the floor was measured on simulated walks that
bin by the GPS extent noise included. On a real walk the device extent and
the GPS extent of the same fixes differ by that noise share (3-5 m at 5 m
accuracy), well inside the swept range where 40 m and 80 m gave the same
positions; it only differs a lot when the GPS jumps, which is the case this
bound removes.

## Public API

- `createGpsExtentTracker(): GpsExtentTracker`
- `tracker.update(points, odometry?, odometryFrame?): number` - the extent
  (m) of `points`, folding only the fixes added since the last call.
  - `points` are store `GpsPoint`s, or anything with `id`, `timestamp`,
    `coordinates` (NUE metres, x north, y up, z east) and an optional
    `source`.
  - `odometry` (optional) is index-parallel to `points`: the device
    position at each fix (the store's raw `odometryPositions`, NUE
    metres). Given, the result is the smaller of the GPS extent and the
    extent of the device fixes' odometry. Absent, it is the GPS extent
    alone (the measurement sweeps that set the floor).
  - Pass `odometry` on every call of one tracker or on none: a fix folded
    without it never gets its odometry folded later.
  - `odometryFrame` is the store's frame-move count
    (`selectOdometryFrameMoves`); see "Within one frame" below.
- `tracker.updateFromState(state): number` - `update` with the store's
  device fixes, raw stored odometry and frame-move count: the maturity
  extent every app reads (the AR parent target, the Recorder's QR mint, the
  Tour Viewer's picks, settle marker, capture pick tracker and `?debug=1`
  GPS line).
- `GpsExtentPoint` - that input shape. Each odometry entry is an
  `ArrayLike<number>` (north at 0, east at 2).

## Invariants & assumptions

- **Horizontal only.** Height is no baseline for yaw.
- **Bounded by the device.** With odometry the result never exceeds either
  extent (property test).
- **Within one frame.** A frame move (a tracking restart, a loop closure, a
  relocalization, the reference-space reset) leaves the stored odometry in
  the old frame while new poses come in the new one, so a distance across
  the move is no walk (`segmenting-actions.ts.md`). On a change of
  `odometryFrame` the odometry extent starts over, and the result keeps the
  largest extent within one frame: a move delays maturity, never grants it
  (unit and property test). Fixes stored before the move but first folded
  after it count with the new frame, and two moves between two folds join
  the frames in between into one; a caller that updates on every store
  change has neither. The AR parent target does so until it is mature; the
  other callers fold when they read (a photo's pick, a code's mint, the
  Tour Viewer's entry), where a fold that spans a move is rare and only
  delays or hastens maturity by the fixes in between. A tracker created
  after earlier moves folds the fixes already stored as one frame. The
  clean long-term fix is the GPS count at each frame move, kept in the
  store, so a late fold splits the fixes at the moves themselves.
- **Frequent frame moves delay maturity for good.** Maturity needs 40 m
  within one frame, so a walk whose frame moves come more often than every
  40 m of walking never matures (the follow phase does not end, picks stay
  immature). Not measured on recordings.
- **Raw odometry, not revisit-corrected.** The fold is incremental, and a
  revisit correction rewrites the corrected poses of the past, which a
  fold never revisits; the raw array only grows within a frame, so the
  folded extent stays exact. The Tour Viewer's walked distance
  (`walked-distance-tracker.ts`) folds the corrected poses, so it keeps
  each step as corrected when it was folded.
- **Odometry of device fixes only, bad entries skipped.** A synthetic fix's
  odometry is not folded; a missing entry, or one with a non-finite north
  or east, is skipped like a bad fix. An odometry list shorter than the GPS
  list (none yet) gives a device extent of 0: never mature on GPS alone.
- **Device fixes only.** A synthetic QR vote (`source: 'synthetic-qr'`) is a
  re-projection of an older code's anchor, not a walk; an unrecognised stamp
  is never rounded to device (`gpsPointSourceOf`). The same rule as the
  session metadata's coverage index.
- **Noise included.** At 5 m GPS accuracy a phone standing still spans 3-5 m
  of GPS extent (`qr-anchor-mint.start-at-code.test.ts` pins that the
  tracker's GPS-only extent and the fixture's own agree to 1 cm). With
  odometry the device extent bounds it, so the shipped value reads lower
  on a short walk. The start-at-code `extent` sweep bins the bounded value
  the mint gets: under the 10 m uncertain-heading marker it marks 78 % of
  360 short-walk codes against 74 % on the GPS-only extent, and the
  unmarked codes keep a heading p50/p90 of 3.4/8 degrees either way, so the
  marker still holds at 10 m and only marks a few more codes.
- **A new list starts over.** The store's list is append-only within one
  store; a list shorter than the last one, or whose first fix has another
  `id` or `timestamp`, is a new list (a Start Recording store swap, a
  tracking restart) and is folded from scratch.
- **Defensive:** a fix with a non-finite north or east coordinate is skipped,
  so one bad point cannot turn the extent into NaN for the rest of the
  session; a fix without `coordinates` at all is skipped too, never thrown
  on (the Tour Viewer folds the extent inside a store listener).
- **Cost:** O(n) per new fix (it is compared with every earlier device fix),
  so O(n^2) over a session: about 26 million distance computations over a
  two-hour recording at 1 Hz, spread over those two hours.

## Examples

```ts
const extent = createGpsExtentTracker();
// on every read of the alignment:
const gpsExtentM = extent.updateFromState(store.getState());
```

## Tests

- `gps-extent-tracker.test.ts` - horizontal distance with height ignored,
  device-only, incremental folding, starting over on a shrunk or replaced
  list, a non-finite coordinate skipped, a fix without coordinates skipped;
  with odometry, the smaller of the two extents; odometry of device fixes
  only, bad positions skipped; no odometry distance across a frame move;
  the earlier list's odometry extent dropped on a new list.
- `gps-extent-tracker.property.test.ts` - equals the brute-force extent after
  every growing prefix of random lists with synthetic points mixed in; with
  odometry, equals the smaller of the two brute-force extents; with a frame
  move before each call, the odometry extent is the largest within a frame.
- Callers: `../ar/ar-parent-target.test.ts` (not mature on a far first fix
  while the device moved under 10 m; not mature on odometry that spans the
  floor only across a frame move, nor on two moves between two reads; a
  property over odometry inside 20 m). `../ar/qr/qr-anchor-mint.start-at-code.test.ts`
  and the Tour Viewer's settle sweeps feed the shipped mint and settle
  through `updateFromState`.
