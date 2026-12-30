/**
 * What lies over the splat viewer's picture, and the pages before and
 * instead of it: the line of the walk with its dot, the one main button, the
 * words, the card about a stretch, the cover, opening a file, and what is
 * said when something is wrong. It shows the store and reports taps.
 *
 * @see viewer-hud.ts.md
 */

import type { PackageStretch } from "../splat-view/splat-package-format.js";
import { noLineWords, sayOf } from "./viewer-say.js";
import {
  type FreeWay,
  hereOf,
  lookAt,
  type MainAction,
  mainActionOf,
  phaseOf,
  scaleOf,
  stripOf,
  type ViewerState,
} from "./viewer-slice.js";
import {
  longOf,
  reasonsOf,
  tipOf,
  type TroubleAction,
  type TroubleKind,
  TROUBLES,
  wordOf,
} from "./viewer-words.js";

const HUD_HTML = `
<div id="view" aria-hidden="true"></div>
<div id="edges" aria-hidden="true"></div>
<div id="ring" aria-hidden="true" hidden></div>
<div id="stick" aria-hidden="true" hidden><i></i></div>
<div id="glide" aria-hidden="true" hidden></div>

<div id="veil">
  <p id="veil-words" role="status"></p>
  <div id="veil-bar" aria-hidden="true"><span></span></div>
</div>

<main id="open" class="page">
  <h1>Walk it again</h1>
  <p>Open a walk you saved, and go along it once more.</p>
  <button class="main" id="choose" type="button">Open a saved walk</button>
  <p class="quiet" id="drop-hint">or drop the file anywhere here</p>
  <p class="quiet">Nothing saved yet? <a href="../">Make a splat</a></p>
</main>

<section id="trouble" class="page" role="alert" hidden>
  <p class="quiet" id="trouble-file"></p>
  <h1 id="trouble-title"></h1>
  <p id="trouble-text"></p>
  <button class="main" id="trouble-action" type="button"></button>
  <button class="text" id="trouble-other" type="button"></button>
</section>

<button id="free" type="button">Move freely</button>
<div id="ways" role="group" aria-label="Way to move" hidden>
  <button type="button" data-way="thumbs">Two thumbs</button>
  <button type="button" data-way="glide">One finger</button>
  <button type="button" data-way="turn">Turn it</button>
</div>

<div id="hud">
  <button class="main" id="act" type="button"></button>
  <p id="say" role="status"></p>
  <div id="foot">
    <div id="row">
      <button id="here" type="button" aria-expanded="false" aria-controls="card"></button>
      <p id="metres"><b></b><span></span></p>
    </div>
    <div id="line" role="slider" tabindex="0" aria-label="Where you are on the walk" aria-valuemin="0">
      <div id="stretches" aria-hidden="true"></div>
      <div id="dot" aria-hidden="true"></div>
    </div>
  </div>
</div>

<section id="card" aria-label="About this place" hidden>
  <button id="card-close" type="button" aria-label="Close">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" /></svg>
  </button>
  <h2 id="card-title"></h2>
  <p id="card-long"></p>
  <p id="card-why"></p>
  <p id="card-tip"></p>
  <details>
    <summary>Numbers</summary>
    <dl id="card-numbers"></dl>
  </details>
  <p class="quiet" id="card-line"></p>
  <button class="text" id="card-other" type="button">Open another walk</button>
</section>

<div id="drop" hidden><p>Drop it to open it</p></div>
<input id="file" type="file" accept=".zip,application/zip" hidden />
<button id="log" type="button" hidden>Copy log</button>`;

const ACTION_WORDS: Readonly<Record<MainAction, string>> = {
  walk: "Walk",
  ahead: "Look ahead",
  cross: "Go on after the gap",
  start: "Back to the start",
  whole: "See all of it",
  next: "Next stretch",
  back: "Back to the walk",
};

const PLAY =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13l11-6.5z" /></svg>';
const UP =
  '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4" /></svg>';

export interface HudEvents {
  readonly choose: () => void;
  readonly file: (file: File) => void;
  /** A button on the trouble page. */
  readonly troubleAction: (does: TroubleAction) => void;
  readonly mainAction: () => void;
  /** Off the walk. */
  readonly free: () => void;
  readonly way: (way: FreeWay) => void;
  readonly card: (shown: boolean) => void;
  readonly copyLog: (button: HTMLButtonElement) => void;
}

/** What the page knows beside the store. */
export interface HudMoment {
  readonly touch: boolean;
  /** Nothing has moved for a moment. */
  readonly quiet: boolean;
  /** A hand is on the picture or the line. */
  readonly busy: boolean;
  readonly dragged: boolean;
  /** Where the camera is; if absent, where the person wants to be. */
  readonly atM?: number;
}

const db = (x: number | null): string =>
  x === null ? "not measured" : `${x.toFixed(1)} dB`;

const numbersOf = (s: PackageStretch): [string, string][] => [
  ["Photos", String(s.photos)],
  ["Times trained", String(s.attempts)],
  ["Match with its own photos", db(s.atCameraDb)],
  ["Match with photos it never saw", db(s.heldOutDb)],
];

/** What a walk of one piece is called: its number would say nothing. */
const WHOLE = "Your walk";
const isWhole = (s: ViewerState): boolean => s.stretches.length === 1;

/** The state as of where the camera is. */
const seenFrom = (s: ViewerState, atM: number): ViewerState =>
  atM === s.atM ? s : { ...s, atM };

export function mountHud(root: HTMLElement, events: HudEvents) {
  const doc = root.ownerDocument;
  root.innerHTML = HUD_HTML;
  const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const found = root.querySelector<T>(`#${id}`);
    if (found === null) throw new Error(`splat viewer: no #${id}`);
    return found;
  };
  const text = (id: string, words: string): void => {
    const target = el(id);
    if (target.textContent !== words) target.textContent = words;
  };
  /** An element of this kind with text in it, never markup. */
  const made = (tag: string, words: string): HTMLElement => {
    const node = doc.createElement(tag);
    node.textContent = words;
    return node;
  };

  el("choose").addEventListener("click", events.choose);
  el("card-other").addEventListener("click", events.choose);
  const input = el<HTMLInputElement>("file");
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    // The same file can be chosen again.
    input.value = "";
    if (file !== undefined) events.file(file);
  });
  let shownTrouble: TroubleKind | null = null;
  for (const which of ["action", "other"] as const) {
    el(`trouble-${which}`).addEventListener("click", () => {
      const does = shownTrouble && TROUBLES[shownTrouble][which]?.does;
      if (does) events.troubleAction(does);
    });
  }
  el("act").addEventListener("click", events.mainAction);
  el("free").addEventListener("click", events.free);
  const ways = [...root.querySelectorAll<HTMLElement>("#ways button")];
  for (const button of ways) {
    button.addEventListener("click", () =>
      events.way(button.dataset.way as FreeWay),
    );
  }
  el("here").addEventListener("click", () =>
    events.card(Boolean(el("card").hidden)),
  );
  el("card-close").addEventListener("click", () => events.card(false));
  const log = el<HTMLButtonElement>("log");
  log.addEventListener("click", () => events.copyLog(log));

  const number = (s: ViewerState): string => {
    const here = hereOf(s);
    const last = Math.max(0, ...s.stretches.map((x) => x.number));
    return here === undefined
      ? ""
      : isWhole(s)
        ? WHOLE
        : `Stretch ${String(here.number)} of ${String(last)}`;
  };

  function renderTrouble(s: ViewerState): void {
    const kind = s.trouble;
    el("trouble").hidden = kind === null;
    if (kind === shownTrouble) return;
    shownTrouble = kind;
    if (kind === null) return;
    const words = TROUBLES[kind];
    text("trouble-file", s.fileName);
    text("trouble-title", words.title);
    text("trouble-text", words.text);
    for (const which of ["action", "other"] as const) {
      const button = words[which];
      el(`trouble-${which}`).hidden = !button;
      text(`trouble-${which}`, button?.label ?? "");
    }
  }

  /** The line falls apart as the stretch does: whole, dashed, dotted. So the
   *  verdict does not rest on colour alone. */
  let strip = "";
  function renderStrip(s: ViewerState): void {
    const parts = stripOf(s);
    const key = JSON.stringify(parts);
    if (key === strip) return;
    strip = key;
    const { fromM, lengthM } = scaleOf(s);
    const share = (metres: number): string =>
      `${String((metres / lengthM) * 100)}%`;
    el("stretches").replaceChildren(
      ...parts.map((part) => {
        const node = doc.createElement("div");
        node.className = "stretch";
        node.dataset.look = part.look;
        node.dataset.state = part.status;
        node.style.setProperty("--from", share(part.fromM - fromM));
        node.style.setProperty("--long", share(part.toM - part.fromM));
        return node;
      }),
    );
  }

  let cardOf = "";
  function renderCard(s: ViewerState): void {
    const card = el("card");
    const here = hereOf(s);
    const open = s.card && here !== undefined;
    if (card.hidden === open) {
      card.hidden = !open;
      el("here").setAttribute("aria-expanded", String(open));
      const within = card.contains(doc.activeElement);
      if (open) el("card-close").focus({ preventScroll: true });
      else if (within) el("here").focus({ preventScroll: true });
    }
    if (!open) return;
    const key = `${String(s.view.file?.id)}:${String(here.number)}`;
    if (key === cardOf) return;
    cardOf = key;
    const from = s.stretches[0]?.fromM ?? 0;
    const metre = (m: number): string => String(Math.round(m - from));
    text(
      "card-title",
      `${isWhole(s) ? WHOLE : `Stretch ${String(here.number)}`}: ${metre(here.fromM)} to ${metre(here.toM)} m`,
    );
    text("card-long", longOf(lookAt(s, here), isWhole(s)));
    const why = reasonsOf(here);
    text("card-why", why === "" ? "" : `Why: ${why}.`);
    text("card-tip", tipOf(here));
    text("card-line", noLineWords(s));
    el("card-numbers").replaceChildren(
      ...numbersOf(here).flatMap(([name, value]) => [
        made("dt", name),
        made("dd", value),
      ]),
    );
  }

  function renderHere(s: ViewerState): void {
    const here = hereOf(s);
    if (here === undefined) return;
    const look = lookAt(s, here);
    const words = `${number(s)}: ${wordOf(look).toLowerCase()}`;
    const button = el("here");
    if (button.dataset.words === words) return;
    button.dataset.words = words;
    button.dataset.look = look;
    button.innerHTML = `<i></i><span></span>${UP}`;
    const span = button.querySelector("span");
    if (span !== null) span.textContent = words;
  }

  function renderFree({ free }: ViewerState): void {
    const way = free?.way ?? "";
    if (root.dataset.free === way) return;
    root.dataset.free = way;
    const asked = doc.activeElement === el("free");
    el("free").hidden = free !== null;
    el("ways").hidden = free === null;
    for (const button of ways) {
      const chosen = button.dataset.way === way;
      button.setAttribute("aria-pressed", String(chosen));
      if (chosen && asked) button.focus({ preventScroll: true });
    }
  }

  function renderAction(s: ViewerState, moment: HudMoment): void {
    const action = mainActionOf(s);
    const shown =
      action !== null &&
      phaseOf(s) === "view" &&
      // Off the walk the way back is there at any time.
      (s.free !== null || (moment.quiet && !moment.busy)) &&
      !s.walking &&
      s.leap === null &&
      !s.card;
    const button = el("act");
    button.classList.toggle("away", !shown);
    if (!shown || button.dataset.action === action) return;
    button.dataset.action = action;
    button.innerHTML = `${action === "walk" ? PLAY : ""}<span></span>`;
    const span = button.querySelector("span");
    if (span !== null) span.textContent = ACTION_WORDS[action];
  }

  function renderCoverWords(s: ViewerState): void {
    const here = hereOf(s);
    const status = s.view.stretches.find(
      (x) => x.number === here?.number,
    )?.status;
    const phase = phaseOf(s);
    // Behind a cover that is there for a moment only, words would flicker.
    const waits =
      phase === "opening" || (s.leap?.there === true && status !== "loaded");
    el("veil").dataset.waits = String(waits);
    if (!waits) return;
    text(
      "veil-words",
      s.view.file?.status === "open"
        ? `Opening ${number(s).toLowerCase()}`
        : "Opening your walk",
    );
  }

  return {
    view: el("view"),
    line: el("line"),
    track: el("stretches"),
    ring: el("ring"),
    stick: el("stick"),
    glide: el("glide"),
    /** Opens the browser's file dialog; inside a click only. */
    pick: () => input.click(),
    /** A file is held over the page. */
    over: (over: boolean) => {
      el("drop").hidden = !over;
    },
    /** The button that copies the log is offered. */
    offerLog: (offered: boolean) => {
      log.hidden = !offered;
    },
    render: (s: ViewerState, moment: HudMoment) => {
      // Words about the place are about what is in the picture. The camera
      // may still be on its way to where the person wants to be, which is
      // what the action starts from.
      const inPicture = seenFrom(s, moment.atM ?? s.atM);
      root.dataset.phase = phaseOf(s);
      root.classList.toggle("moving", !moment.quiet);
      root.classList.toggle("scrubbing", moment.dragged);
      renderTrouble(s);
      renderCoverWords(s);
      renderStrip(s);
      renderHere(inPicture);
      renderCard(inPicture);
      renderFree(s);
      renderAction(s, moment);
      text("say", sayOf(inPicture, moment));
    },
    /** Where the camera is, on the line and in metres. */
    place: (s: ViewerState, atM: number) => {
      const { fromM, lengthM: length } = scaleOf(s);
      const share = Math.min(1, Math.max(0, (atM - fromM) / length));
      const line = el("line");
      const all = String(Math.round(length));
      line.setAttribute("aria-valuemax", all);
      const metre = String(Math.round(share * length));
      line.setAttribute("aria-valuenow", metre);
      const inPicture = seenFrom(s, atM);
      const here = hereOf(inPicture);
      const look = here === undefined ? "" : wordOf(lookAt(s, here));
      const walked = s.pieces !== null;
      const words = `${metre} m of ${all} m`;
      line.setAttribute(
        "aria-valuetext",
        [...(walked ? [words] : []), number(inPicture), look].join(", "),
      );
      const dot = el("dot");
      dot.hidden = !walked;
      dot.style.left = `calc(${String(share * 100)}% - ${String(share * 18)}px)`;
      text("metres b", walked ? `${metre} m ` : "");
      text("metres span", walked ? `of ${all} m` : `${all} m`);
    },
    /** How far the cover is closed, 0 to 1. */
    cover: (closed: number) => {
      el("veil").style.opacity = closed.toFixed(3);
    },
    /** How soft the rim of the picture is, 0 to 1: less rushes past at the
     *  rim of the eye while the view moves. */
    edges: (soft: number) => {
      el("edges").style.opacity = soft.toFixed(3);
    },
  };
}

export type Hud = ReturnType<typeof mountHud>;
