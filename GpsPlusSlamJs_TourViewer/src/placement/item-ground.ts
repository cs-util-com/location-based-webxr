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
  const risesM =
    was.lat === geo.lat && was.lon === geo.lon ? geo.alt - was.alt : 0;
  const posed = { ...item, geo };
  if (groundM === undefined || risesM <= 0) return posed;
  const left = groundM - risesM / scale;
  // So far under the item it hides nothing.
  return withGround(posed, left < -FARTHEST_M ? null : left);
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
