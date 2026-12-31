/**
 * "Import character...": reads a character file (the exchange PNG, or a
 * bare sheet), refuses it in words where it cannot be a character, and
 * asks for a name where none came with it. One flow for the maker's
 * library and the tour editor's Characters list, so both refuse the same
 * files with the same words.
 *
 * @see character-import.ts.md
 */
import { escapeHtml as esc } from "gps-plus-slam-app-framework/utils/escape-html";

import {
  checkSheetPixels,
  ImportRefusal,
  inspectExchange,
  isAsLargeAsAll,
  isCharacterFile,
  type InspectedExchange,
  posesOf,
  SHEET_H,
  standsAsCut,
} from "./character-exchange.js";
import type { Skeleton } from "../theater/skeleton.js";
import type {
  CharacterActions,
  CharacterBottom,
  SaveRequest,
} from "./character-library.js";
import type { ActionSizes } from "./character-record.js";
import { rowsOf, squareOf } from "./character-rows.js";
import { CUT_SETTINGS } from "./cut-settings.js";
import { decodePicture } from "./decode-picture.js";
import { canvasOf, pngOf } from "./maker-preview.js";
import type { RgbaImage } from "./rgba-image.js";

/** A file taken as a character, with the name it will carry. */
export interface AcceptedCharacter {
  readonly name: string;
  readonly steady: boolean;
  readonly describedAs: string;
  /** The four poses of the upper row: the file as it came, but for a lower
   *  row in it. */
  readonly framesBlob: Blob;
  /** The first pose as a picture of its own. */
  readonly imageBlob: Blob;
  /** The lower row, when the file has one. */
  readonly bottom?: CharacterBottom;
  /** The eight drawings below it, when the file has them. */
  readonly actions?: CharacterActions;
  /** The skeleton that a person corrected, when the file has a good one. */
  readonly skeleton?: Skeleton;
  /** What did not come with it, for a person; else empty. */
  readonly note: string;
  /** Why it has no name, for the question about it. */
  readonly whyNameless?: string;
}

/** The largest file taken as a character file, checked before it is read:
 *  an exchange file is at most 2048 x 3072 pixels, about 25 MB even with no
 *  compression at all. */
export const IMPORT_MAX_BYTES = 32 * 1024 * 1024;

const megabytes = (bytes: number): string =>
  `${String(Math.round((bytes / (1024 * 1024)) * 10) / 10)} MB`;

/** The first pose of a sheet, as its own picture. */
function firstCell(sheet: HTMLCanvasElement): Promise<Blob> {
  const cellW = Math.floor(sheet.width / 4);
  const c = document.createElement("canvas");
  c.width = cellW;
  c.height = sheet.height;
  const cell = [cellW, sheet.height] as const;
  c.getContext("2d")?.drawImage(sheet, 0, 0, ...cell, 0, 0, ...cell);
  return pngOf(c);
}

/** The pixels of a PNG whose bytes were checked. */
async function decoded(bytes: Uint8Array<ArrayBuffer>): Promise<RgbaImage> {
  try {
    // A file the system gave no type (or the wrong one) is still decoded as
    // what it is.
    return await decodePicture(
      new Blob([bytes], { type: "image/png" }),
      CUT_SETTINGS,
    );
  } catch {
    throw new ImportRefusal(
      "This picture could not be opened",
      "The file may be damaged. Ask for it again.",
    );
  }
}

/** The lower row: the half of a tall picture, or the PNG that came in the
 *  file, which stays as it is. */
async function bottomOf(
  { sizes, png }: NonNullable<InspectedExchange["bottom"]>,
  half: RgbaImage | undefined,
): Promise<CharacterBottom> {
  const own = png && new Uint8Array(png);
  const row = own ? await decoded(own) : half!;
  checkSheetPixels(row, (cell) => sizes[cell] !== null);
  const picture = own
    ? new Blob([own], { type: "image/png" })
    : await pngOf(canvasOf(row));
  return { sizes, picture };
}

/** The eight drawings in the lowest third of a picture. */
async function actionsOf(
  sizes: ActionSizes,
  row: RgbaImage,
): Promise<CharacterActions> {
  const all: CharacterActions[number][] = [];
  for (const [i, size] of sizes.entries()) {
    const picture = size && (await pngOf(canvasOf(squareOf(row, i))));
    all.push(size && picture ? { size, picture } : null);
  }
  return all;
}

/** Reads `file` as a character; throws an `ImportRefusal` in words. */
export async function readCharacterFile(
  file: Blob,
): Promise<AcceptedCharacter> {
  if (file.size > IMPORT_MAX_BYTES) {
    throw new ImportRefusal(
      "This file is too large to be a character",
      `A character file is at most ${megabytes(IMPORT_MAX_BYTES)}; this one is ${megabytes(file.size)}. Choose another file.`,
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = inspectExchange(bytes, file.type);
  const img = await decoded(bytes);
  // Both rows are looked at before the first of them is written.
  const [upper, lower, last] = rowsOf(img, img.height / SHEET_H);
  if (upper === undefined) throw new Error("a sheet has at least one row");
  checkSheetPixels(upper);
  const bottom = info.bottom && (await bottomOf(info.bottom, lower));
  const actions = info.actions && last && (await actionsOf(info.actions, last));
  const sheet = canvasOf(upper);
  return {
    name: info.name,
    steady: info.steady,
    describedAs: info.describedAs,
    note: info.note,
    ...(info.whyNameless && { whyNameless: info.whyNameless }),
    framesBlob: info.isTall
      ? await pngOf(sheet)
      : new Blob([new Uint8Array(posesOf(bytes))], { type: "image/png" }),
    imageBlob: await firstCell(sheet),
    ...(bottom && { bottom }),
    ...(actions && { actions }),
    ...(info.skeleton && { skeleton: info.skeleton }),
  };
}

/** Whether `file` is a character's own and not a new drawing: it has the record,
 *  or it lost that and shows all 16 drawings where such a file has them. The cut
 *  would take three rows of those for one of tall figures. Files of four and
 *  eight without a record are cut as what they are. */
export async function isOwnFile(file: Blob): Promise<boolean> {
  if (file.size > IMPORT_MAX_BYTES) return false;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isCharacterFile(bytes)) return true;
  if (!isAsLargeAsAll(bytes)) return false;
  const img = await decoded(bytes).catch(() => null);
  return img !== null && standsAsCut(rowsOf(img, 3)[0]!);
}

/** What the library is asked to save of an accepted file. Both places that
 *  import use it, so that neither forgets a part. */
export const saveRequestOf = ({
  name,
  steady,
  describedAs,
  framesBlob,
  imageBlob,
  bottom,
  actions,
  skeleton,
}: AcceptedCharacter): SaveRequest => ({
  ...{ name, steady, describedAs, frames: framesBlob, image: imageBlob },
  ...(bottom && { bottom }),
  ...(actions && { actions }),
  ...(skeleton && { skeleton }),
});

/** What is said behind the words about an import: what did not come with the
 *  file, and that this device did not keep the skeleton. Empty for neither. */
export function afterImport(
  { note }: Pick<AcceptedCharacter, "note">,
  { isSkeletonLost }: { readonly isSkeletonLost?: true },
): string {
  const lost = isSkeletonLost
    ? "Its skeleton could not be kept on this device."
    : "";
  const said = [note, lost].filter((words) => words !== "").join(" ");
  return said && `. ${said}`;
}

export interface ImportFlowDeps {
  /** Where a refusal is drawn. */
  readonly errBox: HTMLElement;
  /** Where the name is asked for. */
  readonly askBox: HTMLElement;
  /** "Choose another file" in the refusal card. */
  readonly chooseAgain: () => void;
  readonly toast: (message: string, error?: boolean) => void;
  /** Reads the file (`readCharacterFile`; a stand-in in tests). */
  readonly read?: (file: Blob) => Promise<AcceptedCharacter>;
  /** Runs each phase - reading the file, then (for a file without a name)
   *  asking for one - so the page can show which one is under way. */
  readonly during?: <T>(
    phase: ImportPhase,
    work: () => Promise<T>,
  ) => Promise<T>;
}

/** The phases of one import: the file being read, the name asked for. */
export type ImportPhase = "reading" | "asking";

/** One file at a time (`createImportFlow`); `cancel()` settles an open
 *  name question with nothing, quietly (its page closed or moved on). */
export type ImportFlow = ((file: Blob) => Promise<AcceptedCharacter | null>) & {
  cancel(): void;
};

function child<T extends HTMLElement>(root: HTMLElement, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`the card has no ${sel}`);
  return el;
}

/**
 * The flow for one file at a time: a refusal is drawn into the error card
 * (and toasted), a file without a name asks for one. Resolves to the
 * accepted file, or null (refused, or the question cancelled). A second
 * file while a question is open cancels that question, as `cancel()` does.
 */
export function createImportFlow(deps: ImportFlowDeps): ImportFlow {
  const { errBox, askBox } = deps;
  const read = deps.read ?? readCharacterFile;
  const during: NonNullable<ImportFlowDeps["during"]> =
    deps.during ?? ((_phase, work) => work());
  let pendingAsk: ((v: AcceptedCharacter | null) => void) | null = null;
  const run = async (file: Blob): Promise<AcceptedCharacter | null> => {
    pendingAsk?.(null);
    errBox.hidden = true;
    askBox.hidden = true;
    let r: AcceptedCharacter;
    try {
      r = await during("reading", () => read(file));
    } catch (e) {
      const known = e instanceof ImportRefusal;
      const title = known ? e.title : "This file did not work";
      const words = known
        ? e.words
        : "Something unexpected went wrong while reading it. Try again, or choose another file.";
      errBox.innerHTML = `<h3>${esc(title)}</h3><p>${esc(words)}</p><p class="small dim">Nothing was added.</p><div class="row"><button class="btn small" type="button" data-again>Choose another file</button><button class="link small" type="button" data-dismiss>Close</button></div>`;
      errBox.hidden = false;
      child(errBox, "[data-dismiss]").addEventListener(
        "click",
        () => (errBox.hidden = true),
      );
      child(errBox, "[data-again]").addEventListener("click", deps.chooseAgain);
      errBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
      deps.toast(`Not imported: ${title.toLowerCase()}`, true);
      return null;
    }
    if (r.name) return r;
    const url = URL.createObjectURL(r.imageBlob);
    askBox.innerHTML = `<div class="ask-head"><img class="thumb" alt="" src="${url}" /><div><b>This character has no name inside</b><p class="small dim">${esc(r.whyNameless ?? "The file is a good sheet, but its name did not come with it.")}${r.note && ` ${esc(r.note)}`} What is it called?</p></div></div>
    <label class="field">Name<input type="text" maxlength="40" placeholder="For example: Ranger Rita" data-name /></label>
    <p class="field-msg" data-msg hidden>Give it a name first, at least one letter.</p>
    <div class="row"><button class="btn primary small" type="button" data-keep>Import it</button><button class="btn small" type="button" data-cancel>Cancel</button></div>`;
    askBox.hidden = false;
    const input = child<HTMLInputElement>(askBox, "[data-name]");
    input.focus({ preventScroll: true });
    askBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return during("asking", () => asked(r, input, url));
  };

  /** The open name question, settled by Import it, Cancel, a second file
   *  or `cancel()`. */
  function asked(
    r: AcceptedCharacter,
    input: HTMLInputElement,
    url: string,
  ): Promise<AcceptedCharacter | null> {
    return new Promise((resolve) => {
      const done = (v: AcceptedCharacter | null): void => {
        if (pendingAsk === done) pendingAsk = null;
        askBox.hidden = true;
        URL.revokeObjectURL(url);
        resolve(v);
      };
      const keep = (): void => {
        const n = input.value.trim();
        if (!n) {
          child(askBox, "[data-msg]").hidden = false;
          input.focus();
          return;
        }
        done({ ...r, name: n });
      };
      pendingAsk = done;
      child(askBox, "[data-keep]").addEventListener("click", keep);
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        // The question goes, and the key would press what has the focus then.
        e.preventDefault();
        keep();
      });
      child(askBox, "[data-cancel]").addEventListener("click", () => {
        done(null);
        deps.toast("Not imported");
      });
    });
  }

  return Object.assign(run, {
    cancel: () => {
      pendingAsk?.(null);
    },
  });
}
