/**
 * The tour's side of the 3D view's gestures: what the drag maths
 * (`gizmo-maths.ts`, `gesture.ts`, `editor3d-input.ts`) leaves to its
 * caller, since it knows no latitude and longitude. The tour's poses as a
 * `PoseSpace` (the rules of `pose-edits.ts` over the scene's ground), a
 * placeable as a gesture's target, a gesture's edit as the placement edit
 * the session writes, and the page as the input asks for it.
 *
 * @see tour-gesture.ts.md
 */
import type { UnknownAction } from "@reduxjs/toolkit";

import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { TOUR_GROUND_MAX_BEND_DEG } from "gps-plus-slam-app-framework/ar/tour-short-text";
import type { GroundPlace } from "gps-plus-slam-editor-kit/chrome";

import { FOLDER_PREFIX } from "../editor/editor-model.js";
import { editorViewActions, STATION_LOCKED } from "../editor/editor-view.js";
import type { PlaceEdit } from "../placement/place-edits.js";
import type { Placeable, PlaceRef } from "../placement/placeables.js";
import type { PlaceExtent } from "../placement/placement-rows.js";
import type { InputPage } from "./editor3d-input.js";
import type { GestureEdit, GestureTarget, PoseSpace } from "./gesture.js";
import type { ScreenPoint, WorldPoint } from "./gizmo-maths.js";
import {
  headingOfGeo,
  liftedGeo,
  nudgedGeo,
  placedGeo,
  turnedGeo,
  type Place,
} from "./pose-edits.js";

/** The scene's ground as the tour's poses read it. */
export interface GeoGround {
  /** The place under a point of the world (degrees). */
  placeOf(at: WorldPoint): Place;
  /** The ground's ELLIPSOIDAL height at a place, or null where none has
   *  loaded. */
  groundAt(place: Place): number | null;
}

/** A placeable as a gesture edits it. */
export type TourTarget = GestureTarget<QrGeoPose, PlaceRef> & {
  readonly extent: PlaceExtent | null;
};

/** The page as the 3D view's editing asks it: the input's page in the
 *  tour's own terms (the store's actions, a placement edit, a ground
 *  place). */
export interface TourInputPage extends Omit<
  InputPage<QrGeoPose, PlaceRef>,
  | "gestureStarted"
  | "gestureEnded"
  | "commit"
  | "editedWhole"
  | "sayLocked"
  | "groundMenu"
> {
  dispatch(action: UnknownAction): void;
  /** Write a gesture's edit (one undo step). False: the page refused it
   *  and said why. */
  commit(edit: PlaceEdit): boolean;
  /** The ground menu at `point`, for the ground's place there (its
   *  ellipsoidal height; null where no ground has loaded) and the station
   *  whose found circle holds it (`station:<id>`; null: none). */
  groundMenu(
    point: ScreenPoint,
    place: GroundPlace | null,
    station: string | null,
  ): void;
}

/** Whether two poses are the same pose, field by field. */
function sameGeo(a: QrGeoPose, b: QrGeoPose): boolean {
  return (
    a.lat === b.lat &&
    a.lon === b.lon &&
    a.alt === b.alt &&
    a.headingDeg === b.headingDeg &&
    (a.rotation ?? []).join() === (b.rotation ?? []).join()
  );
}

/** The tour's poses over `ground`, read at each use. */
export function geoPoseSpace(ground: GeoGround): PoseSpace<QrGeoPose> {
  return {
    headingOf: headingOfGeo,
    turned: turnedGeo,
    startMove(geo) {
      // Read at the first try that needs it: it may load after the press.
      let groundBefore: number | null = null;
      return (to) => {
        const place = ground.placeOf(to);
        groundBefore ??= ground.groundAt(geo);
        const groundAfter = ground.groundAt(place);
        return groundBefore === null || groundAfter === null
          ? null
          : placedGeo(geo, place, groundBefore, groundAfter);
      };
    },
    nudged: (geo, eastM, northM) =>
      nudgedGeo(geo, eastM, northM, (place) => ground.groundAt(place)),
    lifted: liftedGeo,
    same: sameGeo,
  };
}

/** `p` as a gesture's target, its gizmo at `centre` (the ground under
 *  a block, a station's own point), with every dot its row gives. */
export function gestureTargetOf(p: Placeable, centre: WorldPoint): TourTarget {
  return {
    ref: p.ref,
    pose: p.geo,
    turns: p.turns,
    lifts: p.lifts,
    extent: p.extent,
    ...(p.bendDeg === undefined
      ? {}
      : { bend: { deg: p.bendDeg, maxDeg: TOUR_GROUND_MAX_BEND_DEG } }),
    locked: p.locked,
    centre,
    ...(p.group ? { members: p.members } : {}),
  };
}

/** A gesture's edit as the placement edit the session writes. */
export function placeEditOf(edit: GestureEdit<QrGeoPose, PlaceRef>): PlaceEdit {
  return edit.kind === "pose"
    ? { kind: "pose", ref: edit.ref, geo: edit.pose }
    : edit;
}

/** The ground's place at `at`, or null where its height has not loaded. */
function groundPlaceAt(ground: GeoGround, at: WorldPoint): GroundPlace | null {
  const place = ground.placeOf(at);
  const alt = ground.groundAt(place);
  return alt === null ? null : { ...place, alt };
}

/** The input's page over the tour's: a gesture's start and end go to the
 *  store's `editorView`, and a world point becomes a ground place. */
export function inputPageOf(
  page: TourInputPage,
  ground: GeoGround,
): InputPage<QrGeoPose, PlaceRef> {
  return {
    gestureStarted(id, handle) {
      page.dispatch(editorViewActions.gestureStarted({ id, handle }));
    },
    gestureEnded() {
      page.dispatch(editorViewActions.gestureEnded());
    },
    selected: () => page.selected(),
    select(id) {
      page.select(id);
    },
    mayEdit: () => page.mayEdit(),
    commit(edit) {
      return page.commit(placeEditOf(edit));
    },
    remove(selection) {
      page.remove(selection);
    },
    duplicate(selection) {
      page.duplicate(selection);
    },
    // A plain folder; a code has no target either and is read-only here,
    // as on the map.
    editedWhole: (selection) => selection.startsWith(FOLDER_PREFIX),
    say(text) {
      page.say(text);
    },
    sayLocked() {
      page.say(STATION_LOCKED);
    },
    groundMenu(point, at, station) {
      page.groundMenu(
        point,
        at === null ? null : groundPlaceAt(ground, at),
        station,
      );
    },
    objectMenu(point, id) {
      page.objectMenu(point, id);
    },
    keysFree: (event) => page.keysFree(event),
  };
}
