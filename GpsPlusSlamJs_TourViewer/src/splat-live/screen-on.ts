/**
 * Keeps the screen on while the live page works, and a while longer when a
 * finished splat waits to be saved: a dark phone stops the training, and may
 * drop the page with everything in it.
 *
 * @see screen-on.ts.md
 */

import type {
  RunGuard,
  RunGuardNote,
} from "gps-plus-slam-app-framework/utils/run-guard";

import { canSave, type LiveState, unsaved } from "./live-slice.js";

/** How long an unsaved splat keeps the screen on after the run, ms. */
export const WAITS_MS = 10 * 60_000;

const WORDS: Readonly<Record<RunGuardNote, string>> = {
  held: "the screen is kept on",
  released: "the device no longer keeps the screen on",
  hidden: "the page is hidden",
  visible: "the page is visible",
};

export interface ScreenOnDeps {
  readonly store: {
    getState(): Pick<
      LiveState,
      "phase" | "kept" | "finished" | "save" | "export" | "sharper" | "unseen"
    >;
    subscribe(heard: () => void): () => void;
  };
  /** Starts the guard, which tells `note` what happens. */
  readonly guard: (note: (what: RunGuardNote) => void) => RunGuard;
  readonly log: (line: string) => void;
}

/** What the page has to do with the screen. */
function needOf(
  s: ReturnType<ScreenOnDeps["store"]["getState"]>,
): "works" | "waits" | "none" {
  if (s.phase === "start" || s.phase === "returned") return "none";
  // Nothing calculates while it asks, but the answer may take a moment.
  if (s.phase === "asking") return "waits";
  if (s.phase !== "ended" && s.phase !== "failed") return "works";
  // An export is of the shown splat alone.
  const exported = s.export.status === "done";
  const left = unsaved(exported ? { ...s, save: "saved" } : s);
  const safe = !canSave(s) || left.length === 0;
  return safe ? "none" : "waits";
}

/** Watches the store until the returned function is called. */
export function keepScreenOn({ store, guard, log }: ScreenOnDeps): () => void {
  let on: RunGuard | null = null;
  let last: "works" | "waits" | "none" = "none";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = (): void => {
    clearTimeout(timer);
    on?.end();
    on = null;
  };
  const watch = (): void => {
    const need = needOf(store.getState());
    if (need === last) return;
    last = need;
    if (need === "none") {
      off();
      return;
    }
    clearTimeout(timer);
    // A splat once saved and then asked for again needs no second watch.
    if (need === "works") on ??= guard((what) => log(WORDS[what]));
    else timer = setTimeout(off, WAITS_MS);
  };
  watch();
  const unsubscribe = store.subscribe(watch);
  return () => {
    unsubscribe();
    off();
  };
}
