/**
 * The page's run of an edit that reads first (Paste, a folder's
 * Duplicate): the busy flag and a held "working" toast while it reads, then
 * the outcome said - a refusal by a toast, a made edit by `made`. Pure of
 * the DOM and the store: the page passes its own toast and flag.
 *
 * @see reading-edit-flow.ts.md
 */
/** Said for a Paste or a Duplicate asked for while another still reads
 *  its pictures (the Edit menu's title, the keys' toast): another one
 *  would make nothing. */
export const EDIT_STILL_RUNNING = "A paste or a duplicate is still running";

/** The working toast as the flow needs it: marked busy, then removed. */
interface WorkingToast {
  setAttribute(name: string, value: string): void;
  remove(): void;
}

/** What `runReadingEdit` needs from the page. */
export interface ReadingEditFlow<T> {
  /** The working toast's words, e.g. "Pasting...". */
  readonly working: string;
  /** The edit: what it made, or refused with words. */
  readonly run: () => Promise<
    T | { readonly kind: "refused"; readonly reason: string }
  >;
  /** Whether the editor that started it is still the page's: a tour
   *  switched meanwhile drops the outcome unsaid. */
  readonly current: () => boolean;
  /** Whether a Paste or a Duplicate still runs: this one then runs not
   *  at all and says so (`EDIT_STILL_RUNNING`). */
  readonly running: () => boolean;
  /** Sets the page's "an edit is running" flag. */
  readonly busy: (on: boolean) => void;
  /** Shows a toast; `held` keeps it until removed. */
  readonly toast: (text: string, held: boolean) => WorkingToast;
  /** Redraws the page from the document. */
  readonly refresh: () => void;
  /** Says and shows what the edit made. */
  readonly made: (result: T) => void;
}

function isRefused(value: unknown): value is { reason: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "refused"
  );
}

/** Runs `flow`; resolves once its outcome is said. The busy flag and the
 *  working toast go however `run` ends, a throw included. */
export async function runReadingEdit<T>(
  flow: ReadingEditFlow<T>,
): Promise<void> {
  if (flow.running()) {
    flow.toast(EDIT_STILL_RUNNING, false);
    return;
  }
  flow.busy(true);
  const working = flow.toast(flow.working, true);
  working.setAttribute("aria-busy", "true");
  try {
    const outcome = await flow.run();
    if (!flow.current()) return;
    flow.refresh();
    if (isRefused(outcome)) flow.toast(outcome.reason, false);
    else flow.made(outcome);
  } finally {
    working.remove();
    flow.busy(false);
  }
}
