// The page's script: it cuts the article into steps, plays the scene of the
// step being read, and passes on what the reader drags and presses.

import { Field } from "./field";
import { clamp, type Point } from "./geometry";
import { makeDraggable, placeUnder } from "./hand";
import { CODE } from "./park";
import { Picture } from "./picture";
import type { SceneName } from "./scenes";
import { easeOver, Story } from "./story";
import { prepareText, sceneAt } from "./text";
import { View } from "./view";

function find<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`page.html has no #${id}`);
  }
  return element as T;
}

const root = document.documentElement;
const stage = find("stage");
const canvas = find<HTMLCanvasElement>("map");
const article = find("text");
const status = find("status");
const told = find("told");
const walker = find("walker");
const hint = find("hint");
const stray = find("stray");
const code = find("code");
const snap = find("snap");
const replay = find("replay");
const noMotion = matchMedia("(prefers-reduced-motion: reduce)");
const isStill = () => noMotion.matches;
const isTouched = () => root.classList.contains("touched");

// A phone's browser paints its own bars in the colour of the chapter.
const barColor = document.createElement("meta");
barColor.name = "theme-color";
document.head.append(barColor);

const steps = prepareText(article);
const view = new View();
const story = new Story();
const field = new Field();
const picture = new Picture(canvas, view, { isStill, isTouched });

/* ---------- the clock ---------- */

let waiting = 0;
let last = 0;
let isOnScreen = true;

function advance(dt: number): void {
  story.tick(dt);
  const { dot, bloom, me, scene } = story;
  const { cloud } = story.layers;
  const { enlarged } = view;
  const sigma = scene.sigma ?? 3;
  field.step({ dot, sigma, bloom, cloud, me, enlarged }, easeOver(dt));
}

function advanceBy(seconds: number): void {
  for (let i = 0; i < seconds * 30; i++) {
    advance(1 / 30);
  }
}

function lay(grip: HTMLElement, p: Point, z = 0): void {
  const [x, y] = view.at(p, z);
  grip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
}

function show(): void {
  picture.paint(story, field);
  lay(walker, story.me, 0.9 * view.enlarged);
  if (story.scene.few) {
    lay(stray, story.stray);
  }
  if (story.scene.scan) {
    lay(code, CODE, 2.7);
  }
  const words = story.scene.say(story.facts());
  if (status.textContent !== words) {
    status.textContent = words;
  }
  replay.hidden = isStill() || !story.isOver;
}

function frame(now: number): void {
  waiting = 0;
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  // Without motion only the reader's own hand moves things.
  if (!isStill() || !story.isAlone) {
    advance(dt);
  }
  show();
  const isMoving = isStill()
    ? story.isHeld || story.target !== null
    : !story.isAtRest;
  if (isOnScreen && !document.hidden && isMoving) {
    wake();
  }
}
function wake(): void {
  waiting ||= requestAnimationFrame(frame);
}

/* ---------- which step is being read ---------- */

let telling = 0;
/** Tells screen readers what came of an action, once it has come to its end. */
function tellSoon(): void {
  clearTimeout(telling);
  telling = window.setTimeout(() => {
    if (story.isHeld || story.target) {
      tellSoon();
    } else {
      told.textContent = status.textContent;
    }
  }, 600);
}

function enter(name: SceneName): void {
  clearTimeout(telling);
  told.textContent = "";
  story.enter(name);
  root.dataset["now"] = name;
  barColor.content = getComputedStyle(root).getPropertyValue("--goal");
  hint.textContent = name === "still" ? "Walk me" : "Drag me";
  snap.hidden = !story.scene.snap;
  snap.setAttribute("aria-checked", "true");
  stray.hidden = !story.scene.few;
  code.hidden = story.scene.scan === undefined;
  if (isStill()) {
    // The scene runs to its telling end, and only that is shown.
    story.startInPlace();
    view.pointAt(story.camera);
    advanceBy(16);
  }
  wake();
}

/** The height of the map that lies over the text. */
function coveredHeight(): number {
  if (view.isWide) {
    return 0;
  }
  // On a low screen it scrolls away with the page.
  const isFixed = getComputedStyle(stage).position === "sticky";
  return isFixed ? view.h : Math.max(0, stage.getBoundingClientRect().bottom);
}

function follow(): void {
  if (story.isHeld) {
    return; // Never pull the person out of the reader's hand.
  }
  const top = coveredHeight();
  const scene = sceneAt(
    steps.map((step) => ({
      top: step.element.getBoundingClientRect().top,
      scene: step.scene,
    })),
    top + (innerHeight - top) * 0.52,
  );
  if (scene && scene !== root.dataset["now"]) {
    enter(scene);
  }
}

let measured = "";
function measure(): void {
  const size = {
    w: stage.clientWidth,
    h: stage.clientHeight,
    ratio: Math.min(2, devicePixelRatio || 1),
    isWide: innerWidth >= 900,
  };
  const textEnd = article.getBoundingClientRect().right;
  // A phone's address bar comes and goes without a change to the map.
  const now = [...Object.values(size), textEnd].join();
  if (now === measured) {
    return;
  }
  measured = now;
  view.resize(size, textEnd);
  picture.resize();
  wake();
}

/* ---------- what the reader does ---------- */

function touch(): void {
  root.classList.add("touched");
  story.touch();
  tellSoon();
  wake();
}

makeDraggable({
  grip: walker,
  canvas,
  view,
  get: () => story.target ?? story.me,
  set: (p) => {
    story.target = p;
    wake();
  },
  onTouch: touch,
  onHold: (isHeld) => {
    story.hold(isHeld);
    follow();
  },
});
makeDraggable({
  grip: stray,
  canvas,
  view,
  get: () => story.stray,
  set: (p) => {
    story.stray = p;
    tellSoon();
    wake();
  },
  onTouch: touch,
  onHold: follow,
});
canvas.addEventListener("click", (event) => {
  touch();
  story.target = view.inside(placeUnder(view, canvas, event));
});
code.addEventListener("click", () => {
  touch();
  story.scanned = isStill() ? 1 : 0.001;
});
snap.addEventListener("click", () => {
  story.isSnapping = !story.isSnapping;
  snap.setAttribute("aria-checked", String(story.isSnapping));
  if (isStill()) {
    advanceBy(1);
  }
  tellSoon();
  wake();
});
replay.addEventListener("click", () => {
  // The button goes away, so the keyboard needs another place to be.
  walker.focus({ preventScroll: true });
  enter(story.name);
});

/* ---------- go ---------- */

measure();
follow();
if (!isStill()) {
  story.startInPlace();
}
addEventListener("scroll", follow, { passive: true });
addEventListener("resize", () => {
  measure();
  follow();
});
document.addEventListener("visibilitychange", wake);
noMotion.addEventListener("change", () => enter(story.name));
new IntersectionObserver(([entry]) => {
  isOnScreen = entry?.isIntersecting ?? true;
  if (isOnScreen) {
    wake();
  }
}).observe(stage);
void document.fonts.ready.then(wake);
