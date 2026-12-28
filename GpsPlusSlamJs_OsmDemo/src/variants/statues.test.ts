import { describe, expect, it } from "vitest";

import { PIECE_MODELS, pieceModel } from "./piece-models.js";
import { statueForm, statuePieces } from "./statues.js";

const at = (tags: Record<string, string>) => ({ tags, yaw: 1 });
const model = (look: number, tags: Record<string, string>) =>
  statuePieces(look, at(tags), undefined)?.[0]?.model;

describe("the statues on trial", () => {
  // WHY THIS TEST MATTERS: the forms are the whole idea, and the tags for them
  // are spread over three keys that contradict each other in places.
  it("reads the form from whichever tag names it", () => {
    const forms: [Record<string, string>, string][] = [
      [{ historic: "memorial", memorial: "bust" }, "bust"],
      [{ historic: "memorial", memorial: "war_memorial" }, "war"],
      [{ historic: "memorial", memorial: "stolperstein" }, "stumbling"],
      [{ historic: "memorial", "memorial:type": "stele" }, "stele"],
      [{ tourism: "artwork", artwork_type: "statue" }, "statue"],
      [{ tourism: "artwork", artwork_type: "mural" }, "picture"],
      [{ tourism: "artwork" }, "sculpture"],
      [{ historic: "monument" }, "statue"],
      [{ historic: "memorial" }, "stele"],
      // The artwork's own word is finer than the memorial's.
      [
        { historic: "memorial", memorial: "statue", artwork_type: "bust" },
        "bust",
      ],
      [
        { historic: "memorial", memorial: "statue", statue: "equestrian" },
        "equestrian",
      ],
    ];
    for (const [tags, form] of forms) expect(statueForm(tags)).toBe(form);
  });

  // WHY THIS TEST MATTERS: anything else on the map keeps its marker.
  it("leaves other markers alone", () => {
    expect(statueForm({ historic: "castle" })).toBeUndefined();
    expect(statueForm({ amenity: "cafe" })).toBeUndefined();
    expect(statuePieces(2, at({ amenity: "cafe" }), undefined)).toBeUndefined();
  });

  // WHY THIS TEST MATTERS: each number has to show what its text says.
  it("draws one figure, forms, or forms in one colour", () => {
    const stele = { historic: "memorial", memorial: "stele" };
    expect(model(1, stele)).toBe("statue");
    expect(model(2, stele)).toBe("stele");
    expect(model(2, { historic: "memorial", memorial: "bust" })).toBe("bust");
    expect(model(3, { historic: "memorial", memorial: "bust" })).toBe(
      "bust-plain",
    );
  });

  // WHY THIS TEST MATTERS: a mapped height is obeyed by look 4 alone, and a
  // typing error in the map must not put a needle of a kilometre into a town.
  it("obeys a mapped height, within reason", () => {
    const tall = (height: string, look = 4) =>
      statuePieces(
        look,
        at({ historic: "memorial", memorial: "obelisk", height }),
        undefined,
      )![0]!.size[1];
    expect(tall("11")).toBeCloseTo(2, 1);
    expect(tall("11", 2)).toBe(1);
    expect(tall("9000")).toBe(1);
    expect(tall("high")).toBe(1);
  });

  // WHY THIS TEST MATTERS: hundreds stand in one town, so a heavy model would
  // be paid hundreds of times over.
  it("stays under 300 triangles a model", () => {
    for (const name of PIECE_MODELS) {
      expect(pieceModel(name)!.mesh.triangleCount, name).toBeLessThan(300);
    }
  });
});
