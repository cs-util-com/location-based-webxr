/**
 * How often a step reads the files the draft is measured against.
 *
 * Why this suite matters: each download is one more file a reload may open,
 * and every step compares with all of them. Reading each object of each file
 * again made a step slower with every download: with 200 items and 20
 * downloads one text edit took about eight times as long as with none.
 */
import { describe, expect, it, vi } from "vitest";

import type * as authoringDraft from "./authoring-draft.js";
import { pin } from "./test-support/draft-pages.js";
import { tourOf } from "./test-support/tour-of.js";
import {
  followDocument,
  type TourDocumentDraft,
} from "./tour-document-draft.js";
import {
  initialTourDocumentState,
  manifestToWrite,
  tourDocumentActions as act,
  tourDocumentReducer as reduce,
} from "./tour-document.js";

const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock("./authoring-draft.js", async (original) => {
  const real = await original<typeof authoringDraft>();
  return {
    ...real,
    hostedObjects: (...given: Parameters<typeof real.hostedObjects>) => {
      reads.count += 1;
      return real.hostedObjects(...given);
    },
  };
});

const lands = () => Promise.resolve(true);
const draft: TourDocumentDraft = {
  saveObject: lands,
  saveDeletion: lands,
  forgetDeletion: lands,
  forgetObject: () => Promise.resolve(),
  saveSettings: lands,
};

describe("followDocument after several downloads", () => {
  it("reads each file once, however many steps follow", () => {
    const edited = (text: string) =>
      act.edited({ object: pin("a", text), what: "e" });
    let state = reduce(
      initialTourDocumentState,
      act.opened({ manifest: tourOf([pin("a"), pin("b", "pin b", 48.5202)]) }),
    );
    const downloads = 5;
    for (let i = 0; i < downloads; i += 1) {
      const start = reduce(state, edited(`download ${String(i)}`));
      state = reduce(
        start,
        act.saved({
          generation: start.generation,
          written: manifestToWrite(start)!,
          appliedDeletions: [],
          stationsAtStart: start.stations,
        }),
      );
    }
    let read = 0;
    for (let i = 0; i < 4; i += 1) {
      // Placed and taken back: asked of every file, each time.
      for (const step of [edited(`step ${String(i)}`), act.undone()]) {
        const next = reduce(state, step);
        // The reducer's own reads are not the draft's.
        const before = reads.count;
        followDocument(draft, state, next, () => undefined);
        read += reads.count - before;
        state = next;
      }
    }
    expect(read).toBe(downloads + 1);
  });
});
