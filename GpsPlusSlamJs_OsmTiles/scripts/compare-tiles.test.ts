import { describe, expect, it } from "vitest";
import { diffElements } from "./compare-tiles";

// Why this test matters: the comparison decides whether a region may be
// published, so each kind of difference must show under its own name.

describe("diffElements", () => {
  it("names added, missing and changed elements, whatever their order", () => {
    const same = { type: "way", id: 1, tags: { highway: "path" } };
    const node = { type: "node", id: 1, lat: 47, tags: { place: "town" } };
    expect(
      diffElements(
        [same, node, { type: "way", id: 2 }],
        [{ ...node, lat: 47.1 }, { type: "way", id: 3 }, same],
      ),
    ).toEqual({
      equal: 1,
      onlyBuilt: ["way/2"],
      onlyStored: ["way/3"],
      changed: [{ id: "node/1", parts: ["lat"] }],
    });
  });

  it("shows a part that only one side has", () => {
    expect(
      diffElements(
        [{ type: "node", id: 1 }],
        [{ type: "node", id: 1, tags: { layer: "1" } }],
      ).changed,
    ).toEqual([{ id: "node/1", parts: ["tags"] }]);
  });
});
