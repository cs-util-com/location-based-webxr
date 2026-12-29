/**
 * What lies over the live splat page's 3D view: one button before there is a
 * recording, then a thin line with one short text, and at the end of a round
 * "Continue" and "Save". It shows the store and reports taps.
 *
 * @see live-page.ts.md
 */

import "../splat-viewer/viewer.css";
import "./live.css";

import { liveActions as A, type LiveState, progressOf } from "./live-slice.js";
import { mainLine, sideLine } from "./live-words.js";

const HTML = `
<div id="view" aria-hidden="true"></div>
<div id="stick" aria-hidden="true" hidden><i></i></div>
<div id="glide" aria-hidden="true" hidden></div>
<main id="open" class="page">
  <h1 data-ref="head"></h1>
  <div data-ref="body"></div>
  <button class="main" data-ref="choose" type="button">Open a recording</button>
  <input data-ref="file" type="file" accept=".zip,application/zip" aria-label="Open a recording" hidden />
  <p class="quiet" data-ref="reading" role="status"></p>
</main>
<section id="live" data-ref="panel" hidden>
  <div class="live-line" aria-hidden="true"><span data-ref="bar"></span></div>
  <p data-ref="main" role="status"></p>
  <p class="quiet" data-ref="side"></p>
  <div class="live-actions" data-ref="actions">
    <button class="main" data-ref="more" type="button">Continue</button>
    <button class="live-save" data-ref="save" type="button">Save</button>
  </div>
</section>
<button id="home" data-ref="home" type="button">Back to start</button>
<button id="log" data-ref="log" type="button" hidden>Copy log</button>`;

const START = {
  head: "Watch your recording become a splat",
  body: [
    "Open a recording of a walk. You can look round in it at once, and it gets sharper while you do.",
    "It all happens on this device. Nothing is uploaded.",
  ],
} as const;
const SLOW =
  "This device seems to have built-in graphics only, so it will take a while.";

export interface LivePageDeps {
  readonly store: {
    getState(): LiveState;
    subscribe(listener: () => void): () => void;
    dispatch(action: ReturnType<(typeof A)[keyof typeof A]>): unknown;
  };
  readonly onFile: (file: File) => void;
  readonly onContinue: () => void;
  /** Back to where the first photo was taken. */
  readonly onHome: () => void;
  /** Packs and hands over the file: false when the person closed the
   *  browser's dialog. Rejects when it did not work. */
  readonly onSave: () => Promise<boolean>;
  readonly onCopyLog: (button: HTMLButtonElement) => void;
}

export interface LivePage {
  readonly view: HTMLElement;
  readonly stick: HTMLElement;
  readonly glide: HTMLElement;
  dispose(): void;
}

export function mountLivePage(root: HTMLElement, deps: LivePageDeps): LivePage {
  root.innerHTML = HTML;
  const ref = (name: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`the page has no ${name}`);
    return el;
  };
  const part = (id: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`#${id}`);
    if (el === null) throw new Error(`the page has no ${id}`);
    return el;
  };
  const els = {
    ...{ head: ref("head"), body: ref("body"), reading: ref("reading") },
    ...{ panel: ref("panel"), bar: ref("bar"), main: ref("main") },
    ...{ side: ref("side"), actions: ref("actions") },
    choose: ref("choose") as HTMLButtonElement,
    file: ref("file") as HTMLInputElement,
    more: ref("more") as HTMLButtonElement,
    save: ref("save") as HTMLButtonElement,
    log: ref("log") as HTMLButtonElement,
  };
  const { store } = deps;

  els.choose.addEventListener("click", () => els.file.click());
  els.file.addEventListener("change", () => {
    const file = els.file.files?.[0];
    // The same file can be chosen again after a refusal.
    els.file.value = "";
    if (file !== undefined) deps.onFile(file);
  });
  els.more.addEventListener("click", deps.onContinue);
  ref("home").addEventListener("click", deps.onHome);
  els.save.addEventListener("click", () => {
    store.dispatch(A.saveChanged("saving"));
    deps.onSave().then(
      (done) => store.dispatch(A.saveChanged(done ? "saved" : "idle")),
      () => store.dispatch(A.saveChanged("failed")),
    );
  });
  els.log.addEventListener("click", () => deps.onCopyLog(els.log));

  const setText = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
  };
  let words: unknown = null;
  const renderStart = (s: LiveState): void => {
    const what = s.refusal ?? START;
    if (words !== what) {
      words = what;
      els.head.textContent = what.head;
      els.body.replaceChildren(
        ...what.body.map((text) => {
          const p = document.createElement("p");
          p.textContent = text;
          return p;
        }),
      );
    }
    els.choose.hidden = s.phase !== "start" || s.refusal?.again === false;
    setText(
      els.reading,
      s.phase === "start"
        ? s.gpu === "integrated" && s.refusal === null
          ? SLOW
          : ""
        : mainLine(s),
    );
  };

  const render = (): void => {
    const s = store.getState();
    const inView = s.shows !== "nothing" || s.phase === "failed";
    root.dataset["phase"] = inView ? "view" : "empty";
    els.panel.hidden = !inView;
    els.log.hidden = !inView && s.refusal === null;
    if (!inView) return renderStart(s);
    els.panel.dataset["phase"] = s.phase;
    els.bar.style.transform = `scaleX(${String(progressOf(s))})`;
    setText(els.main, mainLine(s));
    setText(els.side, sideLine(s));
    const canSave = s.kept !== null;
    els.actions.hidden =
      s.phase !== "rest" && !(s.phase === "failed" && canSave);
    els.more.hidden = s.phase !== "rest";
    els.save.hidden = !canSave;
    els.save.disabled = s.save === "saving";
    setText(els.save, s.save === "saving" ? "Saving" : "Save");
  };
  const unsubscribe = store.subscribe(render);
  render();

  return {
    view: part("view"),
    stick: part("stick"),
    glide: part("glide"),
    dispose() {
      unsubscribe();
      root.textContent = "";
    },
  };
}
