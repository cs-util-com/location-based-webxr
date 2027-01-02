/**
 * Whether a pointer gesture is a pick at all (DEC-R13-8).
 *
 * WHY THIS IS ITS OWN MODULE, and not two lines inside the `pointerup` handler.
 * `BuildingView` needs a `WebGLRenderer`, so it has no unit tests — a guard
 * written inside it is a guard whose branches the suite cannot reach. This is
 * the same split `pick.ts` already makes one step later in the chain: the
 * raycast and the listener stay in the view, the judgement lives in a pure
 * module the device layer thinly wraps.
 *
 * FOUR QUESTIONS, ONE ANSWER, and they arrived one at a time:
 *
 * - **Did it land on the scene itself?** The view listens on its container,
 *   and the light dialog is a child of that container, so a click on one of
 *   its buttons bubbled into a pick at the button's point and ordered the NPC
 *   to whatever ground lay beneath it. Only the drawing surface picks.
 * - **Was the pointer still?** MapControls consumes drags, so a release at the
 *   end of a 200 px pan must not select whatever ended up under the cursor.
 * - **Was it one pointer all the way?** A second finger makes a pinch of it,
 *   and a drag that ends where it began was still a drag (`createPickGesture`).
 * - **Was it the primary button?** The ninth session found left-click and
 *   right-click doing the same thing (R13-7): the handler never read
 *   `event.button`, so a right-click ordered the NPC *and* opened the browser's
 *   context menu. DEC-R13-8 reserves the secondary button for the
 *   Google-Maps-style "copy the coordinates here" affordance, and reserving a
 *   channel means first making it inert.
 *
 * @see pick-gesture.ts.md
 */

/**
 * How far a mouse may travel between press and release and still pick,
 * measured as a Manhattan sum in CSS pixels.
 *
 * FOUR, unchanged from the value the view carried inline since W12. It is a
 * wobble budget rather than a drag threshold: MapControls has already handled
 * anything that was actually a pan, so this only has to survive the pointer
 * moving a pixel or two under a firm click.
 */
export const PICK_MOVE_TOLERANCE_PX = 4;

/**
 * The same for a finger or a pen, which roll while they tap: with the mouse's
 * budget most taps on a phone did nothing. 15 is what Leaflet allows a tap, so
 * the map and the scene agree on what a tap is.
 */
export const TOUCH_MOVE_TOLERANCE_PX = 15;

/**
 * The button value a primary click, a touch contact and a pen tip all report.
 *
 * **A TOUCH TAP NEEDS NO EXEMPTION OF ITS OWN.** Pointer Events specifies
 * `button: 0` for a touch contact on both `pointerdown` and `pointerup`, so the
 * primary-button test admits touch and pen taps unchanged. Spelling the
 * exemption as `pointerType !== "mouse"` instead — the shape the plan first
 * proposed — would widen the guard for no gain and let a pen barrel-button press
 * (`button: 2`, `pointerType: "pen"`) through as an order, which is precisely
 * the accidental ordering DEC-R13-8 removes.
 */
const PRIMARY_BUTTON = 0;

/** Where a `pointerdown` happened, in client coordinates. */
export interface PointerOrigin {
  readonly x: number;
  readonly y: number;
}

/**
 * The `PointerEvent` fields the decision reads.
 *
 * Deliberately not `PointerEvent` itself: this module must be constructible in a
 * test without a DOM, and these fields are the whole of what it looks at.
 */
export interface PickPointer {
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  /** "mouse", "touch" or "pen"; anything but a mouse gets the finger's budget. */
  readonly pointerType: string;
  /** The element the event was dispatched to; compared by identity only. */
  readonly target: unknown;
}

/**
 * Where a `pointerdown` counts as the start of a pick: on `surface` itself,
 * or nowhere. A press on a control over the scene records no origin, so the
 * release that follows cannot pick either.
 */
export function pickOrigin(
  down: PickPointer,
  surface: unknown,
): PointerOrigin | undefined {
  if (down.target !== surface) return undefined;
  return { x: down.clientX, y: down.clientY };
}

/**
 * Whether a `pointerup` should produce a pick.
 *
 * `down` is `undefined` when no `pointerdown` was recorded — a pointer that
 * entered the canvas already pressed, a release after the view re-armed, or a
 * press that began on something other than the surface.
 * That is refused rather than measured against a guessed origin, which would
 * make a drag starting off-canvas read as a tap.
 *
 * The button is checked BEFORE the distance, and both are checked independently
 * of `down`, so the two guards cannot be reordered into one that lets a
 * right-click through.
 */
export function isPickGesture(
  down: PointerOrigin | undefined,
  up: PickPointer,
  surface: unknown,
): boolean {
  if (up.button !== PRIMARY_BUTTON) return false;
  if (up.target !== surface) return false;
  if (down === undefined) return false;
  return isStill(down, up);
}

/** Whether the pointer is still within its budget of where it was pressed. */
function isStill(down: PointerOrigin, now: PickPointer): boolean {
  const moved = Math.abs(now.clientX - down.x) + Math.abs(now.clientY - down.y);
  return (
    moved <=
    (now.pointerType === "mouse"
      ? PICK_MOVE_TOLERANCE_PX
      : TOUCH_MOVE_TOLERANCE_PX)
  );
}

/** A pointer event with the fields that tell one finger from another. */
export interface TrackedPointer extends PickPointer {
  readonly pointerId: number;
  /** False for every finger that joins another one. */
  readonly isPrimary: boolean;
}

/**
 * Watches one surface's pointer events and says which release is a pick.
 *
 * NO COUNT OF FINGERS: a release can be lost, and a count would then refuse
 * every later tap. A first finger always starts afresh instead.
 */
export function createPickGesture(surface: unknown): {
  press(event: TrackedPointer): void;
  move(event: TrackedPointer): void;
  /** Whether this release is a pick. Ends the gesture whatever the answer. */
  release(event: TrackedPointer): boolean;
} {
  let pressed: { id: number; origin: PointerOrigin } | undefined;
  return {
    press(event) {
      const origin = event.isPrimary ? pickOrigin(event, surface) : undefined;
      pressed = origin && { id: event.pointerId, origin };
    },
    move(event) {
      if (pressed?.id === event.pointerId && !isStill(pressed.origin, event)) {
        pressed = undefined;
      }
    },
    release(event) {
      const origin =
        pressed?.id === event.pointerId ? pressed.origin : undefined;
      pressed = undefined;
      return isPickGesture(origin, event, surface);
    },
  };
}
