# Tour Viewer - lessons learned

Known pitfalls of this package, curated (not a log). Check before a task,
add after a surprise.

## A stopped sharper run offers no choice

- To test a walk that mixes versions, let one sharper stretch finish and
  another reach its deadline. A manual stop rules out choosing a version
  for the whole walk. Check the choice before checking the saved file.

## One flag for two decisions holds only while they coincide

- The repack's `used` was read for two things: do not name this file
  "Not used by the model", and do not hand it on to be added on its own.
  Listing a left-out picture in it was right for every kind the add path
  refuses again, and wrong for a GIF, which a `.glb` cannot carry but a
  tour shows on its own: the file was released to nobody and named by
  nothing.
- No test saw it: the left-out cases all used kinds the add path refuses,
  so nothing followed a held picture the tour can show.
- Rule: before one flag answers a second question, name the kinds where
  the two answers differ and pin one of them in a test; where they
  differ, the flag splits (`shownAlone`).

## A reduced-motion rule must name the animated rule's own selector

- The walk's `@media (prefers-reduced-motion: reduce)` block once said
  `.walk-coach-spin` and `.walk-toast` with shorter selectors than the
  rules that started their animations
  (`.walk-coach[data-look="spinner"] .walk-coach-spin`, and the toast's
  own). The longer selector won on specificity, so the coach's spinner and
  the toast kept moving for a visitor who asked for less motion, while
  the block read as correct.
- Rule: in the reduced-motion block, repeat each animated rule's selector
  exactly. `walk-sheet.test.ts` cuts the walk's CSS into its blocks and
  holds every selector that sets an `animation` to one the block stills.
- No e2e saw it: headless Chromium emulates the media query, but no test
  asked whether an element that animates stopped.

## The e2e dev server serves the source as it is at request time

- The Playwright web server transforms `src/` on request, so a spec run
  while files are being edited tests the half-edited source, and a red
  run meant to show a test failing before its fix must run before the fix
  is written. Keep the fix unwritten until the red run has executed, and
  do not edit `src/` while a run you will read is in flight.

## Shell one-liners lose backslashes here

- In this workspace's shell, `node -e '...'` scripts and heredocs feeding
  them can drop backslashes: `\d` arrives as `d` and `\b` as a backspace
  character. A regex written that way still parses, and a test built on
  it can pass while checking nothing.
- Rule: write anything with a backslash by the editor tools, or in a
  script file that uses `String.raw`. After a scripted edit, search the
  diff for backspace characters and for regexes that lost their escapes.

## The two walk HUDs and the e2e fakes

- The walk runs two wayfinding HUDs (`walk-hud.ts`). The e2e fake keeps
  every start in `test.huds`, the last pair in `test.hudPair`, and
  `test.hud` as the pair read as one HUD. A spec that asserts on
  `test.hud.getTargets()` sees the focus's target first.

## A frame-count poll needs its own ceiling

- The 3D view draws every frame, but software-drawn at a desktop size it
  manages only 4 to 8 frames a second (about 7 locally, about 5 on the CI
  runner). A check that waited for 30 more frames under a poll's 5 s
  default passed locally by a few hundred milliseconds and failed on the
  CI runner on every try, the count still climbing when the poll gave up.
  It read as "the view stops drawing"; it never did.
- Rule: wait for frames with `afterFrames` in
  `playwright-tests/editor3d-fixture.js`, whose ceiling is far above any
  plausible frame rate. To reproduce a slow runner locally, slow the page
  with the CDP `Emulation.setCPUThrottlingRate` (6x brought it to about
  4.5 frames a second).

## A scripted replace treats `$` in the new text as a pattern

- `s.replace(oldText, newText)` with a string `newText` still expands
  `$&`, `` $` `` and `$'` in it: a script that inserted a regex-escaping
  helper (`"\\$&"`) and a regex ending in `` $` `` pasted the file's own
  text into itself.
- Rule: in an edit script, replace with `s.split(oldText).join(newText)`,
  which inserts the text as written; check `git diff --stat` for a file
  that grew far more than the edit.

## A unit timeout under a loaded machine is not a red test

- With the machine near full CPU from other sessions, vitest's 5 s
  default timed out property tests and hook-heavy repo-config tests that
  pass in well under a second alone. Each such red was attributed by
  running the named files alone with `--testTimeout=120000`; a timeout
  that also fails there is a real red.

## Two colour eases of one length do not arrive in the same frame

- A test polled until the download pill had its ink, then read Next as
  the "before" colour. Both pills ease their background over the same
  250 ms, but the download moved little or not at all while Next crossed
  from ink to white, so in about a quarter of local runs Next was still
  easing (226 to 254) when the poll ended, and the later settled read
  (255) no longer matched. A full CI run caught it as 254 against 255.
- Rule: a colour read after a state change waits until the element's
  `getAnimations()` are finished, for every element it reads; never
  loosen the expected colour.

## A float sized from the window covers what must fit beside it

- The map sticker's chosen size has a 184 px floor; on a 320 px phone
  that left 86 px beside it for a station row of six 22 px dots (142 px),
  and a flex row cannot shrink below its content, so the last two dots ran
  under the sticker and its zoom button took their taps. The card layout
  test never ran below 390 px.
- Rule: a float's width is capped by the room its neighbours need
  (`min(size, 100% - room)`), and the layout test runs at the narrowest
  phone the page supports.

## A count taken when an async job starts goes stale inside the job

- Download all counted the pairs not yet measured when it started, then
  awaited the read-back of the stored photos, which drops a photo the
  browser no longer holds. The zip packed the smaller plan while the count
  still named the dropped pair; the same read-back also brings back stored
  results the zip packs while the count said it lacked them. A
  random-action property found the first on one seed in a few thousand
  runs.
- Rule: an async job counts what it holds at the moment it reads the
  state it works on, not at its start.

## three's `setFromUnitVectors` gives up well before exactly opposite

- In three 0.185, `Quaternion.setFromUnitVectors` treats `1 + cos` below
  `1e-8` as opposite and turns about an arbitrary perpendicular axis: that
  is any pair within about 0.01 degrees of opposite, not only the exact
  one. The mesh cursor's smoother slerped part of that turn, so a short
  step there left the great circle or turned the ring away from its
  target. A property test caught it once in hundreds of seeds, as an
  angle that grew by 1e-6 rad, and it read like float error near pi.
- Rule: for a partial turn, take the angle from `atan2(|cross|, dot)` and
  the axis from the cross product divided by its length (its squared
  components underflow within about 1e-154 rad of opposite), stripped of
  any part along the vector being turned, then normalised: near opposite
  the cross is float noise, and noise with a part along that vector turns
  it on a cone instead of a great circle. Before calling a property's
  overshoot float error, compare it with the step's own size: float error
  does not scale with the step. Measure angles in such tests with `atan2`
  too, since `acos` resolves only about 1.5e-8 rad near 0 and pi.

## A guard that becomes a full verdict takes over the rules below it

- The picture strip's PNG palette check once tested only `length % 3`
  and fell through to the length table, whose `[3, 768]` row bounded the
  palette. When the check became a full `return` (to add the colour-type
  rule), the fall-through stopped and the bound went with it: a palette
  of any length was taken. The table row stayed in place, so the file
  read as though the bound still held, and the test added with the new
  rule swept legal cases only, so nothing went red.
- Rule: a guard that changes from "test one thing and fall through" to
  "return the whole verdict" takes over every rule the fall-through
  supplied. Name them all in the new expression, and pin the displaced
  one with a case of its own. `hIST`, the palette `tRNS` and `ilocExtents`
  in `src/editor/picture-metadata.ts` have the same shape.

## A write whose only trigger is a change never recovers from a refusal

- The draft wrote the settings record only when the document changed it.
  A placement that started a station had its record write refused; a
  second placement at the same station left the record unchanged, so
  nothing wrote it again, and the desktop's next open dropped both
  placements, the second one silently although its own write had landed.
  A random-action property found it on one seed.
- Rule: a record written only on change must also be written again after
  a refused write, at the next chance (`settingsUnsaved` in
  `src/tour-document-draft.ts`). The codes record has the same trigger
  (`docs/2026-12-07-0715-draft-settings-retry-followups.md`).

## An undo can remember more than the draft holds

- Deleting the last pin drops the station's pose from settings. Undo
  remembers the move, but clearing the deletion marker and writing
  settings are separate changes. A crash between them left the file's
  pose in effect, until the settings were made to land first.
- An item in a story has the same trap: it stands in the settings, a free
  one in its own record. Write the place it goes to before the place it
  leaves, so a crash leaves it twice, which a restore can put right, and
  never nowhere.
- When checking recovery, compare each record with what was on disk
  before the step and what the completed step would write. A hidden
  station's last visible pose can differ from both.

## A difference from the file is stale once a save adds a file

- The draft records what differs from the file. A save adds another file, and
  everything written before it was measured without that one: a step made while
  the save built, a deletion no file knew of, a station equal to the opened
  file and not to the new one. The page was right, so nothing went red.
- Nor do the first and the last file suffice. A download leaves every earlier
  one with the creator, and the newest may never be handed over.
- Rule: whatever is kept as a difference is measured again when a file is added,
  against all of them (`followSave`, `filesToOpen`). Test it by opening each
  file, not only the newest, and by random steps: the named cases passed long
  before the last gap was found, which only longer sequences reached.

## What a save leaves out is decided at its start

- A save drops each file that nothing uses, by the document as it stood when the
  save began. An item placed with such a file while the zip was built named a
  file no save had: every later save threw.
- Listing the file again as the save lands is not enough: its bytes went too,
  and the draft never had them.
- Rule: whatever a write takes away is judged once more against the document at
  the moment it lands (`leftOut` in `src/tour-document-save.ts`), and a test
  reads the bytes in the saved file, not only its list.

## A version list cannot tell which of a tour's files is the newer one

- The draft noted per item which versions it had seen and written, to tell a
  deletion or an edit made elsewhere from an older file of its own. Every rule
  for it had a next case, and an older file opened in between threw away
  changes that were saved nowhere else.
- Rule: an open offers what the file does not carry, and the creator decides.
  What it may delete, the file itself says: it names the saves that led to it,
  and a record a save has is marked with that save (`src/draft-saves.ts`).
- Clearing at the save lost work whenever the saved file was not the next one
  opened (a download that never arrived, a link not uploaded yet). Clearing by
  content at the open offered old work over newer work. Neither can be told
  from content alone (`src/draft-saves.test.ts`).

## The live host adds requests of its own to a page

- The two-phones check copies every file it loaded from its own site, to
  open again offline. On the live site the host adds a measuring script
  whose address (`/cdn-cgi/rum`) answers a read with 405, so the copy never
  finished there. Unit tests, the browser spec and the preview passed,
  because none of them has that script.
- Rule: a page that lists its own requests leaves `/cdn-cgi/` out
  (`loadedFiles` in `src/checks/two-phones/offline-copy.ts`), and a page
  that must work offline is tried once on the live address.

## A GL line is one device pixel wide, whatever its width says

- The line under a lifted item in AR was a `THREE.Line`. In a desktop
  browser it looked thin but fine; on a phone with three device pixels per
  CSS pixel it would have been a third as wide.
- Rule: draw a line a person has to see as a thin mesh, its width in CSS
  pixels times the metres per pixel (`LINE_PX` in
  `src/ar-edit/ar-height-handle.ts`).

## An offline rendering with the direction filter can hang the page

- Chromium loads the data of its HRTF panner in the background. An
  `OfflineAudioContext` that starts to render before the data is there
  sometimes never ends (9 of 24 fresh browsers on a busy PC), and neither a
  second rendering nor a reload got the page out of it.
- Rule: a spec that renders with an HRTF panner first waits until a live
  graph at the same sample rate plays something different to each ear, and
  keeps that graph until the renderings are done (`directionsLoaded` in
  `playwright-tests/voice-in-place.spec.js`). The browser keeps the data per
  sample rate, and only while something uses it.

## A property's list is short unless it asks to be long

- `fc.array(step, { maxLength: 40 })` makes lists of about ten steps at
  most: fast-check's default size is small, whatever `maxLength` says. A
  property over the splat view's steps let a reducer that sends a loaded
  stretch back to loading pass in some runs and fail in others, because the
  steps that show it seldom met in one list.
- Rule: where a fault needs several steps in a row, or a rare one, give the
  array `size: "max"`, and run the property more than once against a copy of
  the code with that fault in it.

## The page's reducer lets through only what it knows

- Two new actions of the theater's document worked in every test of the
  document, and did nothing on the page: `theater-session-slice.ts` hands the
  document only the actions that it lists, and drops all others without a
  word. A test that played an edited scene through the player showed it.
- Rule: a new action of `theater-document.ts` needs its line in `isTimely`,
  with the states in which it may happen, and a test through
  `theaterReducer`.

## The click after a held finger is told of the box that holds it

- `setPointerCapture` sends every later event of a finger to the box that
  holds it, the click at its end included. The strip of the theater holds a
  finger from the start, so that it is not lost when a block under it is drawn
  anew: the blocks, pins and speeches in it hear no click then.
- Rule: what a finger met is looked up when it comes down and remembered for
  the click (`tapped` in `src/theater/strip-fingers.ts`). A finger that rests
  long ends without a click, so whatever waits for one needs a time limit. A
  test that only calls `click()` sees neither.

## A higher strip takes the room away from the figure

- In AR everything stacks up from the lower edge. When the strip of the
  theater grew by 70 px, its own specs passed, and the dock lay over the
  figure on a phone held sideways and the voice sheet over it upright.
- Rule: after a change of a height at the lower edge, run all of the
  `theater*.spec.js`, also those of the parts that were not touched.

## A tap that comes too early is left out, that of a test too

- While somebody acts with a text, a tap within 0.3 s after a line came is
  left out: it was meant for the line before. A browser test that taps
  "Done" once and then waits for the next line hangs when its tap is quick.
- Rule: a test taps until the state has changed (`toPass`), and asserts the
  state, not the tap.

## A box that scrolls does not say that its rows overlap

- The rows of the list behind "Add" had a `min-height`, and as grid items
  they shrank to it when the list reached its greatest height: at 320 px
  the last button of the first row lay under the second row. Every button
  was 44 px high and inside the screen, so a layout test that asked for
  those two things passed.
- Rule: rows in a box with a `max-height` are `grid-auto-rows: max-content`,
  and a layout test compares the boxes with each other and `scrollHeight`
  with `clientHeight`, not only with the screen's edges. Look at a picture
  of the smallest size once.

## A tour's files hold different files, and one draft serves them all

- Every file saved of a tour opens the same draft. An item made over a newer
  file named a sound that only that one held; over the older one the page
  said "restored" and the document left the item out without a word, since a
  record that names a file held nowhere would make every save fail.
- Rule: what an open offers is asked against the files that are there
  (`offerableObject`), what is left out is said, and its record stays for the
  file that has them. Random steps show it only when they open older files in
  between (`draft-tour-files.property.test.ts`).

## A click made by code looks like the end of a double tap's first tap

- The guard against the second tap of a double tap forgot what the first one
  had changed at the next click with `detail` below 2. Opening the file picker
  is `input.click()`, a click with `detail` 0 inside the overlay, so the guard
  was off again before the second tap came.
- Rule: a guard on taps reads `detail` 1 and above. 0 is the keyboard or the
  page itself.

## A dev server that finds a package late reloads the page

- The page that makes a splat loads most of itself late. On a cold cache the dev server found a package
  only then, prepared it and reloaded the page, in the middle of a run. A browser test failed the first time and
  passed the second, which looks like a flaky test.
- Rule: a package that only late code uses is named in `optimizeDeps.include`. `DEBUG=vite:deps` with an
  empty `node_modules/.vite` lists them as "new dependencies found".

## A state that is right for its own page can be wrong once it is stored

- The walk of a led figure (`src/theater/puppet-walk.ts`) says the last ground it stood on. In a flight that is where the jump began, and in its very first frame it is none. On its own page nobody noticed. Stored, it put the shadow of a figure over a chair onto the floor, and joined a take that goes on from another one 20 cm too low.
- Rule: before a value of a running page goes into a file, ask what it says in the first frame, in the air and over a hole, and test the stored value there and not only the one on the screen.

## A page that moves all the time hardly writes a picture

- The browser encodes a PNG (`canvas.toBlob`) when it is idle. The skeleton canvas draws eleven moving copies in each frame, so each picture of a character waited for about a second: a sheet of 16 took 16 seconds to open and save, and 1.5 once the copies stood still meanwhile. The maker page, where nothing moves, never showed it.
- Rule: hold the drawing while pictures are written, and measure code that moves to a page with an animation there again.

## What a wait is for is read before it

- A picture of the longer run was still on its way when that run failed. The page asked only after the wait whether a longer run is there; by then there was none, so the late picture passed for the first run's and took the place of its finished splat, which had a score. Tests that let one thing end before the next never showed it, a property test over any order of words did.
- Rule: what an awaited result belongs to is read before the `await`, and the reducer refuses a late one of something that is over.

## A change that waits is not the last step yet

- While the question about older work is open, a change returns at once and
  lands later (`held`). Read right after it, the history's last step is an
  older one, so an Undo named from it would take back that one. Decide
  what depends on the step once `landed` says true, and only if
  `isLastStep`. The same holds for a log that says what was applied.
