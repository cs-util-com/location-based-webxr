# main.ts

## Purpose

The physics demo's entry point and DOM glue. Detects WebXR support, and on the
desktop wires the "load a recording → replay it" flow: the file input drives
`loadAndStartReplay` (which starts a framework `startReplaySession` scene inside
`#app`), then play/pause + speed controls drive the returned controller. Logic
lives in the tested `mode-detection` / `ar-start` / `replay-launch` / `replay-page` /
`replay-playback` modules; this file is glue.

## Behaviour

- On load, `detectArSupport()` reveals the "Start AR" button only on a
  WebXR-capable device; clicking it inits Rapier then calls `startArMode`
  (`ar-mode.ts`, given the tap and physics-ready times for the start
  timings, the `#diagnostics` element, `?rebuild=0` parsed by
  `rebuildEnabledFromSearch`, and the page's hidden count, observed from
  page load because a permission prompt can hide the page before the
  session exists; the replay gets `#diagnostics` too) for a genuine live-AR physics session (the play/pause/speed row is
  hidden in AR — it is replay-only). The desktop-replay path is always available.
  `startArWithFeedback` (`ar-start.ts`) shows "Starting AR…" with the button
  disabled; when the engine or the session does not start, the reason is shown
  and the button works again.
- Selecting a recording moves the UI through the async-feedback states
  (`replay-page.ts`):
  `#capability-message` → "Loading recording…" (input disabled) → on success the
  mode screen hides and `#replay-panel` appears with a status + play/pause + speed.
  Until the physics is wired the status reads "Loading the physics engine…" and
  the play/pause button is disabled and reads "Loading…"; then playback starts.
  On a failure, of the recording or of the physics, the mode screen is back with
  the error, and the input is enabled and emptied (choosing the same file again
  fires no `change` otherwise).
- Play/pause calls `playback.toggle()` and its label follows the phase; the speed
  slider calls `playback.setSpeed()` and updates the `N×` readout. `main()`
  first installs the framework's page-wide
  [`guardSlidersIn(document)`](../../GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts.md)
  (capture phase, so listener order does not matter; held to it by the root
  `slider-pages-load-the-guard` repo-config test). On touch, the speed changes
  only on an explicit horizontal drag or a short tap; swiping past the panel
  scrolls the page (paired with `touch-action: pan-y` in `index.html`, pinned
  by `slider-touch-gesture.test.ts`).
- `?shadows=0` (or `off` / `false`) starts the AR shadows switched off in
  both modes (`shadowsEnabledFromSearch`); they are on otherwise.
  The panel's Shadows switch
  (`#shadows-toggle`, the design system's `.switch`) turns them on and off
  in either mode.
- AR gets the controls panel (`#mesh-controls`) as `panel`, so a tap on the
  switch or a dropdown does not also shoot a ball.
- `?shadowProbe=1` exposes the shadow pixel probe's test hook in the replay
  (`shadow-probe.ts`); off in normal use.
- `createReplayPlayback` (`replay-playback.ts`) owns the active replay: it waits
  for Rapier's WASM, calls `startReplayPhysics` (`replay-physics.ts`: the
  occupancy view, the physics runtime, the rAF step loop, the dropdown wiring and
  click-to-shoot behind one disposer), and only then plays, so no depth sample is
  replayed before the occupancy view listens.
- The page plays **one recording per visit**: the file input stays disabled once
  a recording is chosen and is enabled again only by a failure, and the
  framework allows one replay scene at a time (a second one throws). The guard
  for a replay that replaces another belongs to `replay-playback.ts`, not to
  this page.

## Invariants & assumptions

- `#overlay` is nested inside `#app` (the scene mount) per the DOM-Overlay stacking
  convention.
- `requireEl` throws on a missing element (fail fast on an HTML/JS drift).
- No unit test — this is DOM wiring; covered by `playwright-tests/replay-flow.spec.js`
  and the unit-tested modules it composes.

- **Error reports:** `./monitor-start` is the first import, so that an error in
  any later module is reported (`monitor-start.ts.md`).

## Tests

- `playwright-tests/replay-flow.spec.js` — page loads without console errors, the mode
  screen + recording input render, and (no `navigator.xr` in Playwright) the
  desktop-replay path is offered with the AR button hidden.
