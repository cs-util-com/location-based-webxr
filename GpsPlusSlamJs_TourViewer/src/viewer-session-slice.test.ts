/**
 * Why these tests matter: the open tour's status is what the placement,
 * the finish, the readout and the visitor's stations wait on. A manifest
 * marked settled by a late continuation of a closed tour, or a close that
 * forgot the label, would let one tour's state leak into the next.
 */
import { describe, expect, it } from "vitest";

import {
  selectIsOpening,
  selectManifestStatus,
  selectSettledTourOpen,
  selectTourLabel,
  selectTourOpenOrOpening,
  viewerSessionActions as act,
  viewerSessionReducer,
  type ViewerSessionState,
} from "./viewer-session-slice.js";

const run = (...actions: { type: string }[]): ViewerSessionState =>
  actions.reduce(
    viewerSessionReducer,
    viewerSessionReducer(undefined, { type: "init" }),
  );
const state = (s: ViewerSessionState) => ({ viewerSession: s });

describe("viewerSession", () => {
  it("starts with no tour, nothing opening, nothing pending", () => {
    const s = run();
    expect(s).toEqual({
      opening: false,
      status: "none",
      manifest: "settled",
      label: null,
    });
    expect(selectTourOpenOrOpening(state(s))).toBe(false);
  });

  it("an open runs: opening, then open with its manifest pending", () => {
    const opening = run(act.opening());
    expect(selectIsOpening(state(opening))).toBe(true);
    expect(selectTourOpenOrOpening(state(opening))).toBe(true);

    const opened = run(act.opening(), act.opened({ label: "a.zip" }));
    expect(opened).toEqual({
      opening: false,
      status: "open",
      manifest: "pending",
      label: "a.zip",
    });
    expect(selectTourLabel(state(opened))).toBe("a.zip");
    expect(selectSettledTourOpen(state(opened))).toBe(false);
  });

  it("the manifest settles or breaks once, while the tour is open", () => {
    const opened = [act.opening(), act.opened({ label: "a" })];
    expect(selectManifestStatus(state(run(...opened, act.settled())))).toBe(
      "settled",
    );
    expect(selectSettledTourOpen(state(run(...opened, act.settled())))).toBe(
      true,
    );
    expect(selectManifestStatus(state(run(...opened, act.broken())))).toBe(
      "broken",
    );
    // A second answer for the same manifest changes nothing.
    expect(
      selectManifestStatus(state(run(...opened, act.broken(), act.settled()))),
    ).toBe("broken");
  });

  it("a settle with no tour open is ignored", () => {
    expect(run(act.settled())).toEqual(run());
    expect(run(act.broken())).toEqual(run());
  });

  it("a failed open stops opening and leaves the state as it was", () => {
    expect(run(act.opening(), act.failed())).toEqual(run());
  });

  it("opened without an open running is ignored", () => {
    expect(run(act.opened({ label: "a" }))).toEqual(run());
  });

  it("a close empties the tour but not an open running", () => {
    const open = [act.opening(), act.opened({ label: "a" }), act.settled()];
    expect(run(...open, act.tourClosed())).toEqual(run());
    // The open that closes the tour before it is still opening.
    const s = run(...open, act.opening(), act.tourClosed());
    expect(s).toEqual({ ...run(), opening: true });
    expect(selectIsOpening(state(s))).toBe(true);
  });

  // Why: every open closes the tour before it, most often when there is
  // none; a close of nothing must leave the state as it is, so selectors
  // and subscribers comparing by reference see no change.
  it("a close with no tour open keeps the state object", () => {
    for (const before of [run(), run(act.opening())]) {
      expect(viewerSessionReducer(before, act.tourClosed())).toBe(before);
    }
  });
});
