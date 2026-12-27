/**
 * The desktop editor's draft question as a dialog over the editor: Restore,
 * "Just look" and "Delete it"; after a Restore that broke off, the reason
 * and a reload instead. The rest of the page is inert while it shows, so
 * nothing can be edited before it is answered; what the answers do is
 * `draft-offer.ts`'s.
 *
 * @see draft-dialog.ts.md
 */
import { DRAFT_DELETING } from "../draft-edit-gate.js";
import type { DraftOfferAnswers, DraftOfferView } from "./draft-offer.js";
import { holdOutside } from "./editor-modals.js";

const DELETE_LABEL = "Delete it";
const RELOAD_LABEL = "Reload the page";
const RELOADING = "Reloading...";

/** The dialog's elements (`edit.html`, `#draft-modal`). */
export interface DraftDialogDom {
  readonly backdrop: HTMLElement;
  /** The box with the dialog role: holds the focus while no button may. */
  readonly box: HTMLElement;
  readonly text: HTMLElement;
  /** What the three answers do. */
  readonly explain: HTMLElement;
  readonly error: HTMLElement;
  readonly restore: HTMLButtonElement;
  readonly look: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
  readonly reload: HTMLButtonElement;
}

export interface DraftDialog {
  /** The question as `view` has it, answered by `answers`; null: gone. */
  render(view: DraftOfferView | null, answers: () => DraftOfferAnswers): void;
  isOpen(): boolean;
  /** Escape: "Just look", the answer that changes nothing. Nothing while
   *  "Delete it" runs, or once only a reload goes on. */
  escape(): void;
}

export function wireDraftDialog(dom: DraftDialogDom): DraftDialog {
  let answer: (() => DraftOfferAnswers) | null = null;
  let release: (() => void) | null = null;
  /** What had the focus when the dialog came, to go back to. */
  let opener: Element | null = null;

  dom.restore.addEventListener("click", () => answer?.().restore());
  dom.look.addEventListener("click", () => answer?.().justLook());
  dom.remove.addEventListener("click", () => void answer?.().deleteIt());
  dom.reload.addEventListener("click", () => void reload());

  function offerReload(): void {
    dom.reload.disabled = false;
    dom.reload.textContent = RELOAD_LABEL;
    dom.reload.focus();
  }

  /** Offered again at its end: the browser may have asked before the page
   *  went, and the creator stayed. */
  async function reload(): Promise<void> {
    dom.reload.disabled = true;
    dom.reload.textContent = RELOADING;
    try {
      await answer?.().reload();
    } finally {
      offerReload();
    }
  }

  function hide(): void {
    if (dom.backdrop.hidden) return;
    dom.backdrop.hidden = true;
    answer = null;
    release?.();
    release = null;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    opener = null;
  }

  return {
    render(view, answers) {
      if (view === null) {
        hide();
        return;
      }
      const shown = !dom.backdrop.hidden;
      const wasDeleting = dom.remove.disabled;
      answer = answers;
      dom.text.textContent = view.text;
      dom.error.textContent = view.failed ?? "";
      dom.error.hidden = view.failed === null;
      dom.remove.textContent = view.deleting ? DRAFT_DELETING : DELETE_LABEL;
      for (const button of [dom.restore, dom.look, dom.remove]) {
        button.disabled = view.deleting || view.reloadOnly;
        button.hidden = view.reloadOnly;
      }
      // Named apart: a description is read out also where it is hidden.
      dom.text.hidden = view.reloadOnly;
      dom.explain.hidden = view.reloadOnly;
      dom.box.setAttribute(
        "aria-describedby",
        view.reloadOnly ? dom.error.id : `${dom.text.id} ${dom.explain.id}`,
      );
      const reloadShown = !dom.reload.hidden;
      dom.reload.hidden = !view.reloadOnly;
      if (!shown) {
        opener = document.activeElement;
        dom.backdrop.hidden = false;
        release = holdOutside(dom.backdrop);
        dom.restore.focus();
      } else if (view.reloadOnly && !reloadShown) {
        offerReload();
      } else if (view.deleting) {
        // Its button is off now: the focus stays in the dialog.
        dom.box.focus();
      } else if (wasDeleting) {
        dom.remove.focus();
      }
    },
    isOpen: () => !dom.backdrop.hidden,
    escape() {
      if (!dom.look.disabled) answer?.().justLook();
    },
  };
}
