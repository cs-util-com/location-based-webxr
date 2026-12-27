/**
 * The page `soft-cut.html`: a figure acts four sentences with three cuts, and
 * one tries to find them.
 *
 * Sidecar: `soft-cut-page.ts.md`.
 */

import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { characterOf } from "../../theater/characters";
import { elementIn } from "../../theater/page-elements";
import { softCuts } from "../../theater/soft-cut";
import { stageColoursOf } from "../../theater/stage-colours";
import {
  createTheaterFigure,
  type TheaterFigure,
} from "../../theater/theater-figure";
import { mouthOf } from "../../theater/voice-loudness";
import {
  AMOUNTS,
  oneTake,
  playedS,
  recordedSecond,
  takeWithRepeats,
  type Amount,
  type MadeUpTake,
} from "./made-up-take";

const FIGURES = ["king", "jester", "squirrel"] as const;
const WAYS = ["hard", "soft", "none"] as const;

interface Choice {
  readonly figure: (typeof FIGURES)[number];
  readonly way: (typeof WAYS)[number];
  readonly amount: Amount;
  readonly showCuts: boolean;
}

const START: Choice = {
  figure: "king",
  way: "soft",
  amount: "clearly",
  showCuts: false,
};

const choice = createSlice({
  name: "softCut",
  initialState: START,
  reducers: {
    chosen: (state, { payload }: PayloadAction<Partial<Choice>>) => ({
      ...state,
      ...payload,
    }),
  },
});

/** The mark at a cut is lit so long, seconds. */
const LIT_S = 0.5;
/** A finger that moved further than this turns the camera, pixels. */
const TAP_PX = 8;
/** The stage is so many times as wide as the figure is tall. */
const STAGE_PART = 0.85;

/** The one of `all` that `value` is. */
const oneOf = <T extends string>(all: readonly T[], value: unknown): T | null =>
  all.find((one) => one === value) ?? null;

/** The floor: boards, so that feet that glide are seen. For a figure that is
 *  one metre tall. */
function createStage(colour: string): THREE.Group {
  const stage = new THREE.Group();
  const flat = (geometry: THREE.BufferGeometry, opacity: number, y: number) => {
    const mesh = new THREE.Mesh(
      geometry.rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: colour,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
    );
    mesh.position.y = y;
    stage.add(mesh);
  };
  flat(new THREE.CircleGeometry(STAGE_PART, 96), 0.07, 0);
  flat(new THREE.RingGeometry(0.97 * STAGE_PART, STAGE_PART, 96), 0.55, 0.001);
  for (let i = -4; i <= 4; i++) {
    const x = (i * STAGE_PART) / 5;
    const length = 2 * Math.sqrt((0.97 * STAGE_PART) ** 2 - x ** 2);
    const seam = new THREE.PlaneGeometry(0.006, length);
    flat(seam.translate(x, 0, 0), 0.16, 0.001);
  }
  return stage;
}

/** Runs the page in `root`. Throws when it has no element that is needed, or
 *  the browser draws nothing. */
export function startSoftCutPage(root: Document): void {
  const canvas = elementIn<HTMLCanvasElement>(root, "#stage canvas");
  const again = elementIn(root, "#stage");
  const form = elementIn<HTMLFormElement>(root, "#choices");
  const mark = elementIn(root, "#mark");
  const store = configureStore({ reducer: choice.reducer });

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 30);
  // Not the canvas: the button around it gets the fingers.
  const controls = new OrbitControls(camera, again);
  controls.enablePan = false;
  controls.maxPolarAngle = 0.49 * Math.PI;
  const stage = createStage(stageColoursOf(getComputedStyle(root.body)).stage);
  scene.add(stage);

  const figures = new Map<Choice["figure"], TheaterFigure>();
  function figureOf(name: Choice["figure"]): TheaterFigure {
    let figure = figures.get(name);
    if (figure === undefined) {
      const { size, paint } = characterOf(`builtin:${name}`)!;
      figure = createTheaterFigure(paint(), size);
      figures.set(name, figure);
      scene.add(figure.object);
    }
    return figure;
  }

  let take: MadeUpTake;
  let placedAt: MadeUpTake["placedAt"];
  let figure: TheaterFigure;
  let shownAs: Choice["figure"] | null = null;
  let sceneS = 0;
  /** How long the mark is still lit, seconds. */
  let litS = 0;

  function play(): void {
    sceneS = 0;
    litS = 0;
    figure.jump();
  }

  /** Takes over what was chosen, and plays it. */
  function takeOver(): void {
    const { figure: name, way, amount } = store.getState();
    const { size } = characterOf(`builtin:${name}`)!;
    take = way === "none" ? oneTake(size) : takeWithRepeats(size, amount);
    const soft = softCuts(take.placedAt, take.cuts, size.headM);
    // What is made of a take that is known everywhere is known everywhere.
    placedAt = way === "soft" ? (t) => soft(t)! : take.placedAt;
    figure = figureOf(name);
    for (const [other, { object }] of figures) object.visible = other === name;
    if (shownAs !== name) {
      shownAs = name;
      stage.scale.setScalar(size.sizeM);
      controls.target.set(0, 0.5 * size.sizeM, 0);
      // It begins to act towards -z.
      camera.position.set(0, 1.05 * size.sizeM, -3.1 * size.sizeM);
      controls.minDistance = 1.5 * size.sizeM;
      controls.maxDistance = 5 * size.sizeM;
      controls.update();
    }
    play();
  }

  function draw(dt: number): void {
    const before = recordedSecond(take.cuts, sceneS).cutsBefore;
    sceneS = Math.min(playedS(take), sceneS + dt);
    const { takeS, cutsBefore } = recordedSecond(take.cuts, sceneS);
    const isOver = sceneS >= playedS(take);
    const mouth = isOver ? "idle" : mouthOf(take.loudnessAt(takeS));
    figure.update(placedAt(takeS), dt, mouth, camera.position);
    if (cutsBefore > before) litS = LIT_S;
    litS = Math.max(0, litS - dt);
    mark.classList.toggle("lit", litS > 0);
    renderer.render(scene, camera);
  }

  function fit(): void {
    const { clientWidth: width, clientHeight: height } = again;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(1, height);
    // In a narrow window all of the stage is seen, in a wide one all of the
    // figure.
    camera.fov = camera.aspect < 0.9 ? Math.min(60, 34 / camera.aspect) : 36;
    camera.updateProjectionMatrix();
  }

  form.addEventListener("change", () => {
    const said = new FormData(form);
    const last = store.getState();
    store.dispatch(
      choice.actions.chosen({
        figure: oneOf(FIGURES, said.get("figure")) ?? last.figure,
        way: oneOf(WAYS, said.get("way")) ?? last.way,
        amount: oneOf(AMOUNTS, said.get("amount")) ?? last.amount,
        showCuts: said.has("cuts"),
      }),
    );
  });

  let played: Choice | null = null;
  function show(): void {
    const now = store.getState();
    for (const name of ["figure", "way", "amount"] as const) {
      const field = form.elements.namedItem(name) as RadioNodeList;
      field.value = now[name];
    }
    elementIn<HTMLInputElement>(form, "[name=cuts]").checked = now.showCuts;
    // Without a cut there is nothing that could differ.
    elementIn<HTMLFieldSetElement>(form, "#amounts").disabled =
      now.way === "none";
    mark.hidden = !now.showCuts;
    const isSame =
      played?.figure === now.figure &&
      played.way === now.way &&
      played.amount === now.amount;
    played = now;
    if (!isSame) takeOver();
  }
  store.subscribe(show);

  let down: readonly [x: number, y: number] | null = null;
  let isTurned = false;
  again.addEventListener("pointerdown", ({ clientX, clientY, isPrimary }) => {
    // A second finger makes it larger.
    isTurned = !isPrimary;
    if (isPrimary) down = [clientX, clientY];
  });
  again.addEventListener("pointermove", ({ clientX, clientY }) => {
    if (down === null) return;
    const farPx = Math.hypot(clientX - down[0], clientY - down[1]);
    if (farPx > TAP_PX) isTurned = true;
  });
  again.addEventListener("click", ({ detail }) => {
    // 0: by the keyboard.
    if (detail === 0 || !isTurned) play();
  });

  new ResizeObserver(fit).observe(again);
  fit();
  show();
  let lastMs: number | null = null;
  renderer.setAnimationLoop((nowMs) => {
    // After the page was away it goes on from where it was.
    const dt = Math.min(0.1, (nowMs - (lastMs ?? nowMs)) / 1000);
    lastMs = nowMs;
    draw(dt);
  });
}
