# `ui/hud-overflow-menu.ts`

## Purpose

The HUD's overflow menu. Three dots at the end of the status pill's first
row unfold the pill downward into a drawer with one button, "Alignment debug
panel" under a "Debug" heading, which closes the menu and toggles that panel.
The dots show only while the panel exists (`?debug=1`); without it the pill
still keeps its height cap and `--hud-pill-bottom` tracking. The pill is
already top left, away from Stop, Mark Point and the map pill, so the menu
adds no floating button that competes for the thumb.

## Public API

- Thresholds, exported so the tests and the layout e2e read the same values:
  - `TAP_SLOP_PX` (12) and `TAP_MAX_MS` (700): the most a press may move
    and last and still count as a tap on the dots.
  - `KEEP_OUT_GAP_PX` (8): the least gap between the open pill and a
    control below it.
  - `VIEWPORT_GAP_PX` (16): the least gap to the viewport's bottom.
  - `MIN_PILL_HEIGHT_PX` (88): the height cap never goes under this (the
    head plus one row), so the menu stays reachable on a tiny screen.
- `HUD_MENU_KEEP_OUT_IDS`: the ids of the controls the open menu must never
  cover (the app passes their elements as `keepOut`): Start, Stop, the
  recording dot, Mark Point, New Reference Point and the map pill of the
  recording row, and in replay the play/speed pill, the progress, the camera
  toggle and the replay map pill.
- `PressPoint` and `isDeliberateTap(down, up)`: same pointer, within the
  slop, within the time.
- `RectLike` and `pillHeightLimit({ pillTop, pillLeft, pillRight,
viewportHeight, keepOut })`: the tallest the pill may get; a control
  counts as below the pill when it overlaps the pill's horizontal band.
- `createHudOverflowMenu({ pill, head, info, status, getDebugPanel,
isRecording, keepOut, onOpen? })` -> `HudOverflowMenu { layout(),
dispose() }`.
  - `pill`, `head`, `info`, `status`: the pill in `index.html` and its
    parts.
  - `getDebugPanel()`: the panel to `toggle()`, or null without `?debug=1`.
    Read at each layout, opening and tap, so it must not throw. A throwing
    `toggle()` is logged.
  - `isRecording()`: picks the drawer's caption ("Recording keeps running"
    with a pulsing dot, else "More actions").
  - `keepOut()`: the controls the open pill must never cover, read at each
    layout.
  - `onOpen()` (optional): called once each time the menu opens; the app
    closes the debug panel there. A throwing hook is logged.

## Invariants and defensive measures

- **Dots hidden without a panel**: while `getDebugPanel()` is null, the pill
  lacks `.has-more`, the dots and divider carry `hidden`, and opening is a
  no-op. If the panel is gone at a `layout()`, an open menu closes.
- **One width open or folded**: `.has-more` sets a minimum width, the
  drawer has `contain: inline-size`, and opening pins the pill's `min-width`
  to its folded width (cleared on close and dispose), never past the pill's
  own `max-width` (`calc(100vw - 2rem)`), so a width taken in landscape
  still fits after turning the phone. Folding the info rows (`.compact`)
  does not move the X away from where the dots were, and a second tap on
  the same spot closes the menu.
- **The press guard**: the press is judged at pointerup and the toggle runs
  at the click. A slide or a held press (a brushing palm, a scroll that
  started on the dots) does nothing. A keyboard click (detail 0) always
  toggles.
- **Closing takes one tap anywhere**: the dots, the status, Escape (focus
  goes back to the dots), or any tap outside the pill. The outside tap is
  seen in the capture phase and NOT swallowed, so a Stop pressed while the
  menu is open still stops.
- **Never covers the bottom controls**: each layout caps the pill's
  `max-height` with `pillHeightLimit`, open or closed. Closed, info rows
  past the cap (landscape, with the tracking details expanded) scroll inside
  the pill (`app.css`); open, when the drawer would not fit under the info
  rows, `.compact` folds them away, and the drawer scrolls as a last resort
  (landscape). The recording indicator is one of the keep-out controls, so
  it is never hidden.
- **Closed, the drawer is `inert`**, from the mount on: folding only clips
  it, so without `inert` Tab would reach a button nobody can see and a
  screen reader would read it, also in a session without a debug panel.
  `inert` changes nothing on screen, so the fold animation still shows.
  - A close while the focus is in the drawer moves the focus to the dots,
    or it would fall to the page. A focus elsewhere is left alone. This
    holds only while the dots are shown: when the debug panel is gone, the
    `layout()` that closes the menu hides the dots first, a hidden button
    takes no focus, and it falls to the page after all.
- **The menu counts as open only once its caption is rendered**: when
  `isRecording()` throws, it stays closed with no width pinned, and the next
  tap opens it.
- **The menu closes before the panel toggles**, so the two never stack.
- **The open state is transient UI**, kept here and not in the store.
- **`--hud-pill-bottom`** on the document root tracks the folded pill's
  bottom (a guarded `ResizeObserver`), so the session summary starts under
  it. It is measured from the info rows (only folded while open), never
  from the pill itself: right after a close the drawer is still folding up,
  the pill still reports its open height, and the card would jump under the
  tap that closed the menu.
- **A disclosure, not an ARIA menu**: the dots carry `aria-expanded` and
  `aria-controls`; the row is a plain button in a labelled group, so
  screen readers do not promise the arrow-key handling of `role="menu"`.
- **`dispose()`** removes every node, class, inline style and listener it
  added, and `--hud-pill-bottom` from the document root.

## Example

```ts
const menu = createHudOverflowMenu({
  pill,
  head,
  info,
  status,
  getDebugPanel: () => debugWheel,
  isRecording: () => store.getState().recording.isRecording,
  keepOut: () => [stopButton, mapPill],
});
```

## Tests

- `hud-overflow-menu.test.ts` (jsdom):
  - `isDeliberateTap` and `pillHeightLimit` cases.
  - The panel: without one the dots are hidden, the drawer is inert and the
    pill is still capped and tracked; the dots show once there is one;
    nothing opens when it went since the last layout; the panel is asked for
    at the tap; a throwing one is only logged.
  - The dots: their aria state, the drawer inert exactly while closed, no
    menu roles on the disclosure, the press limits at their edges, one click
    per press, the pressed look, focus moving to the button only for the
    keyboard.
  - The drawer: its content and caption, the button closing the menu before
    it toggles the panel, a tap on the icon or the words, and a menu that
    stays closed, with no width pinned, while the recording state cannot be
    read.
  - Closing: the focus going from the button back to the dots, and no other
    focus moved; the outside tap reaching its target, also one that stops its
    own event; the status and Escape, which leave a closed menu alone.
  - Size: the width pinned while open (under the max-width) and released on
    close and dispose, the height cap against hidden, lateral and overlapping
    controls, measured again at an opening and a resize; the info rows folded
    only while the open menu does not fit; `--hud-pill-bottom` standing still
    while open, and following a resize of the pill through the observer.
  - `onOpen` called once per opening and a throwing hook only logged.
  - Dispose removing nodes, classes, styles and page listeners, and a new
    menu taking the place.
- `hud-overflow-menu.property.test.ts`: the height cap keeps its gaps for
  any viewport and controls, and the tap guard is exactly its definition.
- `hud-menu-keep-out.test.ts` (reads `index.html`): every keep-out id
  exists, and every button of the recording and the replay row sits inside
  a kept-out control.
- `playwright-tests/hud-menu-keyboard.spec.js`: with the browser's own Tab
  order and accessibility tree, the closed drawer is skipped before the
  first opening, after a close and without `?debug=1`; the open one gives
  its button the focus; closing still runs the fold.
- `playwright-tests/hud-menu-layout.spec.js`: positions and gaps at phone,
  landscape and desktop sizes under `?debug=1`; closing the menu over the
  summary leaves the card in place for the same tap; in landscape with the
  status rows shown the open pill folds them and stays above Stop; turning
  the phone while the menu is open keeps the pill and its X on screen; in
  landscape with the menu closed and the tracking details expanded, the
  info rows past the cap scroll inside the pill, which covers no control;
  in landscape over the summary, closing the folded menu leaves
  `--hud-pill-bottom` and the card where they were, right at the close and
  after the fold.
