/**
 * The pauses that tidying up makes short, over the lanes of the open strip:
 * where each is, how long it was and how long it becomes.
 *
 * Sidecar: `strip-pauses.ts.md`.
 */

import type { ShortPause } from "./pause-tidy";
import { pauseOf, type Lane } from "./speech-lanes";
import { secondsText } from "./speech-spots";
import type { StripCamera } from "./strip-camera";

/** The first number is not cut off at the edge, px. */
const EDGE_PX = 20;
/** Two numbers that are nearer to each other cannot be read, px. */
const APART_PX = 40;

export interface PauseMarks {
  /** Over all lanes. */
  readonly bands: HTMLElement;
  /** Over the time marks: the old length above the new one. */
  readonly numbers: HTMLElement;
  /** Puts them where the pauses are in `lanes`, in which they are short. */
  place(lanes: readonly Lane[], pauses: readonly ShortPause[]): void;
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

export function createPauseMarks(camera: StripCamera): PauseMarks {
  const bands = make("div", "short-pauses");
  const numbers = make("div", "short-numbers");
  /** The pauses of the elements that are there. */
  let made: readonly ShortPause[] = [];

  function build(pauses: readonly ShortPause[]): void {
    made = pauses;
    bands.replaceChildren(...pauses.map(() => make("i", "band")));
    numbers.replaceChildren(
      ...pauses.map(({ fromS, toS }) => {
        const [was, is] = [make("s"), make("b")];
        was.textContent = secondsText(fromS);
        is.textContent = secondsText(toS);
        const both = make("span");
        both.append(was, is);
        return both;
      }),
    );
  }

  return {
    bands,
    numbers,
    place(lanes, pauses) {
      if (pauses !== made && pauses.length + made.length > 0) build(pauses);
      const { start, perS } = camera.view();
      let lastX = -Infinity;
      pauses.forEach(({ speech }, i) => {
        const rest = pauseOf(lanes, speech);
        const band = bands.children[i] as HTMLElement;
        const number = numbers.children[i] as HTMLElement;
        band.hidden = number.hidden = rest === null;
        if (rest === null) return;
        const x = (rest.from - start) * perS;
        const wide = rest.pauseS * perS;
        band.style.translate = `${x}px 0`;
        band.style.width = `${wide}px`;
        const middle = x + wide / 2;
        const at = middle < 0 ? middle : Math.max(EDGE_PX, middle);
        number.style.translate = `calc(${at}px - 50%) 0`;
        // The one before it is read first; a closer view has both.
        number.hidden = at - lastX < APART_PX;
        if (!number.hidden) lastX = at;
      });
    },
  };
}
