/**
 * What the live page shows of a saved splat beside its picture: the cover
 * while a part of it opens, the page that says what is wrong with it, and
 * where a dropped file lands. It shows the viewer's state and reports taps.
 *
 * @see saved-view.ts.md
 */

import {
  hereOf,
  phaseOf,
  type ViewerState,
} from "../splat-viewer/viewer-slice.js";
import {
  type TroubleAction,
  type TroubleKind,
  TROUBLES,
} from "../splat-viewer/viewer-words.js";

/** Under everything the page has over its picture. */
export const COVER_HTML = `
<div id="edges" aria-hidden="true"></div>
<div id="veil">
  <p data-ref="veil-words" role="status"></p>
  <div id="veil-bar" aria-hidden="true"><span></span></div>
</div>
<section class="page" data-ref="trouble" role="alert" hidden>
  <h1 data-ref="trouble-title"></h1>
  <p data-ref="trouble-text"></p>
  <button class="main" data-ref="trouble-action" type="button"></button>
</section>`;
/** Over everything. */
export const DROP_HTML = `<div id="drop" hidden><p>Drop it to open it</p></div>`;

export interface SavedView {
  /** Null while no saved splat is open. */
  readonly render: (s: ViewerState | null) => void;
  /** How far the cover is closed, 0 to 1. */
  readonly cover: (closed: number) => void;
  /** How soft the rim of the picture is, 0 to 1. */
  readonly edges: (soft: number) => void;
  /** A file is held over the page. */
  readonly over: (over: boolean) => void;
}

export function attachSavedView(
  root: HTMLElement,
  onTrouble: (does: TroubleAction) => void,
): SavedView {
  const el = <T extends HTMLElement = HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    if (found === null) throw new Error(`the page has no ${selector}`);
    return found;
  };
  const ref = (name: string): HTMLElement => el(`[data-ref="${name}"]`);
  const setText = (name: string, text: string): void => {
    const at = ref(name);
    if (at.textContent !== text) at.textContent = text;
  };

  let shown: TroubleKind | null = null;
  ref("trouble-action").addEventListener("click", () => {
    const does = shown && TROUBLES[shown].action?.does;
    if (does) onTrouble(does);
  });

  function renderTrouble(kind: TroubleKind | null): void {
    ref("trouble").hidden = kind === null;
    shown = kind;
    if (kind === null) return;
    const { title, text, action } = TROUBLES[kind];
    setText("trouble-title", title);
    setText("trouble-text", text);
    ref("trouble-action").hidden = action === null;
    setText("trouble-action", action?.label ?? "");
  }

  function renderCover(s: ViewerState): void {
    const here = hereOf(s);
    const loaded = s.view.stretches.some(
      (x) => x.number === here?.number && x.status === "loaded",
    );
    // Behind a cover that is there for a moment only, words would flicker.
    const waits =
      phaseOf(s) === "opening" || (s.leap?.there === true && !loaded);
    el("#veil").dataset["waits"] = String(waits);
    if (!waits) return;
    setText(
      "veil-words",
      here === undefined || s.stretches.length < 2
        ? "Opening your splat"
        : `Opening splat ${String(here.number)} of ${String(Math.max(...s.stretches.map((x) => x.number)))}`,
    );
  }

  return {
    render(s) {
      renderTrouble(s?.trouble ?? null);
      if (s !== null) renderCover(s);
    },
    cover: (closed) => {
      el("#veil").style.opacity = closed.toFixed(3);
    },
    edges: (soft) => {
      el("#edges").style.opacity = soft.toFixed(3);
    },
    over: (over) => {
      el("#drop").hidden = !over;
    },
  };
}
