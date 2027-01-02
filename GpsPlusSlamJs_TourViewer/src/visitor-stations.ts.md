# visitor-stations.ts

## Purpose

The visitor's stations, composed: the station guide
(`station-guide.ts`), the story panel (`scene-view.ts`), the AR stage
(`scene-stage.ts`) and the one sound channel (`scene-audio.ts`), wired to
the page's session object, store and seams. Glue: the behaviour is tested
in those modules, the composition in `playwright-tests/stations.spec.js`.

## Public API

- `wireVisitorStations({ ctx, mode, arStore, seams, dom, now, schedule, stationsOf? }):
VisitorStations` - `{ tick, loadContent, codeLocked, unlockAudio, stop }`
  (properties, handed to the hooks unbound). `loadContent(path)` reads one
  of the open tour's entries through the stations' prefetch cache: the
  station content's photos (`viewer-placement.ts`) read through it, but
  the cache holds story media only, so a return to a station reads its item
  photos from the archive again until item photos join the prefetch. `stationsOf`
  is the test switch `?relocate=here` (`createTourRelocation`,
  `tour-relocation.ts`): the guide reads the stations it hands over, held
  back (null) until the phone's first device fix, then moved there; the
  content placement reads the same function, so content stands with its
  moved station. Absent: the file's stations.
- `stationPlacementAllowed(ctx, mode): boolean` - the guide's
  `placementAllowed`, exported so the placement test drives the page's
  own rule (see below).
- `stationAlignmentSignals(ctx, arStore)` - the guide's `codeLinedUp`,
  `alignmentReady` and `trackingReady` (`tour-flow.ts`; the last is
  `isPlacementReady` on the report, which a lined-up code's votes feed
  too: the guide latches its heading on it only without a code): the viewer
  pipeline's voted locks this AR entry (`ctx.viewerLockedText`,
  `ctx.viewerVotedLocks`) and the store's tracking-quality report.
  Nothing else: no sensor (a compass) is read here, so the radar's north
  is confirmed only by the alignment's own confidence. Exported for the same reason. No state of its own: all are read each
  tick.

## Invariants & assumptions

- The tour is read from the session object each time:
  `ctx.tourDocument.manifest()` (settled) for the stations, the order and the assets, and the store's
  zero for the visitor's raw fix position. A code lock only re-judges the
  guide (a lock is no arrival; the moved-code check's
  veto acts on the alignment, never here), so the code-only station's spot,
  the moved-code veto and the lock hold are no longer read.
- Placement is allowed for a visitor with a live session
  (`ctx.placementUnsubscribe`) and a gate that allows it
  (`gateAllowsPlacement`): the stations wait behind the scan gate
  like the tour's other content. They once also waited behind the
  compass wait (a station on the scanned code turned with the compass
  swing the wait hid); now a code's
  rotation stands from its first lock (`viewer-vote-sink.ts`
  `VIEWER_SOFT_TRIM`), so a station on the scanned code is found on that
  lock: the lock places the visitor, and a station at the code is inside
  its radius.
- The stations are judged on the aligned frame only while it is ready
  (`stationAlignmentSignals`): tracking ready or a code lined it up,
  re-read each tick. While it is not the guide judges by the fresh device
  fix. The arrows, the breadcrumbs, the figure's turn and the
  figure's pose wait for the first readiness of the AR entry and keep it
  through a dip: the stage reads
  `guide.figurePoseOf`, so a story found on the raw fix plays its words
  and voice at once while its figure waits ("Waiting for your position to
  place the figure…"). The gate alone was not enough: the library aligns
  a session from its first fix, with no heading.
- Media are read through `ctx.session.loadContentEntry` (its entry
  allowlist and `.glb` check, its per-entry hash check), ahead of time as the visitor
  approaches (`station-prefetch.ts`; the story's own reads go through the
  same cache). The cache lives with the open tour's manifest
  (`ctx.tourDocument.manifest()`, by identity; a visitor never edits it,
  so it changes only with the tour): kept across AR sessions, dropped when
  the tour closes or another opens. A figure is decoded by the framework's
  `decodeFrameTexture`, one at a time through a `keyed-chain` key, via
  `decodeFigure` (its size read from its own header, refused over the tour
  pixel cap, scaled to 2048 px); a story picture is checked
  by `pictureProblem` before its `<img>`; a model stands in the world
  through its row (`kinds/model/world.ts`), never on the stage, after `loadContentEntry`'s `checkGlbInert`, which also measures every
  image inside it.
- The breadcrumbs (`breadcrumbs.ts`) follow the guide's `onGuide`, one
  trail for the page.
- `wireSceneMarks(seams)` builds what stands in the AR scene beside the
  station content, through the seams `getScene` and
  `getStationAnchorParent` (null in the e2e fakes, so there everything
  stays on the scene root): `stageScene` (spread into every stage
  `makeStage` builds, the story's and the free figures', so a figure
  shares its station's anchor), `onGuide` (the breadcrumbs, aimed at the
  focus beacon's shown place, `walk-focus-cues.ts` `shownAt`) and
  `onFocusCue` (the beacon and ring, in their focus station's anchor key). Tests:
  `station-anchor.integration.test.ts` drives it with a bound world
  group.
- The guide's `guideStore` is `arStore`: the present station lands in its
  `visitorGuide` slice. Its `walkStore`
  is `arStore` too: the visitor's walk lives in its `visitorWalk` slice
  (`visitor-walk-slice.ts`). The station
  content draws by it (`viewer-placement.ts`), and each `tick` hands
  the stage `selectStationContentShown` (`stage.follow`): the figure fades
  with its station. The stage's fade runs on `deps.now` and the AR frame
  loop (`registerFrameUpdate`).
- A character look (a story view, `scene-stage.ts`) turns and opens to
  `seams.getViewerCamera()` and beckons by `beckonOf(stationId)`: the
  walk's one next station (`character-views.ts` `beckonNext` over the
  store's walk, only while it is the open tour's), as the offset from his
  figure pose (`guide.figurePoseOf`) to that station's pose
  (`guide.poseOf`), with its title; none while either pose is unknown.
- The assets by id, and the declared characters by id (handed to the scene view for a frames sheet), are built once per manifest.
- A choice button is a `.btn` with `data-testid="scene-choice"`.
- `stop()` runs at the AR session's end and at an open tour's close
  (`hooks.stopStations`, from `ar-entry.ts` and `archive-open.ts`). It
  stops the story and the HUD; the guide keeps the progress with the open
  tour, and the prefetch its cache unless the tour closed.

## Examples

```ts
const stations = wireVisitorStations({
  ctx,
  mode,
  arStore,
  seams,
  dom,
  now,
  schedule,
});
hooks.tickStations = stations.tick;
```

## Free items

One `figure-memo.ts` serves every stage made here, the story's and the free ones, and `stop` clears it. `voiceHeld` tells the story's view when the voice channel holds its voice, so its step waits.

`free-items.ts` is built here beside the story's view, a visitor's alone: `tick` hands it which stations' content shows (a creator's show-all stands no figure, so it does not decode every figure of a tour), `characterTapped` asks the story's figure first and the free ones after, and `stop` ends them. `makeStage` builds the story's stage and each free figure's from one set of seams. The story's sound and its clip go through the page's one voice channel (`focus`, shared with the narrated texts): `focusedSceneAudio` and `storyVideoVoice` of `voice-focus.ts`; `unlockAudio` keeps the raw channel.

## Tests

- `playwright-tests/stations.spec.js` (the composition).
- `visitor-stations.test.ts` - `stationAlignmentSignals` against the real
  tracking-quality slice, `trackingReady` reading the report, not the lock state,
  and the signals being those three only (no sensor reading).
- `viewer-content-alignment.test.ts` ("finds the station on the scanned
  code on the first voted lock"): the real station guide over the real
  placement, `stationPlacementAllowed` and `stationAlignmentSignals`.

## The walk's sheet

- `deps.walk?: { dom: WalkSheetDom, toast: WalkToast }` - wires
  `walk-sheet.ts` and draws it after every tick, code lock, skip tap,
  story change (`scene-view.ts` `onChange`) and sheet change, from
  `walk-sheet-model.ts` over the guide's `view()`, the store's walk
  (`selectWalkProgress`, `selectWalkSheet`) and the tour (the guide's own
  reader, `guideTour`). Hidden while the guide does not run.
- The story card's end control (`#walk-story-end`) is the guide's `end`
  dom; a tap on it or on the skip button hands the guide the tapped
  control (`skipTapped(control)`), whose `data-action` says what it
  showed; "Keep listening"
  calls `cancelAsk`. The completion card has no way out of its own: the
  X at the top left (`#enter-ar`) is the session's one way out.
- **The character's tap:** `characterTapped(tap)` (`characterTapOf`)
  casts the visitor's AR tap against the parts of the standing look that
  show (`stage.characterTapTargets()`, `seams.pickObjectInView`), nothing
  while none of him stands; on a hit it is the story's (`scene-view.ts`
  `characterTapped`: his voice, or the bubble view's bubble) and returns
  true so `main.ts` hands it nowhere else. A click on his portrait in the
  card (`dom.scene.portrait`, `wirePortraitTap`) goes the same way.
  His voice failing on a tap after his story (the story panel is hidden)
  goes to the walk's toast, shown and announced (the toast's root is
  aria-hidden): `sayFailureInToast(toast)`, the scene view's
  `sayFailure`; no walk sheet, not said.
  `routeVisitorTap` is `main.ts`'s order: a select the travelling words
  own (`words`: a finger on them or its grace, `travel-registry.ts`) is
  theirs and reaches nothing else, not even the pin sheet's close; then
  the character, then a model's
  card, then a world part (`world-part.ts`: a reading stand's page turns,
  a reading sign's text opens in the reading sheet); a tap any of them
  takes closes the pin sheet, one none of them takes is the
  pin sheet's. `declaredCharactersOf` builds the declared characters by
  id once per manifest, for the scene view and the prefetch.
- **The rows' wiring:** a row's taps go to the guide (`rowTapped`, inside a
  call) and the sheet is drawn after; `onUndone` tells the prefetch of a
  station brought back after its skip settled (`prefetch.undone`);
  `storyPlaying` is the story panel's `playing()`, the story "End this
  story?" names; `storyChoosing` is its `choosing()`, which turns the
  guide's and the sheet's words from a story playing to a choice asked.
  A change of it ticks the guide at once (`onChange`): a tap on a story
  must not wait for the next position to change the end control. Each render holds the story's step while its end is
  asked (`view.holdStep(end?.kind === "end")`, before the story's
  progress is read): the step's timer stops under the question and
  "Keep listening" starts it again from its full length.
- Toasts: the guide's note ("Skipped X." / "Brought back X.") once per
  note - the final state of a skip and of a bring back, from the list or
  the quick action alike (choosing a target shows on the peek and its
  row at once, and has no toast), and `WELCOME_BACK` ("Welcome back - your progress is kept.") at
  the first drawn sheet of an entry after leaving AR with progress; one
  render's words go out as ONE toast (`walk.toast.say(words)`).
- **The store rule**: the welcome waiting is
  walk state, in the slice (`welcomePending`, `welcomeSet`); `stop()`
  arms it, the first drawn sheet says it and clears it. `stop()` also closes the list (`sheetSet("peek")`): the next entry starts at the peek, as the prototype does, whatever was open on leaving. Two closure values
  stay, argued as DOM resources rather than state: `saidNote` is the
  toast's dedup (like `walk-toast.ts`'s own, no view reads it), and
  `sheetShown` mirrors what the last render drew, read by the status and
  compared to call `onShownChange`.
- **No sheet drawn inside a guide call**: a story's `onChange` fires from
  inside one (a find starts the story) while the guide's view is half made
  and its walk batch has not reached the store. `createCallGuard(render)`
  (exported) wraps every guide call made here (`tick`, `codeLocked`,
  `skipTapped`, `rowTapped`, `cancelAsk`, `storyEnded`, the stop's `stopAll` and
  `endSession`); `request()` inside one defers the draw to the end of the
  outermost call, once, and outside any call draws at once. A call that
  throws still draws (try/finally). `after(run)` runs work behind that draw
  (a sheet opening with it takes the focus only then), and at once outside
  a call. Tests: `visitor-stations.test.ts`
  "createCallGuard".
- `progressKept()` - the open tour has a walk with progress: the
  progress's stations are the open tour's (a closed tour's walk stays in
  the store until the guide's next run) and `walkHasProgress`. `stop()`
  draws the away block on the start page from it (`awayModel`), or
  hides it.
- `showProgress()` - draws that block now: a tour settled, whose walk the
  phone may have kept (`walk-keep.ts`).
- "Start over" (`walk.dom.away.startOver`) asks first (`walk.confirm`), then
  `walkRestarted`; the stations' media are read ahead again and
  `walk.onStartedOver` lets the page relabel its start.
- `walkShown()` - the last render drew the sheet (the guide runs, the
  tour and its walk are known); `ar-entry.ts` passes it to the status as
  `walkRuns` (the tour reads as placed). When it flips, `walk.onShownChange` is called (main: the AR
  status re-renders), since nothing else re-renders the status when the
  guide starts after the code locked.
- Tests: the models and the writer's pure half have their own unit tests;
  this glue is driven by `playwright-tests/visitor-walk.spec.js`.

## The radar and the directions

- `walk.radar?: WalkRadarDom` - the radar and the chip
  (`walk-radar.ts`), rendered with the sheet from the guide's view and
  the store's chip kind (`selectWalkChipKind`); hidden when the sheet is.
  Its stations are the list's rows. A tap
  steps its range (`walk-radar.ts`); it opens no list. Its live geometry carries the
  guide's `radarHeadingDeg` and `headingConfirmed`, not `headingDeg`: north
  shows from the content's first frame, provisional until confirmed, while
  `walkDirectionsOf` (the words, the peek's arrow) keeps the latched
  `headingDeg`.
- `walkDirectionsOf(view, chip, memory)` - each station's word and angle
  (`bearingDeltaDeg(bearing, heading)`) for the sheet model; none without
  a heading or while the chip is not `code` or `gps`, and the memory is
  then reset so the next words start cold.
- The direction memory and the radar's range and bursts reset in
  `stop()`.
- The frame time: `sampleFrameTimes` over `registerFrameUpdate` pushes
  every frame's `dt` (ms, first frame skipped) into a 2 s rolling window, registered at the
  session's first radar render and dropped in `stop()` (a session's end
  clears the frame loop's callbacks); `debugLines()` returns
  `walkDebugLines(mode, radar, frames, now)`: `walkRadarDebugLines`' two
  lines for a visitor's radar, none for a creator (who has no radar) or a
  page without one, followed by the scene view's own (`view.debugLines()`,
  a frames sheet that could not be read).
- The seam `xrProjection0` gives the radar its cone; the radar's canvas
  is observed by a `ResizeObserver` (`observeSize`) so its size is read
  only after a resize; its `listOpen` is the store's sheet.
- Tests: `walkDirectionsOf` and `walkDebugLines` in
  `visitor-stations.test.ts`; the composition
  in `playwright-tests/visitor-walk.spec.js`.

## The walk's scene cues

- The guide's HUD is two HUDs (`walk-hud.ts` `startWalkHuds`): its
  `startHud(getTargets, focusId)` starts the focus's look and the
  others' through the seam `createWayfindingHud({ getTargets, look })`.
- The focus's beacon and ring (`walk-focus-cues.ts`) are drawn from the
  guide's `onFocusCue`, beside the breadcrumbs; the guide sends null
  without a focus and at the session's end.
- `walk.edgePill?: WalkEdgePillDom` - the focus's edge pill
  (`walk-edge-pill.ts`), rendered with the sheet (`renderPill`): the
  focus's `stationTitle`, its distance only while the guide's
  `position` is `distance`, its angle and word from the same
  `walkDirectionsOf` the sheet reads (one memory, so the pill's "behind
  you" and the row's agree), the field of view by `walkRadarFovDeg`
  (the seam `xrProjection0`, the window's aspect), the list open and a
  story playing; null whenever the sheet is hidden.
- Tests: the modules' own; the composition in
  `playwright-tests/visitor-walk-radar.spec.js` (the pill's text and
  side, the HUD pair, the cues) and `visitor-walk-layout.spec.js` (the
  pill's place).

## Shown story blocks (B2b)

- The story panel's `onBlockShown` goes to `guide.blockShown`, never to
  the store directly: the story's first step is reached inside the guide
  call that finds the station, which at the visitor's first tick there is
  also the call that starts the walk, so a direct dispatch would meet no
  walk and be lost (`station-guide.walk-store.test.ts` pins both ways).
