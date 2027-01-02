# `src/pick-gesture.ts`

## Purpose

Decides whether a pointer release is a pick at all, before `pick.ts` is asked
what was picked. Four questions with one answer: did it land on the scene's
drawing surface, was the pointer still, was it one pointer all the way, and was
it the primary button.

## Public API

- `createPickGesture(surface) → { press, move, release }` - what the view uses:
  it is handed every pointer event, and `release` says whether that one is a
  pick. Never throws.
- `TrackedPointer` - `PickPointer` with `pointerId` and `isPrimary`.
- `PICK_MOVE_TOLERANCE_PX = 4` - how far a mouse may travel between press
  and release and still pick, as a Manhattan sum in CSS pixels.
- `TOUCH_MOVE_TOLERANCE_PX = 15` - the same for a finger or a pen.
- `PointerOrigin` — `{ x, y }`, where a `pointerdown` happened.
- `PickPointer` - `{ button, clientX, clientY, pointerType, target }`. Not
  `PointerEvent`: these fields are the whole of what the decision reads,
  and a test must be able to construct one without a DOM. `target` is compared
  by identity only.
- `pickOrigin(down, surface) → PointerOrigin | undefined` - the origin of a
  press on `surface`, or `undefined` for a press anywhere else. Never throws.
- `isPickGesture(down, up, surface) → boolean` — never throws.

## Invariants & assumptions

- **Only the drawing surface picks.** The view listens on its container, and
  the container also holds DOM panels: the light dialog is a child of it. A
  click on one of the dialog's buttons used to bubble into a pick at the
  button's point and order the NPC to whatever ground lay beneath it, and the
  walk then kept the scene repainting under the dialog's own measurements (the
  light dialog e2e failed intermittently on exactly that). A press elsewhere
  records no origin (`pickOrigin`), and a release elsewhere is refused, so a
  gesture that starts or ends on a control never picks. The light dialog is
  the only DOM child of the container that takes pointer events. Every other
  one sets `pointer-events: none` on purpose and so is never the event
  target: a click on it reaches the canvas and still picks. These are the
  loading overlay (`loading-overlay.ts`: clicking the view under it is how a
  user retries a slow load), the `?perf=1` frame readout
  (`building-view.ts`) and the perf stats panels (the framework's
  `perf-stats-overlay.ts`). A new child that takes pointer events falls
  under this guard: a press or release on it never picks.
- **A finger has a wider budget than a mouse.** It rolls a few pixels while it
  taps. With the mouse's 4 px, a tap that slipped by 6 px did nothing. 15 px is
  what Leaflet allows a tap in the 2D map beside it. Anything that is not
  `"mouse"` gets it.
- **The whole path counts, not only its ends.** A drag that comes back to where
  it began is refused, and so are all fingers of a pinch.
- **Fingers are not counted.** A release can be lost, and a count would then
  refuse every later tap. The next first finger (`isPrimary`) starts afresh.
- **The secondary button never picks** (R13-7, DEC-R13-8). Before this module,
  `building-view.ts` picked on `pointerup` without reading `event.button`, so a
  right-click ordered the NPC _and_ opened the browser's context menu. The
  channel is now reserved and empty — right-click does nothing app-specific, and
  the browser menu still appears, which is the accepted cost DEC-R13-8 states.
- **A touch tap needs no exemption.** Pointer Events specifies `button: 0` for a
  touch contact on `pointerdown` and `pointerup` alike, so the primary-button
  test admits touch and pen taps unchanged.
  - The alternative shape — `button === 0 || pointerType !== "mouse"` — is
    **wrong, not merely redundant**: a pen barrel-button press reports
    `button: 2` with `pointerType: "pen"` and would sail through as an order.
- **`button` is external data.** Anything that is not exactly `0` refuses,
  including the `-1` "no button changed" sentinel, so an unexpected value falls
  on the safe side rather than being read as primary.
- **No recorded press refuses rather than guesses.** `down === undefined` means a
  pointer entered the canvas already pressed, or the view re-armed between the
  events. Measuring against a guessed origin would make a drag starting
  off-canvas read as a tap.
- **The button is checked independently of `down`**, so the two guards cannot be
  reordered into one that lets a right-click through when no press was recorded.
- **The tolerance is a Manhattan sum, not a Euclidean distance** — unchanged from
  the value the view carried inline since W12, and the two axes share the budget
  rather than each getting it. It is a wobble budget, not a drag threshold:
  MapControls has already consumed anything that was really a pan.
- **A release ends the gesture whatever the answer**, so a refused right-click
  cannot leave a stale press for the next release to measure against.

## Examples

```ts
const gesture = createPickGesture(canvas);
container.addEventListener("pointerdown", (event) => gesture.press(event));
container.addEventListener("pointermove", (event) => gesture.move(event));
container.addEventListener("pointerup", (event) => {
  if (!gesture.release(event)) return;
  onPick(resolvePick(/* … */));
});
```

## Tests

`pick-gesture.test.ts`: a still primary click; the secondary button refused (the
finding this module exists for); a touch tap accepted through the same
primary-button test; the middle/back buttons and the `-1` sentinel refused; a
drag past the tolerance refused and a wobble at exactly the tolerance accepted;
both axes summed against one budget; a release with no recorded press refused,
including when it is also a secondary release; a release on another element
than the surface, or with no target, refused; `pickOrigin` records a press on
the surface and nothing for a press elsewhere. `createPickGesture`: a finger
that rolled 10 px picks; both budgets at and over their limit; a drag that came
back, and a pinch whichever finger lifts first, refused; a tap after a pinch
whose end was never seen; one pick per press.

`playwright-tests/map-and-cells.spec.js` has the same with real touch events: a
drag and a pinch do nothing, a finger that rolls 8 px picks.

`playwright-tests/scene-3d.spec.js` › the right-click case is the end-to-end
half: a right-click on open ground does not move the agent, while a left-click
does. The light dialog test asserts that its clicks (the back arrow, "Check
heat grid") draw no route.
