/**
 * What the creator's page hands to the list behind "Add" in AR, and what it
 * gets back: types only, as `ar-gesture-host.ts` has them for the editing.
 * They stand outside `ar-edit/`, which is loaded only when a creator asks
 * for it.
 *
 * @see ar-add-host.ts.md
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";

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
  readonly ctx: Pick<TourViewerSession, "store" | "tourDocument">;
  /** Where the list is put: the overlay's root (`#ar-root`). */
  readonly root: HTMLElement;
  /** Asks for a short text's words, then places it in `view` at the ring. */
  readonly startText: (view: string) => void;
  /** Places `item` at the ring as it is now, and selects it. `liftM`: how
   *  far its pose stands over the ground, for one whose pose is its middle. */
  readonly place: (item: UnplacedItem, liftM?: number) => void;
}

/** The list, as the page drives it. */
export interface ArAddList {
  /** The page's store changed: the list opens, closes and draws by it. */
  readonly follow: () => void;
}
