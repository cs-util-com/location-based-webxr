# `ui/hud-overflow-menu.ts`

## Purpose

The HUD's overflow menu. Three dots at the end of the status pill's first
row unfold the pill downward into a drawer of extra actions (the items of
`hud-menu-items.ts`). Shown to everyone in every HUD state: before Start,
while recording, and over the session summary. The pill is already top left,
away from Stop, Mark Point and the map pill, so the menu adds no floating
button that competes for the thumb.

## Public API

- Thresholds, exported so the tests and the layout e2e read the same values:
  - `TAP_SLOP_PX` (12) and `TAP_MAX_MS` (700): the most a press may move
    and last and still count as a tap on the dots.
  - `KEEP_OUT_GAP_PX` (8): the least gap between the open pill and a
    control below it.
  - `VIEWPORT_GAP_PX` (16): the least gap to the viewport's bottom.
  - `MIN_PILL_HEIGHT_PX` (88): the height cap never goes under this (the
    head plus one row), so the menu stays reachable on a tiny screen.
- `MenuView` (`closed | menu | sheet`), `MenuEvent` (`toggle | dismiss |
sheet`) and `nextMenuView(view, event)`, the pure open/close logic.
- `PressPoint` and `isDeliberateTap(down, up, slop?, maxMs?)`: same pointer,
  within the slop, within the time.
- `HudMenuItem { id, label, icon, group?, visible(), run(ctx) }`: `icon`
  is `copy` or `sliders`, and `ctx` is `{ row, close, showManualCopy }`.
  `row` is a `CopyButton` view of the menu row, so the framework's busy
  handling works on it.
- `visibleMenuRows(items)` → `{ normal, debug }`.
- `RectLike` and `pillHeightLimit({ pillTop, pillLeft, pillRight,
viewportHeight, keepOut })`: the tallest the pill may get; a control
  counts as below the pill when it overlaps the pill's horizontal band.
- `createHudOverflowMenu({ pill, head, info, status, items, isRecording,
keepOut, onOpen? })` → `HudOverflowMenu { view(), open(), close(),
showManualCopy(title, text), layout(), dispose() }`.
  - `pill`, `head`, `info`, `status`: the pill in `index.html` and its
    parts.
  - `isRecording()`: picks the drawer's caption ("Recording keeps running"
    with a pulsing dot, else "More actions").
  - `keepOut()`: the controls the open pill must never cover, read at each
    layout.
  - `onOpen()` (optional): called once each time the menu opens; the app
    closes the debug panel there. A throwing hook is logged.

## Invariants and defensive measures

- **One width open or folded**: `.has-more` sets a minimum width, the
  drawer and the sheet have `contain: inline-size`, and opening pins the
  pill's `min-width` to its folded width (cleared on close and dispose),
  never past the pill's own `max-width` (`calc(100vw - 2rem)`), so a
  width taken in landscape still fits after turning the phone. So neither folding the info rows (`.compact`) nor the sheet moves the
  X away from where the dots were, and a second tap on the same spot
  closes the menu.
- **The press guard**: the press is judged at pointerup and the toggle runs
  at the click. A slide or a held press (a brushing palm, a scroll that
  started on the dots) does nothing. A keyboard click (detail 0) always
  toggles.
- **Closing takes one tap anywhere**: the dots, the status, Escape (focus
  goes back to the dots), the sheet's Done, or any tap outside the pill. The
  outside tap is seen in the capture phase and NOT swallowed, so a Stop
  pressed while the menu is open still stops.
- **Never covers the bottom controls**: each layout caps the pill's
  `max-height` with `pillHeightLimit`, open or closed. Closed, info rows
  past the cap (landscape, with the tracking details expanded) scroll inside
  the pill (`app.css`); open, when the drawer would not fit under the info
  rows, `.compact` folds them away, and the drawer scrolls as a last resort
  (landscape). The recording indicator is one of the keep-out controls, so
  it is never hidden.
- **The rows are re-rendered at each open** from `visibleMenuRows`; an item
  whose `visible()` throws is hidden rather than breaking the menu.
- **A busy row ignores taps** (`aria-busy`, a spinner icon) until its `run`
  settles; a throwing `run` is caught and logged.
- **The manual-copy sheet** holds the text read-only and fully selected,
  with Select all and Done; Done or any dismiss removes it.
- **The open state is transient UI**, kept here and not in the store.
- **`--hud-pill-bottom`** on the document root tracks the folded pill's
  bottom (a guarded `ResizeObserver`), so the session summary starts under
  it. It is measured from the info rows (only folded while open), never
  from the pill itself: right after a close the drawer is
  still folding up, the pill still reports its open height, and the card
  would jump under the tap that closed the menu.
- **A disclosure, not an ARIA menu**: the dots carry `aria-expanded` and
  `aria-controls`; the rows are plain buttons in a labelled group, so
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
  items: createHudMenuItems({ copyLog, getDebugPanel: () => debugWheel }),
  isRecording: () => store.getState().recording.isRecording,
  keepOut: () => [stopButton, mapPill],
});
```

## Tests

- `hud-overflow-menu.test.ts` (jsdom): `nextMenuView`, `isDeliberateTap`,
  `visibleMenuRows` and `pillHeightLimit` cases; the dots' aria state, the
  slid press, the item order and the caption, the outside tap reaching its
  target, the status and Escape, the busy row, the manual-copy sheet, the
  width pinned while open (under the max-width) and released on close and
  dispose, `onOpen` called once per opening and a throwing hook only
  logged, no menu roles on the disclosure, and dispose removing
  `--hud-pill-bottom`.
- `hud-overflow-menu.property.test.ts`: the height cap keeps its gaps for
  any viewport and controls, the tap guard is exactly its definition, and
  one dismiss always closes.
- `playwright-tests/hud-menu-layout.spec.js`: positions and gaps at phone, landscape and
  desktop sizes; closing the menu over the summary leaves the card in place
  for the same tap; in landscape with the status rows shown the open pill
  folds them and stays above Stop; turning the phone while the menu is
  open keeps the pill and its X on screen; in landscape with the menu
  closed and the tracking details expanded, the info rows past the cap
  scroll inside the pill, which covers no control; in landscape over the
  summary, closing the folded menu leaves `--hud-pill-bottom` and the card
  where they were, right at the close and after the fold.
