# flight-replan.ts

The flight's replans: when the target or the landing altitude changes
mid-flight, the flight is replanned from the camera's current state, with
no jump and no kink.

It builds on `flight-path.ts`.

## Purpose

At the press, the flight's target and landing are often not final:

- the device's fix arrives after the press (DEC-CF-4b holds the flight
  above about 2,000 km until then);
- the landing rises once the target's height tile loads;
- a link can name a new place.

A replan that jumped or bent with a kink would be exactly the "odd
transition" the owner reported.

## Public API

- `FLIGHT_REPLAN`: `joinMs` 1,500, `clearanceM` (`GLOBE_FLIGHT.clearanceM`,
  100 since round 4, DEC-R4-1; 300 before), `minDurationMs`
  2,000, `maxDurationMs` 60,000 (one replanned path's length, as DEC-CF-5's
  cap),
  `clearanceRounds` 6, `clearanceSamples` 960 (at 240 a ridge 2 km wide
  was cleared by 275 m, not 300).
- `Flight` is `{ ellipsoid, path, startedAtMs, endsAtMs, join }`.
  - A replanned flight answers from its replan on and keeps no history: the
    old flight is never evaluated again.
  - `join` is the velocity correction of its replan, or null.
- `FlightJoin` (module-internal, the type of `Flight.join`) is `{ atMs,
spanMs, lnAltitudePerMs, floorM, axis, radiansPerMs }`.
- `startFlight(ellipsoid, start, target, options, atMs)` creates a flight
  whose path time 0 is at the clock time `atMs`. RangeError for a time that
  is not finite.
- `retargetFlight(flight, atMs, target, options)` returns the flight
  replanned at `atMs`.
  - It starts from the camera as it is: its direction, its heading (towards
    its view's centre), its distance, pitch and tilt.
  - It starts at the camera's speed, measured by a difference over
    `differenceWindow` (see "Velocities" below).
  - Its timing is described under "How it works". Its options are a
    flight's without those it computes itself (`ReplanOptions`): the
    duration and the ramp follow from the camera's speed, which is the
    start speed, and the timing says whether it brakes. A caller's own
    duration flew a cruise its ramp was not sized for (4 s where the
    replan's own was 8 s). One of these passed past the type is dropped
    before any planning, the probe included (it threw for a value
    `planFlight` refuses). The others (`settleFactor`, `viewLandingM`, the
    beta and landing angle, `groundM`) are honoured; `settleLength` is
    honoured for a new place; for the same destination the old flight's
    settle is kept (at most the new path's length).
  - At or after the flight's end it starts from rest without a join.
    A second replan at that same instant replaces a flight that has just
    begun, so it has a join.
  - RangeError for a time that is not finite, or one before the flight
    began.
- `flightFrameAt(flight, nowMs)` gives the frame with the join applied. The
  end is decided by the flight's own end time.
- `flightCameraAt(flight, nowMs)` gives `obliqueCamera` on that frame, with
  the path's start tilt.
- `clearedLandingM(ellipsoid, start, target, options, groundAt)` returns the
  least landing at which the camera's flight stays `clearanceM` over
  `groundAt`.
  - `groundAt` gives the ground's height under a direction, or null where
    it is unknown; unknown ground is ignored.
  - It only counts samples the landing can move (see "How it works").

## How it works

### The join (DEC-CF-1b's Hermite join, as built)

The new path's first velocity differs from the camera's. The join adds the
difference back and lets it die out over `spanMs`, which is `joinMs` or the
new flight's length if that is shorter:

- d(t) = dv x phi(t), with phi(x) = x (1 - x/T)^3.
- phi(0) = 0 and phi'(0) = 1, so the velocity is continuous at the replan.
- phi(T) = phi'(T) = phi''(T) = 0, so the position, the velocity and the
  acceleration are continuous at the join's end.

The join moves the CAMERA, not the view:

- The ground part of dv is a rotation about an axis through the Earth's
  centre.
- The radial part is a rate of change of the altitude's logarithm.
- The radial part never takes the camera below `floorM` (unless the path
  itself is lower there): the new landing, or a lower bound on the lowest
  the old flight could reach, whichever is lower (`joinFloorM`). That
  bound is the old landing, the old path's start (a climb from a landed
  camera starts below both landings; a start before the replan can only
  lower the floor) and, while the old join lasts, its own floor (a
  landing raised late in the descent leaves the camera under the new
  landing, its join still carrying the old descent). Each is
  measured over the new path's surface. With the camera under the two
  landings alone, the floor held it at the new path's own altitude and
  removed the join's whole radial correction: the camera's velocity
  jumped by 12 % in a climb and stopped a descent dead (up to 70 % over
  the chained-replan property). A
  replan in the last few percent of a flight (shares 0.97-0.995), to a
  place 100 m to 10 km away, carried the old descent into a nearly level
  path and went up to 0.65 m under a 1 km landing and 1.8 m under a 5 km
  one (a property counterexample, 2026-10-08; measured densely since).
  The floor bends the velocity only where it would otherwise go under.
  Its first version, the lower of the altitude at the replan and the new
  landing, stopped a climb replan's descent dead (a landing raised over
  the camera: radial velocity -0.457 to 0 m/ms); between the two landings
  it never acts on a climb.
- The view is then built from the moved camera with `viewFromCamera`.
- Moving the view instead, and placing the camera behind it at the corrected
  altitude, slid the camera sideways (found while building CF3).

Its size follows the velocity MISMATCH. That is small in the design's own
replans: a slow hold that becomes a fast flight, or the same course with a
new landing. The first CF2 cross-faded the two flights, so its error grew
with how far they drifted apart, and it dipped the speed 14-26 % when a fix
arrived during the hold.

### The timing

Implemented in `replanTiming`:

- **The cruise** runs at the larger of the OLD flight's cruise and a fresh
  flight's cruise from here, (L + settle) / the default duration.
  - So a replan that changes nothing changes nothing.
  - And a replan out of the hold's slow cruise flies on at a normal pace.
    Copying the instant speed instead crawled at 0.16 e-folds per second,
    about a minute from 8,500 km.
- **The ramp** to that cruise:
  - while the old flight is still ramping to the same cruise, out of its
    join, it continues exactly the old ramp's tail (`rampMs`,
    `rampFromShare`), unless the duration is clamped. In a join the
    camera's speed carries the join's correction too, a gap the tail is
    not sized for: a replan in a ramp's last millisecond ramped a gap of
    several percent in what was left of it, and the camera's velocity
    jumped by up to 6.8 % over a 2 us step. A replanned flight's ramp (at
    most `FLIGHT_PATH.rampMs`) always ends inside its join (`joinMs`), so
    today only a first flight's ramp is continued: a replan that changes
    nothing in a replanned flight's ramp ramps the gap afresh;
  - otherwise it lasts the speed gap's share of `FLIGHT_PATH.rampMs`, and
    is none when the speeds already match;
  - when the duration is clamped (below), the clamp changes the cruise
    the clock flies, so the ramp is sized again, as the gap's share, for
    that cruise (`clampedTiming`, a short fixed point: the cruise depends on
    the ramp). Sized for the cruise before the clamp, a short path back
    behind the camera, raised to `minDurationMs`, ramped to a cruise 26 %
    slower in 0.15 ms: a 24 % jump in the camera's speed (a property
    counterexample, pinned in `flight-replan.test.ts`).
- **The duration** is clamped to `minDurationMs`-`maxDurationMs` when
  cruising. When a repeated landing has zero path length and both cruise
  speeds are zero, the stationary flight takes `minDurationMs` (2,000 ms).
  As for a cruise to the same destination, the replan passes the settle
  length to the planner. Here it is zero.
- **The same destination** (the old target within one landing; a new
  landing at most) keeps the old settle's length (`settleLength`), so the
  settle starts where the old one would have (a shorter settle
  recomputed from the shorter path moved the flight by up to 12 %
  between 8.8 and 11.6 s).
- **In the old flight's settle towards the same destination**, or when the
  path is too short for a cruise, the new path brakes on from the camera's
  speed (`brake`, a cubic Hermite) over 2L / s0. A NEW place reached from
  an old settle (a fix late in the hold) flies a normal cruise instead
  (braking crawled for up to 60 s).
  - A cruise there re-accelerated and settled a second time.
  - Its join could outlive the flight and dip up to 1.6 % below the landing.
- **Velocities** come from differences with a step that is small against
  the time each flight has left. A 1 ms difference misread the hard
  braking of a replan in a flight's last milliseconds by about 5 %.
  - On the old flight the difference looks back (`differenceWindow`),
    except at a replanned flight's own start: it keeps no history, so
    before its start it answers its first frame at rest, and two replans
    in one frame read a speed of 0 and stopped the camera dead. There it
    looks forward. A flight from rest (no join) looks back.
  - The join's two velocities are second-order one-sided differences
    (`velocityAtEnd`, over the step's ends and its middle). A plain
    difference reads the mean velocity over its step, off by half the step
    times the acceleration, and the join carried that error over: 2.2 %
    at a replan 44 ms into a ramp from rest, 4.8 % at 20 ms.
  - The camera's speed (`speedAt`, the new path's start speed) is still
    a plain difference: an error there changes the join's size, not the
    velocity's continuity, since the join takes up the difference.

### The clearance

`clearedLandingM` raises the landing by the worst shortfall under the camera,
divided by how much the camera there rises with the landing.

- That rise is measured with a second plan 1 m higher.
- Samples that the landing moves by less than half a metre per metre are
  not counted: they are out of its reach. 0.05 was tried first (a start
  already too low over a plateau was added again every round); on the
  travel curve a landing scales the whole descent a little, and at 0.05
  ground under the early path read as a shortfall over a small sensitivity
  (a 9,800 m ridge under a 10 km start raised a 2 km landing to 6,020 m, a
  level pan over a 1.8 km plateau to 3,752 m). A window on the final
  approach instead (the dive's own track) missed ridges just before the
  dive and left the camera 4-19 m inside them.
- Measured (at the 300 m clearance, before round 4): a ridge 100 m under
  the planned path, anywhere from 5 to 40 km
  out of the landing point, from a 5 or 10 km start, is cleared by at least
  280 m; the 10 km start over a ridge under itself gets 2,100 m; a level
  pan over the plateau gets the 2,205 m that lifts its second half (the
  part the landing governs) clear.
- The join's floor (above) may lie below the new path, down to the old
  path's start in a climb from a landed camera: a height the camera held
  and the old flight cleared. Nothing checks a join against the ground
  under it; `clearedLandingM` clears paths.
- Known gaps, to settle before it is wired: ridges that straddle the 0.5
  cut are partly cleared (200 m from a 10 km start 70 km out; 246-279 m
  elsewhere), and ground under the first stretch of a low start gets no
  raise (43-96 m of clearance); a call takes 6-16 ms warm on a desktop, so
  it must not run inside a frame on a phone.

## Invariants

Each one is tested.

- A replan starts exactly at the camera's frame.
- The camera's velocity is continuous at the replan and where its join
  ends.
  - The property test covers random flights at any moment, from the press
    to after the landing.
  - It uses one-sided differences over a step small against the join and
    the time left, and allows the positions' float64 resolution over that
    step (near the landing the camera is all but at rest, and 1e-9 m over
    1e-4 ms read as a 33 % jump of nothing).
  - The POSITION is held continuous by its own bound, 1e-7 m
    (`POSITION_GAP_M`): the rounding of a rebuilt position stayed under
    20 nm over 160,000 random chains. While the differences still ran from
    one flight to the other, a jump of d read as a velocity of d / step,
    and the velocity check found the travel
    curve's level pan holding the landing's altitude from its first
    instant (`flight-travel.ts.md`): a replan in a flight's last fraction
    of a millisecond, within 1e-9 of its landing (the same course, the
    landing unchanged or nearly), moved the camera by up to 1e-9 of its
    altitude at once, 2e-5 m at 20 km, read as 0.095 m/ms against a camera
    all but at rest (seed 100066; about 8 seeds in 1,000, every one in the
    last 0.3 ms with equal landings, which fast-check draws at the bounds).
    The pan now starts at the camera's altitude. The counterexample is
    pinned in `flight-replan.test.ts` (red before the fix with the
    property's own numbers).
  - Still open after that fix, found by a sweep that draws the last 1.5 ms
    on purpose (6 of 40,000 draws there, 3 of them at the float64 noise
    level; 1 of 120,000 over the property's own generator, also noise): a
    replan of the same course with 1-1.5 ms left brakes
    over about 1 ms, and its path's own start pitch (45.06-45.24 against
    the camera's 45) blends out over a fifth of that, so the camera swings
    round its view faster than the join, also about 1 ms long, absorbs; at
    a 1 km landing the join's floor also stops its correction (0.077 m/ms
    against a bound of 0.0038).
  - Each side's velocity is read wholly on its own flight
    (`velocitiesAcross`). A replan rebuilds the camera from a rounded
    position, and replans at one moment add those roundings up: read from
    one flight to the other, a gap of a few nanometres over the 1e-6 ms step
    at a landing was a jump, and no allowance per flight bounded it.
  - The allowance is 8 units (the camera's radius times `Number.EPSILON`,
    over the step) for the four positions read. The measured chains,
    half replanned at the landing itself, needed under 6 units.
    At the landing the allowance is about 10 m/s. Only the first replan
    at that instant starts from rest without a join. Giving it a start
    speed of 1e-6 per ms still turns the properties red.
  - A camera slower than 1 cm/s counts as resting (`RESTING_M_PER_MS`).
- The velocity is also continuous across chains of two or three replans
  (a fix and then its landing, a landing raised twice), each at a random
  moment of the flight before it, of its join or of its ramp, after a
  first flight of 4, 15 or 40 s (the chained-replan property). The same
  property holds the camera above the first flight's start and every
  landing of the chain, as the single replan's does for its two.
  - It allows the single replan's 5 % of the speed (`JUMP_SHARE`), over
    the single replan's step, taken on the flight the step reads before
    the replan (the last one begun before it). The step covers at most a
    tenth of the elapsed time on that flight when positive, and at most
    0.05 ms on a braking path. Both caps keep acceleration within the
    step from reading as a jump. It is also small against the time left and
    the time since the camera was last at rest (the first flight's start,
    or that of the last flight replanned after a landing: from rest the
    camera gathers its speed from nothing). The same bound holds over each
    of 0.05, 0.01 and 0.002 ms below the step (`FINER_STEPS_MS`): a ramp's
    last microseconds and a velocity matched as a mean over 1 ms showed
    only there.
  - Measured before the two step caps over 2,000 chains for each first
    duration, drawn as the property draws them (about 4,900 replans each,
    4,350 to 4,660 of them where the float64 resolution is under 1 % of
    the speed): at most 0.82 % over the property's step (a 4 s
    first flight; 0.80 % for 15 s, 0.65 % for 40 s) and at most 0.70 % over
    0.05-0.002 ms, none over the bound. Before the fixes above: up to 176 %
    at the same moment, 115 % under a raised landing, 6.8 % at a ramp's
    end, 2.2 % in a ramp from rest.
- The view keeps turning across a replan (its turn rate within 20 %): the
  pitch blends the start's offset from the law, not the law itself
  (every replan froze the turn).
- The join ends without a jump in the acceleration, and never outlives its
  flight (both killed their mutants), and never takes the camera below its
  landing (a nearly level replan low down, swept over three shifts and
  three moments, sampled 3,000 times; red before the floor).
- **A replan to the same target and landing leaves the flight unchanged**
  at every moment, sampled every 350 ms and in the last moments: within 5 %
  of the altitude, and ending within 3 %.
- **The "never stops" criterion holds across the replans the design
  makes** (10, 60 and 120 Hz, all three tolerances):
  - a nearby new place (95 and 690 km) while above the band;
  - a new landing, raised or lowered, at any altitude.
  - The fix during the hold, at any distance, is in `pin-flight.test.ts`.
- A replan lands exactly at its new target and altitude, and never goes
  below the lowest of its start and its landings (to rounding: the worst
  over 3,000 random replans was 1.9e-12).
- A replan made while the camera is slow cruises like a fresh flight, and
  a new place reached from an old settle (9, 12, 14 s into a hold) takes
  under 1.5 x a fresh flight's time.
- `clearedLandingM` raises a landing over a 3,000 m ring until the approach
  clears it, and leaves alone a plateau that only the start sits on.

## The documented limit

A new place low down, or far away (a course reversal), can only come from a
new link mid-flight. The design's own fix comes during the hold.

- A moderate turn dips but never stalls (below half its median). Measured
  on the travel curve (2026-10-08), the lowest speed over the median, from
  a New York to Bern flight: Zurich 1.00 from 618 km, 0.86 from 87 km, 0.60
  from 9.3 km; Rome 0.98 from 618 km, 0.56 from 87 km. (On the van Wijk
  path: 0.79 for Zurich from 79 km, 0.81 for Rome from 609 km.)
- A REVERSAL passes through a near-stop: Rome from 9.3 km drops to 0.10 of
  the median. It no longer climbs (the travel curve pans at its altitude;
  van Wijk dropped to 0.03 and climbed to 345 km). Any velocity correction
  must pass through zero to reverse.
- All of them land exactly.
- The filed follow-up is a turn at a constant speed, should such replans
  become part of the design.

## Tests

- `flight-replan.test.ts`, with the property counterexamples pinned as
  their own cases (seed 100066: a replan in the last fraction of a
  millisecond; seed 1961166047: a short path whose duration was raised,
  with its ramp sized for the cruise it flies), and the chained replans
  the chained-replan property and its step sweep found, each measured over
  steps from 1 ms down to 2 us: two replans at the same moment, a replan
  during a climb from below both landings, one in the join of a raised
  landing (each of these two also with the ground revised at each replan:
  the climb binds on the old start, the raised landing on the old join's
  floor and, through the raise's own floor, on the old landing, so a
  term measured over the wrong surface fails one of them), one at the end
  of a replanned flight's ramp, one early in a ramp from rest, and one
  inside the ramp and join of seed 1961166047's clamped flight (from
  0.25 ms down: over 1 ms the join's own acceleration, the camera
  bottoming out of the old descent, reads as 5.7 %, and over 1 ms the
  replan is held to that baseline); and a replan takes none of the
  options it computes itself from its caller (its duration, start speed,
  ramp and whether it brakes), by its type and past it.
- `flight-replan.property.test.ts` covers the stationary repeat landing
  and pins both chains where the measuring step included too much acceleration.

## The target's ground

- A path flies over its own ellipsoid, lifted to its target's ground
  (`flight-path.ts`): the frames, the cameras and the join are built on
  `path.ellipsoid`, never on `Flight.ellipsoid` (the caller's, which each
  replan starts from).
- `retargetFlight` keeps the flight's `groundM` unless its caller names
  one (`keptByReplan`, with the beta and the landing angle): a landing
  raise keeps the ground; a revised ground (`pinGround`) or a new target
  names its own.
- The join's floor measures the old flight's altitudes (its landing, its
  start, its join's floor) over the new surface (plus `old.groundM -
new.groundM`): a revised ground moves the surface the altitudes are
  measured from.
- `clearedLandingM` compares the ground (over the caller's ellipsoid) with
  the camera's height over the path's surface plus the path's ground.
