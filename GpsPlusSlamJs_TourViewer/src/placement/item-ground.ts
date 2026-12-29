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

/**
 * `item` posed at `geo`. Where only its height changes the ground stays where
 * it is, so the item rises out of it or sinks further. Moved elsewhere it
 * takes its depth along.
 */
export function posedInGround<T extends InGround>(item: T, geo: QrGeoPose): T {
  const { groundM, geo: was } = item;
  const rises = was.lat === geo.lat && was.lon === geo.lon;
  const posed = { ...item, geo };
  return groundM === undefined || !rises
    ? posed
    : withGround(posed, groundM + was.alt - geo.alt);
}
