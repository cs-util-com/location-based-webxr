/**
 * Keeps the stretches loaded that the person needs: the one they stand in
 * first, then the next one along the walk, and lets far ones go. One loads at
 * a time. It follows the store and reports to it; what the page knows of a
 * stretch is in the store, the splats are in the layer.
 *
 * @see stretch-loader.ts.md
 */

import type { SplatPackageRead } from "../splat-view/read-splat-package.js";
import type { SplatLayer } from "../splat-view/splat-layer.js";
import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import { within } from "./time-limit.js";
import {
  heldAt,
  shownStretches,
  viewerActions as A,
  type ViewerState,
} from "./viewer-slice.js";
import { type TroubleKind, TROUBLE_OF_STRETCH } from "./viewer-words.js";

/** Seen time a stretch may take to be read, and again to be drawn, ms. */
export const LOAD_LIMIT_MS = 60_000;

/** What became of a stretch, for the log. */
export type LoadNote =
  | { readonly kind: "started"; readonly number: number }
  | {
      readonly kind: "loaded";
      readonly number: number;
      readonly splats: number;
      readonly bytes: number;
      readonly readMs: number;
      readonly drawMs: number;
    }
  | {
      readonly kind: "refused";
      readonly number: number;
      readonly why: string;
    }
  | { readonly kind: "let-go"; readonly number: number }
  | { readonly kind: "late"; readonly number: number };

export interface StretchLoaderDeps {
  readonly store: {
    getState(): ViewerState;
    dispatch(action: ReturnType<(typeof V)[keyof typeof V]>): unknown;
    dispatch(action: ReturnType<typeof A.stopped>): unknown;
    subscribe(listener: () => void): () => void;
  };
  /** The opening these stretches are of. */
  readonly file: string;
  readonly readStretch: Extract<
    SplatPackageRead,
    { kind: "read" }
  >["readStretch"];
  readonly layer: Pick<SplatLayer, "add" | "remove">;
  readonly onNote: (note: LoadNote) => void;
  /** A clock in ms. */
  readonly now: () => number;
  readonly limitMs?: number;
}

/** Starts to follow the store; the result stops it. The layer stays the
 *  caller's to dispose. */
export function followWalk(deps: StretchLoaderDeps): () => void {
  const { store, file, layer, onNote, now } = deps;
  const { limitMs = LOAD_LIMIT_MS } = deps;
  const off = new AbortController();
  /** What the work gives, or "late"; no longer waited for once stopped. */
  const inTime = <T>(work: Promise<T>): Promise<T | "late"> =>
    within(work, limitMs, undefined, off.signal);
  let stopped = false;
  let loading = false;
  /** Why the last stretch that cannot be shown cannot. */
  let trouble: TroubleKind = "damaged";

  const refuse = (number: number, sentence: string, why: string): void => {
    onNote({ kind: "refused", number, why });
    store.dispatch(V.stretchRefused({ file, number, sentence }));
    if (shownStretches(store.getState()).length === 0) {
      store.dispatch(A.stopped({ file, kind: trouble }));
    }
  };

  const stuck = (number: number, why: string): void => {
    trouble = "stuck";
    refuse(number, `Stretch ${String(number)} cannot be drawn.`, why);
  };

  const late = (number: number): void => {
    onNote({ kind: "late", number });
    store.dispatch(A.stopped({ file, kind: "stuck" }));
  };

  /** Rejects where the reading or the drawing does. */
  const load = async (number: number): Promise<void> => {
    onNote({ kind: "started", number });
    const startedAt = now();
    const stretch = await inTime(deps.readStretch(number));
    if (stopped) return;
    if (stretch === "late") return late(number);
    if (stretch.kind === "refused") {
      const { kind, sentence } = stretch.refusal;
      trouble = TROUBLE_OF_STRETCH[kind];
      refuse(number, sentence, kind);
      return;
    }
    const readAt = now();
    const bytes = stretch.bytes.byteLength;
    const added = await inTime(layer.add(number, stretch));
    if (stopped) return;
    if (added === "late") return late(number);
    if (added.kind === "loaded") {
      onNote({
        kind: "loaded",
        number,
        splats: stretch.splats,
        bytes,
        readMs: readAt - startedAt,
        drawMs: now() - readAt,
      });
      store.dispatch(V.stretchLoaded({ file, number }));
    } else {
      stuck(number, added.kind === "failed" ? added.reason : "removed");
    }
  };

  const step = (): void => {
    const s = store.getState();
    if (stopped || s.trouble !== null || s.view.file?.id !== file) return;
    const held = heldAt(s);
    // Room is made first: a phone may not have it for one more.
    const far = s.view.stretches.find(
      (x) => x.status === "loaded" && !held.includes(x.number),
    )?.number;
    if (far !== undefined) {
      layer.remove(far);
      onNote({ kind: "let-go", number: far });
      // Which calls this again, for the rest.
      store.dispatch(V.stretchLetGo({ file, number: far }));
      return;
    }
    if (loading) return;
    const next = held.find((number) =>
      s.view.stretches.some(
        (x) => x.number === number && x.status === "waiting",
      ),
    );
    if (next === undefined) return;
    loading = true;
    store.dispatch(V.stretchLoading({ file, number: next }));
    void load(next)
      .catch((error: unknown) => {
        // Else it would be "loading" for good, and the walk wait for it.
        if (stopped) return;
        stuck(next, error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        loading = false;
        step();
      });
  };

  const unsubscribe = store.subscribe(step);
  step();
  return () => {
    stopped = true;
    off.abort();
    unsubscribe();
  };
}
