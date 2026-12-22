/**
 * Why this test matters: every reader of the creator's selection (the
 * previews, the ring, the place buttons, a later sheet) acts on the object
 * it names. A selection that outlived its object's delete would point a
 * Move or an edit at nothing. Swept over random sequences of selects
 * (items, stations, unknown ids, clears), deletes and undos, the selector
 * never names an id the document lacks.
 */
import fc from "fast-check";
import type { TourPin } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { describe, expect, it } from "vitest";

import { createCreatorDocument } from "./creator-document.js";
import {
  creatorSelectionActions,
  selectCreatorSelected,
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
  | { readonly kind: "selectStation"; readonly index: number }
  | { readonly kind: "delete"; readonly id: string }
  | { readonly kind: "undo" };

const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("select" as const),
    id: fc.option(fc.constantFrom(...IDS, "nobody"), { nil: null }),
  }),
  fc.record({
    kind: fc.constant("selectStation" as const),
    index: fc.nat({ max: 6 }),
  }),
  fc.record({
    kind: fc.constant("delete" as const),
    id: fc.constantFrom(...IDS),
  }),
  fc.record({ kind: fc.constant("undo" as const) }),
);

describe("the selection never names what the document lacks", () => {
  it("holds after any sequence of selects, deletes and undos", () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        const store = createTourViewerStore();
        const doc = createCreatorDocument(store);
        doc.open(tourOf(IDS.map(pin)));
        const stationIds = doc.state().stations.map((s) => s.id);
        for (const o of ops) {
          if (o.kind === "select") {
            store.dispatch(creatorSelectionActions.selected({ id: o.id }));
          } else if (o.kind === "selectStation") {
            const id = stationIds[o.index] ?? "gone";
            store.dispatch(
              creatorSelectionActions.selected({ id: `station:${id}` }),
            );
          } else if (o.kind === "delete") {
            doc.remove(o.id, "the delete");
          } else {
            doc.undo();
          }
          const selected = selectCreatorSelected(store.getState());
          if (selected === null) continue;
          const s = doc.state();
          const known = selected.startsWith("station:")
            ? s.stations.some((f) => `station:${f.id}` === selected)
            : documentObjects(s).some((x) => x.object.id === selected);
          expect(known).toBe(true);
        }
      }),
    );
  });
});
