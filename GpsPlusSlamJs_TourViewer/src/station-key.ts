/**
 * How a station is named where items and stations share one list of ids: a
 * selection, a visit's alignment picks, what a settle took along. The
 * manifest keeps the two id spaces apart, so the same id may name an item
 * and a station; the prefix tells them apart.
 *
 * @see station-key.ts.md
 */

/** What a station's key starts with. */
export const STATION_PREFIX = "station:";

/** The key of station `id`. */
export function stationKey(id: string): string {
  return `${STATION_PREFIX}${id}`;
}
