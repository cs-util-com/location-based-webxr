/**
 * Where the ground meets an item that was pushed into it (the record's
 * `groundM`, how high over the item's pose the ground stands), when that item
 * is edited.
 *
 * Pure.
 *
 * @see item-ground.ts.md
 */
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourFreeEntries } from "gps-plus-slam-app-framework/ar/tour-station-pose";

/** The format takes no ground farther from the pose (m, either way). */
const FARTHEST_M = 500;

/** Two places nearer than this are one (m): a pose read back from its station's
 *  frame is off by rounding. */
const SAME_PLACE_M = 0.001;

const M_PER_DEG = 111_320;

/** So much of an item stays over the ground, to be seen and grabbed: this
 *  share of its height, and this much (m). */
export const LEAST_OVER = 0.1;
export const LEAST_OVER_M = 0.05;

/** How deep an item of this height may be pushed into the ground (m). */
export const deepestM = (heightM: number): number =>
  Math.max(0, Math.min(heightM * (1 - LEAST_OVER), heightM - LEAST_OVER_M));

/** Whether `a` and `b` lie over each other. */
function samePlace(a: QrGeoPose, b: QrGeoPose): boolean {
  const east = (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(a.lat - b.lat, east) * M_PER_DEG < SAME_PLACE_M;
}

/** A height given to an item: the ground's, which it is put on, or (`byHand`)
 *  one a person typed. */
export interface HeightEdit {
  readonly id: string;
  readonly alt: number;
  readonly byHand?: true;
}

interface InGround {
  readonly geo: QrGeoPose;
  readonly groundM?: number;
}

/** `item` with the ground `groundM` over its pose; null: it is in none. */
export function withGround<T extends InGround>(
  item: T,
  groundM: number | null,
): T {
  const { groundM: _was, ...rest } = item;
  return (groundM === null ? rest : { ...rest, groundM }) as T;
}

/** How much larger than its own size the folders of the item `id` draw it: the
 *  world's metres in one of its own. 1 for an item in none of `stations`. */
export function itemScale(
  stations: readonly TourStation[],
  { id, station }: { readonly id: string; readonly station?: string },
): number {
  const own = stations.find((s) => s.id === station);
  if (own === undefined) return 1;
  return tourFreeEntries(own).find((e) => e.block.id === id)?.scale ?? 1;
}

/**
 * `item` posed at `geo`, by a hand that sees no ground. Raised where it stands
 * it comes out of the ground, by the world's metres in one of its own
 * (`scale`). Lowered, or moved elsewhere, it takes its depth along: a height
 * corrected downwards would else leave the ground over the whole item, and
 * nobody would find it.
 */
export function posedInGround<T extends InGround>(
  item: T,
  geo: QrGeoPose,
  scale: number,
): T {
  const { groundM, geo: was } = item;
  const risesM = samePlace(was, geo) ? geo.alt - was.alt : 0;
  const posed = { ...item, geo };
  if (groundM === undefined || risesM <= 0) return posed;
  const left = groundM - risesM / scale;
  // So far under the item it hides nothing.
  return withGround(posed, left < -FARTHEST_M ? null : left);
}

/** Whether the height `edit` leaves `item` as it is. */
export function keepsHeight(item: InGround, edit: HeightEdit): boolean {
  return (
    item.geo.alt === edit.alt &&
    (edit.byHand === true || item.groundM === undefined)
  );
}

/**
 * `item` in none of the ground it was pushed into, for a view that lies on the
 * ground: a cut there would hide all of it. A pose under the ground is raised
 * onto it (`scale`: the world's metres in one of the item's own); one over it
 * keeps its height, as any other item's does.
 */
export function onItsGround<T extends InGround>(item: T, scale: number): T {
  const { geo, groundM } = item;
  if (groundM === undefined) return item;
  const alt = geo.alt + Math.max(0, groundM) * scale;
  return withGround({ ...item, geo: { ...geo, alt } }, null);
}

/**
 * `item`, for a view that reaches `topM` over its pose: where the ground would
 * leave less of it to be seen than a finger may, it is raised until as much
 * shows (`scale`: as for `onItsGround`).
 */
export function seenOverGround<T extends InGround>(
  item: T,
  topM: number,
  scale: number,
): T {
  const { geo, groundM } = item;
  const most = deepestM(topM * scale) / scale;
  if (groundM === undefined || groundM <= most) return item;
  const alt = geo.alt + (groundM - most) * scale;
  return withGround({ ...item, geo: { ...geo, alt } }, most);
}

/**
 * `item`, drawn `by` times as large by a hand that sees no ground: made
 * smaller, no less of it shows over the ground than before. It shrinks towards
 * its pose, so a ground over that would else come to lie over all of it.
 */
export function resizedInGround<T extends InGround>(item: T, by: number): T {
  const { groundM } = item;
  return groundM === undefined || groundM <= 0 || !(by < 1)
    ? item
    : withGround(item, groundM * by);
}
