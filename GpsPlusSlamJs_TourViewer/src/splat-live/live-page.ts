/**
 * What lies over the live splat page's 3D view: one button before there is a
 * recording, then a thin line with one short text, and at the end of a round
 * "Continue" and "Save". It shows the store and reports taps.
 *
 * @see live-page.ts.md
 */

import "../splat-viewer/viewer.css";
import "./live.css";

import {
  AR_PARTS,
  liveActions as A,
  type LiveState,
  progressOf,
} from "./live-slice.js";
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
<div data-ref="overlay" class="ar-overlay" hidden>
 <div class="ar-card"><strong>Walk around slowly</strong><p data-ref="timer"></p></div>
</div>
<section id="live" data-ref="panel" hidden>
  <div class="live-line" aria-hidden="true"><span data-ref="bar"></span></div>
  <p data-ref="main" role="status"></p>
  <p class="quiet" data-ref="side"></p>
  <div data-ref="results" class="ar-results" hidden></div>
  <button class="main" type="button" data-ref="ar" hidden>Start the AR test</button>
  <button class="main" type="button" data-ref="copy" hidden>Copy log</button>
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
  readonly onAr: () => void;
  readonly onContinue: () => void;
  /** Back to where the first photo was taken. */
  readonly onHome: () => void;
  /** Packs and hands over the file: false when the person closed the
   *  browser's dialog. Rejects when it did not work. */
  readonly onSave: () => Promise<boolean>;
  readonly onCopyLog: (button: HTMLButtonElement) => void;
}

export interface LivePage {
  readonly overlay: HTMLElement;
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
    overlay: ref("overlay"),
    timer: ref("timer"),
    results: ref("results"),
    ar: ref("ar"),
    copy: ref("copy") as HTMLButtonElement,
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
  els.ar.addEventListener("click", deps.onAr);
  els.copy.addEventListener("click", () => deps.onCopyLog(els.copy));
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
    els.choose.disabled = s.ar.status === "checking";
    els.choose.hidden = s.phase !== "start" || s.refusal?.again === false;
    setText(
      els.reading,
      s.ar.status === "unsupported" && s.phase === "start"
        ? "This device does not support immersive AR."
        : s.phase === "start"
          ? s.gpu === "integrated" && s.refusal === null
            ? SLOW
            : ""
          : mainLine(s),
    );
  };

  function renderAr(s: LiveState) {
    const { status, left, results } = s.ar;
    const done = status === "done";
    const running = status === "running";
    els.overlay.hidden = !running;
    if (running)
      setText(
        els.timer,
        `Part ${String(s.ar.part)} of ${String(AR_PARTS.length)}, ${String(left)} ${left === 1 ? "second" : "seconds"} left`,
      );
    els.ar.hidden =
      (status !== "ready" && status !== "error") ||
      s.step === 0 ||
      s.phase === "failed";
    els.copy.hidden = !done;
    els.results.hidden = !done;
    if (status === "error")
      setText(
        els.side,
        "AR could not start. Try again, or copy the log for details.",
      );
    if (!done) return;
    els.log.hidden = true;
    setText(
      els.main,
      s.failure ?? (s.ar.early ? "AR test ended early" : "AR test complete"),
    );
    setText(els.side, "");
    if (els.results.childElementCount === results.length) return;
    els.results.replaceChildren(
      ...results.map((r, i) => {
        const p = document.createElement("p");
        p.textContent = `${AR_PARTS[i]?.label ?? ""}: ${r.fps.toFixed(1)} pictures a second, position lost ${String(r.losses)} ${r.losses === 1 ? "time" : "times"}, ${r.stepsPerS.toFixed(1)} steps a second.`;
        return p;
      }),
    );
  }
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
    const measures = s.ar.status !== "off" && s.ar.status !== "unsupported";
    if (measures) renderAr(s);
    const canSave = s.kept !== null;
    const over = s.phase === "rest" || s.phase === "failed";
    els.actions.hidden =
      !over || (!canSave && (s.phase === "failed" || measures));
    // The measurement has a main button of its own; two would compete.
    els.more.hidden = s.phase !== "rest" || measures;
    els.save.hidden = !canSave;
    els.save.disabled = s.save === "saving";
    setText(els.save, s.save === "saving" ? "Saving" : "Save");
  };
  const unsubscribe = store.subscribe(render);
  render();

  return {
    overlay: els.overlay,
    view: part("view"),
    stick: part("stick"),
    glide: part("glide"),
    dispose() {
      unsubscribe();
      root.textContent = "";
    },
  };
}
