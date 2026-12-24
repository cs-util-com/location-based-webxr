/**
 * The desktop's edits while an older unsaved draft is undecided: none may
 * start. The store's edit gate says whether one may and shows the question
 * when it may not (`DraftEditGate.mayEdit`); this module puts that answer
 * in front of a whole group of commands, one entry for each of them, and
 * in front of the page's own controls: its fields, file pickers, file
 * drops and grips.
 *
 * @see edit-lock.ts.md
 */

/** A command that changes nothing in the tour: it runs either way. */
export const PASSES = "passes";

/** For each member of `T`: `PASSES`, or what it answers when it is held
 *  back. Every member has to be named, so one added later does not compile
 *  before somebody decided it. */
export type HeldAnswers<T> = {
  readonly [K in keyof T]-?:
    | typeof PASSES
    | (NonNullable<T[K]> extends (...args: never[]) => infer R
        ? () => R
        : never);
};

/** `commands` with each one held back while `mayEdit` says no: it then
 *  answers as `held` names and never runs, so no file is read, no job
 *  starts and nothing reaches the draft. */
export function askFirst<T extends object>(
  mayEdit: () => boolean,
  commands: T,
  held: HeldAnswers<T>,
): T {
  const guarded: Record<string, unknown> = {
    ...(commands as Record<string, unknown>),
  };
  for (const [name, answer] of Object.entries(held)) {
    const run = guarded[name];
    if (typeof answer !== "function" || typeof run !== "function") continue;
    guarded[name] = (...args: unknown[]): unknown =>
      mayEdit()
        ? (run as (...a: unknown[]) => unknown)(...args)
        : (answer as () => unknown)();
  }
  return guarded as T;
}

/** On an element of the page whose fields and drops change no tour: the
 *  start card, the search, the player's position. Everything else asks. */
export const LOOK_ONLY_ATTR = "data-look-only";

/** What a creator drags to change the tour: a tree row's and a card's
 *  grip. */
const GRIPS = ".grip, [data-move], [data-drag]";

type TypedField = HTMLInputElement | HTMLTextAreaElement;

/** Input types without text: a press or a key changes them at once. */
const NOT_TYPED = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isTypedField(at: Element): at is TypedField {
  return (
    at instanceof HTMLTextAreaElement ||
    (at instanceof HTMLInputElement && !NOT_TYPED.has(at.type))
  );
}

/** A field that a press or a key changes at once. */
function isSwitchField(at: Element): boolean {
  return (
    at instanceof HTMLSelectElement ||
    (at instanceof HTMLInputElement && NOT_TYPED.has(at.type))
  );
}

/** Keys that only move about, in any field. */
const LOOKING_KEYS = new Set([
  "Tab",
  "Escape",
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
  "ContextMenu",
]);

/** Keys that move the cursor in a text. */
const CURSOR_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/** Whether `event` in the field or on the grip `at` would change it. */
function changingKey(event: KeyboardEvent, at: Element): boolean {
  const { key } = event;
  if (LOOKING_KEYS.has(key) || /^F\d+$/.test(key)) return false;
  // Ctrl+V and Ctrl+X change a text; the other shortcuts are the page's or
  // the browser's. With Alt it is a typed character (AltGr).
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    return isTypedField(at) && /^[vx]$/i.test(key);
  }
  if (!isTypedField(at)) return true;
  if (CURSOR_KEYS.has(key)) return false;
  // In a one-line field up and down step its number.
  return !(at instanceof HTMLTextAreaElement && key.startsWith("Arrow"));
}

/** The gate as the page's controls read it. */
export interface PageGate {
  holding(): boolean;
  mayEdit(): boolean;
}

/**
 * The controls under `root` while `gate` holds. A text field turns
 * read-only as it is entered, so an on-screen keyboard changes nothing
 * either; the first key that would change it, a tap into it, a press on a
 * switch, a slider, a picker or a grip, and a dropped file show the
 * question instead (`mayEdit`) and go no further. A field somewhere under
 * `LOOK_ONLY_ATTR` is left alone. New fields are held without being named
 * anywhere. Returns the end of it.
 */
export function guardPageControls(root: Document, gate: PageGate): () => void {
  const listening = new AbortController();
  /** The fields made read-only here; one the page made so stays so. */
  const held = new WeakSet<Element>();

  const controlOf = (event: Event): Element | null => {
    const at = event.target;
    if (!(at instanceof Element)) return null;
    if (at.closest(`[${LOOK_ONLY_ATTR}]`) !== null) return null;
    return at;
  };
  const holdBack = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    gate.mayEdit();
  };
  /** The text field `at` as the gate has it now: read-only while it holds;
   *  true when it is. */
  const settleField = (at: TypedField): boolean => {
    if (!gate.holding()) {
      if (held.delete(at)) at.readOnly = false;
      return false;
    }
    if (!at.readOnly) {
      at.readOnly = true;
      held.add(at);
    }
    return held.has(at);
  };
  const on = <K extends keyof DocumentEventMap>(
    type: K,
    run: (event: DocumentEventMap[K], at: Element) => void,
  ): void => {
    root.addEventListener(
      type,
      (event) => {
        const at = controlOf(event);
        if (at !== null) run(event, at);
      },
      { capture: true, signal: listening.signal },
    );
  };

  on("focusin", (_event, at) => {
    if (isTypedField(at)) settleField(at);
  });
  on("keydown", (event, at) => {
    const locked = isTypedField(at)
      ? settleField(at)
      : gate.holding() && (isSwitchField(at) || at.closest(GRIPS) !== null);
    if (locked && changingKey(event, at)) holdBack(event);
  });
  for (const type of ["pointerdown", "mousedown", "touchstart"] as const) {
    on(type, (event, at) => {
      if (isTypedField(at)) settleField(at);
      else if (
        gate.holding() &&
        (isSwitchField(at) || at.closest(GRIPS) !== null)
      ) {
        holdBack(event);
      }
    });
  }
  // A click also stands for a label's press, and for a file picker that
  // the page opens itself. A tap into a text is how typing starts on a
  // touch screen, where the keyboard would never come.
  on("click", (event, at) => {
    if (!gate.holding()) return;
    const touch = event.pointerType === "touch";
    if (isSwitchField(at) || (touch && isTypedField(at) && settleField(at))) {
      holdBack(event);
    }
  });
  // A file, or a text dragged into a field nobody entered yet.
  on("drop", (event, at) => {
    if (!gate.holding()) return;
    if (isTypedField(at) || event.dataTransfer?.types.includes("Files")) {
      holdBack(event);
    }
  });
  return () => {
    listening.abort();
  };
}
