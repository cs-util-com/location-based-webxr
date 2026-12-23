// The stage behind or above the text: it owns every number that moves, and
// draws only when one of them has changed.

import { createMover, type Mover } from "./motion";
import type { PhoneScreen } from "./phone";
import { CODE, SOUTH } from "./places";
import type { Render } from "./renderer";
import {
  lookFrom,
  marksOf,
  project,
  type Pose,
  type Stage as StageSize,
  type View,
} from "./view";

/** The most pixels drawn, so that a large screen stays smooth. */
const MOST_PIXELS = 3.4e6;

export interface Stage {
  /** May be changed directly; call `touch` after it. */
  readonly pose: Pose;
  readonly move: Mover<keyof Pose>["move"];
  readonly drop: Mover<keyof Pose>["drop"];
  /** Draws the next picture. */
  touch(): void;
  /** The view of the pose as it is now. */
  look(): View;
  /** Runs before each picture until it is replaced; null for nothing. */
  onPicture(run: ((now: number) => void) | null): void;
  /** Until this is called the phone's screen is empty. */
  start(render: Render): void;
}

/**
 * @param options.isWide the text runs down the left of the stage
 * @param options.isStill the reader wants no motion
 */
export function createStage({
  element,
  article,
  phone,
  isWide,
  isStill,
}: {
  element: HTMLElement;
  article: HTMLElement;
  phone: PhoneScreen;
  isWide: () => boolean;
  isStill: () => boolean;
}): Stage {
  const pose: Pose = {
    az: SOUTH,
    rho: 4.1,
    aim: 0,
    slipX: 0,
    slipY: 0,
    fitX: 0,
    fitY: 0,
    fitR: 0,
    size: 1,
    red: 0,
    blue: 0,
    blur: 0,
    turn: 0,
    bob: 0,
    scan: 0,
  };
  let render: Render | null = null;
  let size: StageSize = { w: 0, h: 0, wide: false, text: 0 };
  let ratio = 1;
  let request = 0;
  let everyPicture: ((now: number) => void) | null = null;

  const touch = () => {
    if (!request && size.w && size.h) {
      request = requestAnimationFrame(picture);
    }
  };
  const mover = createMover(pose, { wake: touch, still: isStill });
  const look = () => lookFrom(size, pose);

  function picture(now: number): void {
    request = 0;
    const moving = mover.step(now);
    everyPicture?.(now);
    draw();
    if (moving || everyPicture) {
      touch();
    }
  }

  function draw(): void {
    const view = look();
    const { w, h } = size;
    const x = view.cx - view.pw / 2 + view.x;
    const y = view.top + pose.bob * 2.5;
    // Its lower end is out of the picture.
    const height = h - view.top + 90;
    const { style } = phone.frame;
    style.width = `${view.pw}px`;
    style.height = `${height}px`;
    style.transform = `translate(${x}px,${y}px) rotate(${pose.turn}rad)`;
    if (!render) {
      return;
    }
    render(
      { w, h, ratio },
      {
        view,
        phone: { x, y, w: view.pw, h: height, turn: pose.turn },
        blur: pose.blur,
        slip: [pose.slipX, pose.slipY],
        sculpture: [
          pose.slipX + pose.fitX,
          pose.slipY + pose.fitY,
          0.35 + pose.fitR,
          pose.size,
        ],
        marks: marksOf(pose),
      },
    );
    const code = pose.scan > 0.01 ? project(view, CODE) : null;
    phone.frameCode(
      code && {
        x: code.x - x,
        y: code.y - y,
        scale: (code.scale * 0.72 * (2.1 - pose.scan * 1.1)) / 100,
        opacity: Math.min(1, pose.scan * 2),
      },
    );
    document.documentElement.classList.add("ready");
  }

  new ResizeObserver(() => {
    const [w, h] = [element.clientWidth, element.clientHeight];
    size = { w, h, wide: isWide(), text: article.offsetWidth };
    const most = Math.sqrt(MOST_PIXELS / (w * h || 1));
    ratio = Math.min(devicePixelRatio || 1, 2, most);
    touch();
  }).observe(element);

  return {
    pose,
    move: mover.move,
    drop: mover.drop,
    touch,
    look,
    onPicture(run) {
      everyPicture = run;
    },
    start(draws) {
      render = draws;
      touch();
    },
  };
}
