# e2e-plan.js

## Purpose

The Tour Viewer's e2e plan: the Playwright project of every spec (`dom` or
`webgl`) and the area of the app it covers (`editor`, `viewer` or `both`),
so the e2e stage can run the DOM specs at several workers, then the WebGL
specs at one, and a local `test:changed` run can skip the specs a change
cannot reach.

## Public API

- `PROJECTS`: `["dom", "webgl"]`, in the order the runner runs them.
- `SPECS`: spec file name -> `{ project, area }`, one entry per spec file.
- `specsOf(project)`: that project's spec file names (read by
  `playwright.config.js` as `testMatch`).
- `LOCAL_DOM_WORKERS`: the `dom` project's worker count in a local run
  (the GitHub runner always uses one; `E2E_DOM_WORKERS` overrides it, see
  `scripts/e2e/project-runs.mjs`).
- `pathArea(path)`: the area a changed repo path can affect: `editor`,
  `viewer`, `spec` (a spec file), `none` (a unit test, the timings file, or
  doc markdown by `test:changed`'s own rule, `isPackageDocMarkdown` in
  `scripts/test-changed/select.mjs`: a sidecar, a README or CHANGELOG, a
  `docs/` file) or `null` (unknown or shared: everything runs). Other
  markdown keeps its folder's area (the app may read it).
- `selectSpecs(changedPaths)`: `{ all: true, reason }` when any path is
  `null` or both areas changed; else `{ all: false, areas, specs }`, the
  changed area's specs, the `both` specs and any changed spec file.
- `RESULTS_DIR`, `RESULTS_NAME`: where the config's CI JSON reporter writes,
  from the package.
- `LANES`: `["dom-1", "dom-2", "webgl-1", ..., "webgl-5"]`, the CI jobs the
  browser specs are split into (`E2E_LANE`, `.github/workflows/ci.yml`).
- `specsOfLane(lane)`: the specs of the lane's project (`dom-N`: `dom`,
  `webgl-N`: `webgl`) whose entry has `lane: N`. Throws `RangeError` on
  any name `LANES` does not hold (`dom` alone included).
- Every entry of `SPECS` carries `lane`: 1-2 for a `dom` spec, 1-5 for a
  `webgl` spec.
- **The lanes in the per-PR tier** (`E2E_TIER=pr`, the default; see
  [`scripts/e2e/tier.mjs`](../../scripts/e2e/tier.mjs.md)): the same seven
  jobs, each running the `@pr` tests of its own specs plus any spec file
  the pull request changed, whole. A tagged 3D test runs in its spec's lane;
  nothing is moved for the tier. A lane job that selects no test fails, so
  `tests/repo-config/e2e-pr-tier.test.js` requires a tagged test in every
  lane: when a lane's last tag goes, tag another of its tests or move a
  tagged spec into it. In the full set (`E2E_TIER=full`) the lanes run
  every test, as balanced above.

## Invariants & assumptions

- **The project criterion:** `webgl` when the page under test draws a WebGL
  scene as its subject (the editor's 3D view and globe, the landing's film,
  the model, character and lectern check pages, the frame-time probe), or
  opens the editor's default 3D view; `dom` otherwise. Caveat: the creator's
  landing plays its small hero film behind several `dom` specs; their
  subject is the page, so they stay `dom`.
- **The area criterion:** `editor` opens only the editor's pages
  (`EDITOR_PAGES`: `edit.html` and `asset-optimizer-check.html`, the check
  page that runs the editor's own optimizers); `viewer` opens only other
  pages; `both` opens an editor page and another page.
- **What `pathArea` calls editor-only:** the editor's pages, the optimizer check page's module `src/checks/asset-optimizer-check-page.ts`, `src/editor/`,
  `src/editor3d/`, the editor kit's `src/chrome/` (its only folder today;
  a new kit folder is `null` until classified), and the editor-only spec
  helpers `editor3d-fixture.js`, `editor-menus.js` and `editor-tours.js`. **Viewer-only:** `index.html` and `src/landing/`,
  except the modules the editor imports too (`film-math.ts`, `clamp01.ts`).
  Everything else in the package (the shared `src/*.ts`, the other pages,
  `package.json`, the other helpers) and every path outside it, except the
  kit folders above, is `null`.
- **Fail safe:** a path not named is `null`, so a new folder runs every spec
  until someone classifies it. CI and the full cascade never narrow.
- **Lanes (CI only):** every spec has exactly one lane, so a new
  spec fails `tests/repo-config/tour-viewer-e2e-plan.test.js` until it gets
  one. The first split (2026-11-05) was balanced by hand from the per-spec
  durations of CI runs 41761594716 and 41820703091 (one worker, about 22-30
  min a lane); rebalance it from the uploaded `playwright-report-tour-*`
  reports once they exist. The globe clouds spec (about 8-10 min an
  attempt) went to lane 1 and the globe buildings spec (about 5 min) to
  lane 3 by the per-spec cost estimates, so lane 1 is
  the longest (about 35 min, up to about 55 with the clouds test retried).
- **Rebalanced 2026-11-05** after a second round of test cuts, from
  the per-spec seconds of one local full run (`E2E_TIER=full`, `dom` at 3
  workers, `webgl` at 1): the `dom` project (1,766 s of test time, one
  worker on CI, so about 28 min in one job) split in two of about 880 s
  each: lane 1 `ar-mode` (442 s), `editor` (295 s), `editor-files` (96
  s) and five short specs; lane 2 the rest. The 3D lanes (2,031 s of test
  time, the globe spec cut short by a red test, so about 2,120 s) at about
  490-570 s each: `editor3d-globe-start` (83 s) from lane 2 and
  `editor3d-globe-buildings` (38 s in that run; its test waits for the
  relief again since, so that figure is low) from lane 3 moved to lane 1,
  the lightest by those seconds, for its clouds spec's CI retries. Local
  seconds are not CI minutes; rebalance from the uploaded reports.
- **3D lanes rebalanced 2026-11-18** from the per-spec minutes of the
  uploaded reports of a CI full run of 2026-11-18, after the
  editor's every spec moved to the globe: lanes 1, 2 and 4 took 19.5,
  19.4 and 14.3 min of test time, lane 3 ran into the 45 min suite limit
  at 44.8 min with `editor3d.spec.js` and two more tests not run.
  `editor3d-folders` (10.6 min) moved from lane 3 to lane 4,
  `editor3d-inspector` (7.5 min) to lane 2 and `editor3d-story-cards`
  (4.2 min) to lane 1, so about 23.7, 26.9, 22.5 plus the unrun tests
  (`editor3d.spec.js` was not measured) and 24.9 min. Lane 1 keeps its
  clouds spec, 0.5 min in that run. A lane job adds about a minute of
  setup to its test time. The next CI full run (2026-11-18), with every
  spec run, measured lane 3's job (`tour-webgl-3`) at about 21 min from
  its start to its end, setup included (its test time was not read); the
  same job took 16 to 26 min in the day's other full runs.
- **Page-test lanes rebalanced 2026-12-28** from the per-spec seconds of
  the uploaded reports of a green CI full run (one worker): lane 1 took
  17.7 min of test time and lane 2 took 24.7 min, at its suite limit of
  25 min; one retried test in the next run went over it and three tests did
  not run. `theater-acting` (139 s), `view-switch` (38 s) and `streaming`
  (35 s) moved from lane 2 to lane 1, so about 21.2 min each by those
  seconds. Both lanes now have under 4 min of room: the next page tests need
  cuts elsewhere, the longest specs being `ar-mode` (385 s), `editor`
  (201 s) and `visitor-walk-layout` (147 s).

- **Page tests cut and rebalanced 2026-12-28.** Both lanes measured side by
  side on one machine, one worker each: 22.5 and 21.1 min of test time
  before, 13.1 and 12.5 min after. What made them long was the same visit
  made again for each size or each assertion, and polls that sent one camera
  frame per look. So: a layout check turns one visit to each size
  ([`every-screen.js`](every-screen.js.md)), a wait for a code keeps the
  frames coming ([`camera-frames.js`](camera-frames.js.md)), and a check that
  needs a state another test has reached joins that test. `character-maker`,
  `editor-entry` and `streaming` moved from lane 1 to lane 2. The longest
  specs are now `editor` (205 s), `ar-mode` (170 s) and `editor-files`
  (111 s).

## Measurement (2026-11-01)

One run each, `CI=1` (so 2 retries), through the machine slot (no other
gate in the slot; other agents' non-slot work on the machine was not
controlled), at webxr r1008's tip `d477336c7`:

- one project at 1 worker (before the split): 51.4 min (3082 s), 548 passed,
  1 failed, 0 flaky, 3 skipped;
- split, `dom` at 2 workers: `dom` 13.6 min (388 passed), `webgl` 35.9 min
  (160 passed, 1 failed), 0 flaky; 49.5 min;
- split, `dom` at 3 workers: `dom` 11.7 min (388 passed), `webgl` 31.4 min
  (160 passed, 1 failed), 0 flaky; 43.1 min.

The one failure is the same in all three runs, failed on every retry
(`editor3d-globe-approach.spec.js:133`, a `role="status"` element still in
the 3D view), so it is a defect of that commit, not of the split. Flaky stayed
0 at 2 and 3 workers, so the split is kept, at 3.

**What one run each cannot tell:** the unchanged `webgl` project (1 worker
in both split runs) took 35.9 and 31.4 min, a 4.5 min spread from run-to-run
noise alone. That is more than the 1.9 min between 2 and 3 DOM workers, so 3
over 2 is not proven by these runs; it was chosen because it was not worse
and had no flaky test. The split's own gain, the DOM specs from about 18 min
at one worker (the baseline's total minus a `webgl` share of 31-36 min) to
12-14 min, is of the same order as that noise, too. More runs would settle
both.

## Off the map and the older 3D view (inventory, 2026-11-03)

The globe is the editor's 3D view; the 2D map has since been removed
(with its rail, card and view switch; the specs below that opened on it
now open without WebGL or through the test hook), and the
older OrbitControls view (`?globe=0`) was removed on 2026-11-18 (see the
third batch below). What each editor spec still opens, by
what becomes of it (counts are `test(` titles; a title in a loop counts
once):

- **(a) shared with the globe editor: to be moved to it.**
  - `editor.spec.js`, about 101 of its 117 titles: save, save a copy, in
    place and a second tab (1599-2053), drafts (2117-2826), autosave and
    undo across saves (2826-3783), "needs no GPS" (3783, 3850), details
    (3886, 3955), the open dialog (310, 322, 958, 986, 1462, 3992), pin
    edits (1052-1460), Done and the walk's move out (4039-4704), tours
    without a file (4729-4959), link, sample and hosted saves
    (5165-5688). They edit through the map's rail and card (`editTownHall`,
    `editPin`); on the globe a pin's text is the inspector's title field.
  - `editor-entry.spec.js` (4) and `blocks-tour.spec.js` (2): once on the
    map (`startOnMap`, gone with it) only to keep the 3D view's tiles out;
    they now open without WebGL.
  - Pinned to `?globe=0` when the globe became the default:
    `editor3d-character` (1), `editor3d-long-text` (3),
    `editor3d-narration` (2), `editor3d-inspector` (6), `editor3d-tree`
    (7), `editor3d-shell` (15; its pen test at 991 runs on the map and in
    3D), `editor3d-edit` (9), `editor3d-model` (4, `openSample` then the
    switch), `editor3d.spec.js` 186 and 251 (its failure tests at 279, 321
    and 371 run on both views).
- **(b) map-only until the globe editor has the panel:** `editor.spec.js`
  567, 590, 638, 692, 816, 865, 922 (a walk's debug data on the map and its
  panel; the globe draws no debug data yet, `editor3d-shell` 896).
- **(c) dies with the map or the older view (DELETED on 2026-11-05 by a
  second round of test cuts, before the map itself goes: since the
  globe opens by default no creator reaches them; the list below is kept
  as the record of what went, with its old line numbers):** `editor.spec.js` 276 (the card beside its marker), 343 (the
  rail's layout per viewport), 424 and 451 (the map's top bar and menus),
  721 (the card against the debug panel), 1180 (a marker drag), 1332 (a
  station and its code both reachable on the map); `editor3d-globe.spec.js`
  302 (the OrbitControls view, nothing of the globe asked for);
  `editor3d.spec.js` 43, 170 and 211 (the switch to and from the map, and
  the map's quiet open of a tour with nothing placed), and the older-view
  half of 279, 321 and 371.
- **(d) a gap in the globe editor, listed, not built:** the rail's search
  (`#filter`, `editor.spec.js` 1963: a group's count follows a delete while
  the search hides it; the tree has its own search, `#tree-search`; that
  test was deleted with class (c)); the rail's list of every
  code and note by kind, labels as text (245; the tree lists stations and
  their items).

**The cost of moving (a), measured on the sample tour in the software
renderer:** a globe open takes 2.5-2.9 s to the 3D view and about 2 s more
to its stations, against 0.2 s for the map; one tree click, an inspector
rename and a Save download took 38-42 s on the globe (globe imagery
refused) and about 60 s with it served. Moved one for one, `editor.spec.js`
(the `dom` project, 3 workers) would go to the `webgl` project's single
worker at about 40 s a test: on the order of an hour more per full run.

**First batch, moved to the globe (2026-11-03).** `editor3d-character`,
`editor3d-long-text` and `editor3d-narration` (six tests) run on the globe
with `noApproach`. A first try without it failed five of the six (533 s
against 143 s on the older view). Each failure was the harness, not the
editor:

- Without `noApproach`, every open first played the approach flight in the
  software renderer, and the 90 s of `test.slow()` did not cover it: this
  explains character 180, long-text 89 and 297, and narration 189.
- With `noApproach` and a budget sized from the measured runs, all six
  pass. Measured with CI=1 and one worker: character 2.2 min, long-text
  2.7, 1.5 and 3.6 min, narration 1.2 and 2.0 min. Each spec's budget is
  about twice its slowest test, and a comment states the measurement.
- long-text 326 (the three sizes): one bounding-box read took longer
  than the 5 s default poll under the globe's slow frames. Both of its
  polls now wait 30 s; the gap they assert (14 px) is unchanged.

**Second batch, the draft walks without a 3D view (2026-11-03).** A spike
on six draft tests compared two ways to run them:

- on the globe: 12.5 min, and two failed on the "Saving…" status under
  slow frames;
- with no 3D view: 33.1 s (2.4-4.1 s a test), all passing. WebGL is
  refused and the open shows the cannot-open page.

The draft walks only need the file round trip, so the second way was
chosen: the 15 draft tests (from `editor.spec.js`) are now in
`editor-files.spec.js` (the `dom` project). Each edit is one session
call through the test hook, read back from the manifest, with no map rail
or card. Their shared tour builders and file helpers are in
`editor-tours.js`.

**Third batch, `editor.spec.js` without a 3D view (2026-11-20).** The
rest of `editor.spec.js` (the open, save, autosave, resave, undo, Done and
second-tab walks) runs the same way: WebGL refused, each edit one session
call through the test hook, a delete through the hook's
`deleteSelection` (the page's own Delete with its Undo toast), the
tour's "no GPS" choice through Tour details, what the tour holds read
back from the manifest. The helpers both specs use are in
`editor-session.js`. Eight tests of the 2D map's card and markers were
deleted with it (the card's counter, refusals and focus, a map framing,
a card blur race); the framing of a recording's captures with nothing
else positioned moved to the globe (`editor3d-globe.spec.js`). Measured
at two workers on one machine: 103 tests in 613 s on the map, 95 in 543 s
without a 3D view, about 5.8 s a test either way.

**Still in class (a):** `editor-entry` (4) and `blocks-tour` (2).
Classes (b), (c) and (d) are unchanged.

**Third batch, every `?globe=0` spec moved and the older view removed
(2026-11-18).** The rest of the pinned specs (`editor3d-inspector`,
`-tree`, `-shell`, `-edit`, `-model`, `editor3d.spec.js`, and the
fixture's `openSampleIn3d`, which reached the docking, folders,
characters, pictures, shelf, story-card and other editor3d specs) open
the globe. What differs on the globe, and how the specs say it:

- The world's frame follows the camera, so a spec compares world points
  (`view3dPointOf`, `stats().look`, `stats().camera`) only within one
  read, and the camera's identity is `stats().globe.pose`.
- Top view (T) tilts the camera where it stands, so a selection off its
  foot leaves the screen: the gizmo, folder and character specs measure
  in the framed view (or a station turned 90 degrees) instead.
- `view3dHeading` turns the camera round the point it looks at, as the
  older view's orbit did round its centre (`setHeading` in
  `editor3d-globe.ts`).
- A drag starts on a free point of the station's disc (`discPoint` in
  `editor3d-edit.spec.js`), as the globe's pins and dots cover more of
  it.

The `webgl` project's lanes grew with it: 920, 946, 1274 and 644 s on
the older view against 1415, 1704, 2147 and 1153 s in the first green
full run on the globe.

**Five 3D lanes since 2026-11-19.** Two CI full runs of one commit range
summed the four lanes' test time to 23.4, 28.8, 24.4 and 30.6 min, then
29.3, 44.6, 19.6 and 20.9 min: the same specs, on runners up to 2.3
times apart in speed, so lane 2 met its 45 min limit with about 29 min of
tests. A fifth lane cuts each to about 21 min, which leaves a lane on a
runner 1.5 times slower than the first run's well under the limit. By
the first run's per-spec sums (in min): lane 1 21.6 (docking 11.0),
lane 2 19.6 (shell 6.0, tree 5.6), lane 3 22.5 (edit 6.1, shelf 4.5),
lane 4 22.7 (folders 11.8), lane 5 20.8 (inspector 5.5, model 3.7,
sound sliders 3.0); by the second run's 27.2, 30.0, 18.0, 16.3 and
22.8. Each lane keeps a test tagged for the per-PR tier (lane 5:
`editor3d-globe-buildings`).

**The ring is shared since the gesture page.** `editor3d-gizmo.ts` and
`gizmo-maths.ts` lie in the editor's folder and are drawn by
`ar-gestures.html` as well, so a change to them runs every spec
(`SHARED_IN_EDITOR_FOLDERS`). So does a change to what the sheet that edits
an item in AR brings along of the editor's inspector (`IN_THE_AR_SHEET`, by
folder): the repo-config test names a file missing there, and one no page
but the editor's reaches any more. It follows no import of types alone.

## Examples

```js
selectSpecs(["GpsPlusSlamJs_TourViewer/src/editor3d/editor3d-globe.ts"]);
// -> { all: false, areas: ["editor"], specs: [the editor and both specs] }
selectSpecs(["GpsPlusSlamJs_TourViewer/src/main.ts"]);
// -> { all: true, reason: "GpsPlusSlamJs_TourViewer/src/main.ts" }
```

## Tests

`tests/repo-config/tour-viewer-e2e-plan.test.js`: the table equals the spec
files on disk and splits them between the projects with nothing doubled;
each spec's area agrees with what its text opens (`/edit.html`, another
page, the editor fixture); editor-fixture specs are `webgl`; no module the
plan calls editor-only is reachable by imports from a non-editor page, and
no viewer-only one from the editor (the scan follows any file kind, drops a
`?raw` or `?url` suffix, follows the kit's exports into its sources, and
fails on an import it cannot resolve); `selectSpecs` per case.
