// The page's script: it prepares the text, starts the scene, and passes on
// what the reader scrolls, drags and presses.

import { createPhoneScreen } from "./phone";
import { createRenderer } from "./renderer";
import { createStage } from "./stage";
import { createStory } from "./story";
import { prepareText, sceneAt } from "./text";

function find<T extends Element>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`page.html has no #${id}`);
  }
  return element as Element as T;
}

const root = document.documentElement;
const element = find<HTMLElement>("stage");
const canvas = find<HTMLCanvasElement>("view");
const article = find<HTMLElement>("text");
const noMotion = matchMedia("(prefers-reduced-motion: reduce)");
const wideScreen = matchMedia("(min-width: 900px)");
const isStill = () => noMotion.matches;
const isWide = () => wideScreen.matches;

const steps = prepareText(article);
const phone = createPhoneScreen(find);
const stage = createStage({ element, article, phone, isWide, isStill });
const story = createStory({ stage, phone, isStill });

/* ---------- turning the phone ---------- */

/** Pixels per millisecond of a finger that shakes the phone. */
const JERK_SPEED = 0.9;
let finger: { x: number; time: number } | null = null;
let lastJerk = -Infinity;

canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) {
    return;
  }
  finger = { x: event.clientX, time: event.timeStamp };
  canvas.setPointerCapture(event.pointerId);
  story.grab();
});
canvas.addEventListener("pointermove", (event) => {
  if (!finger || event.clientX === finger.x) {
    return;
  }
  const way = event.clientX - finger.x;
  const speed = Math.abs(way) / Math.max(8, event.timeStamp - finger.time);
  finger = { x: event.clientX, time: event.timeStamp };
  story.turn(way);
  if (speed > JERK_SPEED && event.timeStamp - lastJerk > 900) {
    lastJerk = event.timeStamp;
    story.jerk();
  }
});
const ENDS = ["pointerup", "pointercancel", "lostpointercapture"] as const;
for (const name of ENDS) {
  canvas.addEventListener(name, () => {
    if (finger) {
      finger = null;
      story.letGo();
    }
  });
}
canvas.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return; // The browser's own, such as Alt and the left arrow for "back".
  }
  const way = { ArrowLeft: -40, ArrowRight: 40 }[event.key];
  if (way !== undefined) {
    event.preventDefault();
    story.turn(way);
    story.settle();
  }
});

/* ---------- the button, which is held down to walk ---------- */

const { button } = phone;
let pressed = false;
function press(): boolean {
  if (!pressed && story.startWalking()) {
    pressed = true;
    button.classList.add("down");
  }
  return pressed;
}
function release(): void {
  if (!pressed) {
    return;
  }
  button.classList.remove("down");
  story.stopWalking();
  // The click that ends a hold is not another command.
  setTimeout(() => {
    pressed = false;
  });
}
button.addEventListener("pointerdown", (event) => {
  if (press()) {
    button.setPointerCapture(event.pointerId);
  }
});
button.addEventListener("keydown", (event) => {
  const isPress = event.key === " " || event.key === "Enter";
  if (isPress && phone.isHold() && !isStill()) {
    event.preventDefault();
    if (!event.repeat) {
      press();
    }
  }
});
for (const name of [...ENDS, "keyup", "blur"] as const) {
  button.addEventListener(name, release);
}
button.addEventListener("contextmenu", (event) => event.preventDefault());
button.addEventListener("click", (event) => {
  if (pressed) {
    return;
  }
  // Voice control and screen readers click without a press. They cannot hold
  // the button, so the walk goes on to its end.
  if (event.detail === 0 && story.startWalking()) {
    return;
  }
  story.act();
});

/* ---------- which section is being read ---------- */

/** The height of the stage that lies over the text. */
function coveredHeight(): number {
  if (isWide()) {
    return 0;
  }
  // On a low screen it scrolls away with the page.
  const isFixed = getComputedStyle(element).position === "sticky";
  return isFixed
    ? element.clientHeight
    : Math.max(0, element.getBoundingClientRect().bottom);
}

function read(): void {
  const under = coveredHeight();
  const line = under + (innerHeight - under) * 0.45;
  const scene = sceneAt(
    steps.map((step) => ({
      top: step.element.getBoundingClientRect().top,
      scene: step.scene,
    })),
    line,
  );
  if (scene) {
    story.enter(scene);
  }
}

async function begin(): Promise<void> {
  // The text is painted first.
  await new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve)),
  );
  let render = null;
  try {
    render = await createRenderer(canvas);
  } catch (error) {
    // eslint-disable-next-line no-console -- says why the page shows stills
    console.warn(error);
  }
  if (!render) {
    root.classList.add("flat");
    return;
  }
  stage.start(render);
  // A browser may take the scene's memory back; the stills are still there.
  canvas.addEventListener("webglcontextlost", () => root.classList.add("flat"));
  let reading = 0;
  addEventListener(
    "scroll",
    () => {
      reading ||= requestAnimationFrame(() => {
        reading = 0;
        read();
      });
    },
    { passive: true },
  );
  addEventListener("resize", read);
  read();
}
void begin();
