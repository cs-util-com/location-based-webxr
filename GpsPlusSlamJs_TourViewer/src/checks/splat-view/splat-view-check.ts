/**
 * The splat view's check page (`splat-view-check.html`), a test page: it
 * opens a splat package - a tiny one built here, or a picked file - through
 * the package reader and draws it through the splat layer. Linked from
 * nothing.
 *
 * What the browser test waits on: `#state[data-state]` (the file's status
 * in the store, `none` before the first), `#view[data-drawn]` (the numbers
 * of the stretches a frame has held) and `#stats` (the layer's stats, JSON).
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
import { plyOf, tinyPackage, type TinySplat } from "./tiny-package.js";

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

/** Two stretches: a red cluster right of, above and beyond the origin, and
 *  a blue one left of, below and beyond it. Neither is where a negated
 *  axis would put it. */
const tinyFile = (): Promise<Blob> =>
  tinyPackage([
    plyOf(cluster([1, 0.7, -1], [1, 0, 0])),
    plyOf(cluster([-1.2, -0.5, -1], [0, 0, 1])),
  ]);

/** Two stretches of one long thin splat each: a red one along x, left of the
 *  middle, and right of it a blue one of the same size, turned upright by
 *  90 degrees about z. */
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
  ]);
}

const canvas = el<HTMLCanvasElement>("view");
const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
renderer.setSize(canvas.width, canvas.height, false);
const scene = new Scene();
scene.background = new Color(0);
const camera = new PerspectiveCamera(
  50,
  canvas.width / canvas.height,
  0.1,
  500,
);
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

async function open(file: Blob | Promise<Blob>): Promise<void> {
  const id = String(++openings);
  layer?.dispose();
  const mine = createSplatLayer({ renderer, onChange: redraw });
  layer = mine;
  scene.add(mine.group);
  canvas.dataset.drawn = "";
  redraw();
  store.dispatch(A.fileOpening({ file: id }));
  const read = await readSplatPackage(await file);
  if (read.kind === "refused") {
    const { sentence } = read.refusal;
    store.dispatch(A.fileRefused({ file: id, sentence }));
    return;
  }
  const numbers = read.manifest.stretches.map((s) => s.number);
  store.dispatch(A.fileOpened({ file: id, stretches: numbers }));
  for (const number of numbers) {
    if (layer !== mine) return;
    store.dispatch(A.stretchLoading({ file: id, number }));
    const stretch = await read.readStretch(number);
    if (stretch.kind === "refused") {
      const { sentence } = stretch.refusal;
      store.dispatch(A.stretchRefused({ file: id, number, sentence }));
      continue;
    }
    const load = await mine.add(number, stretch);
    if (load.kind === "removed") return;
    if (load.kind === "failed") {
      const sentence = `Stretch ${String(number)} could not be drawn: ${load.reason}`;
      store.dispatch(A.stretchRefused({ file: id, number, sentence }));
      continue;
    }
    void mine.drawn(number).then((drawn) => {
      if (drawn && layer === mine) canvas.dataset.drawn += ` ${String(number)}`;
    });
    store.dispatch(A.stretchLoaded({ file: id, number }));
  }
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

store.subscribe(follow);
el("tiny").addEventListener("click", () => void open(tinyFile()));
el("thin").addEventListener("click", () => void open(thinFile()));
el<HTMLInputElement>("file").addEventListener("change", (event) => {
  const picked = (event.target as HTMLInputElement).files?.[0];
  if (picked !== undefined) void open(picked);
});
