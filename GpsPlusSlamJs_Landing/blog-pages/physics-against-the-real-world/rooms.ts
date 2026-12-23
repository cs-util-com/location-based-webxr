// Builds the scenes, one after the other, so that the page stays smooth.

import { Desk } from "./desk-figure";
import { keepWhileScrolling, part, splitWords } from "./dom";
import { Duel } from "./duel-figure";
import { Lost } from "./lost";
import { PageBalls } from "./page-balls";
import { Scan } from "./scan";
import { Size } from "./size-figure";
import { startRenderer } from "./stage";
import { recordWalk } from "./walk";
import { Walk } from "./walk-figure";

const pause = (): Promise<void> =>
  new Promise((done) => {
    setTimeout(done);
  });

/** Makes a scene when the text has a place for it. */
function make<T>(id: string, build: (root: HTMLElement) => T): T | null {
  const root = document.getElementById(id);
  return root && build(root);
}

/**
 * @param onReady called once drawing is possible, before the first scene
 * @param onLost called when the browser takes the drawing context away
 * @throws when there is no WebGL2, or a scene lacks a part of its figure
 */
export async function buildRooms(
  onReady: () => void,
  onLost: () => void,
): Promise<void> {
  startRenderer(onLost);
  onReady();
  for (const slider of document.querySelectorAll<HTMLInputElement>(
    'input[type="range"]',
  )) {
    keepWhileScrolling(slider);
  }
  const lost = make("lost", (root) => new Lost(root));
  const words = splitWords(part(document, "#headline"));
  make(
    "scan",
    (root) => new Scan(root, new PageBalls(words), () => lost?.add()),
  );
  await pause();
  const walk = make("walk", (root) => new Walk(root));
  await pause();
  const desk = make("desk", (root) => new Desk(root));
  await pause();
  if (walk || desk) {
    const recording = await recordWalk(0.16, pause);
    walk?.use(recording);
    desk?.use(recording);
    await pause();
  }
  make("duel", (root) => new Duel(root));
  await pause();
  make("size", (root) => new Size(root));
}
