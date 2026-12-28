/**
 * What an item added in AR starts as: what the desktop editor's add makes
 * of the same choice (`editor/new-pin.ts`, `editor/new-file-item.ts`),
 * without the place it gives it - in AR the ring does.
 *
 * @see ar-new-item.ts.md
 */
import type {
  TourObject,
  TourStation,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import type { UnplacedItem } from "../ar-add-host.js";
import { newObjectId } from "../content-placement.js";
import { newFileItem, type FileItemSource } from "../editor/new-file-item.js";
import { newLongText, type NewItemInput } from "../editor/new-pin.js";
import { VIDEO_DEFAULT_ASPECT } from "../kinds/video/video-look.js";

/** What the editor's makers ask for: a station, whose items they count for
 *  a new one's name. All of the tour's, since the item's own is not known
 *  before it stands. */
function makerInput(stations: readonly TourStation[]): NewItemInput {
  return {
    station: {
      id: "ring",
      geo: { lat: 0, lon: 0, alt: 0, headingDeg: 0 },
      foundRadiusM: 0,
      activateRadiusM: 0,
      hint: "arrow",
      children: stations.flatMap((s) => s.children),
    },
    id: newObjectId(),
    nowIso: new Date().toISOString(),
    groundAt: () => null,
  };
}

/** `item` without the place its maker gave it. */
function unplaced(item: TourObject): UnplacedItem {
  const { geo: _geo, station: _station, ...rest } = item;
  return rest;
}

/** A new long text, named by its number in the tour. */
export function arLongText(stations: readonly TourStation[]): UnplacedItem {
  return unplaced(newLongText(makerInput(stations)));
}

/** How far a video's screen reaches under its picture, for each metre of its
 *  width: its bar and its frame (`kinds/video/video-look.ts`). */
const SCREEN_FOOT = 0.16;

/** An item made from a file of the tour, and how far its pose stands over the
 *  ground: a picture's and a video's is their middle. */
export function arFileItem(
  stations: readonly TourStation[],
  source: FileItemSource,
): { readonly item: UnplacedItem; readonly liftM: number } {
  const item = unplaced(newFileItem(makerInput(stations), source));
  const { width = 0, height = 0 } =
    (item.kind === "video" ? source.poster : source.asset) ?? {};
  const shape = width > 0 && height > 0 ? height / width : null;
  if (item.kind === "picture") {
    return { item, liftM: ((item.widthM ?? 1) * (shape ?? 1)) / 2 };
  }
  if (item.kind === "video") {
    const half = (shape ?? VIDEO_DEFAULT_ASPECT) / 2;
    return { item, liftM: (item.widthM ?? 1) * (half + SCREEN_FOOT) };
  }
  return { item, liftM: 0 };
}
