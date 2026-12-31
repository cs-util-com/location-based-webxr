/**
 * The sheets that come up from the lower edge, and the short notes, which have
 * to be in the uppermost one: nothing outside of an open sheet can be tapped.
 *
 * Sidecar: `page-sheets.ts.md`.
 */

import { elementIn } from "../../theater/page-elements";

export interface PageSheets {
  open(sheet: HTMLDialogElement): void;
  /** Closes all but `other`. */
  closeAll(other?: HTMLDialogElement): void;
  /** Closes the uppermost one. Whether there was any. */
  closeTop(): boolean;
  isAnyOpen(): boolean;
}

export function createPageSheets(
  sheets: readonly HTMLDialogElement[],
  notes: HTMLElement,
): PageSheets {
  const page = notes.parentElement!;
  /** The uppermost is the last. */
  let opened: HTMLDialogElement[] = [];
  for (const sheet of sheets) {
    elementIn(sheet, ".close").addEventListener("click", () => sheet.close());
    sheet.addEventListener("click", ({ target }) => {
      if (target === sheet) sheet.close();
    });
    sheet.addEventListener("close", () => {
      opened = opened.filter((other) => other !== sheet);
      (opened.at(-1) ?? page).append(notes);
    });
  }
  return {
    open(sheet) {
      if (sheet.open) return;
      sheet.showModal();
      opened.push(sheet);
      sheet.append(notes);
    },
    closeAll(other) {
      for (const sheet of [...opened].reverse()) {
        if (sheet !== other) sheet.close();
      }
    },
    closeTop() {
      const top = opened.at(-1);
      top?.close();
      return top !== undefined;
    },
    isAnyOpen: () => opened.length > 0,
  };
}
