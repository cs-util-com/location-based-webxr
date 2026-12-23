/** The gestures as the tour runs them, for the tests of a tour's drag: the
 *  test's world says the places and the heights of its ground too, and an
 *  edit comes back as the placement edit the session writes. */
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";

import type { PlaceEdit } from "../../placement/place-edits.js";
import type { PlaceRef } from "../../placement/placeables.js";
import {
  startGesture,
  startKeyGesture,
  type Gesture,
  type GestureWorld,
  type KeyGesture,
} from "../gesture.js";
import type { GizmoHandle, ScreenPoint } from "../gizmo-maths.js";
import {
  geoPoseSpace,
  placeEditOf,
  type GeoGround,
  type TourTarget,
} from "../tour-gesture.js";

/** The scene and its ground, as one stand-in. */
export type TourWorld = GestureWorld & GeoGround;

type Written<G> = Omit<G, "edit"> & { edit(): PlaceEdit | null };

function written<G extends Pick<Gesture<QrGeoPose, PlaceRef>, "edit">>(
  gesture: G,
): Written<G> {
  return {
    ...gesture,
    edit() {
      const edit = gesture.edit();
      return edit === null ? null : placeEditOf(edit);
    },
  };
}

/** `startGesture` over the tour's poses. */
export function startTourGesture(
  handle: GizmoHandle,
  target: TourTarget,
  pressedAt: ScreenPoint,
  world: TourWorld,
): Written<Gesture<QrGeoPose, PlaceRef>> | null {
  const g = startGesture(handle, target, pressedAt, world, geoPoseSpace(world));
  return g === null ? null : written(g);
}

/** `startKeyGesture` over the tour's poses. */
export function startTourKeyGesture(
  target: TourTarget,
  world: TourWorld,
): Written<KeyGesture<QrGeoPose, PlaceRef>> {
  return written(startKeyGesture(target, geoPoseSpace(world)));
}
