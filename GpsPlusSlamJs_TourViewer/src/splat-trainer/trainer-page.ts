/**
 * The splat trainer page, as a module that mounts into any element: one
 * recording gives one splat. One picture that develops while it is made, the
 * walked line under it that fills, one verdict, one "Look at it", one Save and
 * one "Make it sharper", a quiet bar at the bottom, and dialogs for stopping,
 * saving, comparing and a closer look. The walk is trained in pieces, and no
 * piece has a result of its own here. It renders from the page's
 * store (`trainer-page-store.ts`) and dispatches what the person does; it
 * holds no state of the run itself, only which dialog is open. Its sentences
 * are in `walk-texts.ts`.
 *
 * @see trainer-page.ts.md
 */

import "./trainer-page.css";

import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { escapeHtml as esc } from "gps-plus-slam-app-framework/utils/escape-html";
import { ZIP_FILE_TYPE } from "gps-plus-slam-app-framework/storage";
import {
  pickSaveFile,
  type SaveFilePick,
  type SavePickerWindow,
} from "gps-plus-slam-app-framework/storage/save-target";
import type { UnknownAction } from "@reduxjs/toolkit";

import { mulberry32 } from "gps-plus-slam-app-framework/utils/mulberry32";

import { closePicture } from "./kept-look.js";
import { compareSliderHtml, wireCompareSlider } from "./compare-slider.js";
import { keptVersion } from "./sharper-version.js";
import type { VersionName } from "./trainer-adapter.js";
import { minutesText } from "./trainer-words.js";
import { packageFileName } from "./save-package.js";
import {
  canChoose,
  canTrainAgain,
  currentWindow,
  isMissing,
  mustChoose,
  needsDecision,
  runFraction,
  stretchNo,
  trainerPageActions as A,
  type TrainerPageState,
  wouldBeLost,
  windowsInFile,
} from "./trainer-page-slice.js";
import { type WalkPicture, walkPicture } from "./walk-picture.js";
import {
  barTexts,
  censusLeadHtml,
  compareText,
  fileText,
  firstInsteadText,
  headText,
  heardText,
  KEEP_OPEN,
  liveText,
  markText,
  missingTexts,
  noSharperLeftText,
  nothingText,
  offerTexts,
  stopDialogText,
  stoppedText,
  walkMetres,
  wayText,
  weakerText,
} from "./walk-texts.js";
import { bestPiece, walkResult } from "./walk-verdict.js";
import type { RunLog } from "./run-log.js";
import type { TrainerSideTables } from "./trainer-page-store.js";

/** The class every rule of `trainer-page.css` is scoped under. */
const PAGE_CLASS = "splat-page";

const LOCK =
  '<svg viewBox="0 0 16 16" aria-hidden="true" class="icon"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>';

const PHONE =
  '<svg viewBox="0 0 16 16" aria-hidden="true" class="icon"><rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/></svg>';

/** Where a recording is made: the address, not a path, so that it also leads
 *  there from a preview or a development server. */
const RECORDER_URL = "https://gps.csutil.com/recorder/";

const ART = {
  monitor:
    '<svg viewBox="0 0 120 84"><rect x="20" y="8" width="80" height="52" rx="4"/><path d="M50 72h20M60 60v12"/><path class="cross" d="M48 22l24 24M72 22L48 46"/></svg>',
  file: '<svg viewBox="0 0 120 84"><path d="M38 6h32l16 16v56H38z"/><path d="M70 6v16h16"/><path class="cross" d="M50 38l20 20M70 38L50 58"/></svg>',
} as const;

/** The ring around the picture, drawn as if by hand. */
const RING = ringPath(1);

const PAGE_HTML = `
<div class="app" data-ref="app">
  <header class="top">
    <div class="top-title">
      <h1>Make a splat</h1>
      <span class="chip" data-ref="modeChip" data-tone="warn" hidden>Practice run</span>
      <span class="chip" data-ref="fileChip" hidden></span>
      <span class="chip" data-ref="gpuChip" hidden></span>
      <button type="button" class="btn btn--small btn--quiet" data-ref="logBtn" hidden>Copy log</button>
      <button type="button" class="btn btn--small btn--quiet" data-ref="lastLogBtn" hidden>Copy the last run's log</button>
    </div>
    <p class="top-local">${LOCK} Everything happens on this device. Nothing is uploaded.</p>
  </header>
  <main class="main">
    <section class="drop" data-ref="drop" hidden>
      <div class="drop-card">
        <h2 class="drop-head">Turn a recorded walk into a 3D scene</h2>
        <p class="prose">You need the zip file of a recording made with the <a href="${RECORDER_URL}" target="_blank" rel="noopener">Recorder app</a> on an Android phone. <span data-ref="dropHint">Drop it here, or choose it.</span> It is read here, on this device. Nothing is uploaded.</p>
        <button type="button" class="btn btn--accent" data-ref="chooseBtn">Choose a recording</button>
        <input type="file" accept=".zip,application/zip,application/x-zip-compressed" data-ref="fileInput" hidden />
        <progress class="read-bar" data-ref="readBar" max="1" aria-label="Recording read" hidden></progress>
        <p class="hint hint--dim" data-ref="readLine" role="status" hidden></p>
      </div>
    </section>
    <section class="census" data-ref="census" hidden>
      <div class="warn-card" data-ref="gpuWarn" hidden>
        <h2 class="warn-head">This computer seems to use its built-in graphics</h2>
        <p class="prose">Built-in graphics are much slower for this. If the computer also has a graphics card, Windows can give it to the browser:</p>
        <ol class="prose steps">
          <li>Open <strong>Settings</strong>, then System, Display, Graphics.</li>
          <li>Pick your browser in the list and choose <strong>High performance</strong>.</li>
          <li>Close the browser completely and open this page again.</li>
        </ol>
        <div class="row">
          <button type="button" class="btn" data-ref="gpuRecheck">Check again</button>
          <button type="button" class="btn btn--quiet" data-ref="gpuAnyway">Use the built-in graphics anyway</button>
        </div>
        <p class="hint hint--dim" data-ref="gpuRecheckLine" role="status"></p>
      </div>
      <article class="census-card">
        <div data-ref="censusLead"></div>
        <svg class="way" data-way role="img"></svg>
        <p class="prose">There is nothing to set.</p>
        <p class="screen hint hint--dim">${PHONE}<span>${KEEP_OPEN}</span></p>
        <p class="census-local">${LOCK} The recording is read here, on this device. Nothing is uploaded.</p>
        <div class="census-actions">
          <button type="button" class="btn btn--accent" data-ref="startBtn">Make the splat</button>
          <button type="button" class="btn btn--quiet" data-ref="otherBtn">Choose another recording</button>
        </div>
      </article>
    </section>
    <section class="halt" data-ref="halt" hidden>
      <h2 class="next-head" data-ref="haltHead"></h2>
      <svg class="way" data-way role="img"></svg>
      <p class="prose" data-ref="haltText"></p>
      <div class="row">
        <button type="button" class="btn btn--accent" data-ref="continueBtn">Continue</button>
        <button type="button" class="btn btn--accent" data-ref="retryBtn">Try again</button>
        <a class="btn" data-ref="haltLook" target="_blank" rel="noopener" hidden>Look at it</a>
        <button type="button" class="btn" data-ref="haltSave">Save the finished part</button>
        <button type="button" class="btn btn--quiet" data-ref="haltOther">Choose another recording</button>
      </div>
    </section>
    <section class="result" data-ref="result" hidden>
      <h2 class="next-head" data-ref="head"></h2>
      <article class="print" data-ref="print">
        <button type="button" class="print-frame" data-ref="frame" aria-label="Look closer">
          <canvas width="480" height="320"></canvas>
          <span class="print-hatch"></span>
          <svg class="print-ring" viewBox="0 0 300 200" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="${RING}" /></svg>
          <span class="print-mark" data-ref="mark"></span>
          <span class="print-reasons" data-ref="reasons"></span>
          <span class="print-live"><span class="print-live-dot"></span><span data-ref="live"></span></span>
          <span class="print-empty" data-ref="empty">The first look comes soon</span>
          <span class="print-practice" data-ref="practice">Practice: a drawing, not a splat</span>
        </button>
        <div class="way-box">
          <svg class="way" data-way role="img"></svg>
          <p class="hint hint--dim" data-ref="wayText"></p>
        </div>
        <p class="prose" data-ref="say"></p>
        <p class="prose" data-ref="weaker"></p>
        <p class="prose" data-ref="instead"></p>
        <div class="missing" data-ref="missing">
          <p class="prose" data-ref="missingText"></p>
          <button type="button" class="btn btn--small" data-ref="missingBtn"></button>
        </div>
        <button type="button" class="btn btn--wide" data-ref="againBtn">Train again with more time</button>
        <button type="button" class="btn btn--wide btn--accent" data-ref="compareBtn">Compare and choose</button>
        <a class="btn btn--wide" data-ref="lookLink" target="_blank" rel="noopener" hidden>Look at it</a>
        <button type="button" class="btn btn--wide" data-ref="lookBtn">Look at it</button>
        <button type="button" class="btn btn--wide" data-ref="saveFirstBtn">Save the first version</button>
      </article>
      <p class="screen hint hint--dim" data-ref="keepOpen">${PHONE}<span>${KEEP_OPEN}</span></p>
      <p class="prose" data-ref="noSharper"></p>
      <section class="next" data-ref="next">
        <p class="prose" data-ref="nextText"></p>
        <div class="row">
          <button type="button" class="btn" data-ref="sharperBtn">Make it sharper</button>
          <span class="hint hint--dim" data-ref="nextTime"></span>
        </div>
      </section>
      <div class="row"><button type="button" class="btn btn--quiet" data-ref="compareAgainBtn">Compare the two again</button></div>
    </section>
    <section class="refusal" data-ref="refusal" hidden>
      <div class="refusal-card">
        <div class="refusal-art" data-ref="refusalArt" aria-hidden="true"></div>
        <h2 class="refusal-head" data-ref="refusalHead"></h2>
        <div class="refusal-body" data-ref="refusalBody"></div>
        <div class="refusal-actions" data-ref="refusalActions"></div>
      </div>
    </section>
  </main>
  <footer class="bar" data-ref="bar" hidden>
    <div class="bar-track" data-ref="track" aria-hidden="true"><span></span></div>
    <div class="bar-text">
      <p class="bar-line" data-ref="barLine"></p>
      <p class="bar-sub hint hint--dim" data-ref="barSub"></p>
    </div>
    <div class="bar-actions">
      <button type="button" class="btn" data-ref="stopBtn" hidden>Stop</button>
      <button type="button" class="btn" data-ref="saveBtn" hidden>Save</button>
    </div>
  </footer>
  <p class="heard" data-ref="heard" role="status"></p>
</div>
<div class="veil" data-ref="veil" hidden>
  <div class="modal" data-ref="modal" role="dialog" aria-modal="true" aria-labelledby="splat-modal-head"></div>
</div>`;

interface Refusal {
  readonly art: keyof typeof ART;
  readonly head: string;
  readonly body: readonly string[];
  readonly action: "copy" | "again";
}

function refusalOf(s: TrainerPageState): Refusal | null {
  const r = s.refusal;
  if (r === null) return null;
  if (r.kind === "no-webgpu") {
    return {
      art: "monitor",
      head: "This browser cannot make splats",
      body: [
        "Making a splat uses the graphics card through a feature called WebGPU. This browser does not offer it, or it is switched off.",
        "Update this browser, or open the page in a current Chrome or Edge, here or on another device. Your recording stays where it is.",
      ],
      action: "copy",
    };
  }
  if (r.kind === "no-adapter") {
    return {
      art: "monitor",
      head: "This page gets no graphics card",
      body: [
        `Making a splat needs the graphics card. This browser knows how to use one, but gives this page none. ${r.reason ?? ""}`.trim(),
        "Restart or update the browser, or open the page in another browser or on another device. Your recording stays where it is.",
      ],
      action: "copy",
    };
  }
  const reason = r.reason ?? "The file could not be read as a recording.";
  const noDepth = r.code === "no-depth";
  return {
    art: "file",
    head: noDepth
      ? "This recording has no depth"
      : "This recording cannot be used",
    body: [
      reason,
      noDepth
        ? "Record the place again on a phone that records depth."
        : "Record the place again with the current recorder app.",
    ],
    action: "again",
  };
}

/* ---------- small pure helpers ---------- */

/** A ring of uneven strokes; the same `seed` gives the same one. */
function ringPath(seed: number): string {
  const r = mulberry32(seed * 31 + 3);
  const j = (): string => ((r() - 0.5) * 6).toFixed(2);
  const p = (x: number, y: number): string =>
    `${x + Number(j())} ${y + Number(j())}`;
  return `M ${p(8, 14)} C ${p(40, 4)}, ${p(260, 2)}, ${p(292, 12)} C ${p(300, 60)}, ${p(298, 150)}, ${p(288, 190)} C ${p(220, 198)}, ${p(60, 197)}, ${p(10, 188)} C ${p(3, 140)}, ${p(4, 50)}, ${p(14, 8)}`;
}

/** "Reading the recording on this device", with the percent once the
 *  reader knows its total. */
function readText(s: TrainerPageState): string {
  const r = s.read;
  if (r === null || !(r.total > 0))
    return "Reading the recording on this device...";
  return `Reading the recording on this device: ${Math.floor((r.done / r.total) * 100)} %`;
}

/* ---------- mounting ---------- */

export interface PageEnvironment {
  /** The window the page lives in (clipboard, save dialog, location). */
  readonly win: Window & SavePickerWindow;
  /** True on a phone, a tablet or a headset, where no file can be dropped
   *  onto the page. */
  readonly handheld: boolean;
  /** Turns a finished stretch's sharp copy back into a picture for the
   *  loupe. Absent, the loupe shows the small picture. */
  readonly decode?: (blob: Blob) => Promise<CanvasImageSource>;
  /** The address that shows the finished walk, at a stretch (its number)
   *  or from its start; with `version`, the walk in that version. Absent
   *  (a practice run), "Look at it" opens the closer look instead. */
  readonly viewer?: (stretch: number | null, version?: VersionName) => string;
  /** The run's log (`run-log.ts`), copied by "Copy log"; `previous` is the
   *  log of the last run before the page opened, offered beside it. Absent, neither
   *  button shows. */
  readonly log?: Pick<RunLog, "text" | "previous" | "hasRun">;
}

/** What the page needs of its store (`createTrainerPageStore` provides it). */
export interface PageController {
  readonly store: {
    getState(): TrainerPageState;
    dispatch(action: UnknownAction): unknown;
    subscribe(listener: () => void): () => void;
  };
  readonly sides: Pick<
    TrainerSideTables,
    "previews" | "sharpLooks" | "splats" | "sharper"
  >;
  chooseRecording(file: File): void;
  save(pick: Promise<SaveFilePick>): Promise<void>;
}

export interface MountedTrainerPage {
  dispose(): void;
}

type Modal = "stop" | "stopSharper" | "again" | "save" | "loupe" | "compare";

/** The piece and the version the one picture shows. */
interface Shown {
  readonly id: string;
  readonly version: VersionName;
}

export function mountSplatTrainerPage(
  root: HTMLElement,
  controller: PageController,
  env: PageEnvironment,
): MountedTrainerPage {
  const { store, sides } = controller;
  const doc = root.ownerDocument;
  root.classList.add(PAGE_CLASS);
  root.innerHTML = PAGE_HTML;
  const ref = <T extends HTMLElement = HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`splat trainer page: no ${name}`);
    return el;
  };
  const els = {
    modeChip: ref("modeChip"),
    fileChip: ref("fileChip"),
    gpuChip: ref("gpuChip"),
    logBtn: ref<HTMLButtonElement>("logBtn"),
    lastLogBtn: ref<HTMLButtonElement>("lastLogBtn"),
    drop: ref("drop"),
    chooseBtn: ref<HTMLButtonElement>("chooseBtn"),
    fileInput: ref<HTMLInputElement>("fileInput"),
    readBar: ref<HTMLProgressElement>("readBar"),
    readLine: ref("readLine"),
    census: ref("census"),
    gpuWarn: ref("gpuWarn"),
    gpuRecheck: ref<HTMLButtonElement>("gpuRecheck"),
    gpuRecheckLine: ref("gpuRecheckLine"),
    gpuAnyway: ref<HTMLButtonElement>("gpuAnyway"),
    censusLead: ref("censusLead"),
    startBtn: ref<HTMLButtonElement>("startBtn"),
    otherBtn: ref<HTMLButtonElement>("otherBtn"),
    halt: ref("halt"),
    haltHead: ref("haltHead"),
    haltText: ref("haltText"),
    continueBtn: ref<HTMLButtonElement>("continueBtn"),
    retryBtn: ref<HTMLButtonElement>("retryBtn"),
    haltLook: ref<HTMLAnchorElement>("haltLook"),
    haltSave: ref<HTMLButtonElement>("haltSave"),
    haltOther: ref<HTMLButtonElement>("haltOther"),
    result: ref("result"),
    head: ref("head"),
    print: ref("print"),
    frame: ref<HTMLButtonElement>("frame"),
    mark: ref("mark"),
    reasons: ref("reasons"),
    live: ref("live"),
    empty: ref("empty"),
    practice: ref("practice"),
    wayText: ref("wayText"),
    say: ref("say"),
    weaker: ref("weaker"),
    instead: ref("instead"),
    missing: ref("missing"),
    missingText: ref("missingText"),
    missingBtn: ref<HTMLButtonElement>("missingBtn"),
    againBtn: ref<HTMLButtonElement>("againBtn"),
    compareBtn: ref<HTMLButtonElement>("compareBtn"),
    lookLink: ref<HTMLAnchorElement>("lookLink"),
    lookBtn: ref<HTMLButtonElement>("lookBtn"),
    saveFirstBtn: ref<HTMLButtonElement>("saveFirstBtn"),
    keepOpen: ref("keepOpen"),
    noSharper: ref("noSharper"),
    next: ref("next"),
    nextText: ref("nextText"),
    nextTime: ref("nextTime"),
    sharperBtn: ref<HTMLButtonElement>("sharperBtn"),
    compareAgainBtn: ref<HTMLButtonElement>("compareAgainBtn"),
    refusal: ref("refusal"),
    refusalArt: ref("refusalArt"),
    refusalHead: ref("refusalHead"),
    refusalBody: ref("refusalBody"),
    refusalActions: ref("refusalActions"),
    bar: ref("bar"),
    track: ref("track"),
    barLine: ref("barLine"),
    barSub: ref("barSub"),
    stopBtn: ref<HTMLButtonElement>("stopBtn"),
    saveBtn: ref<HTMLButtonElement>("saveBtn"),
    heard: ref("heard"),
    veil: ref("veil"),
    modal: ref("modal"),
  };

  ref("dropHint").hidden = env.handheld;
  const app = ref("app");
  let modal: Modal | null = null;
  /** Where the focus was before the open dialog; it goes back there. */
  let returnFocus: HTMLElement | null = null;
  /** What the page showed last, to begin a new state at its top. */
  let scene = "";
  let restoreFocus = false;
  let modalBuiltFor: string | null = null;
  let refusalBuiltFor: string | null = null;
  const drawn = new Map<string, CanvasImageSource | null>();
  /** The sharp copies the open dialog shows, by version and stretch, each
   *  decoded from its `blob`; the picture is null while the decode runs.
   *  Only the dialog holds them: they are closed when it closes or moves on. */
  const sharp = new Map<
    string,
    { readonly blob: Blob; picture: CanvasImageSource | null }
  >();
  const disposers: (() => void)[] = [];

  const on = <K extends keyof HTMLElementEventMap>(
    el: EventTarget,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
  ): void => {
    el.addEventListener(type, fn as EventListener);
    disposers.push(() => el.removeEventListener(type, fn as EventListener));
  };

  const setText = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
  };
  /** A sentence that is there only when it has something to say. */
  const setLine = (el: HTMLElement, text: string): void => {
    setText(el, text);
    el.hidden = text === "";
  };
  const setData = (
    el: HTMLElement,
    key: string,
    value: string | null,
  ): void => {
    if (value === null) delete el.dataset[key];
    else if (el.dataset[key] !== value) el.dataset[key] = value;
  };
  const paper = (): string =>
    doc.defaultView
      ?.getComputedStyle(root)
      .getPropertyValue("--print-paper")
      .trim() || "#2c3142";

  /* ----- pictures ----- */

  function paint(
    canvas: HTMLCanvasElement,
    picture: CanvasImageSource | undefined,
  ): void {
    let g: CanvasRenderingContext2D | null;
    try {
      g = canvas.getContext("2d");
    } catch {
      g = null;
    }
    if (g === null) return;
    g.fillStyle = paper();
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (picture !== undefined)
      g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  }

  /* ----- the one picture and its line ----- */

  function fillReasons(box: HTMLElement, reasons: readonly string[]): void {
    const key = reasons.join("|");
    if (box.dataset.reasons === key) return;
    box.dataset.reasons = key;
    box.textContent = "";
    for (const reason of reasons) {
      const span = doc.createElement("span");
      span.className = "reason";
      span.textContent = reason;
      box.append(span);
    }
  }

  /** What there is of one version. */
  const tablesOf = (version: VersionName) =>
    version === "sharper" ? sides.sharper : sides;

  /** What the picture shows: the piece in training once it has a look, else
   *  the best finished one, in the version that counts. */
  function shownPiece(s: TrainerPageState): Shown | null {
    const cur = currentWindow(s);
    if (cur !== undefined && sides.previews.has(cur.id))
      return { id: cur.id, version: "first" };
    const best = bestPiece(s.windows);
    if (best !== undefined) return { id: best.id, version: keptVersion(best) };
    return cur === undefined ? null : { id: cur.id, version: "first" };
  }

  let way: {
    readonly line: unknown;
    readonly picture: WalkPicture | null;
  } | null = null;

  /** Every line on the page: grey where nothing is yet, green where the walk is
   *  computed, filling where it trains, dotted where it is missing. */
  function renderWay(s: TrainerPageState): void {
    const line = s.recording?.line ?? null;
    if (way?.line !== line)
      way = { line, picture: line === null ? null : walkPicture(line) };
    const { picture } = way;
    const sharpening = s.sharpen.current !== null;
    const parts =
      picture === null
        ? []
        : s.windows.flatMap((w) => {
            const v = w.sharper;
            const trains = sharpening
              ? w.id === s.sharpen.current
              : w.id === s.current;
            const done = trains
              ? sharpening
                ? (v?.progress ?? 0)
                : w.progress
              : 1;
            const look = trains
              ? "now"
              : isMissing(w)
                ? "lost"
                : (sharpening ? v?.status === "ready" : w.status === "done")
                  ? "ok"
                  : null;
            const d = picture.path(w.fromM, w.fromM + (w.toM - w.fromM) * done);
            const grey =
              look === "lost"
                ? ""
                : `<path d="${picture.path(w.fromM, w.toM)}"/>`;
            const drawnOver =
              look === null || d === ""
                ? ""
                : `<path class="way-${look}" d="${d}"/>`;
            return [grey + drawnOver];
          });
    const html =
      picture === null
        ? ""
        : `${parts.join("")}<circle cx="${String(picture.start[0])}" cy="${String(picture.start[1])}" r="5"/>`;
    const label = `Your walk, ${walkMetres(s)} m`;
    for (const svg of root.querySelectorAll<SVGElement>("[data-way]")) {
      svg.toggleAttribute("hidden", picture === null);
      if (svg.dataset.drawn === html) continue;
      svg.dataset.drawn = html;
      svg.setAttribute("aria-label", label);
      svg.setAttribute(
        "viewBox",
        `0 0 ${String(picture?.width ?? 0)} ${String(picture?.height ?? 0)}`,
      );
      svg.innerHTML = html;
    }
  }

  /** A link to the viewer at stretch `at`, null for the start of the walk;
   *  hidden when there is nothing to look at. */
  function showLook(
    link: HTMLAnchorElement,
    at: number | null | undefined,
    version?: VersionName,
  ): void {
    const href = at === undefined ? undefined : env.viewer?.(at, version);
    link.hidden = href === undefined;
    if (href !== undefined && link.getAttribute("href") !== href)
      link.setAttribute("href", href);
  }

  /** The size of the splats a save would write. */
  const fileBytes = (s: TrainerPageState): number =>
    windowsInFile(s).reduce(
      (n, w) => n + (tablesOf(keptVersion(w)).splats.get(w.id)?.size ?? 0),
      0,
    );

  const canLook = (s: TrainerPageState): boolean =>
    windowsInFile(s).some((w) => tablesOf(keptVersion(w)).splats.has(w.id));

  /** The one action that comes next. */
  function mainAction(
    s: TrainerPageState,
  ): "again" | "compare" | "look" | "save" | null {
    if (s.phase !== "done" || s.sharpen.current !== null) return null;
    if (needsDecision(s)) return "again";
    if (mustChoose(s)) return "compare";
    if (!s.looked) return "look";
    return s.save.status === "saved" ? null : "save";
  }

  function renderResult(s: TrainerPageState): void {
    const training = s.phase === "training";
    const sharpening = s.sharpen.current !== null;
    const running = training || sharpening;
    const settled = s.phase === "done" && !sharpening;
    const main = mainAction(s);
    const result = training ? null : walkResult(s.windows);
    const verdict = result?.judgement?.verdict ?? null;
    setLine(els.head, headText(s));
    setData(els.print, "live", running ? "true" : null);
    setData(els.print, "verdict", settled ? verdict : null);
    setData(els.print, "undecided", mustChoose(s) ? "true" : null);
    setText(els.live, liveText(s));
    setText(els.mark, settled ? markText(s) : "");
    fillReasons(els.reasons, settled ? (result?.judgement?.reasons ?? []) : []);
    els.practice.hidden = s.trainer !== "practice";
    setText(els.wayText, wayText(s));
    setLine(
      els.say,
      settled && verdict !== "good" ? (result?.judgement?.say ?? "") : "",
    );
    setLine(els.weaker, settled ? weakerText(s) : "");
    setLine(els.instead, settled ? firstInsteadText(s) : "");
    const missing = settled ? missingTexts(s) : null;
    els.missing.hidden = missing === null;
    setText(els.missingText, missing?.text ?? "");
    setText(els.missingBtn, missing?.button ?? "");

    const shown = shownPiece(s);
    const picture =
      shown === null
        ? null
        : (tablesOf(shown.version).previews.get(shown.id) ?? null);
    els.empty.hidden = picture !== null || !training;
    if (drawn.get("picture") !== picture || !drawn.has("picture")) {
      drawn.set("picture", picture);
      const canvas = els.frame.querySelector("canvas");
      if (canvas !== null) paint(canvas, picture ?? undefined);
    }

    els.againBtn.hidden = !canTrainAgain(s);
    els.againBtn.classList.toggle("btn--accent", main === "again");
    els.compareBtn.hidden = !mustChoose(s);
    const look = !training && !mustChoose(s);
    showLook(els.lookLink, look && canLook(s) ? null : undefined);
    // Without a viewer the closer look is all there is to look at.
    els.lookBtn.hidden = !(look && env.viewer === undefined);
    for (const b of [els.lookLink, els.lookBtn])
      b.classList.toggle("btn--accent", main === "look");
    els.saveFirstBtn.hidden = !sharpening || s.save.status === "saved";
    els.keepOpen.hidden = !running;
    setLine(els.noSharper, noSharperLeftText(s));
    const offer = offerTexts(s);
    els.next.hidden = offer === null;
    setText(els.nextText, offer?.text ?? "");
    setText(els.nextTime, offer?.time ?? "");
    els.compareAgainBtn.hidden = !canChoose(s) || mustChoose(s);
  }

  /** The card of a run that was stopped, or that gave nothing. */
  function renderHalt(s: TrainerPageState): void {
    const stopped = s.phase === "stopped";
    const some = windowsInFile(s).length > 0;
    setText(els.haltHead, stopped ? "Stopped" : "There is no splat");
    setText(els.haltText, stopped ? stoppedText(s) : nothingText(s));
    els.continueBtn.hidden = !stopped;
    els.retryBtn.hidden = stopped;
    els.haltOther.hidden = stopped;
    els.haltSave.hidden = !stopped || !some;
    showLook(els.haltLook, stopped && canLook(s) ? null : undefined);
  }

  function renderBar(s: TrainerPageState): void {
    const texts = barTexts(s, fileBytes(s));
    els.bar.hidden = texts === null;
    if (texts === null) return;
    setText(els.barLine, texts[0]);
    setText(els.barSub, texts[1]);
    const sharpening = s.sharpen.current !== null;
    const running = s.phase === "training" || sharpening;
    els.track.hidden = !running;
    const fill = els.track.firstElementChild as HTMLElement | null;
    if (fill !== null)
      fill.style.width = `${(runFraction(s) * 100).toFixed(1)}%`;
    els.stopBtn.hidden = !sharpening && s.current === null;
    els.saveBtn.hidden = running;
    els.saveBtn.classList.toggle("btn--accent", mainAction(s) === "save");
    setText(
      els.saveBtn,
      needsDecision(s)
        ? "Save anyway"
        : s.save.status === "saved"
          ? "Save again"
          : "Save",
    );
  }

  /* ----- refusals ----- */

  function renderRefusal(s: TrainerPageState): void {
    const r = refusalOf(s);
    const key = r === null ? null : `${r.head}|${r.body.join("|")}`;
    if (r === null || refusalBuiltFor === key) return;
    refusalBuiltFor = key;
    els.refusalArt.innerHTML = ART[r.art];
    setText(els.refusalHead, r.head);
    els.refusalBody.innerHTML = r.body.map((t) => `<p>${esc(t)}</p>`).join("");
    els.refusalActions.textContent = "";
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "btn btn--accent";
    b.textContent =
      r.action === "copy"
        ? "Copy this page's link"
        : "Choose another recording";
    b.dataset.refusal = r.action;
    els.refusalActions.append(b);
  }

  /* ----- dialogs ----- */

  /** Not hidden by any ancestor: a place the focus can stay. */
  const shown = (el: Element): boolean =>
    root.contains(el) && el.closest("[hidden]") === null;

  /** The current phase's main action, where the focus goes when the
   *  element that had it is gone: the first visible, enabled one. */
  function focusPhaseAction(): void {
    const candidates: (HTMLElement | null)[] = [
      els.stopBtn,
      els.continueBtn,
      els.retryBtn,
      els.compareBtn,
      els.againBtn,
      els.lookLink,
      els.lookBtn,
      els.saveBtn,
      els.startBtn,
      els.chooseBtn,
      els.refusalActions.querySelector<HTMLElement>("button"),
    ];
    const target = candidates.find(
      (el): el is HTMLElement =>
        el !== null &&
        shown(el) &&
        !(el instanceof HTMLButtonElement && el.disabled),
    );
    if (target !== undefined) {
      target.focus({ preventScroll: true });
      return;
    }
    const head = root.querySelector<HTMLElement>("h1");
    if (head !== null) {
      head.tabIndex = -1;
      head.focus({ preventScroll: true });
    }
  }

  /** True while a save is being written: its dialog cannot be closed. */
  const saveLocked = (): boolean =>
    modal === "save" && store.getState().save.status === "saving";

  function releaseSharp(): void {
    for (const held of sharp.values()) closePicture(held.picture ?? undefined);
    sharp.clear();
  }

  function openModal(next: Modal): void {
    releaseSharp();
    if (modal === null) {
      const active = doc.activeElement;
      returnFocus = active instanceof HTMLElement ? active : null;
      app.setAttribute("inert", "");
    }
    modal = next;
    modalBuiltFor = null;
    render();
  }

  /** Takes the dialog down without rendering; the next render gives the
   *  focus back to where it was before the dialog opened. */
  function hideModal(): void {
    releaseSharp();
    modal = null;
    modalBuiltFor = null;
    els.veil.hidden = true;
    els.modal.textContent = "";
    delete els.modal.dataset.wide;
    app.removeAttribute("inert");
    restoreFocus = true;
  }

  function closeModal(): void {
    if (saveLocked()) return;
    if (modal === "stop") store.dispatch(A.stopDismissed());
    if (modal === "again") store.dispatch(A.trainAgainDismissed());
    hideModal();
    render();
  }

  /** After a dialog closed, or when the focused element was hidden by a
   *  phase change: never leave the focus on the body or on a hidden
   *  button. */
  function settleFocus(): void {
    if (modal !== null) return;
    if (restoreFocus) {
      restoreFocus = false;
      const back = returnFocus;
      returnFocus = null;
      if (back !== null && shown(back)) back.focus({ preventScroll: true });
      else focusPhaseAction();
      return;
    }
    const active = doc.activeElement;
    if (
      active instanceof HTMLElement &&
      root.contains(active) &&
      !shown(active)
    )
      focusPhaseAction();
  }

  function focusFirst(): void {
    const first =
      els.modal.querySelector<HTMLElement>("[data-focus]") ??
      els.modal.querySelector<HTMLElement>("button");
    first?.focus();
  }

  function renderStopModal(s: TrainerPageState): void {
    if (s.stopDialog === null) {
      // The run ended: nothing left to stop.
      hideModal();
      return;
    }
    if (modalBuiltFor !== "stop") {
      modalBuiltFor = "stop";
      els.modal.dataset.wide = "false";
      els.modal.innerHTML = `
        <h2 id="splat-modal-head">Stop making the splat?</h2>
        <p class="prose" data-ref="stopText"></p>
        <div class="modal-actions">
          <button type="button" class="btn btn--quiet" data-act="close" data-focus>Keep going</button>
          <button type="button" class="btn" data-act="stop">Stop</button>
        </div>`;
      els.veil.hidden = false;
      focusFirst();
    }
    const text = els.modal.querySelector<HTMLElement>('[data-ref="stopText"]');
    if (text !== null) setText(text, stopDialogText(s));
  }

  function renderStopSharperModal(s: TrainerPageState): void {
    if (s.sharpen.current === null) {
      // It ended by itself: nothing left to stop.
      hideModal();
      return;
    }
    if (modalBuiltFor === "stopSharper") return;
    modalBuiltFor = "stopSharper";
    els.modal.dataset.wide = "false";
    els.modal.innerHTML = `
        <h2 id="splat-modal-head">Stop making it sharper?</h2>
        <p class="prose">Your first version stays. The part it works on now starts over when you go on later.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn--quiet" data-act="close" data-focus>Keep going</button>
          <button type="button" class="btn" data-act="stopSharper">Stop</button>
        </div>`;
    els.veil.hidden = false;
    focusFirst();
  }

  function renderAgainModal(s: TrainerPageState): void {
    if (!s.askAgain) {
      hideModal();
      return;
    }
    if (modalBuiltFor === "again") return;
    modalBuiltFor = "again";
    els.modal.dataset.wide = "false";
    els.modal.innerHTML = `
        <h2 id="splat-modal-head">Train it again?</h2>
        <p class="prose">What is not good enough now is lost, and it can come out much the same. It gets twice the time.${s.save.status === "saved" ? "" : " You can save what you have first."}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn--quiet" data-act="close" data-focus>Keep what I have</button>
          <button type="button" class="btn" data-act="again">Train again</button>
        </div>`;
    els.veil.hidden = false;
    focusFirst();
  }

  function renderSaveModal(s: TrainerPageState): void {
    if (modalBuiltFor !== "save") {
      modalBuiltFor = "save";
      els.modal.dataset.wide = "false";
      els.modal.innerHTML = `
        <h2 id="splat-modal-head">Save the splat</h2>
        <p class="prose" data-ref="saveContents"></p>
        <div class="modal-privacy">${LOCK}<p class="prose"><strong>The file contains where it was recorded and the way that was walked.</strong> Anyone you give it to can see both. It is saved to your disk only; nothing is uploaded.</p></div>
        <p class="prose hint hint--dim" data-ref="savePractice" hidden>This practice run saves a placeholder file: it holds no splat yet.</p>
        <p class="save-error prose" role="alert" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn--quiet" data-act="close">Cancel</button>
          <button type="button" class="btn btn--accent" data-act="save" data-focus>Save to disk</button>
        </div>`;
      els.veil.hidden = false;
      focusFirst();
    }
    const contents = els.modal.querySelector<HTMLElement>(
      '[data-ref="saveContents"]',
    );
    if (contents !== null) setText(contents, fileText(s));
    const practice = els.modal.querySelector<HTMLElement>(
      '[data-ref="savePractice"]',
    );
    if (practice !== null) practice.hidden = s.trainer !== "practice";
    const err = els.modal.querySelector<HTMLElement>(".save-error");
    const btn = els.modal.querySelector<HTMLButtonElement>('[data-act="save"]');
    const cancel =
      els.modal.querySelector<HTMLButtonElement>('[data-act="close"]');
    if (err === null || btn === null) return;
    const failed = s.save.status === "failed";
    err.hidden = !failed;
    const left = s.save.left === null ? "" : ` ${s.save.left}`;
    setText(
      err,
      failed
        ? `Saving did not work: the disk may be full, or the folder cannot be written to.${left} Try again, or pick another folder.`
        : "",
    );
    const saving = s.save.status === "saving";
    if (cancel !== null) cancel.disabled = saving;
    btn.disabled = saving;
    setData(btn, "busy", saving ? "true" : null);
    setText(btn, saving ? "Saving..." : failed ? "Try again" : "Save to disk");
  }

  function renderLoupe(s: TrainerPageState): void {
    const seen = shownPiece(s);
    const w = s.windows.find((x) => x.id === seen?.id);
    if (seen === null || w === undefined) {
      closeModal();
      return;
    }
    const training = s.phase === "training";
    if (modalBuiltFor !== "loupe") {
      modalBuiltFor = "loupe";
      els.modal.dataset.wide = "true";
      els.modal.innerHTML = `
        <div class="loupe">
          <canvas width="1200" height="800" role="img" aria-label="A closer look at your splat"></canvas>
          <div class="loupe-side">
            <h2 id="splat-modal-head">Your splat</h2>
            <p class="loupe-word"></p>
            <p class="prose loupe-say"></p>
            <div class="print-reasons" data-loupe></div>
            <details><summary class="hint">Numbers</summary><div class="numbers"></div></details>
            <div class="modal-actions">
              <button type="button" class="btn btn--small" data-act="close" data-focus>Back</button>
            </div>
          </div>
        </div>`;
      els.veil.hidden = false;
      drawn.delete("loupe");
      focusFirst();
    }
    const whole = training ? null : walkResult(s.windows);
    const judgement = whole?.judgement ?? null;
    setData(els.modal, "verdict", judgement?.verdict ?? null);
    const word = els.modal.querySelector<HTMLElement>(".loupe-word");
    if (word !== null)
      setText(word, training ? "Still being made" : markText(s));
    const every = w.previewEveryS;
    const say = els.modal.querySelector<HTMLElement>(".loupe-say");
    if (say !== null)
      setText(
        say,
        training
          ? `This is the newest look. It gets sharper while it is made.${every === null ? "" : ` A new one comes about every ${String(Math.ceil(every))} s.`}`
          : [judgement?.say ?? "", weakerText(s)].join(" ").trim(),
      );
    const reasons = els.modal.querySelector<HTMLElement>(
      ".print-reasons[data-loupe]",
    );
    if (reasons !== null) fillReasons(reasons, judgement?.reasons ?? []);
    const numbers = els.modal.querySelector<HTMLElement>(".numbers");
    if (numbers !== null) {
      const m = whole?.metrics ?? null;
      const db = (v: number | null): string =>
        v === null ? "-" : `${v.toFixed(1)} dB`;
      const took = whole?.trainingS ?? null;
      const rows: [string, string][] =
        m === null
          ? [["Progress", `${Math.floor(runFraction(s) * 100)} %`]]
          : [
              ["Sharpness at the photos", db(m.atCameraDb)],
              ["Sharpness between them", db(m.heldOutDb)],
              ["Photos used", String(m.photosUsed)],
              [
                "Training time",
                took === null ? "-" : minutesText(took).replace("about ", ""),
              ],
            ];
      const html = rows
        .map(
          ([k, v]) => `<div><span>${esc(k)}</span><span>${esc(v)}</span></div>`,
        )
        .join("");
      if (numbers.innerHTML !== html) numbers.innerHTML = html;
    }
    const picture = sharpPicture(seen.id, seen.version);
    if (!drawn.has("loupe") || drawn.get("loupe") !== picture) {
      drawn.set("loupe", picture);
      const canvas = els.modal.querySelector("canvas");
      if (canvas !== null) paint(canvas, picture ?? undefined);
    }
  }

  /**
   * The picture a dialog shows of `version` of stretch `id`: its sharp copy
   * once decoded, the small picture until then or when there is none. Starts
   * the decode, and lets go of a copy that is not shown any more: of another
   * piece, or of an attempt that was replaced. A decode that lands after the dialog
   * moved on is closed at once; one that fails leaves the small picture.
   */
  function sharpPicture(
    id: string,
    version: VersionName,
  ): CanvasImageSource | null {
    const tables = tablesOf(version);
    const key = `${version}:${id}`;
    const blob =
      env.decode === undefined ? undefined : tables.sharpLooks.get(id);
    const old = sharp.get(key);
    if (old !== undefined && old.blob !== blob) {
      closePicture(old.picture ?? undefined);
      sharp.delete(key);
    }
    if (blob !== undefined && !sharp.has(key) && env.decode !== undefined) {
      const held = { blob, picture: null as CanvasImageSource | null };
      sharp.set(key, held);
      env.decode(blob).then(
        (decoded) => {
          if (sharp.get(key) !== held) {
            closePicture(decoded);
            return;
          }
          held.picture = decoded;
          render();
        },
        () => {
          // The small picture stays on show.
        },
      );
    }
    return sharp.get(key)?.picture ?? tables.previews.get(id) ?? null;
  }

  /* ----- the sharper version ----- */

  function renderCompare(s: TrainerPageState): void {
    // Where the first version is best of those that have two.
    const best = bestPiece(
      s.windows
        .filter((w) => w.sharper?.status === "ready")
        .map((w) => ({ ...w, sharper: null })),
    );
    if (!canChoose(s) || best === undefined) {
      closeModal();
      return;
    }
    const { id } = best;
    if (modalBuiltFor !== "compare") {
      modalBuiltFor = "compare";
      els.modal.dataset.wide = "compare";
      els.modal.innerHTML = `
        ${compareSliderHtml("First version", "Sharper")}
        <p class="hint hint--dim">Slide to compare. Both show the same view.</p>
        <div class="compare-links">
          <a class="btn btn--small" data-look="first" target="_blank" rel="noopener">Look at the first</a>
          <a class="btn btn--small" data-look="sharper" target="_blank" rel="noopener">Look at the sharper</a>
        </div>
        <h2 id="splat-modal-head">Which one do you keep?</h2>
        <p class="prose" data-ref="compareText"></p>
        <div class="modal-actions compare-actions">
          <button type="button" class="btn btn--accent" data-act="keepSharper" data-focus>Keep the sharper one</button>
          <button type="button" class="btn" data-act="keepFirst">Keep the first one</button>
          <button type="button" class="btn btn--quiet" data-act="close"></button>
        </div>`;
      els.veil.hidden = false;
      const slider = els.modal.querySelector<HTMLElement>(".compare");
      if (slider !== null) wireCompareSlider(slider);
      drawn.delete("compare:first");
      drawn.delete("compare:sharper");
      focusFirst();
      els.modal.scrollTop = 0;
    }
    const text = els.modal.querySelector<HTMLElement>(
      '[data-ref="compareText"]',
    );
    if (text !== null) setText(text, compareText(s));
    const later = els.modal.querySelector<HTMLElement>('[data-act="close"]');
    if (later !== null)
      setText(later, mustChoose(s) ? "Decide later" : "Close");
    for (const [version, side] of [
      ["first", "first"],
      ["sharper", "second"],
    ] as const) {
      const link = els.modal.querySelector<HTMLAnchorElement>(
        `[data-look="${version}"]`,
      );
      if (link !== null)
        showLook(
          link,
          tablesOf(version).splats.has(id) ? stretchNo(best) : undefined,
          version,
        );
      const picture = sharpPicture(id, version);
      const key = `compare:${version}`;
      if (drawn.has(key) && drawn.get(key) === picture) continue;
      drawn.set(key, picture);
      const canvas = els.modal.querySelector<HTMLCanvasElement>(
        `.compare canvas[data-side="${side}"]`,
      );
      if (canvas !== null) paintWhole(canvas, picture);
    }
  }

  /** Paints `picture` in its own shape, and gives the comparison that shape:
   *  a photo taken upright is not pressed into a wide frame. */
  function paintWhole(
    canvas: HTMLCanvasElement,
    picture: CanvasImageSource | null,
  ): void {
    const size = picture as { width?: unknown; height?: unknown } | null;
    const [w, h] = [Number(size?.width), Number(size?.height)];
    if (w > 0 && h > 0) {
      canvas.width = w;
      canvas.height = h;
      canvas.parentElement?.style.setProperty("--shape", String(w / h));
    }
    paint(canvas, picture ?? undefined);
  }

  /* ----- the whole page ----- */

  function render(): void {
    const s = store.getState();
    const phase = s.phase;
    els.drop.hidden = !(phase === "start" || phase === "reading");
    els.census.hidden = phase !== "census";
    els.refusal.hidden = phase !== "refused";
    const made = windowsInFile(s).length > 0;
    const halted = phase === "stopped" || (phase === "done" && !made);
    els.halt.hidden = !halted;
    els.result.hidden = !(phase === "training" || (phase === "done" && made));
    const sheetOn = phase === "census" || !els.result.hidden || halted;
    els.modeChip.hidden = s.trainer !== "practice" || phase === "refused";
    els.fileChip.hidden = !sheetOn;
    setText(els.fileChip, s.recording?.name ?? "");
    els.gpuChip.hidden = !sheetOn || s.gpu.status === "probing";
    const integrated = s.gpu.status === "integrated";
    setText(
      els.gpuChip,
      integrated ? "Built-in graphics (slow)" : "Graphics card ready",
    );
    setData(els.gpuChip, "tone", integrated ? "warn" : null);

    const logs = env.log;
    els.logBtn.hidden =
      logs === undefined || (phase === "start" && !logs.hasRun());
    els.lastLogBtn.hidden = (logs?.previous ?? null) === null;

    const reading = phase === "reading";
    els.chooseBtn.disabled = reading;
    setData(els.chooseBtn, "busy", reading ? "true" : null);
    els.readLine.hidden = !reading;
    setText(els.readLine, reading ? readText(s) : "");
    els.readBar.hidden = !reading;
    const read = s.read;
    const readValue =
      reading && read !== null && read.total > 0 ? read.done / read.total : 0;
    // Always with a value: a progress without one is indeterminate.
    const valueText = String(readValue);
    if (els.readBar.getAttribute("value") !== valueText)
      els.readBar.setAttribute("value", valueText);

    if (phase === "census") {
      const lead = censusLeadHtml(s);
      if (els.censusLead.innerHTML !== lead) els.censusLead.innerHTML = lead;
      const warn = integrated && !s.gpu.accepted;
      els.gpuWarn.hidden = !warn;
      els.startBtn.disabled = warn || s.gpu.status === "probing";
      const checking = s.gpu.recheck === "checking";
      els.gpuRecheck.disabled = checking;
      setData(els.gpuRecheck, "busy", checking ? "true" : null);
      if (checking) els.gpuRecheck.setAttribute("aria-busy", "true");
      else els.gpuRecheck.removeAttribute("aria-busy");
      setText(els.gpuRecheck, checking ? "Checking..." : "Check again");
      setText(
        els.gpuRecheckLine,
        s.gpu.recheck === "unchanged" && integrated
          ? "Still the built-in graphics."
          : "",
      );
    }

    if (phase === "refused") renderRefusal(s);
    else refusalBuiltFor = null;

    if (sheetOn) renderWay(s);
    // The picture is at the top; the button that began this may not be.
    const now = `${phase} ${String(s.sharpen.current !== null)} ${String(mustChoose(s))}`;
    if (scene !== "" && scene !== now && modal === null)
      (app as Partial<HTMLElement>).scrollIntoView?.({ block: "start" });
    scene = now;
    if (halted) renderHalt(s);
    if (els.result.hidden) drawn.delete("picture");
    else renderResult(s);
    renderBar(s);
    setText(els.heard, heardText(s));

    if (modal === "stop") renderStopModal(s);
    else if (modal === "stopSharper") renderStopSharperModal(s);
    else if (modal === "again") renderAgainModal(s);
    else if (modal === "save") {
      if (s.save.status === "saved") closeModal();
      else renderSaveModal(s);
    } else if (modal === "loupe") renderLoupe(s);
    else if (modal === "compare") renderCompare(s);
    settleFocus();
  }

  /* ----- wiring ----- */

  /** Copies `text`, saying on the button how it went. */
  function copy(
    button: HTMLButtonElement,
    text: string,
    done: string,
    failed: string,
  ): void {
    const clip = env.win.navigator.clipboard as Clipboard | undefined;
    void copyWithFeedback(
      button,
      text,
      clip === undefined ? undefined : (t) => clip.writeText(t),
      { busy: "Copying...", done, failed },
    );
  }

  on(els.chooseBtn, "click", () => els.fileInput.click());
  on(els.fileInput, "change", () => {
    const file = els.fileInput.files?.[0];
    els.fileInput.value = "";
    if (file !== undefined) controller.chooseRecording(file);
  });
  on(els.drop, "dragover", (e) => {
    e.preventDefault();
    els.drop.dataset.over = "true";
  });
  on(els.drop, "dragleave", () => delete els.drop.dataset.over);
  on(els.drop, "drop", (e) => {
    e.preventDefault();
    delete els.drop.dataset.over;
    const file = e.dataTransfer?.files[0];
    if (file !== undefined) controller.chooseRecording(file);
  });
  on(els.startBtn, "click", () => store.dispatch(A.trainingStarted()));
  on(els.otherBtn, "click", () => store.dispatch(A.anotherRecordingChosen()));
  on(els.gpuRecheck, "click", () => store.dispatch(A.recheckRequested()));
  on(els.gpuAnyway, "click", () => store.dispatch(A.integratedAccepted()));
  on(els.sharperBtn, "click", () => store.dispatch(A.sharperAsked()));
  for (const b of [els.compareBtn, els.compareAgainBtn])
    on(b, "click", () => openModal("compare"));
  for (const b of [els.missingBtn, els.retryBtn])
    on(b, "click", () => store.dispatch(A.missingAsked()));
  on(els.haltOther, "click", () => store.dispatch(A.anotherRecordingChosen()));
  on(els.againBtn, "click", () => {
    store.dispatch(A.trainAgainAsked());
    if (store.getState().askAgain) openModal("again");
  });
  on(els.lookLink, "click", () => store.dispatch(A.lookedAt()));
  on(els.lookBtn, "click", () => {
    store.dispatch(A.lookedAt());
    openModal("loupe");
  });
  on(els.stopBtn, "click", () => {
    if (store.getState().sharpen.current !== null) {
      openModal("stopSharper");
      return;
    }
    store.dispatch(A.stopAsked());
    if (store.getState().stopDialog !== null) openModal("stop");
  });
  on(els.continueBtn, "click", () => store.dispatch(A.continued()));
  const openSave = (): void => {
    // A running save is never reset; its dialog is already open.
    if (store.getState().save.status === "saving") return;
    store.dispatch(A.poorKept());
    store.dispatch(A.saveCancelled());
    openModal("save");
  };
  for (const b of [els.saveBtn, els.saveFirstBtn, els.haltSave])
    on(b, "click", openSave);
  on(els.frame, "click", () => openModal("loupe"));
  on(els.refusalActions, "click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>(
      "[data-refusal]",
    );
    if (b === null) return;
    if (b.dataset.refusal === "again") {
      store.dispatch(A.anotherRecordingChosen());
      return;
    }
    copy(b, env.win.location.href, "Link copied", "Could not copy the link");
  });
  const copyLog = (b: HTMLButtonElement, text: string): void =>
    copy(b, text, "Log copied", "Could not copy the log");
  on(els.logBtn, "click", () => copyLog(els.logBtn, env.log?.text() ?? ""));
  on(els.lastLogBtn, "click", () =>
    copyLog(els.lastLogBtn, env.log?.previous ?? ""),
  );
  on(els.modal, "click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-act]");
    const act = b?.dataset.act;
    if (b === null || act === undefined) return;
    const s = store.getState();
    if (act === "close") closeModal();
    else if (act === "stop") {
      const id = s.stopDialog;
      hideModal();
      if (id !== null) store.dispatch(A.stopConfirmed({ id }));
      render();
    } else if (act === "stopSharper") {
      hideModal();
      store.dispatch(A.sharperStopped());
      render();
    } else if (act === "again") {
      hideModal();
      store.dispatch(A.trainAgainConfirmed());
      render();
    } else if (act === "save") {
      // The save dialog is asked for here, in the click, before any await.
      const pick = pickSaveFile(
        env.win,
        packageFileName(s.recording?.name ?? ""),
        ZIP_FILE_TYPE,
      );
      void controller.save(pick);
    } else if (act === "keepFirst" || act === "keepSharper") {
      const version = act === "keepSharper" ? "sharper" : "first";
      hideModal();
      store.dispatch(A.versionChosen({ version }));
      render();
    }
  });
  on(els.veil, "click", (e) => {
    if (e.target === els.veil) closeModal();
  });
  on(doc as unknown as HTMLElement, "keydown", (e) => {
    if (e.key === "Escape" && modal !== null) closeModal();
  });

  const askBeforeLeaving = (e: BeforeUnloadEvent): void => {
    if (wouldBeLost(store.getState())) e.preventDefault();
  };
  env.win.addEventListener("beforeunload", askBeforeLeaving);

  const unsubscribe = store.subscribe(render);
  render();

  return {
    dispose() {
      releaseSharp();
      unsubscribe();
      env.win.removeEventListener("beforeunload", askBeforeLeaving);
      for (const off of disposers) off();
      root.textContent = "";
      root.classList.remove(PAGE_CLASS);
    },
  };
}
