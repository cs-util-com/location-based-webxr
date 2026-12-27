/**
 * One figure, large, before AR: the same that plays there, seen from the
 * front, which nods and speaks when it is asked to.
 *
 * Sidecar: `figure-show.ts.md`.
 */

import {
  MathUtils,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Character } from "./characters";
import { createIdle, idleFrom } from "./idle-motion";
import { runsOf, type Pixels } from "./figure-picture";
import { proofAt } from "./proof-motion";
import type { FigureSheet } from "./sheet-paint";
import { createTheaterFigure, type TheaterFigure } from "./theater-figure";

export interface FigureShow {
  /** Shows this one from now on. Takes a moment. */
  show(look: Character): void;
  /** Lets it nod and speak, from the start. */
  prove(): void;
  /** Where a height above its feet is on the canvas, px from the top. */
  yOf(heightM: number): number;
  /** How far the middle of what is seen in the row at `neck` is to the right of
   *  the picture's middle; both are parts of its height. */
  neckXAt(neck: number): number;
  dispose(): void;
}

interface ShowOptions {
  /** It is seen at another place or in another size now. */
  readonly onFit: () => void;
  /** It says something, or has stopped. */
  readonly onSpeaking: (is: boolean) => void;
  /** Nothing moves by itself. */
  readonly isCalm: boolean;
}

const FOV_DEG = 14;
/** What is seen is so many times the figure: a head that grows by speaking and
 *  an arm that swings stay in the picture. */
const AIR = { high: 1.2, wide: 1.3 } as const;
/** The feet stand this part of the height above the lower edge. */
const FLOOR = 0.05;

/** The middle of the stretch in row `y` that is nearest to `x`, px. */
function middleAt(picture: Pixels, y: number, x: number): number {
  const row = runsOf(picture).filter((run) => run.y === y);
  const away = ({ from, to }: (typeof row)[number]): number =>
    Math.max(0, from - x, x - to);
  const [first] = row.sort((a, b) => away(a) - away(b));
  return first === undefined ? x : (first.from + first.to) / 2;
}

/** Throws where the browser cannot draw it. */
export function createFigureShow(
  canvas: HTMLCanvasElement,
  { onFit, onSpeaking, isCalm }: ShowOptions,
): FigureShow {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV_DEG, 1, 0.01, 500);
  let shown: {
    readonly look: Character;
    readonly figure: TheaterFigure;
    readonly sheet: FigureSheet;
  } | null = null;
  let isProving = false;
  /** Seconds of the browser's clock. */
  let askedS = 0;
  let lastS = 0;
  let isSpeaking = false;

  function speaks(is: boolean): void {
    if (is === isSpeaking) return;
    isSpeaking = is;
    onSpeaking(is);
  }

  function fit(): void {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (shown === null || w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const { sizeM } = shown.look.size;
    const { width, height } = shown.sheet.pictures.idle;
    const wideM = (sizeM * width) / height;
    const highM = Math.max(
      AIR.high * sizeM,
      (AIR.wide * wideM) / camera.aspect,
    );
    const farM = highM / 2 / Math.tan(MathUtils.degToRad(FOV_DEG / 2));
    camera.position.set(0, highM * (0.5 - FLOOR), farM);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    onFit();
  }
  const resized = new ResizeObserver(fit);
  resized.observe(canvas);

  function draw(ms: number): void {
    if (shown === null) return;
    const now = ms / 1000;
    const { headM } = shown.look.size;
    const breath = createIdle([], headM)(isCalm ? 0 : now);
    const proof = proofAt(isProving ? now - askedS : -1);
    if (proof.isOver) isProving = false;
    speaks(proof.isSpeaking);
    const placed = idleFrom(
      {
        feet: [0, 0, 0],
        // Half a turn: it faces whoever looks.
        head: { position: [0, headM, 0], rotation: [0, 1, 0, 0] },
      },
      { ...breath, pitch: breath.pitch + proof.pitch },
    );
    const { figure } = shown;
    const dt = Math.min(0.1, Math.max(0, now - lastS));
    lastS = now;
    figure.update(placed, dt, proof.mouth, camera.position, proof.talk);
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(draw);

  function letGo(): void {
    if (shown === null) return;
    scene.remove(shown.figure.object);
    shown.figure.dispose();
    shown = null;
  }

  return {
    show(look) {
      const sheet = look.paint();
      letGo();
      const figure = createTheaterFigure(sheet, look.size);
      shown = { look, figure, sheet };
      scene.add(figure.object);
      fit();
    },
    prove() {
      isProving = true;
      askedS = performance.now() / 1000;
    },
    yOf(heightM) {
      const at = new Vector3(0, heightM, 0).project(camera);
      return ((1 - at.y) / 2) * canvas.clientHeight;
    },
    neckXAt(neck) {
      if (shown === null) return 0;
      const { pictures, layout } = shown.sheet;
      const { width, height } = pictures.idle;
      const pen = pictures.idle.getContext("2d")!;
      const picture = pen.getImageData(0, 0, width, height);
      const middle = width / 2 + (layout.neckX ?? 0) * height;
      const y = Math.min(height - 1, Math.round(neck * height));
      return (middleAt(picture, y, middle) - width / 2) / height;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      resized.disconnect();
      letGo();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
