# station-guide.ts

## Purpose

The visitor's stations in AR (tour kit plan K4, §4.2, K-D6, K-D9): runs the
station run from the visitor's position, points the wayfinding HUD at the
offered stations, writes the station line, offers the labelled "skip, I
can't get there" (§8 D5), and hands a found station to its story. Plans:
the visitor station content at radius plan
(M1: the present station).

## Public API

- `wireStationGuide(deps): StationGuide`
  - `tick()` - re-judge (a store change, a camera frame);
  - `codeLocked()` - a printed code locked: no arrival of its own (D16),
    only a re-judge now, since the lock improved the position;
  - `storyEnded(stationId)` - the story played to its end: the station is
    done;
  - `skipTapped(control?)` - a tap on the skip button or the story
    card's end control: the action the control carries (`data-action`,
    `data-station`, written with its label; `skipActionOf`), the skip
    button's when no control is given;
  - `rowTapped(stationId, tap)` - a tap on a row of the list
    (`WalkRowTap`: `skip`, `confirm`, `cancel`, `bring`, `choose`; M4);
  - `endSession()` - the HUD goes, the line hides; the progress stays, and
    a found station's story plays again on the next session's first tick
    with a position and the GPS zero;
  - `poseOf(stationId)` - the station's pose at the scene root (the
    distances and the HUD read it);
  - `figurePoseOf(stationId)` - where the stage stands a story's figure:
    the same pose once this AR entry's alignment was ready, null before
    (no heading yet; the stage waits, r881 re-review M-B).
- Deps: `dom` (`line`, `skip`, `end?`; the controls carry a `dataset`), `tour()` (stations, order, assets: the open tour's
  assets by id, anything with `has(id)`; a station's card picture counts
  only when the tour holds it, `stationHasCard`, so a storyless station
  with a held picture and no description stays found until its story's
  end rather than being done the moment it is found. Required, not
  optional: an omitted wiring would make every such station stepless
  again, and the compiler now refuses it),
  `placementAllowed()`, `zero()`, `visitor()` (`visitor-position.ts`),
  `codeLinedUp()` (a code's votes lined the alignment up, `tour-flow.ts`;
  the guide passes it to the framework's precision rule as `codeHold`, so
  it ends only on events: a veto, an odometry-frame change, leaving AR,
  another tour),
  `alignmentReady()` (the alignment may be judged on: tracking ready or a
  code, re-read each tick by the find, latched per AR entry by what needs
  a heading, `tour-flow.ts` `alignmentReady`), `trackingReady()` (the
  tracking report reads ready, `tour-flow.ts` `isPlacementReady`: it
  latches a heading, only while no code is lined up). No sensor input:
  the guide reads no compass, so nothing but the alignment confirms the
  radar's north,
  `startHud(getTargets)`, `now()`, `fixMaxAgeMs?` (default
  `FIX_MAX_AGE_MS`, 5 s), `guideStore?` (the page's store with the
  `visitorGuide` slice, `visitor-guide-slice.ts`: the present station is
  dispatched there; absent, none is judged), `walkStore?` (the page's store
  with the `visitorWalk` slice, `visitor-walk-slice.ts`: the walk lives
  there; absent, the guide makes an internal store of that slice alone, so
  it behaves the same without the page),
  `onFound(station)`, `onEndStory?(stationId)` (R9), `onVisitor?(nue)`, `onApproach?(station, distanceM,
activateM)` (each tick, each offered station with a distance: the
  prefetch), `onDone?(stationId)` (a story's end or a skip: the prefetch may
  release it), `onUndone?(stationId)` (M4: a station brought back after
  its skip settled - the prefetch reads it again; never for an undo inside
  the window, which the prefetch never heard of), `storyPlaying?()` (M4:
  the station whose story the panel plays, the one "End this story?"
  names), `storyChoosing?()` (the station whose picker shows, so the line
  says "Station found - choose a story." and its end control "Skip the
  stories"), `onUpcoming?(station)` (every render while the current
  station is found under a fixed order: the station that comes
  next, which the prefetch reads ahead, K4 review R5), `onGuide?(visitor, target)` (every render: the breadcrumbs'
  target, the station in focus with its arrival band as `stopM`; null when
  there is none, at a session end and with no run; the visitor is null
  until this AR entry's alignment was ready). `onVisitor` too is called
  only from that first readiness on.

## Invariants & assumptions

- **The walk lives in the page's store:** the run's
  statuses and skip clocks (`progress`), the last skip (`lastSkip`, was
  `undoable`), the line's note (`note`) and the skip button's ask
  (`quickArmedId`, was `skipArmedFor`) are `visitorWalk`; the run's rules
  are applied by its reducer (`station-run.ts` `applyWalkStep`).
  - **One batch per call, at its very end.** `tick`, `skipTapped` and
    `storyEnded` each queue their changes (`change`, `pendingWalk`) and
    dispatch them as one `walkBatched` when the outermost call ends
    (`inCall`) - after the tick's reads, its line and button, and its own
    presence and heading dispatches. A nested call (the page's subscriber
    ticking on a presence dispatch inside a tick, a story ended from a tap)
    adds to the same queue. A subscriber woken by the batch ticks a fresh
    call over the walk the batch left: it has nothing more to change
    unless the batch newly offered a station, which that call then judges
    in the same frame (the timing bullet below). So the guide never
    dispatches the walk mid-tick, and never per frame: a tick with no event
    (no find, no new focus, no settle) dispatches nothing.
  - **The guide's walk is the store's, read anew** (`walk`): the store's
    walk as it is now with the call's pending changes applied over it
    (`pendingWalk.reduce(visitorWalkReducer, store walk)`) - exactly what
    the store holds once the batch lands. No copy is kept, so a change
    another writer makes mid-call (from a callback) is in the guide's walk
    at once, and the guide never shows one walk while the store holds
    another.
  - **No walk is no run** (`liveRun`): a walk reset behind the guide's
    back leaves the tour with no run - nothing shown, nothing judged -
    until another tour. The guide does not start one again for the same
    tour (that would drop every station the visitor found or skipped), and
    no empty walk stands in (an empty offer reads as "Tour complete"). Each
    reader fetches the run anew rather than across a callback, so the
    run's view is never read with no walk. Nothing resets the walk behind
    the guide today: its own `guideTourChanged` is followed by the new
    tour's walk in the same call's batch. Should a read still meet no walk,
    it never throws out of the frame loop: the outermost guide call catches
    it, drops its changes, shows nothing and logs one error per guide
    (`station-guide.walk-store.test.ts`).
  - **The settle is an event:** once 6 s have passed since the last skip,
    the next render dispatches `skipSettled` (and the prefetch hears the
    skip's `onDone`); a find or another station done settles it at once,
    as before. The note's 6 s are read over `now` through the slice's
    `selectNote` (`noteText`), no timer; the button's undo through
    `selectUndoableSkip`. The settle and a tap on the undo the button
    showed act on the skip still unsettled (`unsettledSkip`), so a skip's
    `onDone` is held back and delivered by the same rule, once.
  - **Another tour:** `walkStarted` resets the walk (its last skip, note
    and ask with it); no tour, `walkCleared`. The guide slice's
    `guideTourChanged` resets the walk too, and is dispatched before the
    batch, so the new walk lands after it. A walk read back from the phone
    (`walk-keep.ts`) is in the store before the tour's first run: the run
    goes on with it, and a story its page's end cut short plays again
    (`replayFound` is set with every new run). Only a walk this guide ran is
    cleared, so one read back waits while the stations are held back.
  - **What stays in the closure, and why** (the Redux rule): the HUD
    handle (a resource); `last` and the pose cache (derived data, rebuilt
    every tick); `trackedHeading` / `headingReady` (a latch only the guide
    reads; its visible effect is the store's `headingPending`);
    `replayFound` and `presentByCode` (the guide's own bookkeeping of
    rules it alone applies); `runStations` (the identity that tells
    another tour); `tourChangePending` (one tick's note to its own end);
    `noGuessBackAtMs` (when the distance came back under the no-guess hold: its
    clock's own side, `walk-no-guess.ts`; the store holds `noGuess`);
    `runView` (a view of the run's
    calls over the walk for the tour's stations, no state of its own); the
    call's pending changes (one call's, gone at its end).
  - **The listeners stay callbacks**, each for its own reason (M1's
    guide-level differential checked each fired as before; it was deleted
    in M2's first commit, since M2 changes the guide's writes by design):
    - `onFound` and `onDone` fire once per transition, from its events
      (`onFound` again for a story the session's end cut short): they
      start and end a story and release the prefetch's media - players and
      fetched assets, resources the store must not hold - and a store
      subscriber would fire again on every re-entered dispatch.
    - `onUpcoming` fires on every render while a story plays under a fixed
      order, not once: the prefetch joins a request it has made
      already (`request`), so a repeat costs nothing, and the station it
      names is derived from the walk, no state of its own.
    - `onApproach` fires every tick with each offered station's distance:
      per-frame data from the measurement, which in the store would be a
      dispatch every frame (plan §4, store churn).
    - `onVisitor` hands the stage the camera position every tick with a
      heading: per-frame pose data the stage applies to its figure, a
      three.js object.
    - `onGuide` hands the breadcrumbs their visitor and target every
      render: per-frame data for a scene object, derived from the walk and
      the measurement.
    - `onEndStory` is a command, not state: the guide asks the story panel
      to stop a player only it holds, and the panel answers through
      `storyEnded`.
    - `startHud` creates a resource (the HUD, which the guide disposes)
      whose targets the HUD reads on its own frame (`hudTargets`), derived
      from the walk and the measurement.
  - **Timing under the page's subscription:** the walk's own batch wakes
    `ar-entry.ts`'s subscriber, which ticks the guide at once, so a
    station a find, skip or story's end newly offers (the next under a fixed
    order) is judged in the same frame rather than the next. The
    visitor sees the same; M1's guide-level differential compared the
    settled page under the subscription and every single call without it
    (deleted with the frozen copies at their end of life).

- **The wait for a heading is published** (D34): after each tick the guide
  sets the store's `headingPending` to `!headingReady && !run.isComplete()`
  (dispatched only on a change), false with no run, at no tour and at the
  session's end; `ar-entry.ts` turns it into the visitor's "walk a few
  steps" sentence.
- **One gate for found and presence** (visitor plan M1, §3): `judged` is
  the one function that says what a tick may judge - the measured best
  position's distances and its precision, or nothing (no position, no GPS
  zero, a precision that is `tooWeak`: GPS above the ceiling, or `'none'`). The run's `observe` and the present station
  both read only it, so a station is never found where presence would not
  count the visitor, nor present on a fix the arrival refused.
- **The present station** (`station-presence.ts`): every station of the
  tour is a candidate, with its judged bands (`judgedStationBands`) and the
  precision's margin (`takeoverMarginM`), whatever the order (V-D5).
  The guide dispatches `presenceJudged` only when `presenceAfter` differs
  from the store's answer, and only at the END of its tick (the store's
  subscriber ticks again, and finds nothing to change). No position (a
  tracking drop, a stale fix) holds it; `endSession` dispatches
  `presenceCleared`; a run replaced or dropped (another tour, none)
  dispatches `guideTourChanged` at the end of that tick, when anything was
  set - never the page's first run, so a "show all" set before the first
  tick stays (PR review S5). Nothing draws by it yet (M2).
- **Presence never outlives what judged it** (PR review S1, the H1
  lesson): a fix too weak to guide by is still handed to the reducer, which
  applies only the exit (`presentAfterWeakFix`: past the exit by its
  accuracy); and a station last judged on a code's position
  (`presentByCode`) is cleared on a tick whose judgement is null once the
  code is no longer lined up (a moved poster's veto indoors, where the
  ±40 m fix that follows is too weak to judge by and close enough to hold).

- **A run per open tour**, created once placement is allowed (a visitor's
  session with the scan gate passed or not required), kept across AR
  entries, replaced when the tour's stations change (another tour), gone
  with the tour. Saving it across page lives is K3.
- **The scan gate per session (K4 review R8):** placement is checked on
  every tick and code lock, not only when the run is created: a later AR
  session shows no line, no skip and no HUD, and finds nothing, until its
  own gate passes.
- **A replay waits (R8):** a found station's story cut short by the
  session's end plays again on the first tick that has a position and the
  GPS zero (before them its figure had no pose) - any position the find
  judges by, the fresh fix included (r881 re-review M-C: requiring a
  camera position meant a session never ready never replayed, while the
  line said "its story is playing"). Its figure waits for the heading as
  on a first play.
- **Where a station is (D19, §8 D8; tour editor plan D9):** its own geo
  pose, as a pin's; since version 3 every station has one (`station.geo`).
  The pose was fixed at authoring (D33's settle, K6a); the viewer reads
  it.
- **Reached by its radius alone (D16):** the distance is measured from the
  phone's current best position - the alignment's (`VisitorPosition.nue`,
  fed by GPS and codes alike) while it is ready (`alignmentReady()`,
  re-read each tick); while it is not, or while there is no alignment at
  all, the latest device fix (`fixNue`) if it is at most `FIX_MAX_AGE_MS`
  (5 s) old by its own timestamp against `now()`. A station is found
  inside its authored found radius: whatever the raw accuracy when a code
  lined the aligned position up (the accuracy is the raw fixes' and says
  nothing about a code's position, M5c review #1), and otherwise only
  while the raw accuracy is within the ceiling (PR #640 review): the
  median of the latest device fixes for the aligned position, the worse of
  that and the fix's own (`fixAccuracyM`) for a lone fix (r881 re-review
  M-A: one ±40 m fix after a ±5 m run hid behind the median). Both are
  the framework's one rule (`gps-plus-slam-app-framework/state/position-precision`,
  `precisionOf` here), which the guide adopted in M2 of
  the shared position precision plan
  behind a frozen parity oracle (`station-guide.parity.test.ts`).
  **The one change it made (the plan's §12, S3):** a position no code holds
  and no stated accuracy speaks for - without location once a code's trust
  ended while the tracking report still reads ready on the code's
  readings, the next AR entry before its own code locks, or fixes that
  state no accuracy, aligned or alone - is `'none'`. Nothing is found on
  it, presence holds (a station a code made present ends with the code),
  nothing points or measures by it (no HUD target, so no arrow or
  distance; no prefetch approach; no breadcrumb trail from the visitor),
  and the line asks for a code instead of a distance, naming no
  "nearest" station ("Next: <title> - scan one of the tour's codes so the
  guide knows where you are." or "N stations to find - scan one of the
  tour's codes so the guide knows where you are."). The skip still
  follows the nearest unfound station by that position. Before, such a
  position was judged by the radius alone with the widest bands, and
  without location kept one exhibit present for 30 s while the visitor
  stood at others. A real device fix always states an accuracy (the
  Geolocation spec requires it), so the fix cases come only from injected
  points (a test page, a replay; third review L4).
  The accuracy never widens the radius. With neither position nothing is
  reached. A GPS-only session whose tracking quality drops is not ready
  any more and falls back to the fresh fix; only a session that stays
  ready (a code lined it up) has no position while its camera pose is
  dropped, and the line says "waiting for your position": the raw fix
  would bypass the code's trust and used to latch "found" (M5a review M3;
  r881 re-review L-C corrected the claim that every ready session had no
  position then). 5 s is
  argued, not measured (about four missed 1 Hz fixes, 7 m of walking);
  2-10 s are swept in the tests. A code lock is no arrival: it only
  improves the position, and `codeLocked()` re-judges at once. This
  replaced the code-only station, the held code lock (`CODE_HOLD_MAX_MS`,
  `codeAgrees`) and the visitor's own "I'm here" (review 2 #5).
- **Aligned alone is not trusted, and not used before it is ready
  (r881):** the library aligns a session from its first fix (no rotation,
  at the zero, at any accuracy), so `aligned` holds from the first fix
  on. Until r881 it was trusted outright: the "too weak" line was dead
  and a ±500 m cold-start fix inside a station latched "found". Now only
  a code earns the trust, and only for the aligned position
  (`codeLinedUp()`, kept through a tracking drop: review L1; never for a
  lone raw fix: re-review L-A), and the aligned position counts only while
  `alignmentReady()` (tracking ready, or a code lined it up). While it is
  not, the alignment may have no heading and can be 180° wrong: the
  session counts as unaligned, so the fresh device fix stands in (review
  H1: readiness needs ten fixes, a walk and turns, and never came for a
  visitor standing at a station or walking straight).
- **What needs a heading latches per AR entry** (r881 re-review L-B, M-B):
  the HUD's targets, the breadcrumbs' start, the figure's turn
  (`onVisitor`) and its pose (`figurePoseOf`) wait for the first
  `alignmentReady()` of the AR entry and keep it through a degraded dip,
  as the walk's photos latch their trigger; `endSession()` resets it. The
  find does not latch: in a dip it judges by the fresh fix, while the
  arrows keep pointing from the aligned camera. A visitor who never
  becomes ready finds stations and hears their stories, but sees no
  arrows and no figure (an owner question; the default chosen in r881).
  - **Only tracking's heading latches** (third review L2): a tick on
    which the tracking report reads ready (`trackingReady()`) with no code
    lined up latches it; a heading that only a code gave lasts while the
    code is lined up, so a veto that lifts the code while tracking is not
    `ok` takes the arrows and the figure's pose away with it. Tracking
    that reads `ok` while a code is lined up does not latch (the safe
    side), because that report is not independent of the code: the
    lock's votes enter the GPS history it reads (one lock is enough
    fixes, they dominate its accuracy median) and its residuals and
    convergence come from the matrix they pinned, so the `ok` can be the
    code's own work. Once the veto took every vote back (the keep-alive
    stops with it, whichever code it held), a report still `ok` on the
    GPS-only history latches on that tick. The cost is larger than one
    tick: "lined up" holds from the first voted lock until a veto or the
    end of the session, so tracking that is genuinely `ok` through a long
    lined-up visit never latches, and a later veto takes the heading
    whenever the re-fed GPS-only report is not `ok` at that moment - it
    comes back with the next `ok`. A heading tracking latched BEFORE any
    code locked is kept through the lock and any later veto.
  - **In a dip the arrow and the line can disagree** (third review L3,
    deliberate, an open question): the HUD and the breadcrumbs measure
    from the aligned camera while the find judges by the raw fix, so the
    arrow can say "arrived" while the line still says the station is not
    found. The readiness dip is the one window where the two origins
    differ: the HUD's origin (`headingNue`, the camera, kept through the
    dip by the latch) and the find's position (`best`, the fresh device
    fix) are the same point while the alignment is ready, and before the
    first readiness there is no HUD origin at all; so only in a dip, while
    the latch holds a heading, can the arrow read "arrived" while nothing
    is found.
- **A moved poster pulls the position only until it is judged:** the
  moved-code check then ignores its code and takes its votes back
  (`isIgnored` of the viewer pipeline, `qr-viewer-mode.ts`, D20), the one guard left
  since the lock-hold went. What is left: a moved poster's votes count
  until the check has judged it (its evidence window), so a visitor who
  scans a moved poster near another station inside that window may find
  that station early; the old hold covered this case.
- **The HUD's arrival is the found radius (§8 D9):** each target's
  `distanceMin` / `distanceMax` are the station's found band at the
  accuracy of the position judged by, and the target sits at the visitor's own height, so
  the HUD's 3D distance is the horizontal distance the run judges. Only
  offered stations not yet found are targets, and of those only the
  `HUD_NEAREST_STATIONS` (5) nearest, in the offer's order (visitor plan
  2026-10-18-2349, the owner's "where the closest five stations are"; a
  station with no distance yet counts as farthest; `nearestOf`). The
  focus is always among them, however far: a chosen target beyond the
  nearest five takes one of the five places (`nearestOf`'s `always`),
  so the station the walk is about always has its marker. A present
  station that is offered is found already, so the markers are the
  stations whose content is hidden. No distance cap: a visitor far from
  every station still gets markers.
  - The count is swept (`station-guide.hud.test.ts`): markers in a 60°
    view whose bearings lie within 6° of each other, per view, over 100
    spots and 24 headings. Scattered stations: 0.023 / 0.076 / 0.107 /
    0.147 / 0.352 overlapping pairs a view for 3 / 5 / 6 / 7 / 10 markers;
    a regular grid none up to 6. Five stays under one overlap in ten
    views; markers about 10° wide on a phone would favour four, a
    grid-like layout allows seven.
- **One precision rule for every band** (PR #642 review): the prefetch's
  activation, the HUD's band and the breadcrumbs' stop read the same
  precision as the line and the run (`station-bands.ts`
  `judgedStationBands`, on the measurement's `precision`). With no position
  this tick (a tracking drop, a stale fix) the precision is still the
  session's alignment's (a code's while it holds, else the device fixes'),
  so the bands keep their width and the line can still say the GPS is too
  weak, while the gate judges nothing. A visitor a
  code lined up takes the HUD's own band, so a ±40 m raw fix beside a
  code-placed position widens nothing; every other position - a raw fix,
  or an alignment no code lined up - keeps the raw accuracy's band. The HUD is started once per
  AR session (retried while there is no camera) and disposed at the
  session's end and when the tour completes.
- **The skip** is about the nearest offered, unfound station: on demand in
  two taps ("Can't get there?", then "Skip <title> - I can't get there"),
  or in one once the suggestion clock ran out (`station-run.ts`). The line
  then says "Skipped <title>." with the next station.
- **Being there, and finishing:** while
  the visitor's presence holds at a done, unskipped station (no story
  playing), or a complete tour waits on its last station
  (`run.finishWait()`), the line reads "At station N - take your time:
  <title>. <tail>" (a note may lead it), the tail being "Next: <title>"
  with the distance or the walking line's own position hint (a wait, GPS
  too weak, the scan ask), "N stations still to find - ..." while no
  station is guessed, or "Every station is done."; `view().there`
  carries it for the peek. The station it names is the present one
  (the station whose content shows) when that is done, else the one the
  tour waits on: where the last station's circle overlaps the previous
  station's exit band, a visitor arriving at the last station's rim is
  still present at (and named as at) the previous one until presence
  hands over (the last one nearer by more than the takeover margin, or the
  previous exit passed), and the line follows the content shown. Each
  tick, after presence is judged, a waiting tour finishes (`run.left`)
  once the position is past the waiting station's OWN found exit
  (`pastFoundExit`: `d > foundExit` for a judged position, `d - accuracy >
  foundExit` for a GPS fix too weak to guide by, as it ends presence) -
  never because another station is present, which finished the tour on
  arrival wherever the circles overlap (two editor stations of 25 m up to
  about 50 m plus the accuracy apart). Nothing to judge by (no position,
  no distance, `'none'`) finishes nothing; it needs no `guideStore`. A
  presence that changed re-renders the line. While a tour
  waits, the quick action is "Finish the tour" (`finish-tour`, after a
  pending undo); "Tour complete ..." is said only once finished.
- **K4 review R14:**
  - the skip clock starts when a station becomes the focus (`run.focus`,
    called at every render), not at the tour's start: under `any` order
    every focus was a one-tap skip two minutes in; and only once the
    focus has a distance, which sizes it (r881 review M2: started without
    one, the bare 2 min allowance suggested the skip to a visitor still
    waiting for a position);
  - a tap does what the button's label showed, for the station it named
    (the control's `data-action` and `data-station`, M4): a clock that
    ran out since, or a focus that moved, changes nothing;
  - a skip can be undone for `SKIP_UNDO_MS` (6 s, the framework toast's
    linger; argued, not measured; defined by the walk slice and
    re-exported here; the button reads its window through
    `selectUndoableSkip`): the button reads "Undo: bring back <title>",
    the line "Skipped <title>." (the confirmation); the undo
    brings the station back to the order ("Brought back <title>.") with a
    fresh clock. The prefetch hears of a skip (`onDone`) only once it can
    no longer be undone, or when the tour moves on (a find or another
    station done). The notes go after the same 6 s.
- **While tracking is lost** (the store's `visitorGuide.trackingLost`,
  read by `trackingLost()`; the view's `trackingLost`): no skip is
  offered - the quick action shows only an undo of the last skip, the
  rows no Skip and no confirm (`walk-sheet-model.ts`) - and a tap that
  still arrives (`skipTapped` with an ask or a skip, `rowTapped` with
  skip or confirm) changes nothing. The undo and Bring back stay, and an
  armed row keeps its arm and asks again once tracking is back.
- **Ending a story:** whenever a found station
  is offered (the one playing first, `storyPlaying`), the story card's end
  control (or, without one, the skip button while it has nothing else to
  show) is about it: "End this story?", then "End the story of <title>
  now"; at the station's picker, where no story is playing yet, "Skip the
  stories", then "Skip the stories of <title> now"; the second tap asks
  the story panel to end it (`onEndStory`; without one the guide marks the
  station done). A story whose choices all loop back therefore cannot hold
  a tour: with the run's own guarantee, every order completes within two
  taps per station (`station-guide.property.test.ts`). No parser rule that
  every story reaches its end was added: a looping choice is valid in K1's
  format, and the button now covers it.
- **The line:** "Next: <title>, N m", "N stations to find - nearest:
  <title>, N m", "... - waiting for your position…", "... - GPS too weak to
  guide you (±N m); step into the open." (a `'gps'` precision above the
  ceiling - checked before "waiting", so it shows while the alignment is
  not ready too; the run then judges no arrival either, PR #640 review,
  M5c review #1), "Next: <title> - scan one of the tour's codes so the
  guide knows where you are." (a position with a distance whose
  precision is `'none'`: no code holds it and no accuracy speaks for it);
  from M4 an any-order tour with two or more to find names no station
  without a distance: "N stations to find - waiting for your
  position…", "... - GPS too weak ...", "... - scan one of the tour's
  codes ...", and "... - waiting for a steady position…" during the
  hold (left at once when the distance comes back as a code's: a code
  session's sub-second pose drops would otherwise withhold the guess for
  a hold after each, `walk-no-guess.ts`); a chosen target is named in
  every state ("N stations to find - your choice: <title>, N m" or "... -
  your choice: <title> - scan ..."); without a distance a focus that is
  not chosen is the one left to find and is named "Next: <title> - ..."
  ("nearest" is a distance's ranking, never said without one),
  "Station found - its story is
  playing.", "At station N - take your time: ..." (above), "Tour
  complete - every station visited." or "- N skipped." once finished.
  The line and the skip are written only when their text changes (the
  line is a polite live region: a rewrite is announced again).
- **Measured once per tick (K4 review R13):** each tick reads the visitor
  and the zero once, computes every station's pose once (cached until the
  next measurement; the stage and the HUD read the cache) and every
  placeable station's horizontal distance, so an offer that changes
  between ticks (a skip, a story's end) has its distance at once. A code
  lock re-judges through `tick()`, so it measures first.

- **With no device fix ever (QR-first M1b-1, codes only):** the visitor's
  position (`visitor-position.ts`) is the camera through the code-placed
  alignment - null before a scan, odometry from the code after it - with
  no device fix among its readings and `fixNue` null. So nothing is
  reached before a scan, and after it every station by the distance from
  the code-placed position (D16), as with GPS; the line says "waiting for
  your position..." before a scan and the distance after it - never "GPS
  too weak", which needs an accuracy. Once the code's trust ends (an
  odometry-frame change) the position is `'none'` (above): no find, and
  the line asks for a code. Under `?relocate=here` the stations stay
  held back (the relocation waits for a first device fix that never comes).

## Examples

```ts
const guide = wireStationGuide({
  dom,
  tour,
  placementAllowed,
  zero,
  visitor,
  codeLinedUp,
  alignmentReady,
  startHud,
  now: Date.now,
  onFound: (station) => view.offer(station),
});
store.subscribe(() => guide.tick());
```

## Tests

- M1's guide-level differential (against a frozen copy of the guide from
  before the walk moved into the store) proved the move behaviour-neutral
  and was deleted in M2's first commit, because M2 changes the guide's
  writes by design. The run-level differential's
  frozen run went in M4, whose bring back changed the
  run by design; its closure-against-store comparison is kept in
  `station-run.store.property.test.ts`.
- `station-guide.test.ts` - among the rest, a storyless station with only
  a card picture the tour holds waits for its story's end, and one whose
  picture the tour does not hold is done at once (the guide passes
  `StationTour.assets` to `walkRoute`); ticks under a null AR pose: an aligned
  visitor arrives nowhere, an unaligned one is judged by a fresh lone fix.
- `station-guide.rules.test.ts` - the no-distance rule and the no-guess rule per no-distance state
  (too weak, `'none'`, the hold), fixed order unchanged; the three tap
  paths, an armed row surviving a degradation, a story's end clearing the
  end's ask but never a row's arm, a found station never skipped from a
  row; a code's distance naming the station again at once after a drop;
  one station left without a distance named "Next", not "nearest"; under
  tracking lost the quick action hidden and a row's Skip and confirm
  refused, the undo and Bring back kept; the bring-back rule (a second skip settling the
  first, `onUndone` only after the window, a complete tour brought back);
  the chosen-target rule (the chosen target in every precision, named under `'none'`, not
  offered under fixed order); the end-a-story rule.
- `station-guide.rules.property.test.ts` - over random tours,
  orders and sequences of visits, precision changes, waits, quick, end
  and row taps: no deadlock, complete exactly when nothing is offered, a
  found station never reverts, at most one chosen target and only a
  waiting offered one, and while the no-guess condition holds - derived in the
  harness from its own precision inputs and hold clock, never from the
  slice's `walkNoGuess` - no focus and a line naming no station, and
  "Tour complete" exactly when finished; and every tour finishes within
  two taps per station plus one ("Finish the tour") over the three tap
  paths.
- `station-guide.rules.test.ts` also covers being there at a station and
  finishing: the peek's line at a done station and its next, the wait on
  the last station, finishing on leaving it (not on an unjudged tick),
  and the "Finish the tour" quick action; and leaving judged by the last
  station's own distance: two stepless 25 m stations 40 m apart walked A
  to B never finish and name B at B, a too-weak fix at the last station
  (the next AR entry, or after its code went) finishes nothing until even
  its accuracy nearer is past the exit, and a table over spacings 30, 40,
  50, 60, 80 m and code, GPS ±6 m and ±15 m finishes each at the first
  step past the exit (the old presence rule finished on arrival in 10 of
  the 15 cells: every cell up to 50 m, and 60 m at ±15 m).
- `station-guide.walk-store.test.ts` - on the page's store: no walk
  dispatch over frames without an event; one batch per call, last, with the
  line already written from it, and none on a second tick with the same
  inputs in every steady state (the skip asked, a note run out, GPS too
  weak, a story playing, the tour complete; each counted as reached); the
  R9 property through the store with the subscription re-entering; another
  writer mid-call (a skip armed from a callback is shown in that call) and
  a walk reset behind the guide (no walk started again, nothing shown, no
  false "Tour complete").
- `station-guide.parity.test.ts` - also reproduces its golden through the
  page's store with the subscription re-entering, and holds the walk's
  rules to their field-level exception (below).

- `station-guide.property.test.ts` - stories that never end, stations
  nobody reaches, both orders: the
  tour completes within two taps per station (R9); and a raw fix finds a
  station only without an alignment, only while fresh, only inside the
  radius (M3).
- `station-guide.test.ts` - the undo, the focus clock under `any` order and
  the tap acting on its label (R14); the gate wait, the line, the find; the HUD
  targets and their bands; the HUD's five nearest (re-chosen as the visitor
  walks, a found station replaced by the next; five of a generated
  100-station tour); arrival by the radius alone (D16): codes only (reached after a
  scan, by distance), poor GPS (found by distance, never widened), none
  before any position, the device fix before an alignment and the
  alignment after it, a tracking drop in an aligned session finding
  nothing on the raw fix, a stale fix ignored, the age limit swept over
  2-10 s (M3); no position and weak GPS lines; the skip on demand and suggested,
  the completion and the HUD's disposal; a story's end; progress across
  AR entries and a new tour; the replay of a story cut short; nothing found
  that is not offered; a code-lined-up visitor's prefetch, HUD band and
  breadcrumb stop not widened by a raw fix of ±5-100 m or none, an aligned
  visitor with no code and a raw fix alone keeping the raw accuracy's band
  (swept, PR #642 review; changed r881), and with no accuracy at all
  (`'none'`) showing no approach, HUD target or trail; a code-lined-up visitor found
  however weak the fix, one without a code not (r881); the cold start on
  the real store (r881): one fix aligns the session with no rotation, a
  ±500 m first fix inside a 10 m station finds nothing and says the GPS
  is too weak (ready or not), an alignment not yet ready judges by the
  fresh fix (found, but no HUD target and no breadcrumbs), and a
  code-lined-up courtyard visitor at ±40 m is found; on the real store a
  visitor with no code standing at a 5 m station or walking straight to
  it never reaches tracking `ok` and is found on the fix (at once; on
  arrival), with a walk round a square as the positive control that does
  reach it (review H1, re-review L-G); a tracking drop in a code-placed
  session waits instead of "too weak" (L1); the skip clock waits for a
  distance (M2). Re-review: a lone weak fix after good ones is too weak
  while a ready alignment keeps the median (M-A); a code's trust never
  reaches a lone fix (L-A); before readiness the find follows the fix,
  not the camera (L-G); a story cut short replays in a session never
  ready (M-C); a dip keeps the arrows, the breadcrumbs and the figure's
  turn while the find falls back to the fix, and a new AR entry waits
  again (L-B); the figure's pose waits for readiness (M-B); the two-tap
  skip works with no distance ever (L-G); a heading only a code gave goes
  with the code while tracking is not ready (third review L2); tracking
  ready only while a code was lined up does not latch, so the veto that
  drops the report takes the heading, while a report still ok after the
  veto latches it on the next tick and a new AR entry waits again; a
  heading tracking latched before any code locked stays through the lock
  and a veto in a dip. The
  cold-start harness feeds the raw signals (tracking, a code) and the
  page's readiness rule over them, so the latch tested is the guide's.
  `station-guide.property.test.ts` also pins that a lone-fix find means
  the worse known accuracy is within the ceiling, and that a lone fix
  with no accuracy anywhere finds nothing (L4; since the shared precision
  rule).
- `station-guide.test.ts` ("the present station", visitor plan M1) -
  enter at the found radius, leave past the exit, a dispatch only per
  change; a too-weak fix neither finds nor makes present, no position and a
  stale fix hold; a code's station ends with its code's veto (and holds
  through a tracking drop while the code stays); a too-weak fix ends
  presence past the exit by its accuracy and never enters (an underpass); a
  "show all" set before the first tick stays; a code's 1.5 m band; a later
  station of a fixed tour present but not found (V-D5); cleared at the
  session's end, reset with "show all" by another tour.
- `station-guide.parity.test.ts` - the switch to the framework's
  precision rule held to a golden oracle frozen before it
  (`__golden__/station-guide-precision.golden.json`; regenerate only with
  `GOLDEN_UPDATE=1`, refused in CI): eleven streams (a code's hold, its
  fade, an odometry-frame change, a veto, codes only, a GPS gap, lone
  outlier fixes, a tracking drop, weak GPS, a re-entry on GPS, a code
  holding while GPS is above the ceiling) give the same line, skip, finds,
  presence, HUD, approach and breadcrumbs at every tick; five streams of
  the named exception agree on every tick outside its window, and on it
  find nothing (one with exhibits still unfound when the code's trust
  ends, which the old guide found there), hold or end presence, show no
  HUD target, approach or trail, and ask for a code without a "nearest". The two streams added after the switch
  were recorded from the pre-switch sources (183f03d2), which reproduced
  every earlier stream exactly.
- `visitor-stations.test.ts` - `stationAlignmentSignals` against the real
  tracking-quality slice (L3).
- `playwright-tests/stations.spec.js` - the whole flow on the page.

## What the sheet reads

- `view(): GuideView | null` - `{ focusId, position, accuracyM,
distances, quick, end, chosenId, canChoose, rowArmedId, noGuess, chooser,
undo, note }`: the line's station, how the position stands
  (`GuidePositionKind`: pending, weak, none, distance - the same
  classification `lineText` uses, `positionKind`), the fixes' accuracy
  behind `weak`, every placeable station's distance, what the quick
  action shows and what the end control shows, and the note while
  its moment lasts. Null while the guide does not run.
- `StationGuideDom.end?` - the story card's end control. Given, the
  "End this story?" / "End this story" labels go there and the skip
  button is hidden meanwhile; absent, the skip button carries them as
  before.
- `cancelAsk()` - "Keep listening": the ask is disarmed.
- `completionLine(skipped)` exported: the completion card reuses
  the line's words.
- **No stale line while the scan gate is shut** (plan §10 follow-up):
  `render()` hides the line, the skip button and the end control whenever
  the guide does not run (`running()`: a live run and placement allowed),
  and `view()` is null then. That early return also skips, while the gate
  is shut, the settle of a skip's leave timer and the next story's
  prefetch: both happen at the first render after the gate opens. Timing
  only - nothing is lost, the skip and the prefetch catch up then.
- Tests: `station-guide.view.test.ts` (the view per position kind, the
  quick action, the note, the end control and Keep listening, the stale
  line); `walk-sheet-model.property.test.ts` drives the real guide.

## What the radar and the chip read

- `GuideView.precision` - `pending | code | gps | weak | none`, by the
  line's own rules (`positionKind` over any station's distance; a
  distance is a code's when the precision source is a code). Published to
  the store (`precisionKindSet`) only on a change, `pending` on an early
  return of `tick` and at `endSession`.
- `GuideView.accuracyM` - set for `gps` and `weak` (the chip's "about
  N m"); null otherwise.
- `GuideView.bearings` - every placeable station's bearing from the
  visitor (`nueBearingDeg`, 0 when standing on its spot).
- `GuideView.headingDeg` - the camera's bearing (its forward through the
  alignment, `visitor-position.ts` `forwardNue`) once the heading latch
  holds; the last bearing is kept while the forward's horizontal share is
  below `WALK_HEADING_MIN_SHARE` (`camera-heading.ts`: within about 14.5
  degrees of straight down, where a degree of tremor swung the bearing by
  tens of degrees) or a pose has no orientation; null before the latch,
  reset at `endSession`. The HUD's arrows and the direction words read
  this one.
- `GuideView.radarHeadingDeg` - the same bearing whenever there is an
  alignment (`VisitorPosition.aligned`) or the latch holds: the frame the
  tour's content is placed in, so the radar agrees with the placed content
  from its first frame instead of waiting for the latch. Null without an
  alignment.
- `GuideView.headingConfirmed` - the heading latch holds: only the
  alignment's own confidence confirms the radar's north (confident
  tracking this AR entry, or a code lined up now), never a sensor read
  directly - a disturbed compass would otherwise confirm a wrong north
  for the whole AR session with nothing to check it against. Reset at
  `endSession`; a heading only a code gave goes with the code (a veto).
  False: the radar draws the heading provisional
  (`walk-radar-model.ts`); before the latch the start yaw can be far
  off, which is why the arrows wait for it too.
  - **A visitor standing still with no code** sees north and the blips at
    once, in the frame the content is placed in, but provisional (no view
    cone, no rim arc, dimmer blips) for as long as they stand. North
    turns confirmed at once when a printed code is lined up; without one,
    only when the tracking report reads ready (the framework's
    `state/tracking-quality.ts`): a walk of roughly 10 m with a turn, at
    least 10 GPS fixes, and a median GPS accuracy of about 14 m or better.
    Pinned in `station-guide.radar.test.ts` ("stays provisional for a
    visitor standing still with no code", "is never confirmed by a
    compass verdict alone"); the readiness rule itself is tested in the
    framework.
  - **Poor GPS and no code** (indoors, street canyons): the tracking
    report never reads ready, so the radar stays provisional for the
    whole AR entry, however far the visitor walks.
- `GuideView.there` - `{ id, tail } | null`: the station the visitor is
  there at, and the line's tail ("Being there, and finishing" above);
  null once finished and while a story plays.
- `GuideView.snapshot` - the last geometry (distances, bearings, the
  radar's heading and whether it was confirmed) judged while a code or GPS within the ceiling spoke for the
  position and the store's `trackingLost` was false (never a too-weak
  fix's: a later freeze must not draw where it put the stations); a frozen radar draws
  from it. A closure cache rebuilt from the measurement, never the
  store's; null after `endSession`.
- Tests: `station-guide.radar.test.ts`.

## The walk's rules

- **The no-distance rule:** with no distance shown (`precision` not `code` or `gps`) no
  HUD target (each carries a distance label), no "nearest", no trail.
- **The focus rule:** the focus is the slice's `walkFocus`: the chosen target, else
  (any order) the nearest unfound offered station by the measured
  distances, else the first unfound offered; the breadcrumbs and the
  peek follow it.
- **The no-guess rule:** an any-order tour with two or more unfound offered and no
  chosen target guesses no station while no distance is shown, and again
  only once the distance held for `WALK_NO_GUESS_HOLD_MS` (3 s, swept,
  `walk-no-guess.ts`). Meanwhile the focus is null, the quick action is
  "Can't get there?" naming none (`data-station` empty), and the figure
  keeps its last turn (`onVisitor` is not called).
- **The no-guess rule's taps:** "Can't get there?" opens the list with the focus's row
  armed (`listOpened`), or, with no focus, in chooser mode; a row's Skip
  arms its row (its confirm "Skip <title> - I can't get there" beside
  Cancel), except in chooser mode where one tap skips (the undo covers a
  mistake). Only a waiting station is skipped: a found one's story ends
  on its card, and a skip would let a bring back undo its find.
- **The bring-back rule:** a skipped station comes back at any time ("Bring back", or
  the undo in its 6 s); a second skip inside the first's window settles
  the first; `onUndone` fires only for a skip that had settled.
- **The chosen-target rule:** "Guide me here" on a waiting row chooses it (tapped again,
  unchooses), only in an any-order tour with two or more to find; the
  chosen target is the focus whatever the precision, until it is found,
  skipped or no longer offered.
- **The end-a-story rule:** the end control is shown whenever a found station is offered;
  its ask is disarmed when the story it named is no longer the target, and
  when the picker opens or closes under it (a pick answers the picker's ask,
  which would otherwise hold the picked story's auto step; a story's ask
  does not become a confirmed skip of the stories).
- **The parity golden's exception for the walk's rules, field by field:** on a tick where
  the no-guess rule holds the `line`, `crumbs` and `skip` may differ from the golden;
  on a tick with no distance the `hud` may; every other field equals the
  golden on every tick, and every field once the hold has run out with a
  distance shown (`station-guide.parity.test.ts`). A third, being there:
  on a tick where the FROZEN golden says the visitor is there (its present
  station done so far, no story playing; derived from the golden, never
  from the guide, and `view().there` must agree) the `line` must read "At
  station N - take your time: ...", N the golden's present station, and
  end with "Next: " and the station and
  distance (or hint) the golden's line named (outside the no-guess rule),
  and the `skip` may differ only by "Finish the tour". No frozen stream
  completes its tour (pinned): the golden holds no distances, so it
  could not tell when a complete tour's wait ends. On the golden's
  streams that is most ticks: presence holds from a station until the
  next is entered.

## Shown story blocks (B2b)

- `blockShown(stationId, blockId)`: a story step reached a world block;
  one `visitorWalk/blockShown` change in the current call's batch, so it
  lands after a walk start in the same call. Nothing with no walk.
- Tests: `station-guide.walk-store.test.ts` "keeps a block shown by the
  story the walk's first call starts" and its counterpart "loses a block
  dispatched straight to the store ...".
