/**
 * The 3D view's pointer, touch and keys for editing (the design's): select
 * first, then drag a handle of the gizmo; a click selects what is under
 * the pointer (nothing: none), a double click or a double tap frames it;
 * the keys nudge, turn, lift, delete and duplicate the selection; two
 * fingers move the camera only, and a second finger during a drag cancels
 * the drag. A right click that did not move (a right drag pans), or a
 * finger's long press, opens the page's object menu on an object drawn
 * there (`InputPage.objectMenu`), else its ground menu with the point of
 * the ground under it and the station whose found circle holds it
 * (`InputPage.groundMenu`).
 *
 * What it tells the page: a gesture's start (`gestureStarted`) and end
 * (`gestureEnded`), and the one edit of a finished gesture (`commit`) -
 * one undo step. Nothing during a drag's frames: the preview is the scene's
 * (`InputScene.preview`). A held key is one gesture: its repeats move the
 * preview, and letting go of the keys writes one edit. A locked station
 * (`GestureTarget.locked`) takes no pose key and no drag of its middle or
 * knob: its radius dots stay.
 *
 * While the scene waits for a click (`InputScene.clickWaited`: the
 * inspector's "click the model"), a press starts no gesture and a click
 * answers the wait (`answerClick`) instead of selecting; a drag still
 * moves the camera.
 *
 * The camera's controls keep their own input; a gesture locks them
 * (`InputScene.lockCamera`) rather than hide events from them, so their
 * bookkeeping of the pointers stays whole. Two fingers are the controls'
 * own (the globe's pinch, twist and tilt): they are left free for them,
 * unless a drag the first finger began held them off, which then lasts
 * until every finger is up.
 *
 * @see editor3d-input.ts.md
 */
import {
  poseLocked,
  startGesture,
  startKeyGesture,
  type Gesture,
  type GestureEdit,
  type GesturePreview,
  type GestureTarget,
  type GestureWorld,
  type KeyGesture,
  type PoseSpace,
} from "./gesture.js";
import {
  sceneKey,
  type GizmoHandle,
  type ScreenPoint,
  type WorldPoint,
} from "./gizmo-maths.js";
import { createLongPress, LONG_PRESS } from "../editor/long-press.js";

/** What the input reads of the scene and asks of it. */
export interface InputScene<Pose, Ref> {
  /** The selection as a gesture's target; null for none, or one without
   *  handles (a code). */
  target(selection: string): GestureTarget<Pose, Ref> | null;
  /** The gizmo's handle under a pointer; null: the camera's. */
  handleAt(pointer: ScreenPoint): GizmoHandle | null;
  /** What a click at a pointer selects; null: nothing. On the ground
   *  inside a station's found circle that is the station. */
  pickAt(pointer: ScreenPoint): string | null;
  /** The object drawn under a pointer (a station's marker, an item, a
   *  code), not the ground of a station's circle; null: none. */
  objectAt(pointer: ScreenPoint): string | null;
  readonly world: GestureWorld;
  /** How the targets' poses are read and changed. */
  readonly space: PoseSpace<Pose>;
  /** Draw a gesture's preview of `target` (null: the tour as it is). */
  preview(
    target: GestureTarget<Pose, Ref>,
    preview: GesturePreview<Pose> | null,
  ): void;
  /** The handle drawn larger (under the pointer, or held). */
  hover(handle: GizmoHandle | null): void;
  /** The globe's camera controls take no input while locked (their
   *  `lease`), and a coast stops. */
  lockCamera(on: boolean): void;
  /** Fly to a selection (a double click or a double tap). */
  frame(selection: string): void;
  /** A click on the scene is waited for: a press then starts no gesture,
   *  and a click answers the wait instead of selecting. */
  clickWaited?(): boolean;
  /** The waited click, at a pointer. */
  answerClick?(pointer: ScreenPoint): void;
  /** The globe's "camera-step": an arrow key with nothing selected.
   *  Without it the arrows only stay off the page. */
  stepCamera?(code: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown"): void;
  /** The globe's "camera-zoom": a double click on nothing (the ground or
   *  the sky). Without it such a double click does nothing. */
  zoomTowards?(pointer: ScreenPoint): void;
}

/** What the input asks of the page. */
export interface InputPage<Pose, Ref> {
  /** A gesture began on the selection `id`: a drag of `handle`, or a hold
   *  of the keys. */
  gestureStarted(id: string, handle: GizmoHandle | "key"): void;
  /** The gesture under way ended, written or not. */
  gestureEnded(): void;
  /** The page's selection. */
  selected(): string | null;
  select(id: string | null): void;
  /** Whether a change may start now: asked before a drag or a hold of the
   *  keys. False: the page has said why. */
  mayEdit(): boolean;
  /** Write a gesture's edit (one undo step). False: the page refused it
   *  and said why. */
  commit(edit: GestureEdit<Pose, Ref>): boolean;
  remove(selection: string): void;
  duplicate(selection: string): void;
  /** Whether `selection`, though it has no target in the scene, is still
   *  removed and duplicated by the page as a whole. */
  editedWhole(selection: string): boolean;
  say(text: string): void;
  /** A pose key was refused: the selection is locked. */
  sayLocked(): void;
  /** A right click (a long press of a finger) on the scene's ground: the
   *  ground menu at `point`, for the ground's point in the world there
   *  (null where the pointer meets no loaded ground) and the station whose
   *  found circle holds it (what `pickAt` says; null: none). */
  groundMenu(
    point: ScreenPoint,
    at: WorldPoint | null,
    station: string | null,
  ): void;
  /** A right click (a long press of a finger) on an object: the object
   *  menu at `point` for `id` (the page selects it). */
  objectMenu(point: ScreenPoint, id: string): void;
  /** The keys are the view's: no dialog shows, no field has the focus. */
  keysFree(event: KeyboardEvent): boolean;
}

const ARROWS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const;
const isArrow = (code: string): code is (typeof ARROWS)[number] =>
  (ARROWS as readonly string[]).includes(code);

/** The input's numbers (the design's). */
export const INPUT = Object.freeze({
  /** A press that moved less than this is a click, this far or more a
   *  drag (px; `tapPx` for a finger), as `GLOBE_GESTURES.dragPx` reads it. */
  clickPx: 4,
  tapPx: 8,
  /** Two taps within this, this close, are a double tap. */
  doubleTapMs: 400,
  doubleTapPx: 30,
});

/** Said when a second finger cancels a drag (the design's words). */
export const TWO_FINGER_CANCEL =
  "Two fingers move the camera - the edit was undone";

interface Press {
  readonly id: number;
  readonly at: ScreenPoint;
  readonly touch: boolean;
  readonly button: number;
  moved: boolean;
  /** Part of a two-finger touch: never a click. */
  multi: boolean;
  /** The browser asked for the context menu while the button was down
   *  (as it does on some systems): the ground menu opens on the release,
   *  if the press did not move (a right drag pans). */
  menuOnRelease?: boolean;
}

/**
 * The input on `element` (the 3D view's box: its presses are read before
 * the globe's camera controls on the canvas see them) and the window's keys, until `dispose`. Only a
 * press on `surface` (the canvas) is the scene's: the docks over the view
 * keep theirs; a pointer's position is read against it. `frame` is called
 * each frame (a drag waiting for its ground tries again; a gesture whose
 * selection went is cancelled).
 */
export function createSceneInput<Pose, Ref>(input: {
  readonly element: HTMLElement;
  readonly surface: HTMLElement;
  readonly scene: InputScene<Pose, Ref>;
  readonly page: InputPage<Pose, Ref>;
  /** A mouse press that moved this far (px) or less is a click; the
   *  globe passes its routing table's `dragPx`. */
  readonly clickPx?: number;
}) {
  const { element, surface, scene, page } = input;
  const clickPx = input.clickPx ?? INPUT.clickPx;
  let drag: {
    readonly gesture: Gesture<Pose, Ref>;
    readonly selection: string;
    readonly pointerId: number;
  } | null = null;
  let held: {
    readonly gesture: KeyGesture<Pose, Ref>;
    readonly selection: string;
    readonly codes: Set<string>;
  } | null = null;
  let press: Press | null = null;
  /** The press that ended last, until the next: the context menu a
   *  browser sends after a right button's release reads it. */
  let lastPress: Press | null = null;
  const fingers = new Map<number, ScreenPoint>();
  let touchBlocked = false;
  /** A second finger cancelled a drag: the camera's controls never saw
   *  the first finger, so they stay locked until every finger is up. */
  let heldTillUp = false;
  let lastTap: { t: number; at: ScreenPoint } | null = null;
  let hovered: GizmoHandle | null = null;
  /** A finger held still opens the ground menu: iOS sends no context
   *  menu for a long press. Where the browser does send one too, the
   *  first of the two opens it and marks the press moved, so the other
   *  does nothing and the release selects nothing. */
  const longPress = createLongPress({
    ...LONG_PRESS,
    schedule: (run, ms) => window.setTimeout(run, ms),
    cancel: (id) => {
      window.clearTimeout(id);
    },
    fire: (at) => {
      const p = press;
      if (p === null || !p.touch || p.moved || p.multi || drag !== null) {
        return;
      }
      p.moved = true;
      openMenu(at);
    },
  });

  /** The menu for what is at `at`: an object's, else the ground's. */
  function openMenu(at: ScreenPoint): void {
    const object = scene.objectAt(at);
    if (object !== null) {
      page.objectMenu(at, object);
      return;
    }
    const under = scene.world.groundUnder(at);
    page.groundMenu(at, "at" in under ? under.at : null, scene.pickAt(at));
  }

  const pointOf = (event: {
    clientX: number;
    clientY: number;
  }): ScreenPoint => {
    const r = surface.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  };

  const setHover = (handle: GizmoHandle | null) => {
    if (handle === hovered) return;
    hovered = handle;
    scene.hover(handle);
  };

  /** The drag's end: the store told first, then the edit written, then
   *  the preview dropped (the tour already carries the edit by then). */
  const endDrag = (commit: boolean) => {
    const was = drag;
    if (was === null) return;
    drag = null;
    page.gestureEnded();
    const edit = commit ? was.gesture.edit() : null;
    if (edit !== null) page.commit(edit);
    scene.preview(was.gesture.target, null);
    scene.lockCamera(touchBlocked);
    setHover(null);
    surface.style.cursor = "";
  };

  const endHold = (commit: boolean) => {
    const was = held;
    if (was === null) return;
    held = null;
    page.gestureEnded();
    const edit = commit ? was.gesture.edit() : null;
    if (edit !== null) page.commit(edit);
    scene.preview(was.gesture.target, null);
  };

  const onDown = (event: PointerEvent) => {
    lastPress = null;
    const at = pointOf(event);
    const touch = event.pointerType === "touch";
    // A finger on a dock is not the scene's, unless one already is.
    if (touch && (event.target === surface || fingers.size > 0)) {
      fingers.set(event.pointerId, at);
      longPress.down(event.pointerId, at);
      if (fingers.size > 1) {
        // Two fingers are the camera's controls' (their pinch, twist and
        // tilt): a drag under way is cancelled, the document left as it
        // was.
        touchBlocked = true;
        if (press !== null) press.multi = true;
        if (drag !== null) {
          endDrag(false);
          page.say(TWO_FINGER_CANCEL);
          heldTillUp = true;
        }
        // Free before the controls read this finger (the listener
        // captures), but only when they saw the first one: a finger that
        // started a drag was held from them, and tracking the second alone
        // they would pan, then drop it when the first lifts.
        scene.lockCamera(heldTillUp);
        return;
      }
    }
    if (event.target !== surface) return;
    press = {
      id: event.pointerId,
      at,
      touch,
      button: event.button,
      moved: false,
      multi: touchBlocked,
    };
    if (touchBlocked || event.button !== 0 || drag !== null || held !== null) {
      return;
    }
    if (scene.clickWaited?.() === true) return;
    const selection = page.selected();
    if (selection === null) return;
    const target = scene.target(selection);
    if (target === null) return;
    const handle = scene.handleAt(at);
    if (handle === null) return;
    if (!page.mayEdit()) {
      // The page shows its question over the scene, and the release may
      // never come here: nothing keeps this press, the camera's controls
      // (which read it after this listener) included.
      event.preventDefault();
      event.stopImmediatePropagation();
      press = null;
      fingers.delete(event.pointerId);
      longPress.cancel();
      return;
    }
    // Before the camera controls read this press (the listener captures),
    // and before the gesture reads the pointer: the lock stops a coast, so
    // the camera stands still from here. (A press on the canvas ends the
    // opening approach in the same event, `approach.takeOver`, so no
    // flight outlives the press.)
    scene.lockCamera(true);
    const gesture = startGesture(handle, target, at, scene.world, scene.space);
    if (gesture === null) {
      scene.lockCamera(touchBlocked);
      return;
    }
    event.preventDefault();
    longPress.cancel();
    drag = { gesture, selection, pointerId: event.pointerId };
    page.gestureStarted(selection, handle);
    setHover(handle);
    surface.style.cursor = "grabbing";
  };

  /** A press that went the click distance (a finger's tap distance) from
   *  where it began is no click any more. */
  const travelled = (p: Press, at: ScreenPoint) => {
    const d = Math.hypot(at.x - p.at.x, at.y - p.at.y);
    if (d >= (p.touch ? INPUT.tapPx : clickPx)) p.moved = true;
  };

  /** A drag of a group's grip that ended as a click (it never went the
   *  click distance) on one of its members: that member, to select alone;
   *  null otherwise. */
  const memberClicked = (event: PointerEvent): string | null => {
    const p = press;
    const members = drag?.gesture.target.members;
    if (
      members === undefined ||
      p === null ||
      event.pointerId !== p.id ||
      event.type !== "pointerup" ||
      p.moved ||
      p.multi
    ) {
      return null;
    }
    const hit = scene.pickAt(p.at);
    return hit !== null && members.includes(hit) ? hit : null;
  };

  const onMove = (event: PointerEvent) => {
    const at = pointOf(event);
    if (event.pointerType === "touch" && fingers.has(event.pointerId)) {
      fingers.set(event.pointerId, at);
      longPress.move(event.pointerId, at);
    }
    if (drag !== null && event.pointerId === drag.pointerId) {
      drag.gesture.move(at, event.shiftKey);
      scene.preview(drag.gesture.target, drag.gesture.preview());
      if (press !== null) travelled(press, at);
      return;
    }
    if (press !== null && event.pointerId === press.id) {
      travelled(press, at);
      return;
    }
    // A mouse over the scene (not a dock): the handle under it drawn
    // larger.
    if (
      event.pointerType === "mouse" &&
      event.buttons === 0 &&
      event.target === surface
    ) {
      const selection = page.selected();
      const handle =
        selection !== null &&
        scene.target(selection) !== null &&
        scene.clickWaited?.() !== true
          ? scene.handleAt(at)
          : null;
      setHover(handle);
      if (scene.clickWaited?.() !== true) {
        surface.style.cursor = handle === null ? "" : "grab";
      }
    }
  };

  const onEnd = (event: PointerEvent) => {
    const at = pointOf(event);
    if (event.pointerType === "touch") {
      fingers.delete(event.pointerId);
      longPress.end(event.pointerId);
      if (fingers.size === 0 && touchBlocked) {
        touchBlocked = false;
        heldTillUp = false;
        if (drag === null) scene.lockCamera(false);
      }
    }
    const wasDrag = drag !== null && event.pointerId === drag.pointerId;
    // A click on a group's member picks that member alone: the drag its
    // press began writes nothing.
    const member = wasDrag ? memberClicked(event) : null;
    if (wasDrag) endDrag(event.type === "pointerup" && member === null);
    if (member !== null) page.select(member);
    const p = press;
    if (p === null || event.pointerId !== p.id) return;
    press = null;
    lastPress = p;
    if (p.menuOnRelease === true) {
      if (event.type === "pointerup" && !p.moved && !p.multi) {
        openMenu(p.at);
      }
      return;
    }
    if (
      event.type !== "pointerup" ||
      wasDrag ||
      p.moved ||
      p.multi ||
      p.button !== 0
    ) {
      return;
    }
    if (scene.clickWaited?.() === true) {
      scene.answerClick?.(at);
      return;
    }
    const hit = scene.pickAt(at);
    page.select(hit);
    if (!p.touch) return;
    const t = event.timeStamp;
    if (
      lastTap !== null &&
      t - lastTap.t < INPUT.doubleTapMs &&
      Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < INPUT.doubleTapPx
    ) {
      lastTap = null;
      // As a double click: an object is framed, nothing zoomed toward.
      if (hit !== null) scene.frame(hit);
      else scene.zoomTowards?.(at);
    } else {
      lastTap = { t, at };
    }
  };

  /** The object or ground menu: a right click that did not move (a right
   *  drag is the camera's pan), or a finger's long press. */
  const onContextMenu = (event: MouseEvent) => {
    // The browser's own menu never opens over the scene.
    event.preventDefault();
    if (drag !== null) return;
    const p = press ?? lastPress;
    lastPress = null;
    if (p !== null && (p.moved || p.multi)) return;
    if (p !== null && p === press) {
      // Sent while the button is down: wait for the release, which tells
      // a click from a pan. A finger's long press opens it now, and its
      // release selects nothing.
      if (!p.touch) {
        p.menuOnRelease = true;
        return;
      }
      p.moved = true;
    }
    openMenu(pointOf(event));
  };

  const onDoubleClick = (event: MouseEvent) => {
    // A finger's double tap is answered on its release (`onEnd`); the
    // dblclick a browser may add after it would zoom or frame twice.
    if (lastPress?.touch === true) return;
    if (scene.clickWaited?.() === true) return;
    const at = pointOf(event);
    const hit = scene.pickAt(at);
    if (hit === null) {
      scene.zoomTowards?.(at);
      return;
    }
    page.select(hit);
    scene.frame(hit);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (drag !== null || !page.keysFree(event)) return;
    const key = sceneKey(event);
    if (key === null) return;
    const selection = page.selected();
    if (key.kind === "delete" || key.kind === "duplicate") {
      // What has no target is read-only here, unless the page edits it as
      // a whole.
      if (selection === null) return;
      if (!page.editedWhole(selection) && scene.target(selection) === null) {
        return;
      }
      event.preventDefault();
      endHold(true);
      if (key.kind === "delete") page.remove(selection);
      else page.duplicate(selection);
      return;
    }
    // The design's: the arrows are the view's even with nothing selected
    // (they would scroll the page); the other keys only with a selection.
    if (selection === null) {
      if (isArrow(event.code)) {
        event.preventDefault();
        scene.stepCamera?.(event.code);
      }
      return;
    }
    event.preventDefault();
    if (held !== null && held.selection !== selection) endHold(true);
    if (held === null) {
      const target = scene.target(selection);
      if (target === null) return;
      // A locked station's pose keys are refused, said once per press (a
      // held key's repeats say nothing more).
      if (poseLocked(target)) {
        if (!event.repeat) page.sayLocked();
        return;
      }
      if (!page.mayEdit()) return;
      held = {
        gesture: startKeyGesture(target, scene.space),
        selection,
        codes: new Set(),
      };
      page.gestureStarted(selection, "key");
    }
    held.codes.add(event.code);
    held.gesture.press(key);
    scene.preview(held.gesture.target, held.gesture.preview());
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (held === null) return;
    held.codes.delete(event.code);
    if (held.codes.size === 0) endHold(true);
  };

  const onBlur = () => {
    endHold(true);
  };

  element.addEventListener("pointerdown", onDown, true);
  surface.addEventListener("dblclick", onDoubleClick);
  surface.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  return {
    /** Each frame: a drag waiting for its ground tries again (a progress
     *  cursor while it waits); when the selection changed meanwhile (Esc,
     *  a click in the tree) a drag is cancelled and a key hold written -
     *  its nudges were already shown. */
    frame() {
      const selection = page.selected();
      if (drag !== null && drag.selection !== selection) endDrag(false);
      if (held !== null && held.selection !== selection) endHold(true);
      if (drag?.gesture.waiting() === true) {
        drag.gesture.retry();
        scene.preview(drag.gesture.target, drag.gesture.preview());
      }
      if (drag !== null) {
        surface.style.cursor = drag.gesture.waiting() ? "progress" : "grabbing";
      }
    },
    /** Cancel a gesture under way, writing nothing (an undo, a redo). */
    cancel() {
      endDrag(false);
      endHold(false);
    },
    /** The handle of the gesture under way, or null. */
    gesture(): GizmoHandle | "key" | null {
      return drag?.gesture.handle ?? (held === null ? null : "key");
    },
    dispose() {
      endDrag(false);
      endHold(false);
      longPress.cancel();
      element.removeEventListener("pointerdown", onDown, true);
      surface.removeEventListener("dblclick", onDoubleClick);
      surface.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      scene.lockCamera(false);
    },
  };
}
