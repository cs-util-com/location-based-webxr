/**
 * The creator's previews of the tour's objects (code book refactor plan M2,
 * split out of `creator-setup.ts`): each object rendered by id, rigid in
 * AR when placed in this visit and from geo otherwise - inside the frame of
 * the code nearest it that this visit sighted (M5b), or plainly at the
 * scene root; and the bytes of photos a Finish took out of the placed list.
 *
 * @see creator-previews.ts.md
 */

import type { TourBlock } from "gps-plus-slam-app-framework/ar/tour-blocks";
import { TOUR_MAX_IMAGE_PIXELS } from "gps-plus-slam-app-framework/ar/tour-media";
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  localPoseOf,
  tourObjectBlock,
} from "gps-plus-slam-app-framework/ar/tour-station-pose";
import type { TourLocalPose } from "gps-plus-slam-app-framework/ar/tour-items";
import type { LatLong } from "gps-plus-slam-app-framework/core";
import { selectZeroReference } from "gps-plus-slam-app-framework/state";
import { decodeFrameTexture } from "gps-plus-slam-app-framework/visualization/frame-texture-decoder";
import { Group, Quaternion, Vector3, type Object3D } from "three";
import {
  objectPoseNue,
  renderStationBlocks,
  renderTourObjects,
  type ObjectPoseNue,
  type RenderedTourObjects,
  type TourObjectRendererDeps,
} from "./content-placement.js";
import type { NuePose } from "./visit-anchoring.js";
import { drawnInVisit } from "./visit-drawn-pose.js";
import type { VisitPlacement } from "./visit-settle.js";
import { mountLectern } from "./lectern-view.js";
import { horizontalM } from "./move-with-code.js";
import { objectTitle } from "./object-describe.js";
import type { AuthoringObject } from "./object-editing.js";
import { itemScale } from "./placement/item-ground.js";
import { worldPartOf } from "./play-kinds.js";
import { mountReadingSign } from "./reading-sign.js";
import type { TourViewerSeams } from "./seams.js";
import type {
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import {
  tickEachWorldPart,
  worldEnv,
  type WorldEnv,
  type WorldPart,
} from "./world-part.js";

/**
 * A code this visit sighted or measured (code book plan M5b): the earlier
 * visits' objects nearest it are drawn through it.
 */
interface EarlierCodeFrame {
  readonly levelId: string;
  /** The code's corrected alignment for this visit (GPS-world from
   *  odometry); null for a code MEASURED in this visit, whose nearest
   *  objects are drawn plainly from geo (it has no stored pose to correct
   *  through, M5 design review #6). */
  readonly alignment: readonly number[] | null;
  /** The code's stored pose: which objects are nearest it. */
  readonly geo: LatLong;
}

/** The bytes of the open tour's file at `path`: this page's own first, since
 *  a file brought in here is in no zip yet. Rejects with no tour open, and as
 *  the zip's read does. */
export function readTourFileBytes(
  ctx: Pick<TourViewerSession, "session" | "tourDocument">,
  path: string,
): Promise<Blob> {
  if (ctx.session === null) return Promise.reject(new Error("no tour is open"));
  const own = ctx.tourDocument.bytesAt(path);
  return own === undefined
    ? ctx.session.loadContentEntry(path)
    : Promise.resolve(own);
}

/**
 * How the previews draw what the renderer does not draw itself: the
 * world door (`worldPartOf` of `play-kinds.ts`, asked in the edit mode)
 * and a long text's reading stand and reading sign - the desktop
 * editor's builders, so an item looks in AR as it does there.
 */
export interface CreatorPreviewDrawings {
  readonly worldPart: (block: TourBlock, env: WorldEnv) => WorldPart | null;
  readonly makeLectern: NonNullable<TourObjectRendererDeps["makeLectern"]>;
  readonly makeReadingSign: NonNullable<
    TourObjectRendererDeps["makeReadingSign"]
  >;
}

const PAGE_DRAWINGS: CreatorPreviewDrawings = {
  worldPart: worldPartOf,
  makeLectern: mountLectern,
  // No tap: the creator's sign opens no reader (a tap selects it).
  makeReadingSign: (block) => mountReadingSign(block),
};

/** An item missing from the AR scene because its preview failed. */
interface NotShown {
  readonly object: AuthoringObject["object"];
  /** The cause: "its picture did not load", "its file did not load" or
   *  "it could not be drawn". */
  readonly why: string;
}

/** The object list's note for the items missing from the AR scene now
 *  (newest last): the newest named with its cause, the rest counted - the
 *  note stands in the AR view, where a list of names would be the
 *  station's items in the HUD. */
export function notShownNote(missing: readonly NotShown[]): string {
  const newest = missing.at(-1);
  if (newest === undefined) return "";
  const named = `"${objectTitle(newest.object)}"`;
  const rest = missing.length - 1;
  if (rest === 0) return `${named} is not shown in AR: ${newest.why}.`;
  const more = rest === 1 ? "1 more item" : `${rest} more items`;
  return `${named} and ${more} are not shown in AR: ${newest.why}.`;
}

/**
 * Where a station's frame stands so that an item at `inStation` in it
 * lands on `placed`: `placed` after the inverse of `inStation`. An item
 * the visit holds at an odometry pose thus brings its station's frame
 * along, for the parts that read it.
 */
function frameUnder(placed: NuePose, inStation: TourLocalPose): ObjectPoseNue {
  const turn = new Quaternion(...placed.rotation)
    .multiply(new Quaternion(...inStation.rotation).invert())
    .normalize();
  const at = new Vector3(...placed.position).sub(
    new Vector3(...inStation.position).applyQuaternion(turn),
  );
  return {
    positionNue: [at.x, at.y, at.z],
    rotationNue: [turn.x, turn.y, turn.z, turn.w],
  };
}

const inNue = ({ position, rotation }: NuePose): ObjectPoseNue => ({
  positionNue: position,
  rotationNue: rotation,
});

export interface CreatorPreviews {
  /** Bring the previews in line with the tour's objects now. */
  sync(): void;
  /** The last sync found no zero: sync again once it lands. */
  waitingForZero(): boolean;
  /** A creator's AR visit began (`scene` is the session's). */
  beginVisit(scene: Object3D): void;
  /** A visit ended: what the previews were made from, and the frame, go
   *  (the previews themselves are disposed by the entry's teardown). */
  endVisit(): void;
  /** A visit is running (its earlier-visits frame exists). */
  inVisit(): boolean;
  /** Draw the earlier visits' objects through the frames of the codes this
   *  visit sighted, each object through the code nearest it (M5b); none:
   *  from geo at the scene root. */
  placeEarlier(frames: readonly EarlierCodeFrame[]): void;
  /** The alignment an item standing at `geo` is drawn through now: that of
   *  the code whose frame it hangs in; null in the plain frame, which is
   *  the visit's own. */
  drawnThrough(geo: LatLong): readonly number[] | null;
  /** Keep a finished photo's bytes for its preview. */
  keepFinishedPhoto(id: string, blob: Blob): void;
  /** One frame of the previews: an item turned in this visit follows its
   *  stored place as the alignment eases; then every drawn item that takes
   *  a frame (an icon that keeps its
   *  size on the screen, a figure turning to the camera, a selected
   *  character's bubble), seen from the viewer's camera; none: nothing. */
  tick(nowMs: number): void;
  /** A tour closed: its previews and kept photo bytes go. */
  reset(): void;
  /** The items missing from the AR scene now, in the order they failed:
   *  what a report that waited words its note from. */
  notShownNow(): readonly NotShown[];
}

export function wireCreatorPreviews(deps: {
  ctx: TourViewerSession;
  arStore: Pick<TourViewerStore, "getState">;
  seams: Pick<
    TourViewerSeams,
    | "getScene"
    | "getArWorldGroup"
    | "createLabel"
    | "getViewerCamera"
    | "loadGlbModel"
    | "enableClipping"
  >;
  /** A visitor renders no previews. */
  creator: boolean;
  /** The tour's objects now (`object-editing.ts`'s `objects`). */
  objects: () => readonly AuthoringObject[];
  /** The selected item's id (`object-editing.ts`'s `selected`); none:
   *  nothing is selected. */
  selected?: () => string | null;
  /** The view's height in CSS px, for the camera's lens; the window's
   *  unless a test injects one. */
  viewHeightPx?: () => number;
  /** Decodes a photo's bytes into a texture; `decodeFrameTexture` unless a
   *  test injects one (node cannot decode). */
  decodePhoto?: typeof decodeFrameTexture;
  /** The door and the stands; the page's own unless a test injects them
   *  (node has no canvas). */
  drawings?: CreatorPreviewDrawings;
  /** An item's preview failed (`notShownNow` lists every item missing
   *  now). Called once per new failure, never again for a render that
   *  fails as it did (a sync retries a throw). */
  notShown?: () => void;
}): CreatorPreviews {
  const { ctx, arStore, seams, creator } = deps;
  const decodePhoto = deps.decodePhoto ?? decodeFrameTexture;
  const drawings = deps.drawings ?? PAGE_DRAWINGS;
  const viewHeightPx =
    deps.viewHeightPx ??
    (() => (typeof window === "undefined" ? 0 : window.innerHeight));
  /**
   * The world parts each preview drew, by object id: what `tick` frames.
   * three.js objects, so a side table beside the store, emptied with the
   * previews (a part's own dispose comes with its preview's).
   */
  const partsById = new Map<string, readonly WorldPart[]>();
  /** Every part of `partsById`, the one set a frame walks (no copy per
   *  frame). */
  const ticked = new Set<WorldPart>();
  function forgetParts(id: string): void {
    for (const part of partsById.get(id) ?? []) ticked.delete(part);
    partsById.delete(id);
  }
  /** A preview sync found no zero yet (see `syncPreviews`): the store
   *  subscription runs it again once the zero lands. */
  let previewsWaitForZero = false;

  /**
   * The plain frame for the earlier visits' objects during this AR visit
   * (plan §3.2 "Earlier visits' objects on re-entry"): at the scene root
   * with the identity, placing an object from its geo like the viewer's
   * content. Null outside a visit.
   */
  let earlierFrame: Group | null = null;

  /**
   * The codes the earlier objects are drawn through (code book plan M5b),
   * by level: each code this visit sighted with an accepted correction has
   * a frame under the AR world group with the corrected alignment's inverse
   * - which puts each object where the code says, rigid in AR, because the
   * corrected alignment does not depend on the visit's GPS alignment
   * (`visit-anchoring.ts`); a code measured in this visit has none (its
   * objects are drawn plainly). `holder` is what the frame was added to:
   * it is removed through it (the e2e fakes' nodes set no `parent`).
   */
  interface Anchor {
    geo: EarlierCodeFrame["geo"];
    alignment: EarlierCodeFrame["alignment"];
    frame: { readonly group: Group; readonly holder: Object3D } | null;
  }
  const anchors = new Map<string, Anchor>();

  /** The code nearest `geo` horizontally; null with none. No reach
   *  limit: with one code every object stays in its frame, as before. */
  function anchorFor(geo: EarlierCodeFrame["geo"]): Anchor | null {
    let best: Anchor | null = null;
    let bestM = Number.POSITIVE_INFINITY;
    for (const anchor of anchors.values()) {
      const m = horizontalM(anchor.geo, geo);
      if (m < bestM) {
        best = anchor;
        bestM = m;
      }
    }
    return best;
  }

  /** The node an object that is not rigid in AR is drawn in: the frame of
   *  the code nearest it (plain for a code measured here), or the plain
   *  frame with none. */
  function frameFor(geo: EarlierCodeFrame["geo"]): Object3D | null {
    return anchorFor(geo)?.frame?.group ?? earlierFrame;
  }

  /** An entry placed or turned in THIS visit keeps its turn in AR: it hangs
   *  under the world group and in no code's frame. */
  function isRigid(entry: AuthoringObject): boolean {
    return placementNow(entry) !== null;
  }

  /** The entry's placement when it is of THIS visit; null otherwise. */
  function placementNow(entry: AuthoringObject): VisitPlacement | null {
    const placement = entry.placed?.placement;
    return placement?.visit === ctx.arSessionGeneration ? placement : null;
  }

  /** Put a rendered preview in the frame its object belongs to now - a
   *  move, never a new render (M5b review #3: a re-render blinked every
   *  earlier object and decoded every hosted photo again). */
  function attach(entry: AuthoringObject, root: Object3D): void {
    if (isRigid(entry)) return;
    const target = frameFor(entry.object.geo);
    if (target !== null && root.parent !== target) target.add(root);
  }

  /** Remove a code's frame through the node it was added to. */
  function dropFrame(
    frame: { readonly group: Group; readonly holder: Object3D } | null,
  ): void {
    if (frame === null) return;
    frame.holder.remove(frame.group);
    frame.group.removeFromParent();
  }

  /**
   * Where a preview goes. An object placed or moved in THIS visit is RIGID
   * in AR: under the world group at its odometry pose (`at`), where GPS
   * re-solves move it together with the camera. One only TURNED in this
   * visit hangs there too, with its turn, and follows its geo's place
   * (`followPlaces`). Anything else has only its geo (`at` null) and is
   * placed from it in `fromGeo` - the earlier visits' frame, or the scene
   * root outside a visit.
   */
  function previewFrame(
    entry: AuthoringObject,
    fromGeo: Object3D,
    zero: LatLong,
  ): { readonly scene: Object3D; readonly at: NuePose | null } {
    const group = seams.getArWorldGroup();
    const at = group === null ? null : heldAt(entry, group, zero);
    return at === null || group === null
      ? { scene: fromGeo, at: null }
      : { scene: group, at };
  }

  /** Where an entry of THIS visit is drawn under the world group now; null
   *  for one drawn from its geo alone. */
  function heldAt(
    entry: AuthoringObject,
    group: Object3D,
    zero: LatLong,
  ): NuePose | null {
    const placement = placementNow(entry);
    if (placement === null) return null;
    if (placement.place !== "geo") return placement.local;
    group.updateWorldMatrix(true, false);
    return drawnInVisit({
      object: entry.object,
      placement,
      visit: placement.visit,
      // The group as it is drawn, eased into the visit's alignment.
      alignment: group.matrixWorld.toArray(),
      zero,
      drawnThrough: drawnThrough(entry.object.geo),
    });
  }

  /**
   * The drawn items this visit only turned, by id. Their turn is the
   * room's, their place their geo's, and no one frame has both: they hang
   * under the world group, and their root is shifted by what their place
   * moved there since they were rendered.
   */
  const following = new Map<
    string,
    {
      entry: AuthoringObject;
      readonly root: Object3D;
      /** The root's place, and the item's, as rendered. */
      readonly rootAt: Vector3;
      readonly itemAt: Vector3;
    }
  >();

  /** Bring every item of `following` to its geo's place as it is now. */
  function followPlaces(): void {
    if (following.size === 0) return;
    const group = seams.getArWorldGroup();
    const zero = selectZeroReference(arStore.getState());
    if (group === null || zero === null) return;
    for (const { entry, root, rootAt, itemAt } of following.values()) {
      const at = heldAt(entry, group, zero);
      if (at === null) continue;
      root.position
        .set(...at.position)
        .sub(itemAt)
        .add(rootAt);
    }
  }

  /** The alignment of the code whose frame an item at `geo` hangs in. */
  function drawnThrough(geo: LatLong): readonly number[] | null {
    return anchorFor(geo)?.alignment ?? null;
  }

  /**
   * What each preview was rendered from, by object id (authoring plan
   * 2026-09-28-0953 §3.4, M4): its look and where its pose comes from. A
   * preview whose key no longer matches is replaced; one whose object is
   * gone (deleted, or its tour closed) is disposed. Emptied with the
   * previews at each visit's end - the next visit renders everything again.
   */
  const previewKeys = new Map<string, string>();
  /**
   * The items whose preview failed, by id, newest last: what
   * `notShownNow` lists. Forgotten when the item shows, when it is gone,
   * and with the previews. The same item failing again for the same cause
   * (a throw each sync retries, or a settle that moves it) is not
   * reported again.
   */
  const missing = new Map<string, NotShown>();
  function reportMissing(): void {
    deps.notShown?.();
  }
  /**
   * The bytes of photos a Finish took out of the document's entries: the hosted
   * zip does not carry them until the creator uploads the rebuilt one, so
   * their preview reads them from here. Emptied when the tour closes.
   */
  const finishedPhotoBlobs = new Map<string, Blob>();

  function previewKey(entry: AuthoringObject): string {
    const { object } = entry;
    const placement = placementNow(entry);
    const hosting = stationOf(entry);
    // The whole object: any field may be part of its look (a view, a size,
    // a clip). A rigid preview is placed from its local pose, so its geo
    // is not part of the key; one drawn in its station adds its folders'
    // scale and the station's place - for a rigid one as its own pose in
    // it, which is where its station's frame is hung from.
    if (placement !== null) {
      return JSON.stringify([
        { ...object, geo: null },
        placement.local,
        hosting === null ? null : [hosting.pose, hosting.scale],
      ]);
    }
    return JSON.stringify([
      object,
      hosting === null ? null : [hosting.station.geo, hosting.scale],
    ]);
  }

  /**
   * The drawings that a changed pose can move (`moveDrawing`): of models,
   * their file read, and no newer drawing asked for since.
   */
  const movable = new WeakMap<
    RenderedTourObjects,
    { readonly look: string; readonly item: Object3D }
  >();

  /** All that a model's drawing depends on but its pose. */
  function lookOf(entry: AuthoringObject): string {
    const scale = stationOf(entry)?.scale ?? null;
    return JSON.stringify([{ ...entry.object, geo: null }, scale]);
  }

  /**
   * Moves the drawing of a model of which only the pose changed to where a
   * new one would stand, so that its file is not read again.
   *
   * @returns false when it has to be drawn anew.
   */
  function moveDrawing(
    entry: AuthoringObject,
    zero: LatLong,
    fromGeo: Object3D,
  ): boolean {
    const { id, geo } = entry.object;
    const rendered = ctx.placedPreviews.get(id);
    const drawn = rendered && movable.get(rendered);
    if (rendered === undefined || drawn?.look !== lookOf(entry)) return false;
    const { root } = rendered;
    const put = (
      node: Object3D,
      { positionNue, rotationNue }: ObjectPoseNue,
    ) => {
      node.position.set(...positionNue);
      node.quaternion.set(...rotationNue);
    };
    const hosting = stationOf(entry);
    const { scene, at } = previewFrame(entry, fromGeo, zero);
    if (hosting === null) {
      // It may be shifted: it followed its geo.
      root.position.set(0, 0, 0);
      put(drawn.item, at === null ? objectPoseNue(geo, zero) : inNue(at));
    } else {
      const { pose, station } = hosting;
      put(drawn.item, inNue(pose));
      put(
        root,
        at === null ? objectPoseNue(station.geo, zero) : frameUnder(at, pose),
      );
    }
    // A finger may have left it at a matrix of its own.
    root.matrixAutoUpdate = true;
    if (root.parent !== scene) scene.add(root);
    previewKeys.set(id, previewKey(entry));
    settleIn(entry, root, at);
    return true;
  }

  /** A drawing that stands `at` its pose joins what moves it from now on:
   *  its code's frame, or the visit's alignment. */
  function settleIn(
    entry: AuthoringObject,
    root: Object3D,
    at: NuePose | null,
  ): void {
    attach(entry, root);
    if (at === null || placementNow(entry)?.place !== "geo") return;
    following.set(entry.object.id, {
      entry,
      root,
      rootAt: root.position.clone(),
      itemAt: new Vector3(...at.position),
    });
    followPlaces();
  }

  /**
   * New drawings of items that are drawn already, by id: hidden, and in
   * the old one's place once their files are read, so that an edit does not
   * make the item blink. Not in `ctx.placedPreviews` yet.
   */
  const arriving = new Map<string, RenderedTourObjects>();

  function dropArriving(id: string): void {
    arriving.get(id)?.dispose();
    arriving.delete(id);
  }

  function dropPreview(id: string): void {
    forgetParts(id);
    ctx.placedPreviews.get(id)?.dispose();
    ctx.placedPreviews.delete(id);
  }

  /** Dispose every preview and forget what they were made from. */
  function clearPreviews(): void {
    for (const id of arriving.keys()) dropArriving(id);
    previewKeys.clear();
    missing.clear();
    partsById.clear();
    ticked.clear();
    following.clear();
    for (const preview of ctx.placedPreviews.values()) preview.dispose();
    ctx.placedPreviews.clear();
  }

  /**
   * Bring the previews in line with the tour's objects now - this device's
   * AND the hosted zip's (M4: an author reopening a tour used to see none
   * of what was already there), keyed by id. Incremental: an object whose
   * preview still matches is left alone, so each placement decodes only
   * its own photo and two placements cannot race each other's disposal
   * (M4 review #7 of the guided-setup plan).
   */
  function syncPreviews(): void {
    const scene = seams.getScene();
    if (!creator || scene === null) return;
    const desired = new Map(
      deps.objects().map((entry) => [entry.object.id, entry]),
    );
    dropStalePreviews(desired);
    for (const id of missing.keys()) {
      if (!desired.has(id)) missing.delete(id);
    }
    const zero = selectZeroReference(arStore.getState());
    // Placed from geo, which needs the zero - and on the first visit of a
    // page load (a restored draft) the zero comes with the first GPS fix,
    // after the visit began. Rendered when it lands (M2c review #4).
    previewsWaitForZero = zero === null;
    if (zero === null) return;
    for (const entry of desired.values()) {
      if (previewKeys.has(entry.object.id)) continue;
      const fromGeo = frameFor(entry.object.geo) ?? scene;
      if (!moveDrawing(entry, zero, fromGeo)) {
        renderPreview(entry, zero, fromGeo);
      }
    }
    // A place that changed with no new render (a settle moved the station
    // the item stands in).
    for (const [id, follower] of following) {
      follower.entry = desired.get(id) ?? follower.entry;
    }
    followPlaces();
  }

  /** Dispose each preview whose object is gone. One that no longer looks or
   *  sits as it was rendered stays until its new drawing is there, or until it
   *  is moved. */
  function dropStalePreviews(
    desired: ReadonlyMap<string, AuthoringObject>,
  ): void {
    for (const [id, key] of previewKeys) {
      const entry = desired.get(id);
      if (entry !== undefined && previewKey(entry) === key) continue;
      previewKeys.delete(id);
      following.delete(id);
      dropArriving(id);
    }
    for (const id of ctx.placedPreviews.keys()) {
      if (!desired.has(id)) dropPreview(id);
    }
  }

  /**
   * The door's environment for one object: the editor's still, silent
   * look; the tour's files plus the object's own picture, read from this
   * device's bytes first (a picture placed here is in no zip yet), else
   * through the session; a model by the page's glb reader.
   */
  function assetsOf(object: AuthoringObject["object"]): TourAsset[] {
    return [
      ...(ctx.tourDocument.manifest()?.assets ?? []),
      ...(object.kind === "picture" ? [object.imageAsset] : []),
    ];
  }

  function envFor(
    object: AuthoringObject["object"],
    blob: Blob | undefined,
  ): WorldEnv {
    const own = object.kind === "picture" ? object.imageAsset : null;
    const assets = assetsOf(object);
    return worldEnv(
      "edit",
      assets,
      (path) => {
        if (blob !== undefined && own?.path === path) {
          return Promise.resolve(blob);
        }
        return readTourFileBytes(ctx, path);
      },
      {
        parseModel: (file) => seams.loadGlbModel(file),
        enableClipping: () => {
          seams.enableClipping();
        },
      },
    );
  }

  /**
   * The station an object is drawn in, as the visitor draws it
   * (`renderStationBlocks`): a world part reads its parent as its
   * station's frame (a viewpoint, a point an arrow or pin aims at, the
   * ground under a framed picture); with the object's pose in it and its
   * folders' scale. Null for one no station of the open tour holds, which
   * is drawn at its own pose (`renderTourObjects`).
   */
  function stationOf(entry: AuthoringObject): {
    readonly station: TourStation;
    readonly pose: TourLocalPose;
    readonly scale: number;
  } | null {
    const { object } = entry;
    const id = object.station;
    if (id === undefined) return null;
    const station = ctx.tourDocument
      .manifest()
      ?.stations.find((s) => s.id === id);
    if (station === undefined) return null;
    const pose = localPoseOf(object.geo, station.geo);
    return { station, pose, scale: itemScale([station], object) };
  }

  function renderPreview(
    entry: AuthoringObject,
    zero: LatLong,
    fromGeo: Object3D,
  ): void {
    const id = entry.object.id;
    const key = previewKey(entry);
    previewKeys.set(id, key);
    const look = lookOf(entry);
    const old = ctx.placedPreviews.get(id);
    if (old !== undefined) movable.delete(old);
    const generation = ctx.arSessionGeneration;
    const blob = entry.placed?.blob ?? finishedPhotoBlobs.get(id);
    const session = ctx.session;
    const env = envFor(entry.object, blob);
    const parts: WorldPart[] = [];
    /** Whether the visit still wants this render. */
    const wanted = (): boolean =>
      generation === ctx.arSessionGeneration && previewKeys.get(id) === key;
    /** Whether THIS render failed: the list cannot tell a retry that
     *  shows from a part of this render that failed. */
    let failedHere = false;
    /** This render's item is missing: listed while the visit still wants
     *  the render, and reported unless it was already, for that cause. */
    const sayNotShown = (why: string): void => {
      if (!wanted()) return;
      failedHere = true;
      // Said already: the same item, for the same cause. Not the render
      // key, which holds the item's place: a settle, move or undo of a
      // broken item renders it under a new key.
      if (missing.get(id)?.why === why) {
        missing.set(id, { object: entry.object, why });
        return;
      }
      // Newest last: the note names the newest failure.
      missing.delete(id);
      missing.set(id, { object: entry.object, why });
      reportMissing();
    };
    const drawing: Omit<TourObjectRendererDeps, "scene" | "poseOf"> = {
      zero,
      // It has to be found again, to be pulled out.
      underGround: "faint",
      makeLabel: (text) => seams.createLabel(text),
      makeLectern: drawings.makeLectern,
      makeReadingSign: drawings.makeReadingSign,
      worldPart: (block) => {
        const part = drawings.worldPart(block, env);
        if (part !== null) parts.push(part);
        // The renderer takes a part whose `ready` rejects away
        // (`dropFailed`); the creator is told why the item is missing.
        part?.ready?.catch(() => {
          sayNotShown("its file did not load");
        });
        return part;
      },
      loadPhotoTexture: async (image) => {
        // This device's bytes first; a hosted photo's come from the zip,
        // through the session (it knows the folder the manifest sits in).
        if (blob !== undefined) return decodePhoto(blob, 2);
        if (session === null) return null;
        // A tour image is measured before it is decoded (K4 review R2).
        return decodePhoto(await readTourFileBytes(ctx, image), 2, {
          maxPixels: TOUR_MAX_IMAGE_PIXELS,
        });
      },
    };
    const hosting = stationOf(entry);
    const { object } = entry;
    const { scene, at } = previewFrame(entry, fromGeo, zero);
    const render: Promise<RenderedTourObjects> =
      hosting === null
        ? renderTourObjects([object], {
            scene,
            ...(at === null ? {} : { poseOf: () => inNue(at) }),
            ...drawing,
          })
        : // Its station's frame is the root: `attach` moves it into a
          // code's frame, which is GPS-world as the plain one is; a rigid
          // item's hangs under the world group, where the item lands on
          // its placement.
          renderStationBlocks(
            { geo: hosting.station.geo },
            [tourObjectBlock(object, hosting.pose)],
            {
              ...drawing,
              scene,
              ...(at === null ? {} : { frameAt: frameUnder(at, hosting.pose) }),
              assets: assetsOf(object),
              alive: wanted,
            },
            new Map([[id, hosting.scale]]),
          );
    /** Resolves once each part's file is read, or failed. */
    const loaded = (): Promise<unknown> =>
      Promise.allSettled(parts.flatMap((part) => part.ready ?? []));
    void render.then(
      async (rendered) => {
        // The session may have ended while the photo decoded, or the
        // object changed or went away meanwhile.
        if (!wanted()) {
          rendered.dispose();
          return;
        }
        // A photo whose texture failed is left out of the render; a part
        // the renderer took away is in `skipped` too, and said already.
        if (!failedHere) {
          if (rendered.skipped.includes(id)) {
            sayNotShown("its picture did not load");
          } else {
            // It shows once its parts loaded, which a render does not wait
            // for: one that fails then never left the list.
            Promise.all(parts.flatMap((part) => part.ready ?? [])).then(
              () => {
                if (!wanted()) return;
                missing.delete(id);
                const item = parts[0]?.object;
                if (object.kind === "model" && item !== undefined) {
                  movable.set(rendered, { look, item });
                }
              },
              // Said where the part was made (`worldPart`).
              () => undefined,
            );
          }
        }
        if (ctx.placedPreviews.has(id)) {
          rendered.root.visible = false;
          // Two renders under one key are both wanted: the later one stays.
          dropArriving(id);
          arriving.set(id, rendered);
          await loaded();
          // Whoever no longer wanted it has disposed it.
          if (arriving.get(id) !== rendered) return;
          arriving.delete(id);
          if (!wanted()) {
            rendered.dispose();
            return;
          }
          rendered.root.visible = true;
        }
        dropPreview(id);
        ctx.placedPreviews.set(id, rendered);
        const framed = parts.filter((part) => part.update !== undefined);
        partsById.set(id, framed);
        for (const part of framed) ticked.add(part);
        // Its code's frame, or the visit's alignment, may have changed while
        // it rendered.
        settleIn(entry, rendered.root, at);
      },
      () => {
        // A throwing label or plane: said, then forgotten, so a later
        // sync may retry.
        sayNotShown("it could not be drawn");
        if (!wanted()) return;
        previewKeys.delete(id);
        dropPreview(id);
      },
    );
  }

  /**
   * Draw the earlier visits' objects through the codes this visit sighted
   * or measured (code book plan M5b): one frame per corrected code, under
   * the world group with the code's corrected alignment's inverse; each
   * object moved into the frame of the code nearest it (plainly for a code
   * measured here). A code no longer listed loses its frame, after its
   * objects moved out. Cheap: one matrix per code, a move per reassigned
   * object, no render.
   */
  function placeEarlier(frames: readonly EarlierCodeFrame[]): void {
    if (earlierFrame === null || seams.getScene() === null) return;
    const group = seams.getArWorldGroup();
    const listed = group === null ? [] : frames;
    type Frame = { readonly group: Group; readonly holder: Object3D } | null;
    const stale: Frame[] = [];
    const keep = new Set(listed.map((f) => f.levelId));
    for (const [levelId, anchor] of anchors) {
      if (keep.has(levelId)) continue;
      stale.push(anchor.frame);
      anchors.delete(levelId);
    }
    for (const f of listed) {
      const anchor = anchors.get(f.levelId) ?? {
        geo: f.geo,
        alignment: null,
        frame: null,
      };
      anchor.geo = f.geo;
      anchor.alignment = f.alignment;
      if (f.alignment === null) {
        stale.push(anchor.frame);
        anchor.frame = null;
      } else if (group !== null) {
        if (anchor.frame === null) {
          const node = new Group();
          node.name = `earlier-visits-${f.levelId}`;
          node.matrixAutoUpdate = false;
          group.add(node);
          anchor.frame = { group: node, holder: group };
        }
        anchor.frame.group.matrix.fromArray(f.alignment).invert();
        anchor.frame.group.matrixWorldNeedsUpdate = true;
      }
      anchors.set(f.levelId, anchor);
    }
    const byId = new Map(deps.objects().map((e) => [e.object.id, e]));
    for (const [id, rendered] of ctx.placedPreviews) {
      const entry = byId.get(id);
      if (entry !== undefined) attach(entry, rendered.root);
    }
    for (const frame of stale) dropFrame(frame);
    followPlaces();
  }

  /** A creator's AR visit began: a fresh earlier-visits frame at the scene
   *  root, and every preview rendered afresh into this visit's frames. */
  function beginVisit(scene: Object3D): void {
    earlierFrame = new Group();
    earlierFrame.name = "earlier-visits";
    earlierFrame.matrixAutoUpdate = false;
    scene.add(earlierFrame);
    for (const anchor of anchors.values()) dropFrame(anchor.frame);
    anchors.clear();
    // Everything is rendered afresh into this visit's frames - the
    // hosted zip's objects too (M4) - keyed by id.
    clearPreviews();
    syncPreviews();
  }

  return {
    sync: syncPreviews,
    waitingForZero: () => previewsWaitForZero,
    beginVisit,
    endVisit: () => {
      previewsWaitForZero = false;
      // The previews are disposed by the entry's teardown right after this
      // (`placedPreviews`); what they were made from goes now, so the next
      // visit renders everything again. The frame itself is this module's.
      for (const id of arriving.keys()) dropArriving(id);
      previewKeys.clear();
      partsById.clear();
      ticked.clear();
      following.clear();
      earlierFrame?.removeFromParent();
      earlierFrame = null;
      for (const anchor of anchors.values()) dropFrame(anchor.frame);
      anchors.clear();
    },
    inVisit: () => earlierFrame !== null,
    notShownNow: () => [...missing.values()],
    placeEarlier,
    drawnThrough,
    keepFinishedPhoto: (id, blob) => {
      finishedPhotoBlobs.set(id, blob);
    },
    tick: (nowMs) => {
      if (!creator) return;
      followPlaces();
      if (ticked.size === 0) return;
      const camera = seams.getViewerCamera();
      if (camera === null) return;
      tickEachWorldPart(ticked, camera, nowMs, {
        viewHeightPx: viewHeightPx(),
        selected: deps.selected?.() ?? null,
        // A part a failed load took out has no parent.
        shown: (part) => part.object.parent !== null,
      });
    },
    reset: () => {
      clearPreviews();
      finishedPhotoBlobs.clear();
    },
  };
}
