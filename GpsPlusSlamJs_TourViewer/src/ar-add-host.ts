/**
 * What the creator's page hands to the list behind "Add" in AR, and what it
 * gets back: types only, as `ar-gesture-host.ts` has them for the editing.
 * They stand outside `ar-edit/`, which is loaded only when a creator asks
 * for it.
 *
 * @see ar-add-host.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

import type { Object3D } from "three";
import type { TourViewerSession } from "./tour-viewer-session.js";

/** An item as it is made before it has a place: the ring gives it one, and
 *  the station rule its station. */
export type UnplacedItem = TourObject extends infer Item
  ? Item extends TourObject
    ? Omit<Item, "geo" | "station">
    : never
  : never;

/** What the list needs of the page. */
export interface ArAddHost {
  readonly ctx: Pick<
    TourViewerSession,
    "store" | "tourDocument" | "arSessionGeneration"
  >;
  /** Where the list is put: the overlay's root (`#ar-root`). */
  readonly root: HTMLElement;
  /** Asks for a short text's words, then places it in `view` at the ring. */
  readonly startText: (view: string) => void;
  /** Places `item` at the ring as it is now, and selects it. `liftM`: how
   *  far its pose stands over the ground, for one whose pose is its middle.
   *  Null once the tour took it, or holds it for the draft question; else why
   *  it did not, which is in the page's note already. */
  readonly place: (item: UnplacedItem, liftM?: number) => string | null;
  /** Says how a file's way into the tour ended: in AR, and on the page once
   *  the visit is over. */
  readonly say: (text: string) => void;
  /** An AR visit runs. */
  readonly inAr: () => boolean;
  /** Why no file can come into the tour now, in words; null: one can. */
  readonly refusesFiles: () => string | null;
  /** What the tour weighs now, the files brought in here with it. */
  readonly tourBytes: () => number;
  /** The bytes of the tour's file at `path`. */
  readonly readFile: (path: string) => Promise<Blob>;
  readonly loadModel: (blob: Blob) => Promise<Object3D>;
}

/** The list, as the page drives it. */
export interface ArAddList {
  /** The page's store changed: the list opens, closes and draws by it. */
  readonly follow: () => void;
}
