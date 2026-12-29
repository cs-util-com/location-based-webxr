/**
 * The rebuilt zip's hand-off (code book refactor plan M2, split out of
 * `creator-setup.ts`): the Finish saves the rebuilt zip by itself and the
 * one button left saves it again (the 2026-10-08 field test, F4; owner
 * decisions D-F4a, D-F4b), the result line, and the "replace the hosted
 * file" steps a save earns.
 *
 * @see creator-handoff.ts.md
 */

import {
  driveFileAddress,
  driveReplaceSteps,
  FINISH_LABELS,
  finishSaveStatus,
} from "./qr-author-mode.js";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { isDriveUrl } from "./open-errors.js";
import { hostReplaceText, type TourHost } from "./tour-host.js";
import { tourDocumentActions } from "./tour-document.js";
import type { NewestBytes } from "./tour-document-save.js";
import type { TourViewerSeams } from "./seams.js";
import type { TourViewerSession } from "./tour-viewer-session.js";

/** The elements the hand-off owns (all in step 4's tail, outside AR). */
export interface CreatorHandoffDom {
  downloadButton: HTMLButtonElement;
  finishStatus: HTMLElement;
  replaceHelp: HTMLElement;
  replaceHelpGeneric: HTMLElement;
  replaceHelpDrive: HTMLElement;
  /** Step 6's "copy the file's Drive address", shown with the Drive steps. */
  replaceDriveCopy: HTMLButtonElement;
}

/** The Drive address button's labels (polish round M2, step 6). */
export const DRIVE_COPY_LABELS = {
  idle: "Copy the file's Drive address",
  busy: "Copying…",
  done: "Copied - paste it into a new browser tab",
  failed: (address: string) => `Could not copy - the address is ${address}`,
} as const;

export interface CreatorHandoff {
  /**
   * Save the rebuilt zip to this phone - the Finish's own save, and the
   * button's. `notes`: the result sentences the Finish shows after the
   * save's status (the code's position, a walk left out, photos not
   * placed); kept for the button's later saves. The button calls it
   * without them.
   */
  save(notes?: string): void;
  /**
   * The rebuilt zip waits for the button: a save would start inside an AR
   * session still running (F4 milestone review #1, #6). The line says it is
   * not saved, with the Finish's `notes`, and the button is live.
   */
  offer(notes: string): void;
  /** A tour closed: the button, the line and the steps are stale. */
  reset(): void;
}

export function wireCreatorHandoff(deps: {
  ctx: TourViewerSession;
  seams: Pick<TourViewerSeams, "downloadZip"> &
    Partial<Pick<TourViewerSeams, "copyText">>;
  dom: CreatorHandoffDom;
  /** Re-render the panel (a delivered file changes the save guard). */
  render: () => void;
  /** The host chosen in step 1 (`tour-host.ts`), read at each save; null
   *  or absent: none chosen, and the paragraph about every host stays. */
  host?: () => TourHost | null;
  /** A save delivered this file, of the tour still open: what it carries
   *  is marked in the draft, which follows the key it opens under. */
  onDelivered?: (
    rebuilt: Pick<NewestBytes, "blob" | "written"> & { filename: string },
  ) => void;
}): CreatorHandoff {
  const { ctx, seams, dom } = deps;
  /** The open tour's Drive address while the Drive steps show. */
  let driveAddress: string | null = null;
  /** The page's paragraph about every host, put back when a tour closes. */
  const everyHostText = dom.replaceHelpGeneric.textContent;
  /** The Finish's result sentences, shown after the save's status. */
  let notes = "";
  function drive(): boolean {
    return ctx.session !== null && isDriveUrl(ctx.session.archive.url);
  }
  /** The status line: what the save did, then the Finish's notes. */
  function showStatus(line: string): void {
    dom.finishStatus.textContent = [line, notes]
      .filter((s) => s !== "")
      .join(" ");
  }
  /** The replace instructions for the open tour's host: a Drive tour gets
   *  its own numbered steps with the zip's name (plan §2 decision 1). */
  function presentReplaceSteps(filename: string): void {
    const onDrive = drive();
    dom.replaceHelpGeneric.hidden = onDrive;
    dom.replaceHelpDrive.hidden = !onDrive;
    // The file's Drive address, for the Drive website's upload (the
    // owner's way to replace a Drive tour); none when it cannot be read.
    driveAddress = onDrive
      ? driveFileAddress(ctx.session?.archive.url ?? "")
      : null;
    dom.replaceDriveCopy.hidden = driveAddress === null;
    dom.replaceDriveCopy.textContent = DRIVE_COPY_LABELS.idle;
    if (!onDrive) {
      // The chosen host's own words (polish round M2, step 6), else the
      // paragraph about every host.
      const host = deps.host?.() ?? null;
      dom.replaceHelpGeneric.textContent =
        (host === null ? null : hostReplaceText(host)) ?? everyHostText;
      return;
    }
    const hosted = ctx.session?.hostedFileName() ?? null;
    const { steps } = driveReplaceSteps(hosted ?? filename, hosted !== null);
    dom.replaceHelpDrive.textContent = steps
      .map((step, i) => `${String(i + 1)}. ${step}`)
      .join("\n");
  }
  function save(next?: string): void {
    if (next !== undefined) notes = next;
    const saves = ctx.saves;
    const rebuilt = saves?.newest() ?? null;
    if (saves === null || rebuilt === null) return;
    const { fileName } = saves;
    // Async-UI rule: in-progress before the await, the durable end state
    // after; nothing saved (a dismissed save picker) keeps the button live.
    dom.downloadButton.disabled = true;
    dom.downloadButton.textContent = FINISH_LABELS.saving;
    // A tour can be closed while the save is open. Every post-await path
    // re-checks the generation: a save that settled after a close would
    // reveal the steps on the CLOSED tour's panel - invisible then, on
    // screen the moment the next tour reached its finish (PR #440 review).
    const openGeneration = ctx.openGeneration;
    // Always the plain save (D-F4b), also where the phone could share: the
    // Finish's own save has no fresh tap, which a share sheet needs; a
    // seam that throws becomes a rejection here, not a broken Finish.
    Promise.resolve()
      .then(() => seams.downloadZip(rebuilt.blob, fileName))
      .then(
        (delivered) => {
          if (openGeneration !== ctx.openGeneration) return;
          // Saved: the guard stops asking, and Finish comes back (U2).
          if (delivered && ctx.saves === saves && saves.newest() === rebuilt) {
            saves.markDelivered(rebuilt.blob);
            // The document's save status says it, as the desktop's does -
            // unless the Finish that made the file failed after it, whose
            // failure the panel keeps saying (`saveDelivered` clears it).
            if (ctx.tourDocument.state().save.error === null) {
              ctx.store.dispatch(
                tourDocumentActions.saveDelivered({
                  inPlace: false,
                  name: fileName,
                }),
              );
            }
            deps.render();
          }
          dom.downloadButton.disabled = false;
          dom.downloadButton.textContent = FINISH_LABELS.saveAgain;
          showStatus(
            finishSaveStatus(
              delivered,
              fileName,
              drive(),
              ctx.session?.fromFile === true,
            ),
          );
          // REVEAL-ONLY: the replace instructions are earned by a save that
          // delivered, and a later save that did not takes nothing back -
          // they are the flow's last instruction (PR #439 review #3). Only
          // `reset`, on a tour close, hides them again.
          if (delivered) {
            deps.onDelivered?.({ ...rebuilt, filename: fileName });
            presentReplaceSteps(fileName);
            dom.replaceHelp.hidden = false;
          }
        },
        (err: unknown) => {
          if (openGeneration !== ctx.openGeneration) return;
          dom.downloadButton.disabled = false;
          dom.downloadButton.textContent = FINISH_LABELS.saveAgain;
          showStatus(
            FINISH_LABELS.saveFailed(
              err instanceof Error ? err.message : String(err),
            ),
          );
        },
      );
  }
  dom.downloadButton.textContent = FINISH_LABELS.saveAgain;
  dom.downloadButton.addEventListener("click", () => {
    save();
  });
  // Async-UI rule: busy before the await, the outcome after; a failed copy
  // shows the address so it can still be copied by hand.
  dom.replaceDriveCopy.addEventListener("click", () => {
    const address = driveAddress;
    if (address === null) return;
    // The framework's one copy sequence (F7).
    void copyWithFeedback(dom.replaceDriveCopy, address, seams.copyText, {
      busy: DRIVE_COPY_LABELS.busy,
      done: DRIVE_COPY_LABELS.done,
      failed: DRIVE_COPY_LABELS.failed(address),
    });
  });

  return {
    save,
    offer: (next) => {
      notes = next;
      const newest = ctx.saves?.newest() ?? null;
      dom.downloadButton.disabled = newest === null;
      dom.downloadButton.textContent = FINISH_LABELS.saveAgain;
      showStatus(FINISH_LABELS.notSaved);
    },
    reset: () => {
      notes = "";
      dom.downloadButton.disabled = true;
      // The LABEL too: the save's continuation is generation-guarded and
      // returns without restoring it for a tour that closed underneath an
      // open save, so the next tour's finish would enable a button that
      // still reads "Saving…" (PR #441 review).
      dom.downloadButton.textContent = FINISH_LABELS.saveAgain;
      dom.finishStatus.textContent = "";
      dom.replaceHelp.hidden = true;
      // The Drive steps belonged to the closing tour's host (plan §5 #13).
      dom.replaceHelpDrive.hidden = true;
      dom.replaceHelpGeneric.hidden = false;
      dom.replaceHelpGeneric.textContent = everyHostText;
      driveAddress = null;
      dom.replaceDriveCopy.hidden = true;
    },
  };
}
