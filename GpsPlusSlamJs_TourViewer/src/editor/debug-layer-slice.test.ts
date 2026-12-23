/**
 * Why these tests matter: the debug layer's state moved from the page's
 * variables and the switch's DOM into the store, so the map and the 3D
 * view on the globe draw from one copy. A drawing kept after its layer
 * stopped would leave captures on the globe of a tour that closed; a
 * capture without a finite place would put a thumbnail at the Earth's
 * centre; a name drawn twice would give one thumbnail two places.
 */

import { describe, expect, it } from "vitest";
import {
  debugLayerActions as act,
  debugLayerReducer as reduce,
  debugPlacesOf,
  initialDebugLayerState,
  selectDebugCardShown,
  selectDebugLayer,
} from "./debug-layer-slice.js";
import { createTourViewerStore } from "../tour-viewer-session.js";

const A = { image: "images/a.jpg", lat: 48.1, lon: 11.5, alt: 520 };
const B = { image: "images/b.jpg", lat: 48.2, lon: 11.6, alt: 521 };

describe("debugLayer", () => {
  it("starts shown, with nothing drawn and no source", () => {
    expect(reduce(undefined, { type: "@@init" })).toEqual(
      initialDebugLayerState,
    );
    expect(initialDebugLayerState).toEqual({
      shown: true,
      source: null,
      captures: null,
      status: "",
    });
  });

  it("a start shows the layer again and forgets an earlier drawing", () => {
    let s = reduce(undefined, act.started({ source: "walk" }));
    s = reduce(s, act.drawn({ captures: [A] }));
    s = reduce(s, act.shownChanged({ on: false }));
    s = reduce(s, act.started({ source: "added" }));
    expect(s).toEqual({
      shown: true,
      source: "added",
      captures: null,
      status: "",
    });
  });

  it("keeps the drawn captures in order, by name and place only", () => {
    let s = reduce(undefined, act.started({ source: "walk" }));
    s = reduce(s, act.drawn({ captures: [{ ...B, extra: 1 } as typeof B, A] }));
    expect(s.captures).toEqual([B, A]);
  });

  it("ignores a drawing while no layer runs (a decode that ended after the stop)", () => {
    const s = reduce(undefined, act.drawn({ captures: [A] }));
    expect(s.captures).toBeNull();
  });

  it("a clear drops the drawing and the source, and keeps the switch", () => {
    let s = reduce(undefined, act.started({ source: "added" }));
    s = reduce(s, act.drawn({ captures: [A, B] }));
    s = reduce(s, act.shownChanged({ on: false }));
    s = reduce(s, act.cleared());
    expect(s).toEqual({
      shown: false,
      source: null,
      captures: null,
      status: "",
    });
  });

  it("holds the panel's status line, whatever the layer does, until it is said again", () => {
    let s = reduce(
      undefined,
      act.statusSaid({ line: "Reading the debug data..." }),
    );
    expect(s.status).toBe("Reading the debug data...");
    s = reduce(s, act.started({ source: "walk" }));
    s = reduce(s, act.cleared());
    expect(s.status).toBe("Reading the debug data...");
    s = reduce(s, act.statusSaid({ line: "" }));
    expect(s.status).toBe("");
    // A line that is no string says nothing rather than "undefined".
    s = reduce(s, act.statusSaid({ line: 3 as unknown as string }));
    expect(s.status).toBe("");
  });

  it("refuses a source it does not know", () => {
    const s = reduce(
      undefined,
      act.started({ source: "elsewhere" as unknown as "walk" }),
    );
    expect(s.source).toBeNull();
  });

  it("is mounted as a page slice of the tour viewer's store", () => {
    const store = createTourViewerStore(undefined, {
      debugLayer: reduce,
    });
    store.dispatch(act.started({ source: "walk" }));
    store.dispatch(act.drawn({ captures: [A] }));
    expect(selectDebugLayer(store.getState()).captures).toEqual([A]);
  });
});

describe("debugPlacesOf", () => {
  it("drops captures without a name or a finite place, and a name drawn twice", () => {
    expect(
      debugPlacesOf([
        A,
        { ...B, image: "" },
        { ...B, lat: Number.NaN },
        { ...B, lon: Infinity },
        { ...B, alt: "1" },
        { ...B, lat: 91 },
        { ...B, lon: -181 },
        { ...A, lat: 0 },
        B,
      ]),
    ).toEqual([A, B]);
  });
});

describe("whether the debug card shows", () => {
  const card = (...actions: Parameters<typeof reduce>[1][]) =>
    selectDebugCardShown({
      debugLayer: actions.reduce(reduce, initialDebugLayerState),
    });

  // Why: a tour without debug data is what a first-time visitor opens; the
  // card would offer a tool over the 3D view that shows them nothing.
  it("stays away from a tour without debug data", () => {
    expect(card()).toBe(false);
    expect(
      card(act.started({ source: "walk" }), act.cleared()),
      "the tour with the walk closed",
    ).toBe(false);
  });

  // Why: the card says what the layer came to, also that a walk places
  // nothing: that must be readable while the layer has a source.
  it.each(["walk", "added"] as const)("shows for the %s's layer", (source) => {
    expect(card(act.started({ source }))).toBe(true);
    expect(card(act.started({ source }), act.drawn({ captures: [A] }))).toBe(
      true,
    );
  });

  // Why: "Show debug data" switched off takes everything of the layer out
  // of the view; the switch, in the View menu, brings it back.
  it("goes and comes with the switch", () => {
    const started = act.started({ source: "walk" });
    const off = act.shownChanged({ on: false });
    expect(card(started, off)).toBe(false);
    expect(card(started, off, act.shownChanged({ on: true }))).toBe(true);
  });

  // Why: the first add comes from the File menu, which closes as it is
  // chosen; reading a long recording would then show nothing anywhere.
  it("shows while a file is being added, and goes when it was refused", () => {
    expect(card(act.addingChanged({ on: true }))).toBe(true);
    expect(
      card(act.addingChanged({ on: true }), act.addingChanged({ on: false })),
    ).toBe(false);
  });
});
