/**
 * What lies over the live splat page's 3D view: one button before there is a
 * recording, then one round control with a ring of progress and a small card
 * of words that fades while there is nothing new to say. It shows the store
 * and reports taps.
 *
 * @see live-page.ts.md
 */

import "../splat-viewer/viewer.css";
import "./live.css";

import {
  type Control,
  type ControlAction,
  type ControlIcon,
  controlOf,
} from "./live-control.js";
import {
  hasLines,
  phaseOf,
  type ViewerState,
} from "../splat-viewer/viewer-slice.js";
import type { TroubleAction } from "../splat-viewer/viewer-words.js";
import type { SplatFileKind } from "../splat-view/splat-package-format.js";
import {
  AR_PARTS,
  canReplace,
  canSave,
  canSharpen,
  canSwitch,
  type FileSizes,
  isOver,
  liveActions as A,
  type LiveState,
  progressOf,
  wasCutShort,
} from "./live-slice.js";
import {
  earlierLine,
  readingLine,
  startWords,
  type Words,
  wordsOf,
  wordsOfSaved,
} from "./live-words.js";
import type { SaveOutcome } from "./save-run.js";
import type { ScanState } from "./scan-slice.js";
import {
  besideScan,
  insteadText,
  type ScanAction,
  type ScanButton,
  scanCard,
  startsScan,
  unfinishedLine,
} from "./scan-words.js";
import {
  attachSavedView,
  COVER_HTML,
  DROP_HTML,
  type SavedView,
} from "./saved-view.js";
import {
  attachWalkLine,
  lineOf,
  lineOfRun,
  WALK_LINE_HTML,
} from "./walk-line.js";

const ICONS: Readonly<Record<ControlIcon, string>> = {
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  save: '<path d="M12 4v11m-5-4.5l5 5 5-5M5 20h14"/>',
  camera:
    '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.2"/>',
  file: '<path d="M14 3H6v18h12V7zM14 3v4h4"/>',
};
/** The words stay so long after they changed or the page came back, ms, and
 *  so long after a tap on the picture. */
const READ_MS = 9000;
const TAP_MS = 6000;
/** A finger that moved less than this tapped, px. */
const TAP_PX = 10;
/** "Good enough" comes where the thumb just pressed "Pause", and cannot be
 *  taken back, nor can a file that left: the second half of a double tap must
 *  not hit them, ms. */
const OPENING_MS = 600;

/** The recorder as a scan for a splat, in this tab: the way back leads here. */
const SCAN_HREF = "/recorder/?for=splat";

const HTML = `
<div id="view" aria-hidden="true"></div>
<div id="glide" aria-hidden="true" hidden></div>
${COVER_HTML}
<main id="open" class="page">
  <h1 data-ref="head"></h1>
  <div data-ref="body"></div>
  <button class="main" data-ref="use" type="button" hidden></button>
  <button class="way" data-ref="drop" type="button" hidden></button>
  <a class="main" data-ref="scan" href="${SCAN_HREF}">Start scanning</a>
  <button data-ref="choose" type="button"></button>
  <input data-ref="file" type="file" accept=".zip,application/zip" aria-label="Open a zip file" hidden />
  <p class="quiet" data-ref="reading" role="status"></p>
  <p class="quiet" data-ref="about">A recording is the zip file of such a scan, or of a walk from the Recorder app. It becomes a splat, a 3D scene of the place, in about 12 minutes on a new device.</p>
  <p class="quiet" data-ref="long">A long walk becomes several splats, one after the other, in one file.</p>
  <p class="quiet" data-ref="private">It all happens on this device. Nothing is uploaded.</p>
</main>
<div data-ref="overlay" class="ar-overlay" hidden>
 <div class="ar-card"><strong>Walk around slowly</strong><p data-ref="timer"></p></div>
</div>
<section id="live" data-ref="panel" hidden>
  <div class="live-say" data-ref="say">
    <p role="status"><strong data-ref="words"></strong><span data-ref="line"></span></p>
    <div class="live-switch" data-ref="switch" role="group" aria-label="Which splat" hidden><button class="live-other" data-ref="first" type="button">First</button><button class="live-other" data-ref="sharper" type="button">Sharper</button></div>
    <button class="live-other" data-ref="lines" type="button" hidden></button>
    <button class="live-other" data-ref="sharpen" type="button" hidden></button>
    <button class="live-other" data-ref="now" type="button" hidden>Save now</button>
    <button class="live-other" data-ref="instead" type="button" hidden></button>
    <button class="live-other" data-ref="other" type="button" hidden>Open another zip file</button>
    <a class="live-other" data-ref="rescan" href="${SCAN_HREF}" hidden>Scan something new</a>
    <div data-ref="results" class="ar-results" hidden></div>
  </div>
  ${WALK_LINE_HTML}
  <div class="live-knob" data-ref="knob">
    <button class="live-second" data-ref="second" type="button"></button>
    <p class="live-wait" data-ref="wait"></p>
    <button class="live-main" data-ref="main" type="button"></button>
    <svg class="live-ring" viewBox="0 0 104 104" aria-hidden="true">
      <circle cx="52" cy="52" r="47" />
      <circle data-ref="ring" cx="52" cy="52" r="47" pathLength="100" stroke-dasharray="0 100" />
    </svg>
  </div>
</section>
<button id="home" data-ref="home" type="button">Back to start</button>
<button id="log" data-ref="log" type="button" hidden>Copy log</button>
${DROP_HTML}`;

const SLOW =
  "This device seems to have built-in graphics only, so it will take a while.";

export interface LivePageDeps {
  readonly store: {
    getState(): LiveState;
    subscribe(listener: () => void): () => void;
    dispatch(action: ReturnType<(typeof A)[keyof typeof A]>): unknown;
  };
  /** The state of the walk through a saved splat. */
  readonly viewer: () => ViewerState;
  /** What is known of a scan of this phone, and what a tap on it does. */
  readonly scan: () => ScanState;
  readonly onScan: (does: Exclude<ScanAction, "choose">) => void;
  /** The time of day, ms since the epoch. */
  readonly clock: () => number;
  readonly onFile: (file: File) => void;
  /** The button on the page that says what is wrong with a saved splat, but
   *  for the one that chooses another file. */
  readonly onTrouble: (does: Exclude<TroubleAction, "choose">) => void;
  /** The line of the walk: its button, and the metres its slider was moved
   *  to. */
  readonly onPlay: () => void;
  readonly onSlide: (atM: number) => void;
  readonly onAr: () => void;
  readonly onPause: () => void;
  readonly onContinue: () => void;
  /** A walk of several pieces: which are made. */
  readonly onChoose: (pieces: "all" | "first") => void;
  /** Goes on with the run of an earlier visit. */
  readonly onGoOn: () => void;
  readonly onEnough: () => void;
  /** Goes on with the finished splat, to make it sharper. */
  readonly onSharpen: () => void;
  /** Shows the other one of the first splat and the sharper one. */
  readonly onSwitch: () => void;
  /** Hides the measured lines, or shows them again. */
  readonly onLines: () => void;
  /** Back to where the first photo was taken, or out of a saved splat. */
  readonly onHome: () => void;
  /** Packs and hands over the file: false when the person closed the
   *  browser's dialog, `unproven` when the file they chose could not be
   *  written. Rejects when it did not work. */
  readonly onSave: () => Promise<SaveOutcome>;
  /** Makes the files of the splat alone and says how large they are. */
  readonly onExportFiles: () => Promise<FileSizes>;
  /** Hands one of them over: false and a rejection as with `onSave`. */
  readonly onExport: (kind: SplatFileKind) => Promise<boolean>;
  readonly onCopyLog: (button: HTMLButtonElement) => void;
}

export interface LivePage {
  readonly overlay: HTMLElement;
  readonly view: HTMLElement;
  readonly glide: HTMLElement;
  readonly cover: SavedView["cover"];
  readonly edges: SavedView["edges"];
  /** A file is held over the page. */
  readonly over: SavedView["over"];
  dispose(): void;
}

export function mountLivePage(root: HTMLElement, deps: LivePageDeps): LivePage {
  root.innerHTML = HTML;
  const ref = <T extends Element = HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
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
    ...{ panel: ref("panel"), say: ref("say"), words: ref("words") },
    ...{ line: ref("line"), knob: ref("knob"), wait: ref("wait") },
    ...{ overlay: ref("overlay"), timer: ref("timer") },
    ...{ long: ref("long"), about: ref("about"), private: ref("private") },
    ...{ scan: ref("scan"), rescan: ref("rescan") },
    results: ref("results"),
    ring: ref<SVGCircleElement>("ring"),
    use: ref<HTMLButtonElement>("use"),
    drop: ref<HTMLButtonElement>("drop"),
    instead: ref<HTMLButtonElement>("instead"),
    choose: ref<HTMLButtonElement>("choose"),
    file: ref<HTMLInputElement>("file"),
    main: ref<HTMLButtonElement>("main"),
    second: ref<HTMLButtonElement>("second"),
    other: ref<HTMLButtonElement>("other"),
    now: ref<HTMLButtonElement>("now"),
    sharpen: ref<HTMLButtonElement>("sharpen"),
    ...{ switch: ref("switch"), sharper: ref("sharper"), first: ref("first") },
    lines: ref<HTMLButtonElement>("lines"),
    log: ref<HTMLButtonElement>("log"),
  };
  const { store } = deps;

  const saved = attachSavedView(root, (does) => {
    if (does === "choose") els.file.click();
    else deps.onTrouble(does);
  });
  const walkLine = attachWalkLine(root, deps);
  for (const button of [els.choose, els.other])
    button.addEventListener("click", () => els.file.click());
  els.file.addEventListener("change", () => {
    const file = els.file.files?.[0];
    // The same file can be chosen again after a refusal.
    els.file.value = "";
    if (file !== undefined) deps.onFile(file);
  });
  ref("home").addEventListener("click", deps.onHome);
  const save = (): void => {
    store.dispatch(A.saveChanged("saving"));
    deps.onSave().then(
      (done) =>
        store.dispatch(
          A.saveChanged(
            done === "unproven" ? done : done === true ? "saved" : "idle",
          ),
        ),
      () => store.dispatch(A.saveChanged("failed")),
    );
  };
  const openExport = (): void => {
    store.dispatch(A.exportOpened());
    deps.onExportFiles().then(
      (sizes) => store.dispatch(A.exportOffered(sizes)),
      () => store.dispatch(A.exportEnded("failed")),
    );
  };
  const exportAs = (kind: SplatFileKind) => (): void => {
    store.dispatch(A.exportChosen(kind));
    deps.onExport(kind).then(
      (done) => store.dispatch(A.exportEnded(done ? "done" : "dismissed")),
      () => store.dispatch(A.exportEnded("failed")),
    );
  };
  const does: Readonly<Record<ControlAction, () => void>> = {
    ...{ pause: deps.onPause, continue: deps.onContinue, save },
    ...{ enough: deps.onEnough, ar: deps.onAr, export: openExport },
    "go-on": deps.onGoOn,
    "new-scan": () => deps.onScan("make"),
    ...{ all: () => deps.onChoose("all"), first: () => deps.onChoose("first") },
    ...{ spz: exportAs("spz"), ply: exportAs("ply") },
  };
  /** What each button does, and since when a tap on it counts as meant. */
  const offered = {
    main: { does: null as ControlAction | null, at: -Infinity },
    second: { does: null as ControlAction | null, at: -Infinity },
  };
  /** Until when no button takes a tap: "Go on" and "Good enough" of a run that
   *  came back put another action under the finger, at once or in between. */
  let settled = -Infinity;
  const weighs = (action: ControlAction | null): boolean =>
    action !== null &&
    ["spz", "ply", "go-on", "enough", "all", "new-scan"].includes(action);
  /** Notes what a button does now. The main one goes from Pause to Continue
   *  and back at once: only what cannot be taken back waits for a tap of its
   *  own, and Save, which a run that ends by itself puts under a thumb on its
   *  way to Pause. */
  function offer(at: "main" | "second", action: ControlAction | null): void {
    const was = offered[at];
    if (was.does === action) return;
    const guards =
      at === "second" ||
      weighs(action) ||
      weighs(was.does) ||
      (was.does === "pause" && action === "save");
    offered[at] = {
      does: action,
      at: guards && action !== null ? performance.now() : -Infinity,
    };
  }
  const controlNow = (s: LiveState): Control | null => {
    const scan = deps.scan();
    return controlOf(s, startsScan(s, scan), scan.busy === "opening");
  };
  const tap = (at: "main" | "second") => (): void => {
    const now = performance.now();
    if (now < settled || now - offered[at].at < OPENING_MS) return;
    const s = store.getState();
    const button = controlNow(s)?.[at];
    if (!button) return;
    if (s.phase === "returned") settled = now + OPENING_MS;
    does[button.does]();
  };
  /** What the quiet buttons do with the scan, and since when: one that comes up
   *  under a finger must not take its tap. */
  const forScan = new Map<HTMLElement, { does: ScanAction; at: number }>();
  function offerScan(button: HTMLButtonElement, what: ScanButton | null): void {
    button.hidden = what === null;
    if (what === null) return void forScan.delete(button);
    if (forScan.has(button) && button.textContent === what.text) return;
    button.textContent = what.text;
    forScan.set(button, { does: what.does, at: performance.now() });
  }
  for (const button of [els.use, els.drop, els.instead])
    button.addEventListener("click", () => {
      const its = forScan.get(button);
      if (its === undefined || performance.now() - its.at < OPENING_MS) return;
      if (its.does === "choose") els.file.click();
      else deps.onScan(its.does);
    });
  /** Since when the way to a sharper splat is there: it comes up by itself, and
   *  a tap meant for something else must not start minutes of work. */
  let sharpenAt = -Infinity;
  els.sharpen.addEventListener("click", () => {
    if (performance.now() - sharpenAt >= OPENING_MS) deps.onSharpen();
  });
  for (const which of ["first", "sharper"] as const)
    els[which].addEventListener("click", () => {
      if (store.getState().sharper?.shows !== which) deps.onSwitch();
    });
  function renderSharper(s: LiveState): void {
    const offers = canSharpen(s);
    if (offers && els.sharpen.hidden) sharpenAt = performance.now();
    els.sharpen.hidden = !offers;
    if (offers)
      setText(
        els.sharpen,
        `Make it sharper, ${wasCutShort(s) ? "at least" : "about"} ${String(s.offer)} ${s.offer === 1 ? "minute" : "minutes"}`,
      );
    els.switch.hidden = !canSwitch(s);
    const shows = s.sharper?.shows ?? "first";
    for (const which of ["first", "sharper"] as const)
      els[which].setAttribute("aria-pressed", String(shows === which));
  }
  els.lines.addEventListener("click", () => {
    deps.onLines();
    // Who switches once may want to switch back.
    wake(TAP_MS);
  });
  /** The switch for the measured lines, where there are any. */
  function renderLines(s: ViewerState): void {
    const appears = els.lines.hidden && hasLines(s);
    els.lines.hidden = !hasLines(s);
    setText(
      els.lines,
      s.linesHidden ? "Show measurements" : "Hide measurements",
    );
    if (appears) wake(READ_MS);
  }
  els.now.addEventListener("click", save);
  els.main.addEventListener("click", tap("main"));
  els.second.hidden = true;
  els.second.addEventListener("click", tap("second"));
  els.log.addEventListener("click", () => deps.onCopyLog(els.log));

  const setText = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
  };
  let words = "";
  const renderStart = (s: LiveState): void => {
    const scan = deps.scan();
    const card = scanCard(s, scan, deps.clock());
    const what = card ?? s.refusal ?? startWords(s);
    const key = JSON.stringify([what.head, what.body]);
    if (words !== key) {
      words = key;
      els.head.textContent = what.head;
      els.body.replaceChildren(
        ...what.body.map((text) => {
          const p = document.createElement("p");
          p.textContent = text;
          return p;
        }),
      );
    }
    offerScan(els.use, card?.main ?? null);
    offerScan(els.drop, card?.second ?? null);
    const reads = s.phase !== "start" || s.sorting;
    const asks = s.refusal === null && !reads && card === null;
    els.private.hidden = !asks;
    // Whoever can scan has no file yet, as a rule.
    els.about.hidden = els.long.hidden = !asks || s.scans !== "elsewhere";
    els.scan.className = card === null ? "main" : "way";
    setText(els.scan, card === null ? "Start scanning" : "Scan something new");
    els.scan.hidden =
      !(asks || card?.busy === false) ||
      s.scans !== "here" ||
      scan.look === "looking" ||
      s.earlier === "looking" ||
      s.earlier === "opening";
    // The one main way, unless the scan is it, or may still turn out to be.
    const opensFiles = s.refusal !== null || s.scans === "elsewhere";
    els.choose.className = opensFiles && !card?.main ? "main" : "way";
    setText(
      els.choose,
      opensFiles ? "Open a zip file" : "I have a recording or a splat",
    );
    els.choose.disabled = s.ar.status === "checking" || s.earlier === "looking";
    els.choose.hidden =
      reads ||
      s.earlier === "opening" ||
      card?.busy === true ||
      card?.main?.does === "choose";
    setText(
      els.reading,
      s.ar.status === "unsupported" && s.phase === "start"
        ? "This device does not support immersive AR."
        : !reads
          ? (card?.busy === true || (card !== null && s.earlier === "held")
              ? ""
              : earlierLine(s) || unfinishedLine(s, scan)) ||
            (s.gpu === "integrated" && s.refusal === null ? SLOW : "")
          : readingLine(s),
    );
  };

  // The words were read by then, and the picture stays free while it works.
  let faded = false;
  let fades = 0;
  const showSay = (): void => {
    const s = store.getState();
    const works =
      s.open === "saved" || s.walks || (s.phase === "training" && !s.turning);
    const news = !["off", "ready", "unsupported"].includes(s.ar.status);
    els.say.classList.toggle("away", faded && works && !news);
  };
  const wake = (forMs: number): void => {
    window.clearTimeout(fades);
    faded = false;
    fades = window.setTimeout(() => {
      faded = true;
      showSay();
    }, forMs);
    showSay();
  };
  let down: { readonly x: number; readonly y: number } | null = null;
  const view = part("view");
  view.addEventListener("pointerdown", (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  view.addEventListener("pointerup", (e) => {
    if (down === null) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < TAP_PX) {
      store.dispatch(A.exportClosed());
      wake(TAP_MS);
    }
    down = null;
  });
  // The same way back for whoever has no pointer.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (store.getState().export.status !== "choosing") return;
    // The view would go home at it too.
    e.stopPropagation();
    store.dispatch(A.exportClosed());
  };
  document.addEventListener("keydown", onKey);
  // Whoever comes back must read that the page has to stay open.
  const onVisible = (): void => {
    if (!document.hidden) wake(READ_MS);
  };
  document.addEventListener("visibilitychange", onVisible);

  function renderAr(s: LiveState) {
    const { status, left, results } = s.ar;
    const running = status === "running";
    els.overlay.hidden = !running;
    if (running)
      setText(
        els.timer,
        `Part ${String(s.ar.part)} of ${String(AR_PARTS.length)}, ${String(left)} ${left === 1 ? "second" : "seconds"} left`,
      );
    els.results.hidden = status !== "done" || s.phase !== "training";
    if (els.results.hidden) return;
    if (els.results.childElementCount === results.length) return;
    els.results.replaceChildren(
      ...results.map((r, i) => {
        const p = document.createElement("p");
        p.textContent = `${AR_PARTS[i]?.label ?? ""}: ${r.fps.toFixed(1)} pictures a second, position lost ${String(r.losses)} ${r.losses === 1 ? "time" : "times"}, ${r.stepsPerS.toFixed(1)} steps a second.`;
        return p;
      }),
    );
  }

  /** Changes a button's inside only when it differs: the page is drawn at
   *  every batch of steps. */
  const fill = (
    button: HTMLButtonElement,
    icon: ControlIcon,
    text: string,
    note = "",
  ): void => {
    const key = [icon, text, note].join("|");
    if (button.dataset["shows"] === key) return;
    button.dataset["shows"] = key;
    // Words of this page only, none from outside.
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>${text === "" ? "" : `<span>${text}</span>`}${note === "" ? "" : `<small>${note}</small>`}`;
  };
  function renderControl(control: Control | null, done: number): void {
    els.knob.hidden = control === null;
    offer("main", control?.main?.does ?? null);
    offer("second", control?.second?.does ?? null);
    if (control === null) return;
    const { main, second, wait } = control;
    const opens = second !== null;
    els.knob.classList.toggle("open", opens);
    els.second.hidden = !opens;
    if (opens) fill(els.second, second.icon, second.text, second.note);
    els.main.hidden = main === null;
    els.wait.hidden = main !== null;
    setText(els.wait, wait);
    if (main !== null) {
      fill(els.main, main.icon, main.text, main.note);
      els.main.setAttribute("aria-label", main.label);
      els.main.disabled = main.busy;
      els.main.classList.toggle("strong", main.strong);
    }
    els.ring.setAttribute("stroke-dasharray", `${(done * 100).toFixed(1)} 100`);
  }

  let said = "";
  /** Puts it on the card, which comes back with news. */
  function say({ head, line }: Words): void {
    setText(els.words, head);
    setText(els.line, line);
    if (said === head + line) return showSay();
    said = head + line;
    wake(READ_MS);
  }
  function renderSaved(): void {
    const s = deps.viewer();
    root.dataset["phase"] = phaseOf(s);
    saved.render(s);
    els.panel.hidden = phaseOf(s) !== "view";
    els.log.hidden = false;
    for (const name of [
      ...(["knob", "now", "other", "rescan", "sharpen", "switch"] as const),
    ])
      els[name].hidden = true;
    offerScan(els.instead, null);
    els.results.hidden = true;
    walkLine.render(lineOf(s));
    const note = wordsOfSaved(s);
    renderLines(s);
    els.say.hidden = note === null && els.lines.hidden;
    say(note ?? { head: "", line: "" });
  }
  const render = (): void => {
    const s = store.getState();
    if (s.open === "saved") return renderSaved();
    saved.render(s.walks ? deps.viewer() : null);
    walkLine.render(lineOfRun(s, deps.viewer()));
    els.say.hidden = false;
    const inView = s.shows !== "nothing" || s.phase === "failed";
    root.dataset["phase"] = inView ? "view" : "empty";
    els.panel.hidden = !inView;
    els.log.hidden = !inView && s.refusal === null;
    if (!inView) return renderStart(s);
    els.other.hidden = !canReplace(s) || s.sorting;
    els.rescan.hidden = els.other.hidden || s.scans !== "here";
    const scan = deps.scan();
    const text = insteadText(s, scan);
    offerScan(els.instead, text === null ? null : { does: "make", text });
    const control = controlNow(s);
    // What is finished, while the run is held: the control saves the rest.
    els.now.hidden =
      s.sorting ||
      isOver(s) ||
      !canSave(s) ||
      s.save === "saving" ||
      scan.busy === "opening" ||
      control?.main?.does === "save";
    renderLines(deps.viewer());
    renderSharper(s);
    renderAr(s);
    renderControl(control, progressOf(s));
    say(besideScan(wordsOf(s), s, scan));
  };
  const unsubscribe = store.subscribe(render);
  render();

  return {
    overlay: els.overlay,
    view,
    glide: part("glide"),
    ...{ cover: saved.cover, edges: saved.edges, over: saved.over },
    dispose() {
      unsubscribe();
      window.clearTimeout(fades);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("keydown", onKey);
      root.textContent = "";
    },
  };
}
