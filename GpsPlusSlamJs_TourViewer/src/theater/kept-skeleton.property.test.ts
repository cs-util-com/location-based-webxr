/**
 * Why these tests matter: what a person set by hand is only in this storage. A
 * text that is half right must be refused whole: a skeleton without a knee
 * stops the page at every visit.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import { memoryStorage } from "../test-support/memory-storage";
import {
  keepSkeleton,
  keptSkeleton,
  readSkeleton,
  savedFigure,
  skeletonText,
} from "./kept-skeleton";
import { LIMBS, POINTS, stickOf, withHeld, withLimb } from "./skeleton";

const STAFF = stickOf([0.2, 0.1], [0.2, 0.9]);

describe("a kept skeleton", () => {
  it("comes back as it was, for its own figure only, until it is forgotten", () => {
    const storage = memoryStorage();
    expect(keepSkeleton("king", madeSkeleton(), storage)).toBe(true);
    expect(keptSkeleton("king", storage)).toEqual(madeSkeleton());
    expect(keptSkeleton("jester", storage)).toBeNull();
    keepSkeleton("king", null, storage);
    expect(keptSkeleton("king", storage)).toBeNull();
  });

  // Skeletons that people have corrected lie under this name. With another one
  // the page and the library would find nothing, and say nothing.
  it("has the name for a saved character that devices have kept so far", () => {
    expect(savedFigure("c1")).toBe("saved:c1");
  });

  // The skeletons that people have set by hand are of this kind.
  it("opens from before anything could be held, and says so", () => {
    const text = skeletonText(madeSkeleton());
    expect(text).not.toContain("held");
    expect(readSkeleton(text)).toEqual(madeSkeleton());
    const bare = withHeld(madeSkeleton(), "R", null);
    expect(readSkeleton(skeletonText(bare))?.held).toEqual({});
  });

  it("comes back with what the hands hold", () => {
    const own = withHeld(madeSkeleton(), "L", STAFF);
    expect(readSkeleton(skeletonText(own))).toEqual(own);
  });

  // Why: this choice is only seen in how the figure walks. One that was lost
  // on the way would look like a fault of the walk.
  it("comes back with a limb that a person holds still", () => {
    const own = withLimb(madeSkeleton(), "armR", { swings: false });
    expect(own.limbs.armR.isHeldStill).toBe(true);
    expect(readSkeleton(skeletonText(own))).toEqual(own);
    const text = skeletonText(own).replace(
      '"isHeldStill":true',
      '"isHeldStill":1',
    );
    expect(readSkeleton(text)).toBeNull();
  });

  it("is refused when any part of it is missing or wrong", () => {
    const wrong = fc.constantFrom(
      ...[undefined, null, "0.1", [0.1], [0.1, "x"], [0.1, 99], {}, 7],
    );
    const paths = [
      ["version"],
      ...POINTS.map((name) => ["points", name]),
      ...POINTS.map((name) => ["sure", name]),
      ...LIMBS.map((name) => ["limbs", name]),
      ...LIMBS.map((name) => ["limbs", name, "swings"]),
      ...[["points"], ["limbs"], ["sure"]],
      ...["end", "tip", "side"].map((part) => ["held", "L", part]),
    ];
    fc.assert(
      fc.property(fc.constantFrom(...paths), wrong, (path, value) => {
        const text = JSON.parse(
          skeletonText(withHeld(madeSkeleton(), "L", STAFF)),
        ) as object;
        let at = text as Record<string, unknown>;
        for (const key of path.slice(0, -1)) {
          at = at[key] as Record<string, unknown>;
        }
        at[path.at(-1)!] = value;
        expect(readSkeleton(JSON.stringify(text))).toBeNull();
      }),
    );
  });

  it.each([null, 7, [], { L: null }, { R: {} }])(
    "is refused when what it holds is %j",
    (held) => {
      const text = JSON.stringify({
        ...(JSON.parse(skeletonText(madeSkeleton())) as object),
        held,
      });
      expect(readSkeleton(text)).toBeNull();
    },
  );

  it("is refused when it is any other text", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json()), (text) => {
        expect(readSkeleton(text)).toBeNull();
      }),
    );
  });

  it("says so when the browser keeps nothing", () => {
    const full = {
      ...memoryStorage(),
      setItem() {
        throw new Error("full");
      },
    };
    expect(keepSkeleton("king", madeSkeleton(), full)).toBe(false);
    expect(keepSkeleton("king", madeSkeleton(), null)).toBe(false);
  });
});
