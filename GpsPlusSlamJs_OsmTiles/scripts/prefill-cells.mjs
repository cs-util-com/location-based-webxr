/**
 * Lists which cells of the project's example places the tile store holds and,
 * with `--fill`, asks for the missing ones, one a minute. An ask is the very
 * request an app makes, so every bound of the store applies to it too.
 *
 * Usage: node scripts/prefill-cells.mjs [--fill] [--max=100] [--base=<url>]
 *
 * @see prefill-cells.mjs.md
 */

import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { gridDisk, latLngToCell } from "h3-js";
import {
  OSM_TILES_BASE_URL,
  TILE_FILE_SUFFIX,
  TILE_PREFIX,
} from "osm-h3/source/osm-tiles-routes";
import { PICKER_PLACES } from "../../GpsPlusSlamJs_OsmDemo/src/picker-places.ts";

/** An origin the store fills for (`isAllowedFillOrigin`). */
const APP_ORIGIN = "https://gps.csutil.com";

/** The resolution of one stored file (`FETCH_RES` of the Osm package). */
const CELL_RES = 7;

/**
 * Between two asks: about what one fill takes, so the queue stays short and a
 * visitor's own cell never waits behind a long row of these.
 */
const ASK_INTERVAL_MS = 60_000;

/** Places people open besides the demo's picker. */
const MORE_PLACES = [
  { id: "emmental", position: { lat: 46.9822, lng: 7.7769 } },
  { id: "times-square", position: { lat: 40.758, lng: -73.9855 } },
  { id: "westerwald", position: { lat: 50.4246, lng: 8.2092 } },
  { id: "heidelberg", position: { lat: 49.4118, lng: 8.7106 } },
];

export const EXAMPLE_PLACES = [...PICKER_PLACES, ...MORE_PLACES];

/**
 * Every cell the places need, once each: all the centres first, then the
 * neighbours, so a run cut short has stored what matters most.
 */
export function cellsOf(places) {
  const centres = places.map(({ id, position }) => ({
    id,
    cell: latLngToCell(position.lat, position.lng, CELL_RES),
  }));
  const cells = new Map(centres.map(({ id, cell }) => [cell, id]));
  for (const { id, cell } of centres) {
    for (const near of gridDisk(cell, 1)) {
      if (!cells.has(near)) cells.set(near, `${id} (around)`);
    }
  }
  return [...cells].map(([cell, label]) => ({ cell, label }));
}

async function request(base, cell, init) {
  const url = `${base}/${TILE_PREFIX}${cell}${TILE_FILE_SUFFIX}`;
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(45_000),
  });
  await response.body?.cancel();
  if (response.status !== 200 && response.status !== 404) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return response.status === 200;
}

/** Whether the store holds the cell; asks for nothing (a HEAD only reads). */
const isStored = (base, cell) => request(base, cell, { method: "HEAD" });

/** The request of an app: for a missing cell the store queues the fill. */
const askFor = (base, cell) =>
  request(base, cell, { headers: { origin: APP_ORIGIN } });

/**
 * Prints every cell as stored or missing; with `fill` it then asks for up to
 * `max` missing ones and prints those again. Returns the cells still missing.
 */
export async function prefill({ base, places, fill, max, pause, log }) {
  const list = async (cells) => {
    const missing = [];
    for (const entry of cells) {
      const stored = await isStored(base, entry.cell);
      if (!stored) missing.push(entry);
      log(`${stored ? "stored " : "missing"} ${entry.cell} ${entry.label}`);
    }
    log(`${cells.length - missing.length} of ${cells.length} stored`);
    return missing;
  };
  const missing = await list(cellsOf(places));
  const asked = fill ? missing.slice(0, max) : [];
  if (asked.length === 0) return missing;
  for (const [i, { cell, label }] of asked.entries()) {
    await askFor(base, cell);
    log(`asked ${i + 1}/${asked.length} ${cell} ${label}`);
    await pause(ASK_INTERVAL_MS);
  }
  return [...(await list(asked)), ...missing.slice(asked.length)];
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      fill: { type: "boolean", default: false },
      max: { type: "string", default: "100" },
      base: { type: "string", default: OSM_TILES_BASE_URL },
    },
  });
  const max = Number(values.max);
  if (!Number.isInteger(max) || max < 1) {
    throw new RangeError("--max must be a whole number of at least 1");
  }
  const missing = await prefill({
    base: new URL(values.base).origin,
    places: EXAMPLE_PLACES,
    fill: values.fill,
    max,
    pause: sleep,
    log: console.log,
  });
  if (missing.length > 0) {
    console.log(
      values.fill
        ? `${missing.length} still missing: busy servers are retried for about an hour, then run this again`
        : `${missing.length} missing: --fill asks for them, one a minute`,
    );
  }
}
