/**
 * Lists which cells of the project's example places the tile store holds and,
 * with `--fill`, asks for the missing ones, one a minute. An ask is the very
 * request an app makes, so every bound of the store applies to it too.
 *
 * Usage: node scripts/prefill-cells.mjs [--fill] [--max=100] [--base=<url>]
 *        node scripts/prefill-cells.mjs --print-cells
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
import { PICKER_PLACES } from "../src/picker-places.ts";

/**
 * One of the origins the store fills for: any `https://<name>.csutil.com` is
 * (`isAllowedFillOrigin` of the Worker).
 */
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
  { id: "appenzell", position: { lat: 47.331, lng: 9.409 } },
  { id: "times-square", position: { lat: 40.758, lng: -73.9855 } },
  { id: "freudenstadt", position: { lat: 48.464, lng: 8.411 } },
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
 * `max` missing ones and prints those again. A failed request does not stop
 * the run. Failures appear before the final missing count. Returns the cells
 * still missing and the failed requests.
 */
export async function prefill({ base, places, fill, max, pause, log }) {
  const failed = [];
  /** What `send` answers, or undefined when the request failed. */
  const attempt = async (entry, send) => {
    try {
      return await send(base, entry.cell);
    } catch (error) {
      failed.push({ ...entry, error: String(error) });
      log(`failed  ${entry.cell} ${entry.label}`);
      return undefined;
    }
  };
  const end = (missing, unasked) => {
    if (failed.length > 0) log(`${failed.length} requests failed:`);
    for (const { cell, label, error } of failed) {
      log(`${cell} ${label}: ${error}`);
    }
    if (fill && missing.length > 0) {
      log(
        `${missing.length} still missing, ${unasked} never asked due to --max. Busy servers are retried for about an hour, then run this again.`,
      );
    }
    return { missing, failed };
  };
  const list = async (cells) => {
    const missing = [];
    let held = 0;
    for (const entry of cells) {
      const stored = await attempt(entry, isStored);
      if (stored === undefined) continue;
      if (stored) held++;
      else missing.push(entry);
      log(`${stored ? "stored " : "missing"} ${entry.cell} ${entry.label}`);
    }
    log(`${held} of ${cells.length} stored`);
    return missing;
  };
  const missing = await list(cellsOf(places));
  const asked = fill ? missing.slice(0, max) : [];
  const unasked = missing.length - asked.length;
  if (asked.length === 0) return end(missing, unasked);
  for (const [i, entry] of asked.entries()) {
    const answer = await attempt(entry, askFor);
    if (answer !== undefined) {
      log(`asked ${i + 1}/${asked.length} ${entry.cell} ${entry.label}`);
    }
    await pause(ASK_INTERVAL_MS);
  }
  return end([...(await list(asked)), ...missing.slice(asked.length)], unasked);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      fill: { type: "boolean", default: false },
      max: { type: "string", default: "100" },
      base: { type: "string", default: OSM_TILES_BASE_URL },
      "print-cells": { type: "boolean", default: false },
    },
  });
  if (values["print-cells"]) {
    console.log(
      cellsOf(EXAMPLE_PLACES)
        .map(({ cell }) => cell)
        .join(","),
    );
    process.exit(0);
  }
  const max = Number(values.max);
  if (!Number.isInteger(max) || max < 1) {
    throw new RangeError("--max must be a whole number of at least 1");
  }
  const { missing, failed } = await prefill({
    base: new URL(values.base).origin,
    places: EXAMPLE_PLACES,
    fill: values.fill,
    max,
    pause: sleep,
    log: console.log,
  });
  if (failed.length > 0) process.exitCode = 1;
  if (!values.fill && missing.length > 0) {
    console.log(
      `${missing.length} missing: --fill asks for them, one a minute`,
    );
  }
}
