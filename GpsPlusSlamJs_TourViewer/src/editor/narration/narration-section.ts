/**
 * The long text's Narration section in the writer (the "in the
 * inspector" prototype's, `public/prototypes/longtext-editor-1-in-the-
 * inspector/`): the voice (add, replace, remove; a file may be dropped on
 * it), the timing (import a subtitle file or a word list), why a timing
 * no longer fits an edited text with "Line the voice up again", what
 * an import or a lining up did, until the creator folds it away, and who
 * speaks the voice (the "Synthetic voice" switch and the "Spoken by"
 * credit the visitor sees after the speaker's name), and, for a reading
 * sign, where the words show while the voice plays (in the box, or on the
 * sign while it can be read). Every
 * action is async and shows it: its button is disabled and says what runs
 * until the tour holds the result, and a failure is said and leaves the
 * section as it was. The words and rules are `narration-status.ts`'s; the
 * edits are the session's (`editNarration`), each one undo step.
 *
 * @see narration-section.ts.md
 */
import type { TourTiming } from "gps-plus-slam-app-framework/ar/tour-timing";
import {
  parseTourMarkdown,
  plainTextOf,
} from "gps-plus-slam-app-framework/ar/tour-markdown";
import { AUTOSAVE_MAX_BYTES } from "gps-plus-slam-app-framework/storage/autosave";
import { shellIcon } from "gps-plus-slam-editor-kit/chrome";

import { clockText } from "../../read-along.js";
import {
  normalVoiceCredit,
  VOICE_CREDIT_MAX,
  voiceCreditCut,
} from "../../voice-credit.js";
import { sayMade } from "../after-edit.js";
import type { NarrationChange, NarrationFacts } from "../editor-session.js";
import type { TypedEditOutcome } from "../editor-shell/editor-shell.js";
import {
  importResult,
  lineUpResult,
  narrationStatus,
  plural,
  type NarrationNote,
  type NarrationResult,
  type NarrationStatus,
} from "./narration-status.js";
import { lineUpAgain } from "./re-anchor.js";
import { TimingFileError } from "./timing-file.js";
import { importTiming } from "./timing-import.js";

/** The largest timing file the section reads (the prototype's limit). */
const TIMING_FILE_MAX_BYTES = 20 * 1024 * 1024;

/** What the section reads and writes through the page. */
export interface NarrationSectionDeps {
  readonly document: Document;
  /** The text's narration as it stands (`EditorSession.narration`). */
  readonly read: (
    blockId: string,
  ) => Promise<
    NarrationFacts | { readonly kind: "refused"; readonly reason: string }
  >;
  /** One change of it (`EditorSession.editNarration`): a refusal is said
   *  by the page. */
  readonly edit: (
    blockId: string,
    change: NarrationChange,
  ) => Promise<TypedEditOutcome>;
  /** A passing line (the page's toast). */
  readonly say: (text: string) => void;
  /** The head's line changed (`NarrationStatus.summary`). */
  readonly onSummary: (summary: string, tone: "" | "ok" | "amber") => void;
  /** A "Show" link: the words `[from, to)` of the plain text `plain`. */
  readonly onShow?: (from: number, to: number, plain: string) => void;
  /** A voice file's length in ms (none: unknown); default: the browser's
   *  audio element reads it. */
  readonly durationOf?: (file: Blob) => Promise<number | undefined>;
  /** The text's language, for its sentences. */
  readonly lang?: string;
  /** The largest voice file taken (default: `AUTOSAVE_MAX_BYTES`): the
   *  page's autosave cap, since a voice is written into every save and a
   *  file above it alone could never be saved by itself. */
  readonly voiceMaxBytes?: number;
}

/** What the section follows: the selected text, as the tour holds it. */
interface NarrationSectionInput {
  readonly blockId: string;
  /** Its body, the tour's (a timing is lined up with what was written). */
  readonly body: string;
  /** Changes whenever its narration may have: a new key re-reads it. */
  readonly key: string;
}

export interface NarrationSection {
  /** The section's body, the same across draws. */
  readonly node: HTMLElement;
  update(input: NarrationSectionInput | null): void;
  /** Settles once the read and the drawing asked for so far are done. */
  settled(): Promise<void>;
  /** Take dropped or chosen files (a voice, a timing). */
  takeFiles(files: readonly File[]): Promise<void>;
}

/** A timing text's short key for the file names chosen here: its length
 *  and a 32-bit FNV-1a hash, so the map never holds whole timings (a long
 *  text's word track runs to hundreds of kilobytes). */
function timingKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return `${String(text.length)}:${(h >>> 0).toString(16)}`;
}

/** What a running action says on its button. */
type Busy =
  | "voice"
  | "remove"
  | "timing"
  | "untime"
  | "lineup"
  | "synthetic"
  | "credit"
  | "words";

/** What a running action is doing, for a file dropped meanwhile. */
const BUSY_WORDS: Record<Busy, string> = {
  voice: "The voice is still being added",
  remove: "The voice is still being removed",
  timing: "The timing is still being imported",
  untime: "The timing is still being removed",
  lineup: "The voice is still being lined up",
  synthetic: "The synthetic voice mark is still being changed",
  credit: "The credit is still being changed",
  words: "Where the words show is still being changed",
};

/** The words row's two places, as the prototype names them. */
const WORDS_PLACES = [
  ["screen", "On screen, in the box"],
  ["sign", "On the sign, while it can be read"],
] as const;

/** Each section's credit field gets its own id, for its label, and its
 *  words choice its own radio group name. */
let sections = 0;

/** `bytes` as a person reads a size: "812 B", "1.5 KiB", "50.0 MiB". */
function sizeWords(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "an unknown size";
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** A voice file by its name: one of the tour's allowlisted sound types. */
const VOICE_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;

/** Said after a voice replaced one that had a credit or the synthetic
 *  mark: the session takes both off (a new recording may be another
 *  speaker), and the creator is told how to get back what was set -
 *  only what was set is named. Empty when neither was. */
export function voiceReplacedClears(
  credit: boolean,
  synthetic: boolean,
): string {
  if (credit && synthetic) {
    return '"Spoken by" and "Synthetic voice" were cleared for the new voice; Undo brings them back.';
  }
  if (credit) {
    return '"Spoken by" was cleared for the new voice; Undo brings it back.';
  }
  if (synthetic) {
    return '"Synthetic voice" was cleared for the new voice; Undo brings it back.';
  }
  return "";
}
/** A timing file by its name. */
const TIMING_FILE = /\.(vtt|json|txt)$/i;

/** The browser's own reading of a sound file's length. */
function audioDuration(doc: Document, file: Blob): Promise<number | undefined> {
  const win = doc.defaultView;
  if (win === null || typeof URL.createObjectURL !== "function") {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    const audio = doc.createElement("audio");
    const url = URL.createObjectURL(file);
    let done = false;
    const end = (ms: number | undefined) => {
      if (done) return;
      done = true;
      win.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = win.setTimeout(() => {
      end(undefined);
    }, 5000);
    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", () => {
      const s = audio.duration;
      end(Number.isFinite(s) && s > 0 ? Math.round(s * 1000) : undefined);
    });
    audio.addEventListener("error", () => {
      end(undefined);
    });
    audio.src = url;
  });
}

export function createNarrationSection(
  deps: NarrationSectionDeps,
): NarrationSection {
  const doc = deps.document;
  const lang = deps.lang ?? "en";
  const durationOf = deps.durationOf ?? ((f: Blob) => audioDuration(doc, f));

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = "",
    text?: string,
  ): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (className !== "") e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (className: string, act: string, text: string) => {
    const b = el("button", className, text);
    b.type = "button";
    b.dataset["ln"] = act;
    return b;
  };

  const node = el("div", "ln-sec");
  node.dataset["testid"] = "narration-section";
  const voiceInput = el("input");
  voiceInput.type = "file";
  voiceInput.accept = "audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac";
  voiceInput.hidden = true;
  voiceInput.dataset["testid"] = "narration-voice-file";
  const timingInput = el("input");
  timingInput.type = "file";
  timingInput.accept = ".vtt,.json,.txt,text/vtt,application/json";
  timingInput.hidden = true;
  timingInput.dataset["testid"] = "narration-timing-file";
  // The voice's row, who speaks it, and the rest: the middle part is one
  // node for the section's life, in place while there is a voice, so a
  // redraw never takes the credit field out from under a creator typing
  // in it.
  const top = el("div");
  const speaker = el("div", "ln-who");
  const rest = el("div");
  const view = el("div");
  view.append(top, rest);
  node.append(view, voiceInput, timingInput);
  const synthBox = el("input");
  synthBox.type = "checkbox";
  synthBox.dataset["ln"] = "synthetic";
  const synthRow = el("label", "ln-chk");
  synthRow.append(synthBox, "Synthetic voice");
  const creditField = el("input", "ln-in");
  creditField.type = "text";
  const sectionNo = ++sections;
  creditField.id = `ln-credit-${String(sectionNo)}`;
  creditField.dataset["ln"] = "credit";
  // The format's cap counts letters (code points) after whitespace is
  // collapsed; `maxlength` counts UTF-16 units with every space. Twice the
  // cap lets any credit the format holds be typed (a letter is at most two
  // units); `normalVoiceCredit` makes the cut.
  creditField.maxLength = 2 * VOICE_CREDIT_MAX;
  creditField.autocomplete = "off";
  creditField.placeholder = "Optional: who reads it";
  const creditLabel = el("label", "ln-k", "Spoken by");
  creditLabel.htmlFor = creditField.id;
  speaker.append(synthRow, creditLabel, creditField);
  // Where the words show while the voice plays: one node for the
  // section's life like the switch, in the speaker part for a reading
  // sign with a voice; its choice only once the voice has a timing.
  const wordsRow = el("fieldset", "ln-words");
  wordsRow.dataset["testid"] = "narration-words";
  const wordsLegend = el(
    "legend",
    "ln-k",
    "While the voice plays, show the words",
  );
  const wordsBoxes = WORDS_PLACES.map(([value, text]) => {
    const radio = el("input");
    radio.type = "radio";
    radio.name = `ln-words-${String(sectionNo)}`;
    radio.value = value;
    radio.dataset["ln"] = "words";
    const label = el("label", "ln-chk");
    label.append(radio, text);
    return { radio, label };
  });
  const wordsHelp = el(
    "div",
    "note",
    "On the sign, the words move into the box whenever the sign is too far, out of view or too far to the side, and back when it can be read again.",
  );
  const wordsWait = el(
    "div",
    "note",
    "The words show once the voice has a timing.",
  );

  // --- state -----------------------------------------------------------------
  let input: NarrationSectionInput | null = null;
  let facts: NarrationFacts | null = null;
  let refusal: string | null = null;
  let status: NarrationStatus | null = null;
  let busy: Busy | null = null;
  let importError: { fileName: string; message: string } | null = null;
  /** What the last import or lining up did, with the timing it wrote:
   *  shown only while the tour holds that timing (an undo drops it). */
  let last: { result: NarrationResult; timingText: string } | null = null;
  let notesOpen = false;
  /** The files' names chosen here: a voice's by its asset id, a timing's
   *  by its text's key (`timingKey`), so an undo names what the tour holds
   *  again. */
  const voiceNames = new Map<string, string>();
  const timingNames = new Map<string, string>();
  const voiceMaxBytes = deps.voiceMaxBytes ?? AUTOSAVE_MAX_BYTES;
  /** Each read gets a number: an older one landing late draws nothing. */
  let reads = 0;
  let pending: Promise<void> = Promise.resolve();

  function refresh(): void {
    const at = input;
    const n = ++reads;
    pending = (async () => {
      if (at === null) return;
      const read = await deps.read(at.blockId);
      if (n !== reads) return;
      if (read.kind === "refused") {
        refusal = read.reason;
        facts = null;
        status = null;
      } else {
        refusal = null;
        facts = read;
        if (last !== null && last.timingText !== read.timingText) last = null;
        status = read.timingUnread
          ? {
              summary: "The timing does not read",
              tone: "amber",
              timing: null,
              problem:
                "The tour's timing for this text could not be read. Import a new timing; the voice still plays.",
              stale: null,
              unvoiced: [],
            }
          : await narrationStatus(
              at.body,
              {
                hasVoice: read.hasVoice,
                durationMs: read.durationMs,
                timingText: read.timingText,
              },
              lang,
            );
        if (n !== reads) return;
      }
      draw();
    })().catch(() => {
      if (n !== reads) return;
      refusal = "The narration could not be read.";
      draw();
    });
  }

  // --- drawing ---------------------------------------------------------------
  function noteList(notes: readonly NarrationNote[]): HTMLUListElement {
    const ul = el("ul", "ln-ul");
    for (const note of notes) {
      const li = el(
        "li",
        note.kind === "file"
          ? "ln-fl"
          : note.kind === "unvoiced"
            ? "ln-vo"
            : "",
        note.text,
      );
      if (note.from !== null && note.to !== null && note.to > note.from) {
        const show = button("lw-lnk", "show", "Show");
        show.dataset["from"] = String(note.from);
        show.dataset["to"] = String(note.to);
        li.append(" ", show);
      }
      ul.append(li);
    }
    return ul;
  }

  function busyButton(
    className: string,
    act: string,
    idle: string,
    working: string,
    which: Busy,
  ): HTMLButtonElement {
    const b = button(className, act, busy === which ? working : idle);
    b.disabled = busy !== null;
    if (busy === which) b.setAttribute("aria-busy", "true");
    return b;
  }

  /** Only `parts` shown, nothing of who speaks a voice. */
  function only(...parts: HTMLElement[]): void {
    top.replaceChildren(...parts);
    speaker.remove();
    rest.replaceChildren();
  }

  /** The switch and the field as the tour holds them; the switch keeps
   *  the creator's tick while its write runs, and the field keeps what a
   *  creator is typing in it. Another text selected takes the field off
   *  the page while it is read (`only`), so it is never focused here
   *  then and shows the new text's credit. */
  function drawSpeaker(held: NarrationFacts): void {
    if (!held.hasVoice) speaker.remove();
    else if (speaker.parentNode !== view) rest.before(speaker);
    if (busy !== "synthetic") synthBox.checked = held.synthetic;
    synthBox.disabled = busy !== null;
    if (busy === "synthetic") synthBox.setAttribute("aria-busy", "true");
    else synthBox.removeAttribute("aria-busy");
    creditField.readOnly = busy !== null;
    if (doc.activeElement !== creditField) {
      creditField.value = held.voiceCredit;
    }
    drawWords(held);
  }

  /** The words row: only for a reading sign with a voice; its choice
   *  once the voice has a timing (both places show the lit words), the
   *  creator's pick kept while its write runs. */
  function drawWords(held: NarrationFacts): void {
    if (!held.hasVoice || held.view !== "reading") {
      wordsRow.remove();
      return;
    }
    if (wordsRow.parentNode !== speaker) speaker.append(wordsRow);
    if (held.timingText === null) {
      wordsRow.replaceChildren(wordsLegend, wordsWait);
      return;
    }
    wordsRow.replaceChildren(
      wordsLegend,
      ...wordsBoxes.map((b) => b.label),
      wordsHelp,
    );
    for (const { radio } of wordsBoxes) {
      if (busy !== "words") {
        radio.checked = radio.value === (held.words ?? "screen");
      }
      radio.disabled = busy !== null;
      if (busy === "words" && radio.checked) {
        radio.setAttribute("aria-busy", "true");
      } else radio.removeAttribute("aria-busy");
    }
  }

  function draw(): void {
    node.setAttribute("aria-busy", String(busy !== null));
    if (input === null) {
      only();
      return;
    }
    if (refusal !== null) {
      only(el("div", "note", refusal));
      deps.onSummary("", "");
      return;
    }
    if (facts === null || status === null) {
      only(el("div", "note", "Reading the narration..."));
      return;
    }
    deps.onSummary(status.summary, status.tone);
    const parts: HTMLElement[] = [];

    // The voice.
    const vrow = el("div", "ln-row");
    vrow.append(el("div", "ln-k", "Voice"));
    if (facts.hasVoice) {
      const file = el("div", "ln-file");
      file.append(
        shellIcon("note"),
        el(
          "span",
          "ln-fn",
          (facts.audioId === null
            ? undefined
            : voiceNames.get(facts.audioId)) ?? "The voice of this text",
        ),
        el(
          "span",
          "ln-du",
          facts.durationMs === null ? "" : clockText(facts.durationMs),
        ),
      );
      const acts = el("div", "ln-acts");
      acts.append(
        busyButton(
          "lw-lnk",
          "voice-pick",
          "Replace",
          "Adding the voice...",
          "voice",
        ),
        busyButton("lw-lnk", "voice-remove", "Remove", "Removing...", "remove"),
      );
      vrow.append(file, acts);
    } else {
      const drop = el(
        "div",
        "ln-drop",
        "A recording, or a voice made with a speech tool (MP3, M4A, OGG or WAV). You can also drop the file here.",
      );
      const acts = el("div", "ln-acts");
      const add = busyButton(
        "lw-btn",
        "voice-pick",
        "Add a voice file",
        "Adding the voice...",
        "voice",
      );
      add.prepend(shellIcon("plus"));
      acts.append(add);
      drop.append(acts);
      vrow.append(drop);
    }
    top.replaceChildren(vrow);
    drawSpeaker(facts);

    // The timing.
    const trow = el("div", "ln-row");
    const tk = el("div", "ln-k", "Timing");
    tk.append(" ", el("span", "ln-h", "which words are spoken when"));
    trow.append(tk);
    const timing = status.timing;
    const named = facts.timingText !== null || facts.timingUnread;
    if (named) {
      const file = el("div", "ln-file");
      file.append(
        shellIcon("text"),
        el(
          "span",
          "ln-fn",
          (facts.timingText === null
            ? undefined
            : timingNames.get(timingKey(facts.timingText))) ??
            "The read-along timing",
        ),
        el(
          "span",
          "ln-du",
          timing === null
            ? ""
            : timing.granularity === "word"
              ? "word list"
              : "subtitle file",
        ),
      );
      trow.append(file);
    } else {
      trow.append(
        el(
          "div",
          "note",
          facts.hasVoice
            ? "No timing yet: the voice plays, but no words light up."
            : "No timing yet: add a voice first, then its timing.",
        ),
      );
    }
    const tacts = el("div", "ln-acts");
    const pick = busyButton(
      "lw-btn",
      "timing-pick",
      named ? "Import a new timing..." : "Import timing...",
      "Importing...",
      "timing",
    );
    if (!facts.hasVoice) pick.disabled = true;
    pick.prepend(shellIcon("folder"));
    tacts.append(pick);
    if (named) {
      tacts.append(
        busyButton(
          "lw-lnk",
          "timing-remove",
          "Remove timing",
          "Removing...",
          "untime",
        ),
      );
    }
    trow.append(
      tacts,
      el(
        "div",
        "note",
        "A subtitle file (.vtt) or a word list (.json) that a speech tool exports. Importing never changes your text.",
      ),
    );
    parts.push(trow);

    if (importError !== null) {
      const err = el("div", "ln-err");
      err.setAttribute("role", "alert");
      err.append(
        "Could not use ",
        el("b", "", importError.fileName),
        `: ${importError.message} Your text and the current timing are unchanged.`,
      );
      parts.push(err);
    }

    if (status.problem !== null) {
      parts.push(el("div", "ln-err", status.problem));
    }

    if (status.stale !== null) {
      const n = status.stale.count;
      const notice = el("div", "ln-notice");
      notice.dataset["testid"] = "narration-stale";
      const nt = el("div", "ln-nt");
      nt.append(
        shellIcon("pencil"),
        "You edited the text after the voice was lined up",
      );
      notice.append(
        nt,
        el(
          "div",
          "ln-nd",
          `${n === 0 ? "The voice no longer lines up with the text." : `The voice no longer lines up with the text in ${String(n)} ${plural(n, "place")}.`} Until it does, visitors see this text without the words lighting up; the voice still plays.`,
        ),
        noteList(status.stale.items),
      );
      const row = el("div", "ln-row2");
      row.append(
        busyButton(
          "lw-btn lw-pri",
          "lineup",
          "Line the voice up again",
          "Lining up...",
          "lineup",
        ),
        el("span", "note", "Your text stays exactly as it is."),
      );
      notice.append(row);
      parts.push(notice);
    } else if (timing !== null) {
      if (last !== null && last.timingText === facts.timingText) {
        const card = el(
          "div",
          last.result.partial ? "ln-result ln-part" : "ln-result",
        );
        card.dataset["testid"] = "narration-result";
        const nt = el("div", "ln-nt");
        nt.append(
          shellIcon(last.result.partial ? "note" : "check"),
          last.result.title,
        );
        card.append(nt, el("div", "ln-nd", last.result.text));
        const notes = [...last.result.notes, ...status.unvoiced];
        if (notes.length > 0) card.append(noteList(notes));
        const row = el("div", "ln-row2");
        row.append(button("lw-lnk", "last-ok", "OK, fold this away"));
        card.append(row);
        parts.push(card);
      } else if (status.unvoiced.length > 0) {
        const box = el("div", "ln-notes");
        const head = button(
          "",
          "notes",
          `${String(status.unvoiced.length)} ${plural(status.unvoiced.length, "note")} about this narration`,
        );
        head.prepend(shellIcon("right"));
        head.setAttribute("aria-expanded", String(notesOpen));
        box.append(head);
        if (notesOpen) box.append(noteList(status.unvoiced));
        parts.push(box);
      }
    }
    rest.replaceChildren(...parts);
  }

  // --- actions ---------------------------------------------------------------
  /** Whether `at` is still the text shown: a result landing after the
   *  creator selected another text is dropped, never drawn there. */
  const shown = (at: NarrationSectionInput): boolean =>
    input?.blockId === at.blockId;

  /** `text` said of a change that the page took: nothing while it waits
   *  for the draft question, which may still drop it. */
  const sayTaken = (taken: TypedEditOutcome, text: string): void => {
    sayMade(taken === "waits", (line) => deps.say(line), text);
  };

  /** `work` as the section's one running action: drawn as running, and
   *  drawn again from what the tour holds once it ends. */
  async function running(
    which: Busy,
    work: () => Promise<void>,
  ): Promise<void> {
    if (busy !== null || input === null) return;
    busy = which;
    draw();
    try {
      await work();
    } finally {
      busy = null;
      refresh();
      await pending;
    }
  }

  async function addVoice(file: File): Promise<void> {
    const at = input;
    if (at === null) return;
    if (!VOICE_FILE.test(file.name)) {
      deps.say(
        `${file.name} is not a sound file a tour can carry (MP3, M4A, OGG, WAV and the like).`,
      );
      return;
    }
    if (file.size > voiceMaxBytes) {
      deps.say(
        `${file.name} is ${sizeWords(file.size)}: a voice file can be at most ${sizeWords(voiceMaxBytes)}.`,
      );
      return;
    }
    let added = false;
    // What the voice being replaced carried: the session takes its credit
    // and synthetic mark off, and the creator is told.
    const replaced = shown(at) ? facts : null;
    const clears =
      replaced?.hasVoice === true &&
      (replaced.voiceCredit !== "" || replaced.synthetic);
    await running("voice", async () => {
      const ms = await durationOf(file).catch(() => undefined);
      const done = await deps.edit(at.blockId, {
        kind: "voice",
        file,
        fileName: file.name,
        ...(ms === undefined ? {} : { durationMs: ms }),
      });
      if (done === "refused") return;
      added = true;
      // A length not read (in time, on a slow phone, or at all) is told:
      // the tour then shows no length for the voice.
      const length =
        ms === undefined
          ? " Its length could not be read, so the tour shows no length for it."
          : "";
      sayTaken(
        done,
        `Voice ${file.name} (${sizeWords(file.size)}) added. Save to keep it in the tour.${length}${clears ? ` ${voiceReplacedClears(replaced.voiceCredit !== "", replaced.synthetic)}` : ""}`,
      );
    });
    if (!added) return;
    // The re-read after the write names the new voice's asset id (read
    // again when the creator has moved on to another text meanwhile).
    const after = shown(at)
      ? facts
      : await deps.read(at.blockId).catch(() => null);
    if (after?.kind !== "narration" || after.audioId === null) return;
    voiceNames.set(after.audioId, file.name);
    if (shown(at)) draw();
  }

  async function removeVoice(): Promise<void> {
    const at = input;
    if (at === null) return;
    await running("remove", async () => {
      const done = await deps.edit(at.blockId, { kind: "removeVoice" });
      if (done === "refused") return;
      if (shown(at)) last = null;
      sayTaken(
        done,
        "Voice removed, with its timing. Ctrl+Z brings both back.",
      );
    });
  }

  async function removeTiming(): Promise<void> {
    const at = input;
    if (at === null) return;
    await running("untime", async () => {
      const done = await deps.edit(at.blockId, { kind: "removeTiming" });
      if (done === "refused") return;
      if (shown(at)) last = null;
      sayTaken(
        done,
        "Timing removed: the voice plays without the words lighting up. Ctrl+Z brings it back.",
      );
    });
  }

  async function setSynthetic(on: boolean): Promise<void> {
    const at = input;
    if (at === null || facts?.hasVoice !== true || busy !== null) {
      draw();
      return;
    }
    await running("synthetic", async () => {
      const done = await deps.edit(at.blockId, {
        kind: "synthetic",
        synthetic: on,
      });
      if (done === "refused") return;
      sayTaken(
        done,
        on
          ? "Marked as a synthetic voice: visitors are told so. Ctrl+Z undoes it."
          : "Marked as a person's voice. Ctrl+Z undoes it.",
      );
    });
  }

  /** Where the words show while the voice plays: on the sign, or (null)
   *  in the box. */
  async function setWords(value: "sign" | null): Promise<void> {
    const at = input;
    if (at === null || facts?.hasVoice !== true || busy !== null) {
      draw();
      return;
    }
    if (value === facts.words) return;
    await running("words", async () => {
      const done = await deps.edit(at.blockId, { kind: "words", value });
      if (done === "refused") return;
      sayTaken(
        done,
        value === "sign"
          ? "The words show on the sign while it can be read, and in the box when it cannot. Ctrl+Z undoes it."
          : "The words show in the box at the bottom. Ctrl+Z undoes it.",
      );
    });
  }

  /** The credit as entered (the field's change: leaving it, or Enter),
   *  one edit; the field then shows it as the tour stores it. */
  async function setCredit(text: string): Promise<void> {
    const at = input;
    if (at === null || facts?.hasVoice !== true) return;
    if (busy !== null) {
      deps.say(`${BUSY_WORDS[busy]}. Enter the credit again once it is done.`);
      return;
    }
    const next = normalVoiceCredit(text) ?? "";
    if (next !== facts.voiceCredit) {
      await running("credit", async () => {
        const done = await deps.edit(at.blockId, { kind: "voiceCredit", text });
        if (done === "refused") return;
        // The field takes more than the cap (`maxLength` counts UTF-16
        // units), so a longer credit is cut here; the toast says so.
        const cut = voiceCreditCut(text)
          ? ` Cut to ${String(VOICE_CREDIT_MAX)} letters.`
          : "";
        sayTaken(
          done,
          next === ""
            ? "Credit removed. Ctrl+Z brings it back."
            : `Spoken by: ${next}.${cut} Ctrl+Z undoes it.`,
        );
      });
    } else if (voiceCreditCut(text)) {
      // Letters typed past a credit already at the cap: no edit runs, so
      // say why the field goes back.
      deps.say(
        `A credit keeps at most ${String(VOICE_CREDIT_MAX)} letters: it stays as it was.`,
      );
    }
    if (shown(at)) creditField.value = facts?.voiceCredit ?? "";
  }

  async function importFile(file: File): Promise<void> {
    const at = input;
    if (at === null) return;
    if (facts?.hasVoice !== true) {
      deps.say(
        "Add the voice file first: a timing says when it reads each word.",
      );
      return;
    }
    await running("timing", async () => {
      const fail = (message: string) => {
        if (shown(at)) importError = { fileName: file.name, message };
        deps.say(`Could not use ${file.name}: ${message}`);
      };
      if (file.size > TIMING_FILE_MAX_BYTES) {
        fail("the file is over 20 MB.");
        return;
      }
      let done;
      try {
        done = await importTiming(at.body, await file.text(), lang);
      } catch (err) {
        fail(
          err instanceof TimingFileError
            ? err.message
            : "it could not be read.",
        );
        return;
      }
      if (done.timing === null) {
        fail("nothing of it is in your text.");
        return;
      }
      const text = JSON.stringify(done.timing);
      const written = await deps.edit(at.blockId, { kind: "timing", text });
      if (written === "refused") return;
      timingNames.set(timingKey(text), file.name);
      if (shown(at)) {
        importError = null;
        last = { result: importResult(file.name, done), timingText: text };
      }
      sayTaken(
        written,
        done.mismatches.length > 0
          ? `${file.name}: ${String(done.mismatches.length)} ${plural(done.mismatches.length, "part")} of the file do not match your text. They are listed under Narration.`
          : `${file.name}: it lines up with your text.`,
      );
    });
  }

  async function lineUp(): Promise<void> {
    const at = input;
    const timing: TourTiming | null = status?.timing ?? null;
    if (at === null || timing === null) return;
    await running("lineup", async () => {
      const done = await lineUpAgain(timing, at.body, lang);
      if (done.timing === null) {
        deps.say(
          "None of the voice is in the text any more: record it again and import its timing.",
        );
        return;
      }
      const text = JSON.stringify(done.timing);
      const written = await deps.edit(at.blockId, { kind: "timing", text });
      if (written === "refused") return;
      const name =
        facts?.timingText == null
          ? undefined
          : timingNames.get(timingKey(facts.timingText));
      if (name !== undefined) timingNames.set(timingKey(text), name);
      if (shown(at)) last = { result: lineUpResult(done), timingText: text };
      const missing = done.unvoiced.length;
      sayTaken(
        written,
        missing > 0
          ? `Lined up again: ${String(done.sentences - missing)} of ${String(done.sentences)} sentences have their voice. ${String(missing)} could not be matched; see Narration.`
          : "Lined up again: every sentence has its voice.",
      );
    });
  }

  async function takeFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0) return;
    if (busy !== null) {
      // One action at a time: a file dropped meanwhile is not taken, and
      // the creator is told so rather than left guessing.
      const names = files.map((f) => f.name).join(", ");
      deps.say(
        `${BUSY_WORDS[busy]}. Wait until it is done, then drop ${names} again.`,
      );
      return;
    }
    for (const file of files) {
      if (VOICE_FILE.test(file.name) || file.type.startsWith("audio/")) {
        await addVoice(file);
      } else if (TIMING_FILE.test(file.name)) {
        await importFile(file);
      } else {
        importError = {
          fileName: file.name,
          message: "it is neither a voice file nor a timing file.",
        };
        draw();
      }
    }
  }

  // --- events ------------------------------------------------------------------
  node.addEventListener("click", (event) => {
    const target = (event.target as Element).closest<HTMLElement>("[data-ln]");
    if (target === null || input === null) return;
    switch (target.dataset["ln"]) {
      case "voice-pick":
        voiceInput.click();
        return;
      case "voice-remove":
        void removeVoice();
        return;
      case "timing-pick":
        timingInput.click();
        return;
      case "timing-remove":
        void removeTiming();
        return;
      case "lineup":
        void lineUp();
        return;
      case "last-ok":
        last = null;
        notesOpen = false;
        draw();
        return;
      case "notes":
        notesOpen = !notesOpen;
        draw();
        return;
      case "show": {
        const from = Number(target.dataset["from"]);
        const to = Number(target.dataset["to"]);
        const plain = plainTextOf(parseTourMarkdown(input.body)).text;
        deps.onShow?.(from, to, plain);
        return;
      }
    }
  });
  for (const field of [voiceInput, timingInput]) {
    field.addEventListener("change", () => {
      const files = [...(field.files ?? [])];
      field.value = "";
      void takeFiles(files);
    });
  }
  synthBox.addEventListener("change", () => {
    void setSynthetic(synthBox.checked);
  });
  for (const { radio } of wordsBoxes) {
    radio.addEventListener("change", () => {
      if (radio.checked) void setWords(radio.value === "sign" ? "sign" : null);
    });
  }
  creditField.addEventListener("change", () => {
    void setCredit(creditField.value);
  });
  node.addEventListener("dragover", (event) => {
    if ([...(event.dataTransfer?.types ?? [])].includes("Files")) {
      event.preventDefault();
      node.classList.add("ln-hot");
    }
  });
  node.addEventListener("dragleave", () => {
    node.classList.remove("ln-hot");
  });
  node.addEventListener("drop", (event) => {
    event.preventDefault();
    node.classList.remove("ln-hot");
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) void takeFiles(files);
  });

  return {
    node,
    update(next) {
      const was = input;
      input = next;
      if (next === null) {
        reads++;
        draw();
        return;
      }
      if (was?.blockId !== next.blockId) {
        facts = null;
        status = null;
        refusal = null;
        importError = null;
        last = null;
        notesOpen = false;
        creditField.value = "";
        draw();
      } else if (was.key === next.key && was.body === next.body) {
        return;
      }
      refresh();
    },
    settled: () => pending,
    takeFiles,
  };
}
