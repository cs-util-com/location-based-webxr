/**
 * What the creator's page hands to the editing in AR (the sheet and the
 * fingers' edits) and what it gets back, and nothing else of either: types
 * only. They stand outside `ar-edit/` so that the page can name them without
 * reaching that folder, which imports the desktop editor's inspector and is
 * loaded only when a creator edits.
 *
 * @see ar-gesture-host.ts.md
 */
import type { Camera, Object3D } from "three";
import type { ArAddHost, ArAddList } from "./ar-add-host.js";
import type { ArPoseChange } from "./ar-pose-write.js";
import type { UndoOffer } from "./creator-undo.js";
import type {
  GesturePoseKind,
  ObjectEditing,
  PoseEditOutcome,
} from "./object-editing.js";
import type {
  gestureTimed,
  objectEdited,
  stationEdited,
} from "./tour-authoring-actions.js";
import type { TourViewerSession } from "./tour-viewer-session.js";
import type { DrawnItemInput } from "./visit-drawn-pose.js";

/** What the scanned mesh shows at a screen point: x east, y up, z south of
 *  the odometry; `up` is how far its surface faces upwards (1: level). */
interface SurfaceHit {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly up: number;
}

/** The mesh under a screen point (x and y from -1 to 1, y up); null with
 *  none there. */
export type SurfaceAt = (ndc: {
  readonly x: number;
  readonly y: number;
}) => SurfaceHit | null;

/** What the gestures' writer needs of the page (`CreatorSetup.gestures`). */
export interface ArGestureWriteHost {
  /** The item as it stands now, or null outside a session and for one that
   *  is gone. */
  readonly drawn: (id: string) => DrawnItemInput | null;
  /** Whether a finger's edit of the item is refused now; says why. */
  readonly refuses: (id: string, kind: GesturePoseKind | "size") => boolean;
  readonly editPose: (
    id: string,
    change: ArPoseChange,
    kind: GesturePoseKind,
  ) => PoseEditOutcome;
}

/** What the sheet about the selected item or station needs of the page. */
export interface ArSheetHost {
  /** The page's session: its tour document, its selection and the draft
   *  question. */
  readonly ctx: Pick<
    TourViewerSession,
    "store" | "tourDocument" | "arSessionGeneration"
  >;
  /** Where the sheet is put: the overlay's root, which the browser shows in
   *  AR (`#ar-root`). */
  readonly root: HTMLElement;
  /** The line that says how an action ended, and its Undo. The open sheet
   *  covers the panel they stand in, so it holds them meanwhile. */
  readonly outcome: readonly HTMLElement[];
  /** The recording's store: each edit that landed. */
  readonly log: (
    action: ReturnType<typeof objectEdited> | ReturnType<typeof stationEdited>,
  ) => void;
  /** Says an outcome on that line. */
  readonly say: (text: string) => void;
  /** Says there how an edit ended once its draft writes did: not over a
   *  newer note, unless it has no backup copy. */
  readonly sayWritten: ObjectEditing["announceWritten"];
  /** The tour changed: the previews and the panel follow. */
  readonly changed: () => void;
  /** Whether the draft can read back a record of this item. */
  readonly pictureKept: (id: string) => Promise<boolean>;
  /** The page's one Undo takes this step back. */
  readonly offerUndo: (offer: UndoOffer) => void;
  /** A picture of the open tour, by its path. */
  readonly loadPicture: (path: string) => Promise<Blob>;
  /** Deletes an item, as its card does. */
  readonly remove: (id: string) => void;
}

/** The sheet, as the page drives it. */
export interface ArSheet {
  /** The page's store changed: the sheet opens, closes and draws by it. */
  readonly follow: () => void;
  /** Whether it keeps a typed text that the open tour does not hold (a
   *  refused one), shown or not. */
  readonly holdsText: () => boolean;
}

/** What the fingers on the selected item need of the page. */
export interface ArGestureLayerHost
  extends
    ArGestureWriteHost,
    Pick<
      ArSheetHost,
      | "ctx"
      | "root"
      | "say"
      | "sayWritten"
      | "changed"
      | "pictureKept"
      | "offerUndo"
    > {
  readonly surfaceAt: SurfaceAt;
  /** The recording's store: each size that landed, and how fast the frames
   *  came during each gesture. */
  readonly log: (
    action: Parameters<ArSheetHost["log"]>[0] | ReturnType<typeof gestureTimed>,
  ) => void;
  /** The page's address, which may set the gestures' numbers. */
  readonly search: string;
  /** The session's camera, as the last frame saw through it; null outside
   *  a session. */
  readonly camera: () => Camera | null;
  /** The node of the odometry; null outside a session. */
  readonly worldGroup: () => Object3D | null;
  /** What draws the item now; null while nothing does. */
  readonly rootOf: (id: string) => Object3D | null;
  /** The item under a screen point (x and y from -1 to 1, y up). */
  readonly pick: (ndc: {
    readonly x: number;
    readonly y: number;
  }) => string | null;
  /** A tap picked this item, or empty ground. */
  readonly select: (id: string | null) => void;
}

/** The fingers' layer, as the page drives it. */
export interface ArGestureLayer {
  /** The page's store changed: it lets go of an item that is no longer the
   *  one at hand. */
  readonly follow: () => void;
  /** One frame of the session, `dtS` seconds after the one before. */
  readonly frame: (dtS: number) => void;
  /** The height for the item's pose when it is moved to the ring, which lies
   *  at `ringY` on a surface whose normal points up by `ringUp` (1 on level
   *  ground, 0 on a wall); null where the layer has no word on it: another
   *  item, one pushed into the ground, a ring on a wall. */
  readonly heightAtRing: (
    id: string,
    ringY: number,
    ringUp: number,
  ) => number | null;
  /** The session ends: whatever a finger holds is let go, unwritten. */
  readonly end: () => void;
}

/** What the late part gives the page (`ar-edit/index.ts`). */
export interface ArEditPart {
  readonly createArSheet: (host: ArSheetHost) => ArSheet;
  readonly createArGestureLayer: (host: ArGestureLayerHost) => ArGestureLayer;
  readonly createArAddList: (host: ArAddHost) => ArAddList;
}
