/**
 * The desktop editor's draft question as a dialog over the editor: Restore,
 * "Just look" and "Delete it". The rest of the page is inert while it
 * shows, so nothing can be edited before it is answered; what the answers
 * do is `draft-offer.ts`'s.
 *
 * @see draft-dialog.ts.md
 */
import { DRAFT_DELETING } from "../draft-edit-gate.js";
import type { DraftOfferAnswers, DraftOfferView } from "./draft-offer.js";
import { holdOutside } from "./editor-modals.js";

const DELETE_LABEL = "Delete it";

/** The dialog's elements (`edit.html`, `#draft-modal`). */
export interface DraftDialogDom {
  readonly backdrop: HTMLElement;
  /** The box with the dialog role: holds the focus while no button may. */
  readonly box: HTMLElement;
  readonly text: HTMLElement;
  readonly error: HTMLElement;
  readonly restore: HTMLButtonElement;
  readonly look: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
}

export interface DraftDialog {
  /** The question as `view` has it, answered by `answers`; null: gone. */
  render(view: DraftOfferView | null, answers: () => DraftOfferAnswers): void;
  isOpen(): boolean;
  /** Escape: "Just look", the answer that changes nothing. Nothing while
   *  "Delete it" runs. */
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
        button.disabled = view.deleting;
      }
      if (!shown) {
        opener = document.activeElement;
        dom.backdrop.hidden = false;
        release = holdOutside(dom.backdrop);
        dom.restore.focus();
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
