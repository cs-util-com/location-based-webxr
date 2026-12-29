/**
 * Placed content (guided-setup plan M4, DEC-N7/N9): the pure half that
 * turns what the creator did in AR into `tour.json` records, and the
 * rendering both the creator's live preview and the visitor's session
 * share.
 *
 * FRAME CONTRACT. Every object stores an exact geo pose (lat, lon,
 * absolute altitude, a NUE unit quaternion) minted the way the printed
 * code's is:
 * - a PIN comes from the hit-test reticle, whose world position under the
 *   aligned world group is ALREADY GPS-world NUE (the framework's
 *   `startHitTestReticle` contract), so only `mintQrGeoPose` runs; its
 *   rotation is the identity (a sprite has no facing, but the record
 *   carries one so a later billboard type does);
 * - a PHOTO comes from the camera pose in RAW WebXR/odometry space, so it
 *   is composed through `alignment · WEBXR_TO_NUE · pose`
 *   (`qrWorldPoseFromOdom`, the leading-basis form that is right for a
 *   raw pose - the trailing form is for replayed state, and mixing them
 *   is the 90° yaw bug the geo-join review caught) and then minted. The
 *   plane's rotation is the camera's, so it faces back toward where the
 *   creator stood (`placeCapturedImagePlanes`'s window-back-in-time rule).
 *
 * Rendering places everything in the session's NUE
 * (`calcRelativeCoordsInMeters(zero, geo, alt, 0)`) in a GPS-world frame
 * (the scene root, or a station group anchored under the AR world group
 * whose matrix cancels the alignment), the photo planes' parenting rule -
 * unless the caller hands its own parent and a pose per object in that
 * parent's frame (`poseOf`): the creator's previews of
 * THIS visit sit under the AR world group at their odometry pose, so they
 * stay rigid while GPS re-solves (authoring plan 2026-09-28-0953 §3.2, M2c).
 *
 * A tour is played one station at a time by `renderTourStation`: a group
 * at the station's geo pose, its FREE blocks (pins, pictures' planes,
 * reading stands and signs, and every other kind's part through the world
 * door, placed models among them) children at their LOCAL
 * poses, so a station moves them all. A block a
 * story step shows is the story's, never drawn here. The visitor's page
 * renders a station only while its content shows (visitor plan
 * 2026-10-18-2349 M2, `station-content.ts`).
 *
 * A pin is a short text in the `pin` view; a captured photo is a picture
 * in the `plane` view plus an image asset of the picture's own id (its
 * bytes at `content/<id>.jpg`), carried inline until a tour lists it. A
 * reading stand is a long text in the `lectern` view, built by the
 * caller's `makeLectern` (`lectern-view.ts`: a canvas page) at its pose;
 * a reading sign is one in the `reading` view, built by the caller's
 * `makeReadingSign` (`reading-sign.ts`) at its pose.
 */

import { qrWorldPoseFromOdom } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { tourContentEntryName } from "gps-plus-slam-app-framework/ar/tour-archive";
import type {
  TourAsset,
  TourBlock,
  TourObject,
  TourPicture,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { TOUR_PICTURE_VIEWPOINT_VIEWS } from "gps-plus-slam-app-framework/ar/tour-kinds";
import {
  tourFreeEntries,
  tourObjectBlock,
} from "gps-plus-slam-app-framework/ar/tour-station-pose";
import { calcRelativeCoordsInMeters } from "gps-plus-slam-app-framework/core";
import type { LatLong, Matrix4 } from "gps-plus-slam-app-framework/core";
import { Euler, Group, Quaternion, type Object3D, type Texture } from "three";

import { placeCapturedImagePlanes } from "./image-planes.js";
import { cutAtGround, type UnderGround } from "./ground-cut.js";
import { drawInherited } from "./placement/place-scale.js";
import {
  mountWorldPart,
  unmountWorldPart,
  type WorldPart,
} from "./world-part.js";

/** Ids are file stems (`content/<id>.jpg`) and must be unique in the
 *  manifest: 12 base-36 characters of randomness, path-safe by construction. */
export function newObjectId(random: () => number = Math.random): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 12; i += 1) {
    id += alphabet[Math.floor(random() * alphabet.length)] ?? "a";
  }
  return id;
}

/** A captured photo's width in the world: the photo plane's own
 *  (`image-planes.ts`), so a capture looks as it always did. */
const CAPTURED_PICTURE_WIDTH_M = 1;

/** The identity: a pin has no facing of its own. */
const NO_ROTATION: readonly [number, number, number, number] = [0, 0, 0, 1];

/**
 * The NUE rotation of a vertical poster at compass heading `h`: the
 * rotation of -h about Up (the framework's `QrGeoOrientation` convention,
 * `qr-gps-vote.ts`). A hand-edited heading-only photo keeps its facing
 * instead of silently facing East (M4 review #9).
 */
export function rotationFromHeading(
  headingDeg: number,
): readonly [number, number, number, number] {
  const half = (-headingDeg * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * The geo pose of an item standing at a spot in the GPS world, facing as no
 * turn does.
 *
 * @returns null when the zero is missing (no GPS fix yet) or the pose
 *   cannot be minted - the caller refuses the placement with a reason.
 */
export function standingGeo(
  worldNuePosition: { x: number; y: number; z: number },
  zero: LatLong | null,
): QrGeoPose | null {
  if (zero === null) return null;
  try {
    return mintQrGeoPose({
      worldNuePosition,
      worldNueRotation: [...NO_ROTATION],
      zero,
    });
  } catch {
    return null;
  }
}

/**
 * A captured photo from the camera's RAW odometry pose at the capture: a
 * picture in the `plane` view, `CAPTURED_PICTURE_WIDTH_M` wide, whose
 * image asset (inline, `imageAsset`) has the picture's own id and the
 * JPEG's entry `content/<id>.jpg`.
 *
 * @returns null without an alignment or a zero, or when the pose cannot
 *   be minted.
 */
export function mintPhoto(input: {
  id: string;
  cameraPose: Pose;
  alignmentMatrix: Matrix4 | null;
  zero: LatLong | null;
  imageWidth: number;
  imageHeight: number;
  nowIso: string;
}): TourPicture | null {
  if (input.zero === null || input.alignmentMatrix === null) return null;
  try {
    const world = qrWorldPoseFromOdom(input.cameraPose, input.alignmentMatrix);
    const geo = mintQrGeoPose({
      worldNuePosition: world.position,
      worldNueRotation: world.rotation,
      zero: input.zero,
    });
    return {
      id: input.id,
      kind: "picture",
      view: "plane",
      geo,
      createdAtIso: input.nowIso,
      image: input.id,
      widthM: CAPTURED_PICTURE_WIDTH_M,
      imageAsset: {
        id: input.id,
        path: tourContentEntryName(input.id, "jpg"),
        kind: "image",
        width: input.imageWidth,
        height: input.imageHeight,
      },
    };
  } catch {
    return null;
  }
}

/**
 * A reading stand's turn from its pose's rotation `[x, y, z, w]`: the
 * turn about up only (the prototype's "the stand keeps this turn"). It
 * does not turn to the visitor, and a pitch or roll would tilt it off its
 * feet. Every page that draws a stand turns it by this one rule (the
 * renderer here, the 3D editor's drag preview), written into `out`.
 */
export function uprightTurn(
  rotation: readonly [number, number, number, number],
  out: Quaternion = new Quaternion(),
): Quaternion {
  const turn = new Euler().setFromQuaternion(
    out.set(...rotation).normalize(),
    "YXZ",
  );
  return out.setFromEuler(new Euler(0, turn.y, 0, "YXZ"));
}

/** An object's pose in one NUE frame: the renderer's input shape. */
export interface ObjectPoseNue {
  positionNue: readonly [number, number, number];
  rotationNue: readonly [number, number, number, number];
}

/** An object's pose in a session's NUE frame. */
export function objectPoseNue(geo: QrGeoPose, zero: LatLong): ObjectPoseNue {
  const nue = calcRelativeCoordsInMeters(
    zero,
    { lat: geo.lat, lon: geo.lon },
    geo.alt,
    0,
  );
  return {
    positionNue: [nue[0], nue[1], nue[2]],
    rotationNue:
      geo.rotation ??
      (geo.headingDeg === undefined
        ? NO_ROTATION
        : rotationFromHeading(geo.headingDeg)),
  };
}

/** What the renderer needs from the outside: a label object per pin (the
 *  framework's text sprite in production, a stub under test - node has no
 *  canvas) and a photo texture per photo entry name. */
export interface TourObjectRendererDeps {
  /** The parent the objects are added to (the scene root, unless
   *  `poseOf` says otherwise). */
  scene: Object3D;
  zero: LatLong;
  /**
   * An object's pose in `scene`'s own frame, overriding the geo-derived
   * one (`objectPoseNue`, which is right for the scene root only). The
   * creator's rigid previews pass the world-group-local odometry pose.
   */
  poseOf?: (object: TourObject) => ObjectPoseNue;
  /**
   * What is seen of an item that was pushed into the ground (its `groundM`)
   * where it is under it. Absent: all of it, as anywhere else (the desktop
   * editor).
   */
  readonly underGround?: UnderGround;
  makeLabel(text: string): { object: Object3D; dispose(): void };
  loadPhotoTexture(entryName: string): Promise<Texture | null>;
  /**
   * A long text's reading stand (`lectern` view), built by the page
   * (`mountLectern`: a canvas texture, so node has none). Absent: a stand
   * is left out quietly.
   */
  readonly makeLectern?: (block: {
    readonly id: string;
    readonly title: string;
    readonly body: string;
  }) => { object: Object3D; dispose(): void };
  /**
   * A long text's reading sign (`reading` view), built by the page
   * (`mountReadingSign`: a canvas texture). Absent: the sign is left out
   * quietly, as a stand is.
   */
  readonly makeReadingSign?: (block: {
    readonly id: string;
    readonly title: string;
    readonly body: string;
  }) => { object: Object3D; dispose(): void };
  /**
   * The world door: a block's part in the world by its kind's row (the
   * page passes `worldPartOf` of `play-kinds.ts` with its environment),
   * asked of every block no drawing above has, whatever its kind, and of
   * a pin (its head on a stem, `kinds/short-text/pin.ts`). Absent, or
   * null for a block: nothing is drawn for it, quietly (a stand-in would
   * be a marker nobody chose), and a pin is the plain label. In play a
   * free character stands by the page's free host (`free-items.ts`), so
   * his row gives no part here; in the editor's mode it gives his look
   * (`kinds/character/world.ts`). An object reaches it as its block
   * (`tourObjectBlock`), placed by the renderer at the object's pose.
   */
  readonly worldPart?: (block: TourBlock) => WorldPart | null;
}

export interface RenderedTourObjects {
  /** Objects actually placed (a photo whose texture failed is left out;
   *  a world part whose `ready` rejects leaves it then). */
  count: number;
  /** Ids of objects that could not be rendered, for the status line. */
  skipped: string[];
  /** The one group every rendered object hangs under: what a tap in AR
   *  is cast against to name the object (`object-pick.ts`, authoring plan
   *  2026-09-28-0953 M4). */
  root: Object3D;
  dispose(): void;
}

/**
 * Place `objects` under their parent (the scene root unless given) in
 * the session's NUE. Photos are
 * decoded first (async); a failed decode leaves that object out and names
 * it in `skipped` (the null-tolerance rule of the levels, made visible).
 */
export function renderTourObjects(
  objects: readonly TourObject[],
  deps: TourObjectRendererDeps,
): Promise<RenderedTourObjects> {
  const { poseOf } = deps;
  return renderContent(
    objects.map((object) => ({
      drawn: drawnObject(object, deps.worldPart !== undefined),
      pose: poseOf?.(object) ?? objectPoseNue(object.geo, deps.zero),
      groundM: object.groundM,
    })),
    deps,
  );
}

/** What `renderTourStation` needs: the renderer's, without a pose rule
 *  (a station's blocks carry their own), the tour's assets (a picture
 *  names its image asset), and whether the result is still wanted: once
 *  `alive()` turns false the pictures left are not decoded (the caller
 *  disposes what came back). */
export type TourStationRendererDeps = Omit<TourObjectRendererDeps, "poseOf"> & {
  readonly assets: readonly TourAsset[];
  readonly alive?: () => boolean;
  /**
   * The view a block is drawn in (the visitor's page: `shownView` of
   * `visitor-prefs.ts`, design §4), at the block's own pose. Absent: the
   * creator's view. A view no world drawing has is drawn as nothing.
   */
  readonly viewOf?: (block: TourBlock) => string;
  /**
   * Where the station's frame stands in `scene`'s own frame, overriding
   * its geo's place (`objectPoseNue`, right for a GPS-world frame only).
   * The creator's preview of an item placed or moved in this visit hangs
   * the frame under the AR world group.
   */
  readonly frameAt?: ObjectPoseNue;
};

/**
 * Play one station of a tour: a group at the station's geo pose in the
 * session's NUE (`objectPoseNue`), its free blocks (pins and pictures) as
 * children at their local poses, added to `deps.scene` once every picture
 * decoded (M5 review #6's rule). The result's `root` is that group; a
 * station without free blocks gives an empty one. A picture whose asset
 * the tour lacks is named in `skipped`, as one whose file fails.
 *
 * The station's group stands in the session's tangent plane, the blocks
 * in the station's: for a zero within a kilometre the two agree to well
 * under a centimetre (`content-placement.test.ts`, swept). A block in a
 * scaled folder is drawn that much larger (`drawInherited`), its offset
 * already scaled by the world view (`tourFreeEntries`).
 */
export function renderTourStation(
  station: Pick<TourStation, "geo" | "children">,
  deps: TourStationRendererDeps,
): Promise<RenderedTourObjects> {
  const entries = tourFreeEntries(station);
  return renderStationBlocks(
    station,
    entries.map((e) => e.block),
    deps,
    new Map(entries.map((e) => [e.block.id, e.scale])),
  );
}

/**
 * `blocks` of `station` as `renderTourStation` draws its free blocks: a
 * group at the station's geo pose (or at `deps.frameAt`), each block at its local pose, and
 * `scales` times larger by its id (none: its own size). The visitor
 * draws a story block its story reached this way (station blocks plan
 * B2b, `shown-blocks.ts`).
 */
export async function renderStationBlocks(
  station: Pick<TourStation, "geo">,
  blocks: readonly TourBlock[],
  deps: TourStationRendererDeps,
  scales?: ReadonlyMap<string, number>,
): Promise<RenderedTourObjects> {
  const frame = new Group();
  const at = deps.frameAt ?? objectPoseNue(station.geo, deps.zero);
  frame.position.set(...at.positionNue);
  frame.quaternion.set(...at.rotationNue);
  const paths = new Map(deps.assets.map((a) => [a.id, a.path]));
  const part = await renderContent(
    blocks.map((block) => ({
      drawn: drawnBlock(
        deps.viewOf === undefined
          ? block
          : ({ ...block, view: deps.viewOf(block) } as TourBlock),
        paths,
        deps.worldPart !== undefined,
      ),
      pose: {
        positionNue: block.pose.position,
        rotationNue: block.pose.rotation,
      },
      scale: scales?.get(block.id) ?? 1,
      groundM: block.groundM,
    })),
    { ...deps, scene: frame },
  );
  deps.scene.add(frame);
  return {
    // Read through: a part that fails after the station shows leaves the
    // count then (`renderContent`).
    get count() {
      return part.count;
    },
    skipped: part.skipped,
    root: frame,
    dispose: () => {
      frame.removeFromParent();
      deps.scene.remove(frame);
      part.dispose();
    },
  };
}

/** What the renderer draws of one free block: a label with its text, a
 *  plane with its picture's archive entry (null: the tour lacks its
 *  asset), a reading stand or a reading sign with its title and body, a
 *  block for the world door, or nothing. */
type Drawn =
  | { readonly id: string; readonly as: "label"; readonly text: string }
  | {
      readonly id: string;
      readonly as: "lectern";
      readonly title: string;
      readonly body: string;
    }
  | {
      readonly id: string;
      readonly as: "reading";
      readonly title: string;
      readonly body: string;
    }
  | {
      readonly id: string;
      readonly as: "plane";
      readonly entry: string | null;
      readonly widthM: number;
    }
  | { readonly id: string; readonly as: "world"; readonly block: TourBlock }
  | { readonly id: string; readonly as: "none" };

/** The views a long text stands in the world in; `captions` is a
 *  visitor's (`viewOf`), never a creator's. */
const LONG_TEXT_WORLD_VIEWS: ReadonlySet<string> = new Set([
  "lectern",
  "reading",
  "captions",
]);

const VIEWPOINT_VIEWS: ReadonlySet<string> = new Set(
  TOUR_PICTURE_VIEWPOINT_VIEWS,
);

/** Whether a picture in `view` is drawn as a plane at its pose: `plane`,
 *  and a viewpoint view of a picture without a viewpoint (the format
 *  reads one so); a viewpoint view with one goes to the world door. */
function drawnAsPlane(block: TourBlock | TourObject, view: string): boolean {
  if (block.kind !== "picture") return false;
  return (
    view === "plane" ||
    (VIEWPOINT_VIEWS.has(view) && block.viewpoint === undefined)
  );
}

/** What a long text's world view draws: the reading sign for `reading`
 *  and a visitor's `captions` (the box itself is the page's), the
 *  reading stand for `lectern`. */
function longTextDrawnAs(view: string): "reading" | "lectern" {
  return view === "reading" || view === "captions" ? "reading" : "lectern";
}

/**
 * What a block is drawn as in `view`: two views that draw the same thing
 * (a long text's `reading` and `captions`) give the same answer, so a
 * caller comparing two views can tell whether anything drawn changed.
 */
export function drawnKindOf(block: TourBlock, view: string): string {
  if (drawnAsPlane(block, view)) return "plane";
  return block.kind === "longText" && LONG_TEXT_WORLD_VIEWS.has(view)
    ? longTextDrawnAs(view)
    : view;
}

/** A long text as its reading stand or its reading sign draws it. */
function longTextOf(text: {
  readonly id: string;
  readonly view: string;
  readonly title: string;
  readonly body: string;
}): Extract<Drawn, { as: "lectern" | "reading" }> {
  return {
    id: text.id,
    as: longTextDrawnAs(text.view),
    title: text.title,
    body: text.body,
  };
}

/** What this renderer draws of a block or an object by its view, one rule
 *  for both: `door` for a view no drawing here has (the world door's).
 *  `entryOf` gives a picture's archive entry (null: none). */
function drawnByView(
  item: TourBlock | TourObject,
  entryOf: (image: string) => string | null,
): Exclude<Drawn, { as: "world" }> | { readonly as: "door" } {
  if (item.kind === "shortText" && item.view === "pin") {
    return { id: item.id, as: "label", text: item.caption };
  }
  if (item.kind === "longText" && LONG_TEXT_WORLD_VIEWS.has(item.view)) {
    return longTextOf(item);
  }
  if (item.kind === "picture" && drawnAsPlane(item, item.view)) {
    return {
      id: item.id,
      as: "plane",
      entry: entryOf(item.image),
      widthM: item.widthM,
    };
  }
  return { as: "door" };
}

/** Where the block a door reads stands: the renderer places the part at
 *  the object's pose, handed beside it. */
const AT_ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;

/** A world-view object as drawn: a picture's file is its inline asset.
 *  With a world door (`door`) a pin and every view only the door draws (a
 *  sign, a framed or cut-out picture, a model, a video, a sound, a
 *  character) go to it as their block, as a station's free block does
 *  (`drawnBlock`); without one those views are left out quietly and a pin
 *  is the plain label. */
function drawnObject(object: TourObject, door: boolean): Drawn {
  const toDoor = (): Drawn => ({
    id: object.id,
    as: "world",
    block: tourObjectBlock(object, AT_ORIGIN),
  });
  if (door && object.kind === "shortText" && object.view === "pin") {
    return toDoor();
  }
  const drawn = drawnByView(object, () =>
    object.kind === "picture" ? object.imageAsset.path : null,
  );
  if (drawn.as !== "door") return drawn;
  return door ? toDoor() : { id: object.id, as: "none" };
}

/** A station's free block as drawn: a picture's file is the tour's asset
 *  of its `image`. A block in a view no drawing here has goes to the
 *  world door (`worldPart`), and so does a pin where the page has a door
 *  (its head on a stem, `kinds/short-text/pin.ts`); without one a pin is
 *  the plain label, so it never vanishes. */
function drawnBlock(
  block: TourBlock,
  paths: ReadonlyMap<string, string>,
  door: boolean,
): Drawn {
  if (door && block.kind === "shortText" && block.view === "pin") {
    return { id: block.id, as: "world", block };
  }
  const drawn = drawnByView(block, (image) => paths.get(image) ?? null);
  return drawn.as === "door" ? { id: block.id, as: "world", block } : drawn;
}

/** Cuts what `group` drew of the items that stand in the ground. */
function cutInGround(
  group: Object3D,
  items: readonly {
    readonly drawn: Drawn;
    readonly groundM?: number | undefined;
  }[],
  under: UnderGround | undefined,
): void {
  if (under === undefined) return;
  const grounds = new Map(items.map((i) => [i.drawn.id, i.groundM]));
  for (const object of group.children) {
    const id: unknown = object.userData["objectId"];
    const groundM = typeof id === "string" ? grounds.get(id) : undefined;
    if (groundM !== undefined) cutAtGround(object, groundM, under);
  }
}

/** The one renderer: pins as labels, pictures as planes, reading stands
 *  by `makeLectern`, reading signs by `makeReadingSign` and any other
 *  block's part (a placed model's among them, `kinds/model/world.ts`) by
 *  the world door (`worldPart`, mounted while it stands), each at
 *  its pose in `scene`'s frame and `scale` times its own size (none: 1,
 *  `drawInherited`), under one group added once everything decoded. */
async function renderContent(
  objects: readonly {
    readonly drawn: Drawn;
    readonly pose: ObjectPoseNue;
    readonly scale?: number;
    /** Where the ground meets it, over its pose; absent: nowhere. */
    readonly groundM?: number | undefined;
  }[],
  deps: Omit<TourObjectRendererDeps, "poseOf"> & {
    alive?: () => boolean;
  },
): Promise<RenderedTourObjects> {
  const labels: { object: Object3D; dispose(): void }[] = [];
  const stands: { object: Object3D; dispose(): void }[] = [];
  const parts: WorldPart[] = [];
  /** Frees everything made, `first` (the labels' and photos' frees)
   *  included. One free that throws strands none after it: every one
   *  runs, and the first throw then reaches the caller (PR #874 review). */
  const freeAll = (first: readonly (() => void)[]): void => {
    const errors: unknown[] = [];
    const attempt = (free: () => void): void => {
      try {
        free();
      } catch (error) {
        errors.push(error);
      }
    };
    for (const free of first) attempt(free);
    for (const stand of stands) attempt(() => stand.dispose());
    // Freed first: a part that frees itself only while still mounted
    // (the stand's `if (!unmountWorldPart(part)) return;`) would free
    // nothing after an unmount. The unmount then covers a part whose
    // dispose leaves the set alone, or throws.
    for (const part of parts) {
      attempt(() => part.dispose());
      unmountWorldPart(part);
    }
    // The first error is the one the caller is told.
    if (errors.length > 0) throw errors[0];
  };
  const photoPoses: (ObjectPoseNue & { readonly widthM: number })[] = [];
  const photoIds: string[] = [];
  const photoScales: number[] = [];
  const textures: Texture[] = [];
  const skipped: string[] = [];
  /** Set once the station (or a construction that threw) freed its
   *  parts: a part's late rejection then changes nothing. */
  let freed = false;
  /** Takes away a part whose `ready` rejects (an asset the tour lacks, a
   *  file that fails), leaving the station that already shows: freed,
   *  unmounted, out of the group and the count, and named in `skipped`.
   *  Attached as the part is placed, so a rejection that arrives while
   *  later blocks still decode, or after a construction that threw, is
   *  always handled. */
  const dropFailed = (id: string, part: WorldPart): void => {
    part.ready?.catch(() => {
      if (freed) return;
      const at = parts.indexOf(part);
      if (at === -1) return;
      parts.splice(at, 1);
      part.object.removeFromParent();
      try {
        part.dispose();
      } catch {
        // No caller to tell: the part leaves the station either way.
      } finally {
        unmountWorldPart(part);
      }
      skipped.push(id);
    });
  };
  // One group, added to the scene only once everything decoded (M5 review
  // #6): pins used to land one by one while photos trickled in, and a
  // session ending mid-run left them in the scene with no owner. Photos
  // decode one at a time on purpose - a long tour's textures are a
  // GPU-memory hazard, and decoding them all at once doubles the peak.
  const group = new Group();
  let planes: ReturnType<typeof placeCapturedImagePlanes>;
  try {
    for (const { drawn, pose, scale = 1 } of objects) {
      // Dropped meanwhile (the station's content no longer shows): decode
      // nothing more; the caller disposes what came back.
      if (deps.alive?.() === false) break;
      if (drawn.as === "label") {
        const label = deps.makeLabel(drawn.text);
        label.object.position.set(...pose.positionNue);
        drawInherited(label.object, scale);
        // Names its block: the 3D editor picks and previews by it.
        label.object.userData["objectId"] = drawn.id;
        group.add(label.object);
        labels.push(label);
        continue;
      }
      if (drawn.as === "none") {
        // Nothing this renderer draws: left out quietly, as a lenient read
        // leaves out what it cannot show. Not in `skipped`: "could not
        // load" would claim a download failed.
        continue;
      }
      if (drawn.as === "world") {
        const part = deps.worldPart?.(drawn.block) ?? null;
        if (part === null) continue;
        // Placed at once: a part that loads (a model's file) never holds
        // back the station's other blocks. One that cannot show what it
        // loads is taken away when it says so (`dropFailed`).
        part.object.position.set(...pose.positionNue);
        part.object.quaternion.set(...pose.rotationNue);
        drawInherited(part.object, scale);
        part.object.userData["objectId"] = drawn.id;
        mountWorldPart(part);
        parts.push(part);
        dropFailed(drawn.id, part);
        continue;
      }
      if (drawn.as === "lectern" || drawn.as === "reading") {
        // No builder (a page that passes none): left out quietly, as a
        // block the world door answers null for.
        const make =
          drawn.as === "lectern" ? deps.makeLectern : deps.makeReadingSign;
        const stand = make?.({
          id: drawn.id,
          title: drawn.title,
          body: drawn.body,
        });
        if (stand === undefined) continue;
        stand.object.position.set(...pose.positionNue);
        uprightTurn(pose.rotationNue, stand.object.quaternion);
        drawInherited(stand.object, scale);
        stand.object.userData["objectId"] = drawn.id;
        stands.push(stand);
        continue;
      }
      const texture =
        drawn.entry === null
          ? null
          : await deps
              .loadPhotoTexture(drawn.entry)
              .catch((): Texture | null => null);
      if (texture === null) {
        skipped.push(drawn.id);
        continue;
      }
      photoPoses.push({ ...pose, widthM: drawn.widthM });
      photoIds.push(drawn.id);
      photoScales.push(scale);
      textures.push(texture);
    }
    planes = placeCapturedImagePlanes({
      scene: group,
      poses: photoPoses,
      textures,
    });
    // The planes follow the labels, one per photo in order.
    group.children.slice(labels.length).forEach((plane, i) => {
      const id = photoIds[i];
      if (id !== undefined) plane.userData["objectId"] = id;
      drawInherited(plane, photoScales[i] ?? 1);
    });
    // The stands and the parts after the planes, so the planes' order
    // above holds.
    for (const stand of stands) group.add(stand.object);
    for (const part of parts) group.add(part.object);
  } catch (error) {
    // A constructor that throws half way (a label without a canvas) must
    // not strand what was made before it: a station is drawn and freed
    // again as the visitor walks. The construction error is the one the
    // caller is told: a free failing after it is its consequence, and
    // would hide the cause (PR #874 review).
    freed = true;
    try {
      freeAll([
        ...labels.map((label) => () => label.dispose()),
        ...textures.map((texture) => () => texture.dispose()),
      ]);
    } catch {
      // Everything was still freed (`freeAll` runs each one).
    }
    throw error;
  }
  cutInGround(group, objects, deps.underGround);
  deps.scene.add(group);
  const rendered: RenderedTourObjects = {
    // Live: a part `dropFailed` takes away leaves the count.
    get count() {
      return labels.length + planes.count + stands.length + parts.length;
    },
    root: group,
    skipped,
    dispose: () => {
      freed = true;
      // From whatever holds it now - the creator's previews move a group
      // between frames (code book plan M5b) - and from the node it was
      // added to (the e2e fakes' nodes set no `parent`).
      group.removeFromParent();
      deps.scene.remove(group);
      freeAll([
        ...labels.map((label) => () => label.dispose()),
        () => planes.dispose(),
      ]);
    },
  };
  return rendered;
}
