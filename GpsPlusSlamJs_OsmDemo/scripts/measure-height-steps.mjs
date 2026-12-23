/**
 * Measures, on real height tiles, for how many of the city's drawn cells a
 * walk of 25 to 200 m changes the heights they stand on, and for how many it
 * moves the build window, which has them built again anyway.
 *
 * The heights come through the app's own code: the sources, the store, the
 * near grid and the ring around it (`src/worker/terrain-loads.ts`).
 *
 * Usage: pnpm run measure:heights [--place=flat|valley] [--outer=aws|none]
 *        [--steps=25,50,100,200] [--browser=<chromium>]
 *
 * @see measure-height-steps.mjs.md
 */

import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import {
  enuFrameAt,
  heightfieldFrom,
  TERRAIN_EXTENT_M,
  TERRAIN_SPACING_M,
  TerrariumProvider,
  createTerrainField,
} from "osm-h3";
import { runnerImport } from "vite";

/** Well-known places, one on a plain and one between steep walls. */
const PLACES = {
  flat: { name: "Ferrara", position: { lat: 44.838, lng: 11.62 } },
  valley: { name: "Lauterbrunnen", position: { lat: 46.593, lng: 7.909 } },
};

/** Differences of height that count as a change, metres. */
const TOLERANCES_M = [0, 0.01, 0.5];
/** How far beyond a cell's own box its build is taken to read, metres. */
const MARGINS_M = [0, 500];
/** How far the user has walked before the step: more visited cells are kept. */
const WALKED_M = [0, 4000];
/** Starts of a step per place, spread over a square of this half width. */
const STARTS = 6;
const SPREAD_M = 1200;
/** Off the axes, so that a step moves on both. */
const HEADINGS_DEG = [20, 110, 200, 290];

/** Point `i` of an even spread over [0, 1), by van der Corput's sequence. */
export function spread(i, base) {
  let value = 0;
  for (let part = 1 / base, n = i; n > 0; part /= base) {
    value += (n % base) * part;
    n = Math.floor(n / base);
  }
  return value;
}

/** The place `metres` away from `from`, in the frame's metres. */
export function stepped(from, headingDeg, metres) {
  const angle = (headingDeg * Math.PI) / 180;
  return {
    x: from.x + Math.sin(angle) * metres,
    y: from.y + Math.cos(angle) * metres,
  };
}

/**
 * The largest difference between two grounds in each of `boxes`, metres, each
 * ground read above its source's zero (`heightAt` is above the grid's own).
 * Every box holds the one before it, so one pass over the last answers all.
 *
 * READ AT THE NEAR POSTS' LATTICE: both grids have all their lines on it, so
 * between two of its points neither surface has a corner the other lacks.
 */
export function largestDifferences(a, b, boxes, spacingM) {
  const largest = boxes.map(() => 0);
  if (a === b) return largest;
  const whole = boxes.at(-1);
  const from = (v) => Math.floor(v / spacingM) * spacingM;
  const holds = (box, x, y) =>
    x > box.west - spacingM &&
    x < box.east + spacingM &&
    y > box.south - spacingM &&
    y < box.north + spacingM;
  for (let y = from(whole.south); y < whole.north + spacingM; y += spacingM) {
    for (let x = from(whole.west); x < whole.east + spacingM; x += spacingM) {
      const point = { x, y };
      const step = Math.abs(
        a.heightAt(point) + a.datum - b.heightAt(point) - b.datum,
      );
      const smallest = boxes.findIndex((box) => holds(box, x, y));
      if (step > largest[smallest]) largest[smallest] = step;
    }
  }
  for (let i = 1; i < largest.length; i++) {
    largest[i] = Math.max(largest[i], largest[i - 1]);
  }
  return largest;
}

/** The box of `bounds` in the frame's metres, `marginM` wider on each side. */
export function boxInFrame(bounds, frame, marginM) {
  const { south, north, west, east } = bounds;
  const corners = [south, north].flatMap((lat) =>
    [west, east].map((lng) => frame.toEnu({ lat, lng })),
  );
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  return {
    west: Math.min(...xs) - marginM,
    east: Math.max(...xs) + marginM,
    south: Math.min(...ys) - marginM,
    north: Math.max(...ys) + marginM,
  };
}

/** The app's own modules, which plain Node cannot resolve. */
async function appModules() {
  const load = async (file) =>
    (
      await runnerImport(
        fileURLToPath(new URL(`../src/${file}`, import.meta.url)),
        { configFile: false, logLevel: "error" },
      )
    ).module;
  return Object.assign(
    {},
    ...(await Promise.all(
      [
        "dem-provider.ts",
        "fetch-extent.ts",
        "worker/build-window.ts",
        "worker/cell-order.ts",
        "worker/held-terrain.ts",
        "worker/outer-heights.ts",
        "worker/terrain-loads.ts",
      ].map(load),
    )),
  );
}

/** Decodes tiles as the app does, in a browser: Node reads no WebP. */
async function browserDecoder(executablePath) {
  const browser = await chromium.launch(
    executablePath === undefined ? {} : { executablePath },
  );
  const page = await browser.newPage();
  const decodePng = async (bytes) => {
    const { width, height, rgba } = await page.evaluate(async (base64) => {
      const blob = await (await fetch(`data:;base64,${base64}`)).blob();
      const bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return {
        width: bitmap.width,
        height: bitmap.height,
        rgba: new Uint8Array(data.buffer).toBase64(),
      };
    }, Buffer.from(bytes).toString("base64"));
    return {
      width,
      height,
      data: new Uint8ClampedArray(Buffer.from(rgba, "base64")),
    };
  };
  return { decodePng, close: () => browser.close() };
}

const memoryStore = () => {
  const held = new Map();
  return {
    get: async (key) => held.get(key),
    put: async (key, value) => void held.set(key, value),
    delete: async (key) => void held.delete(key),
    keys: async () => [...held.keys()],
  };
};

/** The ground the app holds at a place of the frame, kept per lattice point. */
function groundReader(app, { frame, origin, decodePng, outer }) {
  const store = memoryStore();
  const held = app.createHeldTerrain();
  const demProvider = app.createDemProvider({
    store,
    decodePng,
    onUpgrade(positions, heights) {
      const applied = terrainField.replacePosts(positions, heights);
      if (applied) held.heightsChanged();
      return applied;
    },
  });
  const terrainField = createTerrainField({ provider: demProvider });
  const loads = app.createTerrainLoads({
    terrainField,
    demProvider,
    outerProvider:
      outer === "aws"
        ? new TerrariumProvider({ decodePng, zoom: app.OUTER_DEM_ZOOM })
        : app.createOuterDemProvider({ store, decodePng }),
    held,
    updatesInFlight: () => 0,
    loaded: () => undefined,
  });
  const { signal } = new AbortController();
  const known = new Map();
  const ringM = app.OUTER_RING.spacingM;
  const read = async (at) => {
    const key = [at.x, at.y].map((v) => Math.round(v / ringM)).join("/");
    if (known.has(key)) return known.get(key);
    const request = {
      centre: frame.toLatLng(at),
      frameOrigin: origin,
      extentM: TERRAIN_EXTENT_M,
      spacingM: TERRAIN_SPACING_M,
      ...(outer === "none" ? {} : { outer: app.OUTER_RING }),
      // As in AR: heights above one fixed zero, whatever the user stands on.
      geoidUndulationM: 0,
    };
    let reply = await loads.load(request, signal);
    while (reply.upgradePending) reply = await loads.upgrade(request, signal);
    if (reply.field === undefined) throw new Error("no heights arrived");
    if (reply.field.missing > 0 || reply.meanFilledPosts > 0) {
      throw new Error("a height tile is missing: its posts are filled");
    }
    if (outer !== "none" && reply.field.fine === undefined) {
      throw new Error(
        "the ground beyond the near square is missing: is " +
          "tiles.mapterhorn.com reachable? --outer=aws reads it from AWS",
      );
    }
    const ground = {
      field: heightfieldFrom(reply.field),
      servedBy: reply.demStats.servedBy,
    };
    known.set(key, ground);
    return ground;
  };
  return { read, loads: () => known.size };
}

/** What the plan draws at `at` after a straight walk there. */
function drawnAt(app, frame, at, heading, walkedM, reachM) {
  const held = new Set();
  for (let back = walkedM; back >= 0; back -= 200) {
    const was = frame.toLatLng(stepped(at, heading, -back));
    for (const cell of app.ringFlower(was)) held.add(cell);
  }
  const position = frame.toLatLng(at);
  const area = app.buildArea(position, reachM);
  const { visited, all } = app.cityCells(held, position, area);
  const window =
    app.fetchedWindow([...app.ringFlower(position), ...visited], area.clip) ??
    area.clip;
  return { all, own: app.cellUnder(position), key: { window, ...area } };
}

/** The share of steps that move the build window, over many starts. */
function windowMoves(app, frame, stepM, reachM) {
  let moved = 0;
  const starts = 2000;
  for (let i = 0; i < starts; i++) {
    const from = { x: spread(i, 2) * 2400, y: spread(i, 3) * 2400 };
    const heading = spread(i, 5) * 360;
    const clipAt = (at) =>
      JSON.stringify(app.buildArea(frame.toLatLng(at), reachM).clip);
    if (clipAt(from) !== clipAt(stepped(from, heading, stepM))) moved += 1;
  }
  return moved / starts;
}

/** Every step that is measured at a place: where from, how far, which way. */
const stepsFrom = (steps) =>
  Array.from({ length: STARTS }, (_, i) => ({
    x: (spread(i, 2) * 2 - 1) * SPREAD_M,
    y: (spread(i, 3) * 2 - 1) * SPREAD_M,
  })).flatMap((from) =>
    steps.flatMap((stepM) =>
      HEADINGS_DEG.map((heading) => ({ from, stepM, heading })),
    ),
  );

/** The cells drawn before and after one step, with what it changed for each. */
function cellsOfStep(app, frame, { from, stepM, heading }, before, after) {
  const to = stepped(from, heading, stepM);
  const reachM = before.field.extentM;
  const known = new Map();
  const changes = (cell) => {
    if (!known.has(cell)) {
      const boxes = MARGINS_M.map((marginM) =>
        boxInFrame(app.tileBounds(cell), frame, marginM),
      );
      known.set(
        cell,
        largestDifferences(before.field, after.field, boxes, TERRAIN_SPACING_M),
      );
    }
    return known.get(cell);
  };
  return WALKED_M.flatMap((walkedM) => {
    const old = drawnAt(app, frame, from, heading, walkedM, reachM);
    const now = drawnAt(app, frame, to, heading, walkedM, reachM);
    const windowMoved = JSON.stringify(old.key) !== JSON.stringify(now.key);
    return [...now.all]
      .filter((cell) => old.all.has(cell))
      .map((cell) => ({
        stepM,
        walkedM,
        own: cell === now.own,
        sameGrid: before === after,
        windowMoved,
        changedM: changes(cell),
      }));
  });
}

/** All steps at one place. */
async function measurePlace(app, place, { steps, outer, decodePng }) {
  const origin = place.position;
  const frame = enuFrameAt(origin);
  const reader = groundReader(app, { frame, origin, decodePng, outer });
  const rows = [];
  const servedBy = new Set();
  let reachM;
  for (const step of stepsFrom(steps)) {
    const before = await reader.read(step.from);
    const after = await reader.read(
      stepped(step.from, step.heading, step.stepM),
    );
    servedBy.add(before.servedBy).add(after.servedBy);
    reachM = before.field.extentM;
    rows.push(...cellsOfStep(app, frame, step, before, after));
  }
  const moves = steps.map((stepM) => windowMoves(app, frame, stepM, reachM));
  return {
    rows,
    servedBy: [...servedBy],
    reachM,
    moves,
    loads: reader.loads(),
  };
}

const percent = (share) => `${(share * 100).toFixed(0)} %`.padStart(6);

/** The share of `rows` that fulfil `test`. */
export const shareOf = (rows, test) =>
  rows.length === 0 ? NaN : rows.filter(test).length / rows.length;

function report(
  place,
  { rows, servedBy, reachM, moves, loads },
  { steps, outer },
) {
  const lines = [
    `\n${place.name}: ${loads} loads, near heights from ` +
      `${servedBy.join(", ")}, beyond them from ${outer}, to ${reachM} m`,
  ];
  for (const [i, stepM] of steps.entries()) {
    lines.push(`  step ${stepM} m, build window moved: ${percent(moves[i])}`);
    for (const walkedM of WALKED_M) {
      const cells = rows.filter(
        (row) => row.stepM === stepM && row.walkedM === walkedM,
      );
      lines.push(
        `    walked ${walkedM} m before: ${cells.length} cells, ` +
          `same grid ${percent(shareOf(cells, (row) => row.sameGrid))}`,
      );
      for (const [m, marginM] of MARGINS_M.entries()) {
        const shares = TOLERANCES_M.map((toleranceM) => {
          const changed = (row) => row.changedM[m] > toleranceM;
          const own = cells.filter((row) => row.own);
          const kept = shareOf(
            cells,
            (row) => !row.windowMoved && !changed(row),
          );
          return (
            `>${toleranceM} m ${percent(shareOf(cells, changed))} ` +
            `(own ${percent(shareOf(own, changed))}, kept ${percent(kept)})`
          );
        });
        lines.push(`      margin ${marginM} m: ${shares.join("; ")}`);
      }
    }
  }
  return lines.join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      place: { type: "string" },
      outer: { type: "string", default: "mapterhorn" },
      steps: { type: "string", default: "25,50,100,200" },
      browser: { type: "string" },
    },
  });
  const steps = values.steps.split(",").map(Number);
  if (!steps.every((step) => step > 0)) throw new Error("bad --steps");
  if (!["mapterhorn", "aws", "none"].includes(values.outer)) {
    throw new Error("--outer is mapterhorn, aws or none");
  }
  if (values.place === undefined) {
    await eachInItsProcess(Object.keys(PLACES));
    return;
  }
  if (!Object.hasOwn(PLACES, values.place)) {
    throw new Error(`--place is one of ${Object.keys(PLACES).join(", ")}`);
  }
  const place = PLACES[values.place];
  const app = await appModules();
  const { decodePng, close } = await browserDecoder(values.browser);
  try {
    const options = { steps, outer: values.outer, decodePng };
    const measured = await measurePlace(app, place, options);
    console.log(report(place, measured, { steps, outer: values.outer }));
  } finally {
    await close();
  }
}

/** Runs this script once per place, side by side: it is all computing. */
async function eachInItsProcess(names) {
  const runs = names.map((name) =>
    fork(fileURLToPath(import.meta.url), [
      ...process.argv.slice(2),
      `--place=${name}`,
    ]),
  );
  const codes = await Promise.all(runs.map((run) => once(run, "exit")));
  if (codes.some(([code]) => code !== 0)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
