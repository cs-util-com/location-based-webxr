/**
 * Why this test matters: every reader of the creator's selection (the
 * previews, the ring, the place buttons, a later sheet) acts on the object
 * it names. A selection that outlived its object's delete would point a
 * Move or an edit at nothing, and a tried radius that outlived its sheet
 * would draw a ring nobody sized. An item held by no finger would leave the
 * panel faded and deaf to every tap. Swept over random sequences of selects
 * (items, stations, unknown ids, clears), of the sheet's steps, of tried
 * radii, of the fingers' layer and what it holds, deletes and undos.
 */
import fc from "fast-check";
import type { TourPin } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { createCreatorDocument } from "./creator-document.js";
import {
  creatorSelectionActions,
  selectCreatorSelected,
  selectCreatorStationSheet,
} from "./creator-selection-slice.js";
import { documentObjects } from "./tour-document.js";
import { createTourViewerStore } from "./tour-viewer-session.js";
import { tourOf } from "./test-support/tour-of.js";

const IDS = ["a", "b", "c", "d", "e"] as const;

function pin(id: string, i: number): TourPin {
  return {
    id,
    kind: "shortText",
    view: "pin",
    caption: `pin ${id}`,
    createdAtIso: "2026-10-19T00:00:00.000Z",
    // 0.001 degrees of latitude (about 111 m) apart: one station each.
    geo: { lat: 48.52 + i * 0.001, lon: 9.05, alt: 340, headingDeg: 0 },
  };
}

type Op =
  | { readonly kind: "select"; readonly id: string | null }
  | {
      readonly kind: "selectStation";
      readonly index: number;
      /** Its line was tapped and the sheet came. */
      readonly opens: boolean;
    }
  | { readonly kind: "delete"; readonly id: string }
  | { readonly kind: "undo" }
  | { readonly kind: "sheet"; readonly to: keyof typeof SHEET_STEPS }
  | {
      readonly kind: "radius";
      readonly index: number;
      /** On the selected station, as a finger does; else on `index`. */
      readonly onSelected: boolean;
      readonly radiusM: number | null;
    }
  | { readonly kind: "fingers"; readonly ready: boolean }
  | {
      readonly kind: "held";
      readonly held: boolean;
      /** An item was tapped and the layer came first. */
      readonly takes: boolean;
    };

const SHEET_STEPS = {
  opening: creatorSelectionActions.sheetOpening,
  opened: creatorSelectionActions.sheetOpened,
  closed: creatorSelectionActions.sheetClosed,
} as const;

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("select" as const),
    id: fc.option(fc.constantFrom(...IDS, "nobody"), { nil: null }),
  }),
  // Heavier, with the radius: only the two in a row try one.
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("selectStation" as const),
      index: fc.nat({ max: 6 }),
      opens: fc.boolean(),
    }),
  },
  fc.record({
    kind: fc.constant("delete" as const),
    id: fc.constantFrom(...IDS),
  }),
  fc.record({ kind: fc.constant("undo" as const) }),
  fc.record({
    kind: fc.constant("sheet" as const),
    to: fc.constantFrom(
      "opening" as const,
      "opened" as const,
      "closed" as const,
    ),
  }),
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("radius" as const),
      index: fc.nat({ max: 6 }),
      onSelected: fc.boolean(),
      radiusM: fc.option(fc.integer({ min: 5, max: 200 }), { nil: null }),
    }),
  },
  fc.record({ kind: fc.constant("fingers" as const), ready: fc.boolean() }),
  fc.record({
    kind: fc.constant("held" as const),
    held: fc.boolean(),
    takes: fc.boolean(),
  }),
);

describe("the creator's selection", () => {
  it("names only what the document has, tries a radius only on the open sheet's station, and is held only by the fingers' layer beside no sheet", () => {
    /** How often a tried radius stood: none would prove nothing. */
    let tried = 0;
    /** How often a finger held an item. */
    let heldItems = 0;
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        const store = createTourViewerStore();
        const doc = createCreatorDocument(store);
        doc.open(tourOf(IDS.map(pin)));
        const stationIds = doc.state().stations.map((s) => s.id);
        /** The station the last radius was tried on. */
        let triedOn = "";
        for (const o of ops) {
          if (o.kind === "select") {
            store.dispatch(creatorSelectionActions.selected({ id: o.id }));
          } else if (o.kind === "selectStation") {
            const id = stationIds[o.index] ?? "gone";
            store.dispatch(
              creatorSelectionActions.selected({ id: `station:${id}` }),
            );
            if (o.opens) {
              store.dispatch(SHEET_STEPS.opening());
              store.dispatch(SHEET_STEPS.opened());
            }
          } else if (o.kind === "sheet") {
            store.dispatch(SHEET_STEPS[o.to]());
          } else if (o.kind === "radius") {
            const { selected, triedRadiusM: before } =
              store.getState().creatorSelection;
            const stationId =
              (o.onSelected ? selected?.split("station:")[1] : undefined) ??
              stationIds[o.index] ??
              "gone";
            store.dispatch(
              creatorSelectionActions.radiusPreviewed({
                stationId,
                radiusM: o.radiusM,
              }),
            );
            const after = store.getState().creatorSelection.triedRadiusM;
            if (after !== before) triedOn = stationId;
          } else if (o.kind === "fingers") {
            const { ready } = o;
            store.dispatch(creatorSelectionActions.fingersReady({ ready }));
          } else if (o.kind === "held") {
            if (o.takes) {
              store.dispatch(creatorSelectionActions.selected({ id: "a" }));
              store.dispatch(
                creatorSelectionActions.fingersReady({ ready: true }),
              );
            }
            store.dispatch(creatorSelectionActions.itemHeld({ held: o.held }));
          } else if (o.kind === "delete") {
            doc.remove(o.id, "the delete");
          } else {
            doc.undo();
          }
          const held = store.getState().creatorSelection;
          const { fingers } = held;
          if (fingers.held) heldItems += 1;
          expect(!fingers.held || fingers.ready).toBe(true);
          expect(
            !fingers.ready ||
              (held.selected !== null &&
                !held.selected.startsWith("station:") &&
                held.sheet === "closed"),
          ).toBe(true);
          const isTried = held.triedRadiusM !== null;
          if (isTried) tried += 1;
          expect(
            !isTried ||
              (held.sheet === "open" && held.selected === `station:${triedOn}`),
          ).toBe(true);
          const about = selectCreatorStationSheet(store.getState());
          expect(
            about === null || about.radiusM === null || about.sheet === "open",
          ).toBe(true);
          const selected = selectCreatorSelected(store.getState());
          if (selected === null) continue;
          const s = doc.state();
          const known = selected.startsWith("station:")
            ? s.stations.some((f) => `station:${f.id}` === selected)
            : documentObjects(s).some((x) => x.object.id === selected);
          expect(known).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
    expect(tried).toBeGreaterThan(0);
    expect(heldItems).toBeGreaterThan(0);
  });
});
