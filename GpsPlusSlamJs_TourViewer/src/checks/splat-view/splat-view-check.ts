/**
 * The splat view's check page (`splat-view-check.html`), a test page: it
 * opens a splat package - a tiny one built here, or a picked file - through
 * the package reader and draws it through the splat layer. Linked from
 * nothing. With `?turn=1` it turns the camera on the walked line and counts
 * the frames; `?stretches=N` loads the first N stretches only.
 *
 * What the browser test waits on: `#state[data-state]` (the file's status
 * in the store, `none` before the first), `#view[data-drawn]` (the numbers
 * of the stretches a frame has held), `#stats` (the layer's stats, JSON) and
 * `#numbers` (what the copy button copies).
 *
 * @see splat-view-check.ts.md
 */
import { configureStore } from "@reduxjs/toolkit";
import { Color, PerspectiveCamera, Scene, WebGLRenderer } from "three";

import { readSplatPackage } from "../../splat-view/read-splat-package.js";
import {
  createSplatLayer,
  type SplatLayer,
} from "../../splat-view/splat-layer.js";
import {
  splatViewActions as A,
  splatViewReducer,
} from "../../splat-view/splat-view-slice.js";
import type { WalkedLine } from "../../splat-view/splat-package-format.js";
import { type DeviceFacts, deviceFacts } from "../device-facts.js";
import { plyOf, tinyPackage, type TinySplat } from "./tiny-package.js";
import {
  frameRate,
  type LineState,
  numbersText,
  placeOnLine,
  type StretchTimes,
  viewOptions,
} from "./view-measure.js";

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`The page has no #${id}`);
  return found as T;
};

/** 300 small splats of one colour in a cube of 0.4 m round `centre`. */
function cluster(
  centre: TinySplat["position"],
  colour: TinySplat["colour"],
): TinySplat[] {
  /** Spread evenly, and the same every time. */
  const spread = (i: number, step: number): number =>
    ((i * step) % 1) * 0.4 - 0.2;
  return Array.from({ length: 300 }, (_, i) => ({
    position: [
      centre[0] + spread(i, 0.8191725),
      centre[1] + spread(i, 0.6710436),
      centre[2] + spread(i, 0.5497005),
    ],
    colour,
    radiusM: 0.04,
  }));
}

/** A line for the tiny file: in the first stretch where the camera stands
 *  anyway, looking at both clusters, in the second far from them. */
const TINY_LINE: WalkedLine = [
  [{ atM: 15, position: [0, 0, 3], look: [0, 0, -1] }],
  [{ atM: 50, position: [0, 0, 40], look: [0, 0, 1] }],
];

/** Two stretches: a red cluster right of, above and beyond the origin, and
 *  a blue one left of, below and beyond it. Neither is where a negated
 *  axis would put it. */
const tinyFile = (): Promise<Blob> =>
  tinyPackage(
    [
      plyOf(cluster([1, 0.7, -1], [1, 0, 0])),
      plyOf(cluster([-1.2, -0.5, -1], [0, 0, 1])),
    ],
    "gpu",
    TINY_LINE,
  );

const THIRTY_DEGREES = Math.PI / 6;

/** Three stretches of one long thin splat each, of the same size: a red one
 *  along x, left of the middle; right of it a blue one, turned upright by 90
 *  degrees about z; below them a green one, turned by 30 degrees about z, so
 *  that its right end is up. */
function thinFile(): Promise<Blob> {
  const thin = { radiusM: 0.03, scale: [12, 1, 1] } as const;
  return tinyPackage([
    plyOf([{ ...thin, position: [-0.8, 0, 0], colour: [1, 0, 0] }]),
    plyOf([
      {
        ...thin,
        position: [0.8, 0, 0],
        colour: [0, 0, 1],
        turn: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
      },
    ]),
    plyOf([
      {
        ...thin,
        position: [-0.2, -0.9, 0],
        colour: [0, 1, 0],
        turn: [
          Math.cos(THIRTY_DEGREES / 2),
          0,
          0,
          Math.sin(THIRTY_DEGREES / 2),
        ],
      },
    ]),
  ]);
}

const canvas = el<HTMLCanvasElement>("view");
const options = viewOptions(location.search);
const renderer = new WebGLRenderer({
  canvas,
  // Kept for the browser test to read. It costs a copy of every frame, so
  // not where frames are counted.
  preserveDrawingBuffer: !options.turn,
});
// A phone's own ratio would be up to 3.5: nine times the pixels of 1.
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new Scene();
scene.background = new Color(0);
const camera = new PerspectiveCamera(50, 1, 0.1, 500);
camera.position.set(0, 0, 3);

const store = configureStore({ reducer: splatViewReducer });
let layer: SplatLayer | null = null;
let openings = 0;

let frame = 0;
/** One frame soon, however often the layer asks. */
function redraw(): void {
  if (frame !== 0) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    renderer.render(scene, camera);
  });
}

function fillWindow(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  redraw();
}

/** What is measured of the open file: numbers of this test page, not state
 *  anything acts on, so they stay outside the store. */
interface Measured {
  readonly fileMb: number;
  readonly version: number;
  readonly line: LineState;
  readonly stand: string;
  readonly inFile: number;
  readonly times: Map<number, StretchTimes>;
  loading: boolean;
}
let measured: Measured | null = null;
let device: DeviceFacts = {};
const rate = frameRate();

/** Radians the camera turns in a second: once round in 24 s. */
const TURN_PER_S = (2 * Math.PI) / 24;
/** Where the camera looks, as a turn about y from -z, when the turn began. */
let turnFrom = { yaw: 0, at: performance.now() };

/** Puts the camera where somebody walked, and says where that is. */
function stand(
  line: WalkedLine | null,
  loaded: Parameters<typeof placeOnLine>[1],
): string {
  if (!options.turn) return "3 m before the origin, still";
  const place = placeOnLine(line, loaded);
  const [x, y, z] = place?.position ?? [0, 0, 3];
  const [lookX, , lookZ] = place?.look ?? [0, 0, -1];
  camera.position.set(x, y, z);
  turnFrom = { yaw: Math.atan2(-lookX, -lookZ), at: performance.now() };
  return place === null
    ? "3 m before the origin (no line to stand on), turning"
    : `on the line, at ${place.atM.toFixed(1)} m, turning`;
}

/** Every frame while the camera turns: Spark's own wishes to be drawn again
 *  are met by the next one. */
function turning(now: number): void {
  requestAnimationFrame(turning);
  const turned = ((now - turnFrom.at) / 1000) * TURN_PER_S;
  camera.rotation.set(0, turnFrom.yaw + turned, 0);
  renderer.render(scene, camera);
  if (measured !== null) rate.frame(now);
}

function showNumbers(): void {
  el("numbers").textContent =
    measured === null
      ? ""
      : numbersText({
          ...measured,
          device,
          picture: { width: canvas.width, height: canvas.height },
          splatsShown: layer?.stats().splatsShown ?? 0,
          stretches: [...measured.times.values()],
          rate: options.turn ? rate.figures() : null,
        });
}

async function open(file: Blob | Promise<Blob>): Promise<void> {
  const id = String(++openings);
  layer?.dispose();
  const mine = createSplatLayer({ renderer, onChange: redraw });
  layer = mine;
  measured = null;
  rate.restart();
  scene.add(mine.group);
  canvas.dataset.drawn = "";
  redraw();
  store.dispatch(A.fileOpening({ file: id }));
  const bytes = await file;
  const read = await readSplatPackage(bytes);
  if (read.kind === "refused") {
    const { sentence } = read.refusal;
    store.dispatch(A.fileRefused({ file: id, sentence }));
    return;
  }
  if (layer !== mine) return;
  const { line, stretches, version } = read.manifest;
  const wanted = stretches.slice(0, options.stretches ?? undefined);
  const numbers = wanted.map((s) => s.number);
  const numbersOf: Measured = {
    fileMb: bytes.size / 1e6,
    version,
    line: read.lineDamaged ? "damaged" : line === null ? "without" : "with",
    stand: stand(line, wanted),
    inFile: stretches.length,
    times: new Map(),
    loading: true,
  };
  measured = numbersOf;
  const note = (number: number, times: Partial<StretchTimes>): void => {
    const none = { number, splats: null, readMs: null, pictureMs: null };
    const before = numbersOf.times.get(number) ?? none;
    numbersOf.times.set(number, { ...before, ...times });
    showNumbers();
  };
  const pictures: Promise<void>[] = [];
  store.dispatch(A.fileOpened({ file: id, stretches: numbers }));
  for (const number of numbers) {
    if (layer !== mine) return;
    store.dispatch(A.stretchLoading({ file: id, number }));
    const from = performance.now();
    note(number, {});
    const stretch = await read.readStretch(number);
    if (stretch.kind === "refused") {
      const { sentence } = stretch.refusal;
      store.dispatch(A.stretchRefused({ file: id, number, sentence }));
      continue;
    }
    note(number, { readMs: performance.now() - from });
    const load = await mine.add(number, stretch);
    if (load.kind === "removed") return;
    if (load.kind === "failed") {
      const sentence = `Stretch ${String(number)} could not be drawn: ${load.reason}`;
      store.dispatch(A.stretchRefused({ file: id, number, sentence }));
      continue;
    }
    const splats = mine
      .stats()
      .stretches.find((s) => s.number === number)?.splats;
    note(number, { splats: splats ?? null });
    pictures.push(
      mine.drawn(number).then((drawn) => {
        if (!drawn || layer !== mine) return;
        canvas.dataset.drawn += ` ${String(number)}`;
        note(number, { pictureMs: performance.now() - from });
      }),
    );
    store.dispatch(A.stretchLoaded({ file: id, number }));
  }
  await Promise.all(pictures);
  if (layer !== mine) return;
  // From here on the rate is that of the whole picture, not of the loading.
  numbersOf.loading = false;
  rate.restart();
  showNumbers();
}

/** The page and the layer follow the store. */
function follow(): void {
  const { file, stretches } = store.getState();
  const state = el("state");
  state.dataset.state = file?.status ?? "none";
  state.textContent = [
    file?.refusal ?? file?.status ?? "",
    ...stretches.map((s) => `${String(s.number)}: ${s.refusal ?? s.status}`),
  ].join("\n");
  el("stretches").replaceChildren(
    ...stretches.map(({ number, shown }) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = shown;
      box.addEventListener("change", () => {
        if (file === null) return;
        store.dispatch(
          A.stretchShown({ file: file.id, number, shown: box.checked }),
        );
      });
      label.append(box, `Stretch ${String(number)}`);
      return label;
    }),
  );
  for (const { number, shown } of layer?.stats().stretches ?? []) {
    const wanted = stretches.find((s) => s.number === number)?.shown;
    if (wanted !== undefined && wanted !== shown) {
      layer?.setShown(number, wanted);
    }
  }
  el("stats").textContent = JSON.stringify(layer?.stats() ?? null, null, 1);
}

async function copyNumbers(): Promise<void> {
  showNumbers();
  const numbers = el("numbers");
  const said = el("copied");
  try {
    await navigator.clipboard.writeText(numbers.textContent);
    said.textContent = "Copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(numbers);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    said.textContent = "The browser did not copy: the text is selected.";
  }
}

store.subscribe(follow);
fillWindow();
addEventListener("resize", fillWindow);
// A page nobody sees draws no frames, which is not a slow picture.
document.addEventListener("visibilitychange", () => rate.restart());
if (options.turn) requestAnimationFrame(turning);
setInterval(showNumbers, 1000);
void deviceFacts().then((facts) => {
  device = facts;
});
el("copy").addEventListener("click", () => void copyNumbers());
el("tiny").addEventListener("click", () => void open(tinyFile()));
el("thin").addEventListener("click", () => void open(thinFile()));
el<HTMLInputElement>("file").addEventListener("change", (event) => {
  const picked = (event.target as HTMLInputElement).files?.[0];
  if (picked !== undefined) void open(picked);
});
