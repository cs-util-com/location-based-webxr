/**
 * Test-only: a viewer's state at a given point, with a walk of 30 m
 * stretches, for the tests of its slice, loader and page.
 */
import { configureStore } from "@reduxjs/toolkit";

import type { PackageStretch } from "../splat-view/splat-package-format.js";
import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import {
  initialViewerState,
  viewerActions as A,
  viewerReducer,
} from "../splat-viewer/viewer-slice.js";
import type { Span } from "../splat-viewer/walk-path.js";

/** Stretch `number` of a walk, good unless said otherwise. */
export const walkStretch = (
  number: number,
  change: Partial<PackageStretch> = {},
): PackageStretch => ({
  number,
  fromM: (number - 1) * 30,
  toM: number * 30,
  photos: 40,
  attempts: 1,
  verdict: "good",
  marked: false,
  reasons: [],
  atCameraDb: 25,
  heldOutDb: 24,
  splat: `stretches/0${String(number)}.ply`,
  ...change,
});

export interface WalkSetup {
  readonly stretches?: readonly PackageStretch[];
  /** The line's pieces; one over the whole walk if absent, null for none. */
  readonly pieces?: readonly Span[] | null;
  readonly keep?: number;
  readonly startAt?: number | null;
  readonly from?: { readonly atM: number; readonly walking: boolean };
  /** The numbers loaded; all if absent. */
  readonly loaded?: readonly number[];
}

export const FILE = "f1";

/** A store with a walk open and in view. */
export function viewerStore({
  stretches = [1, 2, 3].map((n) => walkStretch(n)),
  pieces = [{ fromM: 0, toM: stretches.at(-1)?.toM ?? 0 }],
  keep = 5,
  startAt = null,
  from,
  loaded = stretches.filter((s) => s.splat !== null).map((s) => s.number),
}: WalkSetup = {}) {
  const store = configureStore({
    reducer: viewerReducer,
    preloadedState: initialViewerState(keep),
  });
  store.dispatch(A.opening({ file: FILE, name: "walk-splat.zip" }));
  store.dispatch(
    A.opened({
      ...{ file: FILE, stretches, pieces, lineDamaged: false, startAt },
      ...(from === undefined ? {} : { from }),
    }),
  );
  for (const number of loaded) {
    store.dispatch(V.stretchLoading({ file: FILE, number }));
    store.dispatch(V.stretchLoaded({ file: FILE, number }));
  }
  store.dispatch(A.seen());
  return store;
}
