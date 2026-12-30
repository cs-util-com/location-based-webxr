/**
 * The character maker page (`characters.html`): the library of characters
 * on this device, and the six steps that make one from a picture an image
 * AI drew. Wiring only; the rules live in the modules it imports, each
 * with its own tests, and the page as a whole is covered end to end.
 *
 * @see maker-main.ts.md
 */

import "./maker.css";

import { escapeHtml as esc } from "gps-plus-slam-app-framework/utils/escape-html";
import { guardSlidersIn } from "gps-plus-slam-app-framework/utils/slider-scroll-guard";
import { createToast } from "gps-plus-slam-app-framework/utils/toast-core";

import {
  exchangeBytes,
  exchangeFileName,
  isCharacterFile,
} from "./character-exchange.js";
import { createImportFlow, IMPORT_MAX_BYTES } from "./character-import.js";
import {
  actionSizes,
  type CharacterAction,
  type CharacterLibrary,
  createCharacterLibrary,
} from "./character-library.js";
import { type CharacterRecord, POSE_NAMES } from "./character-record.js";
import { stackRows } from "./character-rows.js";
import { cropThumb, whenMade } from "./character-thumb.js";
import { CutFailed, createCutClient } from "./cut-client.js";
import { bottomToSave, LOWER_LABELS } from "./maker-bottom.js";
import {
  CUT_SLIDERS,
  type CutSliderKey,
  cutSettingsFor,
  hasDraft,
  MAKER_STEPS,
  type MakerDraft,
  nextLabel,
  reachable,
  stepInfo,
} from "./maker-draft.js";
import {
  type Backdrop,
  BACKDROPS,
  beckonIndex,
  canvasOf,
  createAnimSet,
  drawFeet,
  drawFigure,
  pngOf,
  talkIndex,
} from "./maker-preview.js";
import {
  IDEAS,
  PROMPT_BODY,
  PROMPT_EMPTY,
  PROMPT_HEAD,
  promptText,
} from "./maker-prompt.js";
import {
  asksForPictureAgain,
  createMakerStore,
  hasCut,
  isCutting,
  isSaving,
  makerActions as A,
} from "./maker-slice.js";
import { sleep } from "../sleep.js";
import { busy, offerUndo } from "./maker-ui.js";
import { LibraryUnavailable, opfsLibraryStore } from "./opfs-library-store.js";
import type { RgbaImage } from "./rgba-image.js";
import { composeSheet } from "./sheet-align.js";
import { spawnCutWorker } from "./spawn-cut-worker.js";
import {
  CUT_PHASES,
  type PhaseState,
  type SheetAnalysis,
} from "./sheet-analyze.js";
import type { FrameCheck } from "./sheet-check.js";
import { startErrorReporting } from "gps-plus-slam-app-framework/utils/sentry-options";

// Error reporting starts in this module's first statement (production builds
// only; the sentry-test page flag sends one harmless test report). ES imports
// run first, so an error thrown while an imported module loads is not
// reported. What a report may carry: the framework's utils/sentry-options.ts.md.
startErrorReporting({
  app: "tour-viewer",
  prod: import.meta.env.PROD,
});

// ------------------------------------------------------------ page handles

function $<T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`the page has no ${sel}`);
  return el;
}
const $$ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
): T[] => Array.from(root.querySelectorAll<T>(sel));

const EMBEDDED = new URLSearchParams(location.search).get("in") === "editor";
const DRAFT_KEY = "characters:maker-draft";
const ERROR_LINGER_MS = 9000;

const toastLine = createToast($("#toasts"));
function toast(message: string, error = false): void {
  toastLine.show(
    message,
    error ? { className: "toast err", lingerMs: ERROR_LINGER_MS } : {},
  );
}
const undoBox = $("#undoBox");

// ------------------------------------------------------------ state

function storedDraft(): unknown {
  try {
    const text = localStorage.getItem(DRAFT_KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null; // private mode, or a broken entry: start fresh
  }
}
const stored = storedDraft();
// The draft, the step and the cut status live in the store (maker-slice.ts);
// its listener keeps the draft in local storage.
const makerStore = createMakerStore({
  stored,
  save: (d) => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      // private mode: the page works without memory
    }
  },
});
const page = () => makerStore.getState().characterMaker;
/** The draft as the store holds it now: read it again after a dispatch. */
const draft = (): MakerDraft => page().draft;

/**
 * The cut picture: canvases and pixel data, kept beside the store. The
 * store's cut status is `ready` exactly while this holds a cut, so every
 * place that sets it dispatches too.
 */
interface CutResult {
  readonly raw: readonly RgbaImage[];
  readonly rawSteady: readonly RgbaImage[];
  readonly frames: HTMLCanvasElement[];
  readonly steady: HTMLCanvasElement[];
  readonly check: FrameCheck;
  readonly bottom?: NonNullable<SheetAnalysis["bottom"]> & {
    readonly pictures: HTMLCanvasElement[];
  };
  readonly actions?: {
    readonly pictures: HTMLCanvasElement[];
    readonly sizes: readonly number[];
  };
}
let R: CutResult | null = null;
const justMade = new Set<string>();

const chosenFrames = (): HTMLCanvasElement[] | null =>
  R ? (draft().choice === "steady" ? R.steady : R.frames) : null;
const chosenRaw = (): readonly RgbaImage[] | null =>
  R ? (draft().choice === "steady" ? R.rawSteady : R.raw) : null;

// ------------------------------------------------------------ services

const cutClient = createCutClient(spawnCutWorker);

let libraryPromise: Promise<CharacterLibrary> | null = null;
function library(): Promise<CharacterLibrary> {
  libraryPromise ??= opfsLibraryStore().then((store) =>
    createCharacterLibrary(store),
  );
  libraryPromise.catch(() => {
    libraryPromise = null;
  });
  return libraryPromise;
}
const reason = (e: unknown): string =>
  e instanceof LibraryUnavailable || e instanceof Error ? e.message : String(e);

// ------------------------------------------------------------ views

function setView(v: "home" | "steps"): void {
  // The library's name question goes with the library view.
  if (v !== "home") importFlow.cancel();
  document.body.dataset.view = v;
  $("#title").textContent =
    v === "home" ? "Your characters" : "Make a character";
  if (v === "home") void renderHome();
  else render();
  $("#body").scrollTop = 0;
}
$("#toHome").addEventListener("click", () => setView("home"));
if (!EMBEDDED) $("#toEditor").hidden = false;
$("#homeLead").textContent = EMBEDDED
  ? "Characters you make here are kept on this device. When you go back to your tour, you can add them there."
  : "Make guide characters with an image AI, as many as you like. They are kept on this device, and the tour editor on this device finds them by itself.";

// ------------------------------------------------------------ the library list

const thumbs = new Map<string, string>();

async function thumbUrl(lib: CharacterLibrary, id: string): Promise<string> {
  const known = thumbs.get(id);
  if (known !== undefined) return known;
  let url = "";
  try {
    url = await cropThumb((await lib.files(id)).image);
  } catch {
    // no thumbnail: the list shows the name only
  }
  thumbs.set(id, url);
  return url;
}

let homeSeq = 0;
async function renderHome(): Promise<void> {
  const seq = ++homeSeq;
  $("#libCount").textContent = "Reading this device...";
  renderDraftRow();
  let lib: CharacterLibrary;
  let listing;
  try {
    lib = await library();
    listing = await lib.list();
  } catch (e) {
    $("#libCount").textContent = "";
    toast(
      `The characters on this device could not be read: ${reason(e)}`,
      true,
    );
    return;
  }
  if (seq !== homeSeq) return;
  const { entries, interrupted } = listing;
  $("#libCount").textContent =
    entries.length === 1 ? "1 character" : `${entries.length} characters`;
  const rows = await Promise.all(entries.map((e) => entryRow(lib, e)));
  if (seq !== homeSeq) return;
  const ul = $("#libList");
  ul.replaceChildren(...rows);
  if (!entries.length) {
    ul.innerHTML =
      '<li class="empty-line" style="display:block">No characters on this device yet. Make one, or import a character file.</li>';
  }
  const ip = $("#interrupted");
  ip.hidden = !interrupted;
  if (interrupted) {
    ip.innerHTML = `${interrupted === 1 ? "One save" : `${interrupted} saves`} did not finish, probably because the page closed too early. ${interrupted === 1 ? "It is" : "They are"} not shown, and tidied up the next time you save. <button class="link small" type="button" id="tidyBtn">Tidy up now</button>`;
    const tidy = $<HTMLButtonElement>("#tidyBtn");
    tidy.addEventListener(
      "click",
      () =>
        void busy(tidy, "Tidying up...", async () => {
          try {
            await lib.tidy();
            toast("Tidied up");
          } catch (e) {
            toast(`Tidying up did not work: ${reason(e)}`, true);
          }
        }).then(() => renderHome()),
    );
  }
}

function renderDraftRow(): void {
  const dr = $("#draftRow");
  dr.hidden = !hasDraft(draft());
  if (!hasDraft(draft())) return;
  const t = draft().desc.trim();
  const said = t
    ? `&ldquo;${esc(t.length > 60 ? `${t.slice(0, 58)}...` : t)}&rdquo; - `
    : "";
  // Discard waits while the draft is saved: an Undo of it would bring back
  // a draft the library saved without marking it, and save it twice. The
  // row says why the button is greyed.
  const waiting = isSaving(page());
  const discardState = waiting
    ? 'disabled title="Discard waits until the character is saved"'
    : "";
  const savingWord = waiting
    ? '<span class="small dim" data-saving>Saving...</span>'
    : "";
  dr.innerHTML = `<div><b>Unfinished character</b><p class="small dim">${said}you stopped at step ${draft().step + 1} of 6: ${esc((MAKER_STEPS[draft().step] ?? "").toLowerCase())}.</p></div><div class="row">${savingWord}<button class="btn primary small" type="button" data-continue>Continue</button><button class="btn small" type="button" data-discard ${discardState}>Discard</button></div>`;
  $("[data-continue]", dr).addEventListener("click", () => setView("steps"));
  $("[data-discard]", dr).addEventListener("click", () => {
    const before = draft();
    const beforeR = R;
    startAnother();
    void renderHome();
    offerUndo(undoBox, "Unfinished character discarded", () => {
      restore(before, beforeR);
      void renderHome();
    });
  });
}

async function entryRow(
  lib: CharacterLibrary,
  e: CharacterRecord,
): Promise<HTMLLIElement> {
  const li = document.createElement("li");
  li.dataset.id = e.libraryId;
  const fresh = justMade.has(e.libraryId);
  if (fresh) li.classList.add("fresh");
  const state = fresh
    ? '<span class="state info">Just made</span>'
    : e.autoName
      ? '<span class="state warn">No name yet</span>'
      : '<span class="state">Ready</span>';
  const thumb = await thumbUrl(lib, e.libraryId);
  li.innerHTML = `<img class="thumb" alt="" ${thumb ? `src="${thumb}"` : ""} />
    <div class="who"><b>${esc(e.name)}</b><span class="meta">${state}<span>${esc(whenMade(e.createdAtIso))}</span></span></div>
    <div class="acts"><button class="btn small" type="button" data-act="rename">${e.autoName ? "Give it a name" : "Rename"}</button><button class="btn small" type="button" data-act="file">Save as file</button><button class="btn small danger" type="button" data-act="delete">Delete</button></div>
    <div class="slot wide" data-slot hidden></div>`;
  const slot = $("[data-slot]", li);
  $('[data-act="rename"]', li).addEventListener("click", () => {
    slot.hidden = false;
    slot.innerHTML = `<label class="field">New name<input type="text" maxlength="40" value="${esc(e.autoName ? "" : e.name)}" placeholder="For example: Ranger Rita" /></label><p class="field-msg" hidden></p><div class="row"><button class="btn primary small" type="button" data-ok>Save the name</button><button class="btn small" type="button" data-no>Cancel</button></div>`;
    const input = $<HTMLInputElement>("input", slot);
    input.focus();
    const ok = $<HTMLButtonElement>("[data-ok]", slot);
    const submit = (): void =>
      void busy(ok, "Saving...", async () => {
        try {
          const rec = await lib.rename(e.libraryId, input.value);
          toast(`Renamed: ${rec.name}`);
          void renderHome();
        } catch (err) {
          const m = $(".field-msg", slot);
          m.textContent = reason(err);
          m.hidden = false;
        }
      });
    ok.addEventListener("click", submit);
    input.addEventListener("keydown", (k) => {
      if (k.key === "Enter") submit();
    });
    $("[data-no]", slot).addEventListener("click", () => (slot.hidden = true));
  });
  $('[data-act="delete"]', li).addEventListener("click", () => {
    slot.hidden = false;
    slot.innerHTML = `<p><b>Delete ${esc(e.name)} from this device?</b> Tours that already have ${esc(e.name)} keep their own copy.</p><div class="row"><button class="btn danger primary small" type="button" data-ok>Delete</button><button class="btn small" type="button" data-no>Keep it</button></div>`;
    const ok = $<HTMLButtonElement>("[data-ok]", slot);
    ok.addEventListener(
      "click",
      () =>
        void busy(ok, "Deleting...", async () => {
          try {
            await lib.remove(e.libraryId);
            thumbs.delete(e.libraryId);
            toast(`${e.name} deleted from this device`);
            void renderHome();
          } catch (err) {
            toast(`Deleting did not work: ${reason(err)}`, true);
          }
        }),
    );
    $("[data-no]", slot).addEventListener("click", () => (slot.hidden = true));
  });
  const fileBtn = $<HTMLButtonElement>('[data-act="file"]', li);
  fileBtn.addEventListener(
    "click",
    () =>
      void busy(fileBtn, "Making the file...", async () => {
        try {
          const { how, isRowLost } = await giveFile(lib, e.libraryId);
          if (how === "cancelled") return;
          if (isRowLost) {
            toast(
              `Only the upper four poses of ${e.name} are in the file: its lower row is missing on this device.`,
              true,
            );
            return;
          }
          toast(
            `${e.name} saved as a file. Send it as a file, not as a photo, so it keeps its see-through background.`,
          );
        } catch (err) {
          toast(`The file could not be made: ${reason(err)}`, true);
        }
      }),
  );
  return li;
}

/** The exchange file: shared on a phone when the browser can, else downloaded. */
async function giveFile(
  lib: CharacterLibrary,
  id: string,
): Promise<{ how: "shared" | "saved" | "cancelled"; isRowLost: boolean }> {
  const { record, frames, bottom } = await lib.files(id);
  const isRowLost = record.bottomRow !== undefined && !bottom;
  const actions: (CharacterAction | null)[] = [];
  for (const i of (record.actions ?? []).keys()) {
    actions.push(await lib.action(id, i));
  }
  // The record of the file tells of those that are there.
  const { actions: _told, ...told } = record;
  const drawn = actionSizes(actions);
  const picture =
    bottom || drawn.actions
      ? await stackRows(frames, bottom?.picture, drawn.actions && actions)
      : frames;
  const bytes = exchangeBytes(new Uint8Array(await picture.arrayBuffer()), {
    ...told,
    ...drawn,
  });
  const file = new File([bytes as BlobPart], exchangeFileName(record.name), {
    type: "image/png",
  });
  if (
    matchMedia("(pointer: coarse)").matches &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file] });
      return { how: "shared", isRowLost };
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError")
        return { how: "cancelled", isRowLost };
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return { how: "saved", isRowLost };
}

$("#makeBtn").addEventListener("click", () => {
  if (draft().savedId) startAnother();
  setView("steps");
});
const importBtn = $<HTMLButtonElement>("#importBtn");
const impFile = $<HTMLInputElement>("#impFile");
importBtn.addEventListener("click", () => impFile.click());
impFile.addEventListener("change", () => {
  const f = impFile.files?.[0];
  impFile.value = "";
  if (f) void importIntoLibrary(f);
});

const importFlow = createImportFlow({
  errBox: $("#homeErr"),
  askBox: $("#homeAsk"),
  chooseAgain: () => impFile.click(),
  toast,
  during: (phase, work) =>
    busy(
      importBtn,
      phase === "reading" ? "Reading the file..." : "Waiting for a name...",
      work,
    ),
});

async function importIntoLibrary(file: File): Promise<void> {
  const r = await importFlow(file);
  if (!r) return;
  await busy(importBtn, "Saving to this device...", async () => {
    try {
      const rec = await (
        await library()
      ).save({
        name: r.name,
        steady: r.steady,
        describedAs: r.describedAs,
        frames: r.framesBlob,
        image: r.imageBlob,
        ...(r.bottom && { bottom: r.bottom }),
        ...(r.actions && { actions: r.actions }),
      });
      justMade.add(rec.libraryId);
      toast(`Imported ${rec.name} onto this device${r.note && `. ${r.note}`}`);
    } catch (e) {
      toast(`Saving did not work: ${reason(e)}`, true);
    }
  });
  void renderHome();
}

// ------------------------------------------------------------ the prompt

function promptHtml(): string {
  const t = draft().desc.trim();
  return (
    esc(PROMPT_HEAD) +
    (t
      ? `<mark>${esc(t)}</mark>`
      : `<mark class="empty">${esc(PROMPT_EMPTY)}</mark>`) +
    esc(PROMPT_BODY)
  );
}

// ------------------------------------------------------------ previews

type Draw = (
  c: HTMLCanvasElement,
  f: HTMLCanvasElement | null,
  g: Backdrop,
) => void;
interface Anim {
  readonly canvas: HTMLCanvasElement;
  readonly kind: "talk" | "beckon";
  readonly frames: () => HTMLCanvasElement[] | null;
  readonly draw: Draw;
  key: string;
}
/** By the canvas's id: a preview drawn again replaces its animation. */
const anims = createAnimSet<Anim>();
function anim(
  canvas: HTMLCanvasElement,
  kind: Anim["kind"],
  frames: Anim["frames"],
  draw: Draw = drawFigure,
): void {
  anims.put(canvas.id, { canvas, kind, frames, draw, key: "" });
}
function loop(t: number): void {
  for (const a of anims.all()) {
    if (!a.canvas.isConnected || a.canvas.offsetParent === null) continue;
    const fr = a.frames();
    if (!fr) continue;
    const idx = a.kind === "talk" ? talkIndex(t) : beckonIndex(t);
    const key = `${idx}|${draft().ground}|${page().version}`;
    if (key === a.key) continue;
    a.key = key;
    a.draw(a.canvas, fr[idx] ?? null, draft().ground);
  }
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------ stepper

function renderSteps(): void {
  const S = draft();
  const cut = hasCut(page());
  const ol = $("#steps");
  ol.replaceChildren();
  MAKER_STEPS.forEach((label, i) => {
    const info = stepInfo(S, i, cut);
    const li = document.createElement("li");
    li.dataset.state = info.state;
    if (i === S.step) li.classList.add("current");
    const mark =
      info.state === "done" && i !== S.step
        ? "&#10003;"
        : info.state === "failed"
          ? "!"
          : String(i + 1);
    li.innerHTML = `<button type="button" ${reachable(S, i, cut) ? "" : "disabled"} aria-current="${i === S.step ? "step" : "false"}" aria-label="Step ${i + 1}: ${esc(label)}. ${esc(info.sub)}"><span class="dot">${mark}</span><span class="txt"><span class="lbl">${esc(label)}</span><span class="sub">${esc(info.sub)}</span></span></button>`;
    $("button", li).addEventListener("click", () => go(i));
    ol.append(li);
  });
  const cur = stepInfo(S, S.step, cut);
  $("#where").innerHTML =
    `Step ${S.step + 1} of 6: <b>${esc(MAKER_STEPS[S.step] ?? "")}</b>` +
    (cur.state === "failed"
      ? ` <span class="fail">- ${esc(cur.sub)}</span>`
      : "");
}
const landscape = matchMedia("(max-height: 520px)");
function placeRail(): void {
  if (landscape.matches) $("#railSlot").append($("#rail"));
  else $("#app").insertBefore($("#rail"), $("#where"));
}
landscape.addEventListener("change", placeRail);

// ------------------------------------------------------------ navigation

/** A tap on a step: an open one is shown (the current one again, from the top). */
function go(i: number): void {
  if (!reachable(draft(), i, hasCut(page()))) return;
  makerStore.dispatch(A.went(i));
  showStep();
}
/** Next, or back from the image AI: opens step `i`, then shows it. */
function reach(i: number): void {
  makerStore.dispatch(A.reached(i));
  showStep();
}
function showStep(): void {
  if (document.body.dataset.view !== "steps") setView("steps");
  else render();
  $("#body").scrollTop = 0;
}
const backBtn = $<HTMLButtonElement>("#backBtn");
const nextBtn = $<HTMLButtonElement>("#nextBtn");
function render(): void {
  const S = draft();
  const cutting = isCutting(page());
  renderSteps();
  for (const p of $$("[data-panel]"))
    p.hidden = Number(p.dataset.panel) !== S.step;
  renderGreet();
  // The box shows the draft's text: a new start or an Undo changes it.
  if (desc.value !== S.desc) desc.value = S.desc;
  backBtn.hidden = S.step === 0 || (S.step === 5 && !!S.savedId);
  if (S.step === 1) {
    $("#prompt").innerHTML = promptHtml();
    renderCopy();
  }
  if (S.step === 3) {
    $<HTMLButtonElement>("#pickBtn").disabled = cutting;
    $<HTMLButtonElement>("#pasteBtn").disabled = cutting;
  }
  if (S.step === 4) renderCheck();
  if (S.step === 5) renderSave();
  if (nextBtn.getAttribute("aria-busy") !== "true") {
    const next = nextLabel(S, hasCut(page()), cutting);
    nextBtn.textContent = next.label;
    nextBtn.disabled = next.disabled;
  }
}
backBtn.addEventListener("click", () => go(Math.max(0, draft().step - 1)));
nextBtn.addEventListener("click", () => {
  const S = draft();
  if (S.step === 0) {
    if (S.desc.trim().length < 3) {
      $("#descMsg").hidden = false;
      $("#desc").focus();
      return;
    }
    reach(1);
  } else if (S.step === 1) reach(2);
  else if (S.step === 2) reach(3);
  else if (S.step === 3) {
    if (hasCut(page()) && !S.failure) go(4);
    else picFile.click();
  } else if (S.step === 4) go(5);
  else if (S.savedId) {
    startAnother();
    render();
  } else void save();
});
for (const b of $$("[data-go]"))
  b.addEventListener("click", () => go(Number(b.dataset.go)));

let greetHtml = "";
function greet(html: string): void {
  greetHtml = html;
  renderGreet();
}
function renderGreet(): void {
  for (const g of $$("[data-greet]")) {
    const panel = g.closest<HTMLElement>("[data-panel]");
    const show =
      greetHtml !== "" && Number(panel?.dataset.panel) === draft().step;
    g.hidden = !show;
    if (show) {
      g.innerHTML = `<p>${greetHtml}</p><button class="x" type="button" aria-label="Dismiss">&times;</button>`;
      $(".x", g).addEventListener("click", () => greet(""));
    }
  }
}

// ------------------------------------------------------------ steps 1 and 2

const desc = $<HTMLTextAreaElement>("#desc");
for (const t of IDEAS) {
  const b = document.createElement("button");
  b.className = "chip";
  b.type = "button";
  b.textContent = t;
  b.addEventListener("click", () => {
    desc.value = t;
    onDesc();
  });
  $("#ideas").append(b);
}
function onDesc(): void {
  makerStore.dispatch(A.descChanged(desc.value));
  $("#descMsg").hidden = true;
  renderSteps();
}
desc.addEventListener("input", onDesc);

const copyBtn = $<HTMLButtonElement>("#copyBtn");
function renderCopy(): void {
  const S = draft();
  const m = $("#copyMsg");
  copyBtn.classList.toggle("done", !!S.copiedAt);
  if (copyBtn.getAttribute("aria-busy") !== "true") {
    copyBtn.textContent = S.copiedAt
      ? "Copied - copy again"
      : "Copy the prompt";
  }
  if (S.copiedAt) {
    m.className = "copy-msg ok";
    m.textContent = "Copied. Now paste it into your image AI.";
  } else if (!m.classList.contains("bad")) m.textContent = "";
}
copyBtn.addEventListener(
  "click",
  () =>
    void busy(copyBtn, "Copying...", async () => {
      const m = $("#copyMsg");
      try {
        await navigator.clipboard.writeText(promptText(draft().desc));
        makerStore.dispatch(A.copied(Date.now()));
        m.classList.remove("bad");
        toast("Prompt copied");
      } catch {
        // The browser did not let the page copy: select the text for the author.
        const sel = getSelection();
        const range = document.createRange();
        range.selectNodeContents($("#prompt"));
        sel?.removeAllRanges();
        sel?.addRange(range);
        makerStore.dispatch(A.copyRefused());
        m.className = "copy-msg bad";
        m.textContent =
          "Your browser did not let this page copy. The text is selected: press Ctrl+C, or on a phone tap Copy.";
        toast("Could not copy by itself - the text is selected for you", true);
      }
    }).then(() => {
      renderCopy();
      renderSteps();
    }),
);

// ------------------------------------------------------------ steps 3 and 4: the cut

function renderPhases(states: Partial<Record<string, PhaseState>>): void {
  const ol = $("#phases");
  ol.hidden = false;
  ol.replaceChildren();
  for (const p of CUT_PHASES) {
    const s = states[p.id] ?? "todo";
    const li = document.createElement("li");
    li.dataset.s = s;
    li.innerHTML = `<span class="m">${s === "done" ? "&#10003;" : s === "failed" ? "!" : ""}</span><span>${esc(p.label)}</span>`;
    ol.append(li);
  }
}

const EXPLAIN: Readonly<Record<string, string>> = {
  joined:
    "The image AI drew two poses so close together that they touch. This page needs a little empty space between all poses.",
  missing:
    "This page could not tell the figures apart in this picture. It takes a square picture with four rows of four, or two rows of four, or one row of four (resting, two talking, and pointing). If you see fewer, ask the image AI for a new picture. If you see all of them, ask for more empty space between them, so that no hand or tool touches the next figure.",
  extra:
    "One row has four figures, and here are more separate shapes than that. Often that is text, a label or a small extra drawing.",
  rows: "This page saw two rows here. If your picture has 16 drawings, ask the image AI for a square one with four equal rows and empty space around each drawing. A picture with two rows needs four figures in each: resting, two talking and pointing above; from behind, a step, an arm raised and hurt below. Ask the image AI for a new picture, or for more empty space if you see all eight.",
  "rows-joined":
    "A figure of one row touches one of the other, often with a raised tool. Ask the image AI for more empty space between the rows.",
  checkerboard:
    "The image AI painted a grey and white checkerboard to look like transparency. It is part of the picture, so it cannot be cut away.",
  busy: "The background is not one plain colour, so the figures cannot be cut out cleanly.",
  empty: "No figure was found in this picture.",
  "not-image":
    "This file is not a picture. Choose a PNG, JPEG or WebP picture.",
  decode:
    "This picture could not be opened. Choose a PNG, JPEG or WebP picture.",
  "too-big":
    "This picture is very large. Choose a smaller copy (about 2048 x 2048 pixels is plenty).",
  "too-small": "This picture is too small to hold four clear poses.",
};
/** What to do about a sheet of 16, after the words that name its drawings. */
const EXPLAIN_GRID =
  "Each of the 16 drawings needs a cell of its own, with all that belongs to it. Ask the image AI for a new picture: a square one with four equal rows and more empty space around each drawing.";

function resultOf(r: {
  frames: readonly RgbaImage[];
  steadyFrames: readonly RgbaImage[];
  check: FrameCheck;
  bottom?: SheetAnalysis["bottom"];
  actions?: SheetAnalysis["actions"];
}): CutResult {
  const { bottom, actions } = r;
  return {
    raw: r.frames,
    rawSteady: r.steadyFrames,
    frames: r.frames.map(canvasOf),
    steady: r.steadyFrames.map(canvasOf),
    check: r.check,
    ...(bottom && {
      bottom: { ...bottom, pictures: bottom.frames.map(canvasOf) },
    }),
    ...(actions && {
      actions: {
        pictures: actions.frames.map(canvasOf),
        sizes: actions.sizes,
      },
    }),
  };
}

const isAbort = (e: unknown): boolean =>
  e instanceof DOMException && e.name === "AbortError";

async function runImport(blob: Blob): Promise<void> {
  if (isCutting(page())) return;
  // An Undo of a new start would put the old picture over this one.
  undoBox.replaceChildren();
  R = null;
  makerStore.dispatch(A.cutStarted());
  $("#cutErr").hidden = true;
  cutStatus("ok", "");
  greet("");
  if (document.body.dataset.view !== "steps") setView("steps");
  const states: Partial<Record<string, PhaseState>> = {};
  renderPhases(states);
  render();
  try {
    const r = await cutClient.cut(
      blob,
      cutSettingsFor(draft().cut),
      (phase, state) => {
        states[phase] = state;
        renderPhases(states);
      },
    );
    R = resultOf(r);
    makerStore.dispatch(A.cutFinished());
    const count = R.actions ? "Sixteen" : R.bottom ? "Eight" : "Four";
    toast(`${count} poses found`);
    await sleep(400);
    go(4);
  } catch (e) {
    if (isAbort(e)) {
      // A newer request replaced this cut.
      makerStore.dispatch(A.cutAborted());
      return;
    }
    // A character's own file is whole: the image AI cannot help with it.
    // Read only now, so that a picture that is cut costs no second read.
    const isFinished =
      blob.size <= IMPORT_MAX_BYTES &&
      (await blob.arrayBuffer().then(
        (bytes) => isCharacterFile(new Uint8Array(bytes)),
        () => false,
      ));
    const known = e instanceof CutFailed;
    makerStore.dispatch(
      A.cutFailed(known ? e.message : "Something went wrong"),
    );
    if (!known) console.error(e);
    const card = $("#cutErr");
    const words = isFinished
      ? "This is the file of a finished character. Go to your characters and choose Import character: it then comes with its name and all its poses."
      : (known && e.code.startsWith("cell-")
          ? `${e.message}. ${EXPLAIN_GRID}`
          : known && EXPLAIN[e.code]) ||
        (known
          ? e.message
          : "Something unexpected went wrong while cutting the picture.");
    card.innerHTML = `<h3>This picture did not work - and here is what to do</h3><p>${esc(words)}</p><div class="row"><button class="btn primary small" type="button" data-again>Choose another picture</button><button class="btn small" type="button" data-go-prompt>See the prompt again</button></div>`;
    card.hidden = false;
    $("[data-again]", card).addEventListener("click", () => picFile.click());
    $("[data-go-prompt]", card).addEventListener("click", () => go(1));
    toast(`The picture did not work: ${draft().failure}`, true);
  } finally {
    // No status change here: after a result the page waits a moment, and a
    // picture brought in meanwhile has started a cut of its own.
    if (document.body.dataset.view === "steps") render();
  }
}

const picFile = $<HTMLInputElement>("#picFile");
picFile.addEventListener("change", () => {
  const f = picFile.files?.[0];
  picFile.value = "";
  if (f) void runImport(f);
});
$("#pickBtn").addEventListener("click", () => picFile.click());
$("#betterPic").addEventListener("click", () => {
  go(3);
  picFile.click();
});
// Reading a picture from the clipboard asks for permission and needs HTTPS.
const pasteBtn = $<HTMLButtonElement>("#pasteBtn");
pasteBtn.addEventListener(
  "click",
  () =>
    void busy(pasteBtn, "Reading the clipboard...", async () => {
      if (typeof navigator.clipboard?.read !== "function") {
        toast(
          "This browser cannot hand a copied picture to the page. Save the picture and choose it instead.",
          true,
        );
        return;
      }
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((t) => t.startsWith("image/"));
          if (type) {
            const blob = await item.getType(type);
            setTimeout(() => void runImport(blob), 0);
            return;
          }
        }
        toast(
          "The clipboard holds no picture. In your image AI, copy the picture itself, then tap Paste picture again.",
          true,
        );
      } catch (e) {
        toast(
          e instanceof DOMException && e.name === "NotAllowedError"
            ? "This page was not allowed to read the clipboard. Allow it when the browser asks, or choose the picture instead."
            : "The clipboard could not be read. Save the picture and choose it instead.",
          true,
        );
      }
    }),
);
const drop = $("#drop");
if (matchMedia("(pointer: fine)").matches) {
  $("#dropHint").textContent =
    "from your files, or press Ctrl+V, or drop the file on this box";
}
const app = $("#app");
for (const ev of ["dragenter", "dragover"]) {
  app.addEventListener(ev, (e) => {
    e.preventDefault();
    if (draft().step === 3) drop.classList.add("over");
  });
}
for (const ev of ["dragleave", "drop"]) {
  app.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.remove("over");
  });
}
app.addEventListener("drop", (e) => {
  const f = Array.from(e.dataTransfer?.files ?? [])[0];
  if (!f) return;
  if (document.body.dataset.view === "home") void importIntoLibrary(f);
  else void runImport(f);
});
document.addEventListener("paste", (e) => {
  const target = e.target;
  if (target instanceof Element && target.closest("textarea, input")) return;
  const f = Array.from(e.clipboardData?.files ?? []).find((x) =>
    x.type.startsWith("image/"),
  );
  if (f) {
    e.preventDefault();
    void runImport(f);
  } else if (draft().step === 3 && document.body.dataset.view === "steps") {
    toast(
      "That was text, not a picture. Copy the picture itself, then paste again.",
      true,
    );
  }
});

// ------------------------------------------------------------ step 5: check

for (const b of BACKDROPS) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.ground = b.id;
  btn.innerHTML = `<i style="background:${b.css}"></i>${esc(b.label)}`;
  btn.addEventListener("click", () => {
    makerStore.dispatch(A.groundChosen(b.id));
    markGround();
  });
  $("#groundSeg").append(btn);
}
function markGround(): void {
  for (const x of $$("#groundSeg button")) {
    x.setAttribute("aria-pressed", String(x.dataset.ground === draft().ground));
  }
}

let styleVersion = -1;
function renderCheck(): void {
  if (!R) return;
  const c = R.check;
  markGround();
  $("#summary").innerHTML =
    `<span class="pill">&#10003; ${R.actions ? 16 : R.bottom ? 8 : 4} poses found</span>` +
    '<span class="pill">&#10003; Background removed</span><span class="pill">&#10003; Lined up on one ground line</span>' +
    (c.jitter
      ? '<span class="pill info">Lively body while talking</span>'
      : '<span class="pill">&#10003; The body stays still while talking</span>');
  if (styleVersion !== page().version) {
    styleVersion = page().version;
    const pct = Math.round(c.bodyDiff * 100);
    $("#talkStyle").innerHTML = `<h3>How it talks</h3>
      <div class="choices" role="radiogroup" aria-label="How it talks">
        <label class="choice"><input type="radio" name="style" value="drawn" /><canvas id="pvDrawn" width="240" height="320"></canvas><b>As drawn</b><span class="why">Exactly the picture, like a hand-drawn cartoon.</span></label>
        <label class="choice"><input type="radio" name="style" value="steady" /><canvas id="pvSteady" width="240" height="320"></canvas><b>Steady body</b><span class="why">Only the head moves. The body of pose 1 is kept.</span></label>
      </div>
      <p class="small dim">${
        c.jitter
          ? `The image AI drew each talking pose a little differently: ${pct} in every 100 dots of the body change, so the body moves along while it talks.`
          : "Only the mouth changes between the talking poses, so both versions look almost the same."
      }</p>`;
    for (const r of $$<HTMLInputElement>('input[name="style"]')) {
      r.addEventListener("change", () => {
        makerStore.dispatch(
          A.talkChosen(r.value === "steady" ? "steady" : "drawn"),
        );
        styleVersion = page().version;
        renderSteps();
        renderFrameStrip();
        toast(r.value === "steady" ? "Steady body chosen" : "As drawn chosen");
      });
    }
    anim($<HTMLCanvasElement>("#pvDrawn"), "talk", () => R?.frames ?? null);
    anim($<HTMLCanvasElement>("#pvSteady"), "talk", () => R?.steady ?? null);
  }
  for (const r of $$<HTMLInputElement>('input[name="style"]'))
    r.checked = r.value === draft().choice;
  renderCutControls();
  renderFrameStrip();
}
function stripFigure(
  label: string,
  frame: HTMLCanvasElement | null,
): HTMLElement {
  const f = document.createElement("figure");
  const c = document.createElement("canvas");
  // The shape of the picture: a square for those below the lower row.
  c.width = 128;
  c.height = frame ? (128 * frame.height) / frame.width : 256;
  c.style.aspectRatio = `${c.width} / ${c.height}`;
  drawFigure(c, frame, "checks");
  const name = document.createElement("span");
  name.textContent = label;
  f.append(c, name);
  return f;
}
function renderFrameStrip(): void {
  const fr = chosenFrames();
  const { bottom, actions } = R ?? {};
  const strip = $("#framesStrip");
  strip.replaceChildren(
    ...["1. Resting", "2. Talking", "3. Talking wide", "4. Pointing"].map(
      (label, i) => stripFigure(label, fr?.[i] ?? null),
    ),
    ...[...(bottom?.pictures ?? []), ...(actions?.pictures ?? [])].map(
      (picture, i) => {
        const f = stripFigure(LOWER_LABELS[i]!, picture);
        const out = draft().leftOut.includes(i);
        f.classList.toggle("left-out", out);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn small";
        b.dataset.leaveOut = String(i);
        b.textContent = out ? "Take in" : "Leave out";
        b.setAttribute("aria-label", `${b.textContent}: ${LOWER_LABELS[i]!}`);
        b.addEventListener("click", () => {
          makerStore.dispatch(A.bottomToggled(i));
          renderFrameStrip();
          $(`[data-leave-out="${i}"]`).focus();
        });
        f.append(b);
        return f;
      },
    ),
  );
  const isBackTaken = bottom && !draft().leftOut.includes(0);
  $("#bottomNote").textContent = actions
    ? "Is a drawing below the first row wrong? Leave it out and go on. A play shows the back; the others are kept for later."
    : bottom
      ? "Is a drawing of the lower row wrong? Leave it out and go on. A play shows the back; step, raised and hurt are kept for later."
      : "This picture has one row, so your character has no drawing of its back.";
  $("#backHint").hidden = !(isBackTaken && bottom.isBackTheWrongWay);
}

// The cut sliders: each change cuts the picture again, the previews follow.
const CUT_INPUTS: readonly [
  string,
  string,
  CutSliderKey,
  (v: number) => string,
][] = [
  ["rTol", "oTol", "whiteTol", String],
  ["rFloor", "oFloor", "shadowFloor", String],
  ["rSpeck", "oSpeck", "islandMin", (v) => (v ? `up to ${v} dots` : "off")],
  ["rEdge", "oEdge", "edgeSoft", String],
];
for (const [r, , k] of CUT_INPUTS) {
  const input = $<HTMLInputElement>(`#${r}`);
  input.min = String(CUT_SLIDERS[k].min);
  input.max = String(CUT_SLIDERS[k].max);
  input.step = String(CUT_SLIDERS[k].step);
}
const shadowBox = $<HTMLInputElement>("#cShadow");
function renderCutControls(): void {
  const cut = draft().cut;
  for (const [r, o, k, f] of CUT_INPUTS) {
    $<HTMLInputElement>(`#${r}`).value = String(cut[k]);
    $(`#${o}`).textContent = f(cut[k]);
  }
  shadowBox.checked = cut.shadowOn;
  $("#floorRow").classList.toggle("off", !cut.shadowOn);
  $<HTMLInputElement>("#rFloor").disabled = !cut.shadowOn;
}
let recutTimer: ReturnType<typeof setTimeout> | undefined;
function cutStatus(kind: "ok" | "bad" | "busy", text: string): void {
  const s = $("#cutStatus");
  s.className = `cut-status ${kind}`;
  s.textContent = text;
}
function onCutChange(): void {
  const sliders = Object.fromEntries(
    CUT_INPUTS.map(([r, , k]) => [
      k,
      Number($<HTMLInputElement>(`#${r}`).value),
    ]),
  ) as Record<CutSliderKey, number>;
  makerStore.dispatch(
    A.cutChanged({ ...sliders, shadowOn: shadowBox.checked }),
  );
  renderCutControls();
  cutStatus("busy", "Cutting again...");
  $("#stage").classList.add("recutting");
  clearTimeout(recutTimer);
  recutTimer = setTimeout(() => void recut(), 220);
}
for (const [r] of CUT_INPUTS) $(`#${r}`).addEventListener("input", onCutChange);
shadowBox.addEventListener("change", onCutChange);
$("#cutReset").addEventListener("click", () => {
  makerStore.dispatch(A.cutReset());
  renderCutControls();
  onCutChange();
});
async function recut(): Promise<void> {
  // Start over, Make another or Discard can drop the cut before this runs
  // or while the worker cuts: then there is no cut to replace, the answer
  // is dropped and the line claims nothing.
  let line: readonly ["ok" | "bad", string] = ["ok", ""];
  if (hasCut(page())) {
    try {
      // null: the worker cuts the picture it already holds again. A newer
      // change replaces this request, which then ends as an AbortError.
      const r = await cutClient.cut(null, cutSettingsFor(draft().cut));
      if (hasCut(page())) {
        R = resultOf(r);
        makerStore.dispatch(A.cutReplaced());
        line = [
          "ok",
          !draft().cut.islandMin
            ? "Updated. Cleaning small specks is off."
            : r.specks
              ? `Updated. ${r.specks} small speck${r.specks === 1 ? "" : "s"} cleaned away.`
              : "Updated. No small specks found.",
        ];
        renderCheck();
      }
    } catch (e) {
      if (isAbort(e)) return;
      if (hasCut(page())) {
        line = [
          "bad",
          `With these settings the picture cannot be cut: ${e instanceof Error ? e.message : "it did not work."} The last good cut is still shown.`,
        ];
      }
    }
  }
  cutStatus(...line);
  $("#stage").classList.remove("recutting");
}

// ------------------------------------------------------------ step 6: name and save

const charName = $<HTMLInputElement>("#charName");
function renderSave(): void {
  if (!R) return;
  const S = draft();
  charName.value = S.name;
  const count = R.actions ? 12 : R.bottom ? 4 : 0;
  const names = [
    ...["resting", "two talking", "pointing"],
    ...POSE_NAMES.slice(4, 4 + count).filter((_, i) => !S.leftOut.includes(i)),
  ];
  // Two of them talk.
  $("#facts").innerHTML =
    `<li><b>${names.length + 1} poses</b>: ${names.join(", ")}</li>
    <li><b>How it talks: ${S.choice === "steady" ? "steady body" : "as drawn"}</b> <button class="link small" type="button" data-go-check>change</button></li>`;
  $("[data-go-check]").addEventListener("click", () => go(4));
  const sb = $("#savedBox");
  sb.hidden = !S.savedId;
  if (!S.savedId) return;
  sb.innerHTML = `<h3>Saved. ${esc(S.savedName)} is on this device now.</h3>
    <p>${EMBEDDED ? "Go back to your tour with the button at the top, and add it there." : "The tour editor on this device finds it the next time you open it or switch back to it."}</p>
    <div class="row"><button class="btn primary" type="button" data-another>Make another</button><button class="btn" type="button" data-home>All characters</button></div>`;
  $("[data-another]", sb).addEventListener("click", () => {
    startAnother();
    render();
  });
  $("[data-home]", sb).addEventListener("click", () => {
    startAnother();
    setView("home");
  });
}
charName.addEventListener("input", () => {
  makerStore.dispatch(A.named(charName.value));
});
function startAnother(): void {
  makerStore.dispatch(A.startedAnother());
  R = null;
  $("#phases").hidden = true;
  $("#cutErr").hidden = true;
  cutStatus("ok", "");
}
/** Undo of a new start: the draft back, and its cut unless another one runs. */
function restore(before: MakerDraft, beforeR: CutResult | null): void {
  makerStore.dispatch(A.restored({ draft: before, hadCut: beforeR !== null }));
  if (!isCutting(page())) R = beforeR;
}
const restartBtn = $<HTMLButtonElement>("#restart");
async function save(): Promise<void> {
  const raw = chosenRaw();
  if (!raw) return;
  // The talk style goes with the frames chosen here, and the save with
  // this draft: Discard or a new picture can put another in its place.
  const steady = draft().choice === "steady";
  const { leftOut } = draft();
  const lower = bottomToSave(R?.bottom, leftOut);
  const drawn = R?.actions;
  const generation = page().generation;
  // Start over and Discard wait; the generation guards a new picture. No
  // render: the save starts on step 6, where only Start over (set below)
  // reads the flag; the library view's Discard reads it when that view is
  // drawn, and the save draws it again when it ends.
  makerStore.dispatch(A.saveStarted());
  restartBtn.disabled = true;
  await busy(nextBtn, "Saving...", async () => {
    try {
      const frames = await pngOf(canvasOf(composeSheet(raw)));
      const image = await pngOf(canvasOf(raw[0]!));
      const bottom = lower && {
        sizes: lower.sizes,
        picture: await pngOf(canvasOf(composeSheet(lower.frames))),
      };
      const actions: (CharacterAction | null)[] = [];
      for (const [i, size] of (drawn?.sizes ?? []).entries()) {
        const isOut = leftOut.includes(i + 4);
        const picture = isOut ? null : await pngOf(drawn!.pictures[i]!);
        actions.push(picture && { size, picture });
      }
      const lib = await library();
      if (page().generation !== generation) {
        toast(
          "The character was not saved, because a new one was started meanwhile.",
        );
        return;
      }
      // Read now: a name typed while the pictures were written is the one
      // the author sees.
      const S = draft();
      const rec = await lib.save({
        name: S.name,
        steady,
        describedAs: S.desc.trim(),
        frames,
        image,
        ...(bottom && { bottom }),
        ...(drawn && { actions }),
      });
      makerStore.dispatch(
        A.saved({ id: rec.libraryId, name: rec.name, generation }),
      );
      justMade.add(rec.libraryId);
      // A new picture brought in while the library wrote has taken this
      // draft's place, so the page does not show it as saved.
      toast(
        page().generation === generation
          ? `Saved on this device: ${rec.name}`
          : `Saved on this device: ${rec.name}. A new character was started meanwhile, so find ${rec.name} in your characters.`,
      );
    } catch (e) {
      toast(
        `Saving did not work: ${reason(e)}. Your character is still here - try again.`,
        true,
      );
    } finally {
      makerStore.dispatch(A.saveEnded());
      restartBtn.disabled = false;
    }
  });
  if (document.body.dataset.view === "home") void renderHome();
  else render();
}
restartBtn.addEventListener("click", () => {
  const before = draft();
  const beforeR = R;
  startAnother();
  greet("");
  render();
  offerUndo(undoBox, "Started over", () => {
    restore(before, beforeR);
    render();
  });
});

// ------------------------------------------------------------ leaving and coming back

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    makerStore.dispatch(A.left(Date.now()));
    return;
  }
  if (document.body.dataset.view === "home") {
    void renderHome(); // another tab may have changed the library
    return;
  }
  const S = draft();
  const away = Date.now() - (S.leftAt || Date.now());
  if (
    away > 1500 &&
    ((S.step === 1 && S.copiedAt) || S.step === 2) &&
    !isCutting(page())
  ) {
    reach(3);
    greet(
      "<b>Welcome back.</b> Did your image AI make the picture? Paste it or choose it below.",
    );
  }
});

// ------------------------------------------------------------ start

// A vertical swipe that starts on a slider scrolls the page (a phone).
guardSlidersIn(document);

const chosen = (): HTMLCanvasElement[] | null => chosenFrames();
anim($<HTMLCanvasElement>("#pvTalk"), "talk", chosen);
anim($<HTMLCanvasElement>("#pvBeckon"), "beckon", chosen);
anim($<HTMLCanvasElement>("#pvSave"), "talk", chosen);
anim($<HTMLCanvasElement>("#pvCutTalk"), "talk", chosen);
anim($<HTMLCanvasElement>("#pvFeet"), "talk", chosen, drawFeet);
requestAnimationFrame(loop);

placeRail();
// The cut picture is not kept over a reload: the store starts such a draft
// at step 4 (a saved one as a new character), and the page asks again, calmly.
if (asksForPictureAgain(stored)) {
  greet(
    "<b>Welcome back.</b> Bring the picture in once more: this page does not keep it when it is reloaded.",
  );
}
setView(
  new URLSearchParams(location.search).get("start") === "new"
    ? "steps"
    : "home",
);
