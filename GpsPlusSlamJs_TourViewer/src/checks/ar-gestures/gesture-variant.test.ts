/**
 * Why these tests matter: the variants are compared by opening links. A link
 * that silently runs the default would make two people judge the same thing
 * and call it a comparison.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_GESTURE_PARAMS } from "../../ar-edit/ar-gesture";
import { parseVariant } from "./gesture-variant";

describe("parseVariant", () => {
  it("is the default in AR without anything in the address", () => {
    expect(parseVariant("")).toEqual({
      params: DEFAULT_GESTURE_PARAMS,
      desk: false,
      ignored: [],
    });
  });

  it("reads the variants, the thresholds and the desk view", () => {
    const { params, desk, ignored } = parseVariant(
      "?pan=move&twist=soft&lockpinch=10&locktwist=7&lockpan=30&grace=250&view=desk",
    );
    expect(params).toEqual({
      ...DEFAULT_GESTURE_PARAMS,
      pan: "move",
      twist: "soft",
      lock: { pinchShare: 0.1, twistDeg: 7, shiftPx: 30 },
      graceMs: 250,
    });
    expect(desk).toBe(true);
    expect(ignored).toEqual([]);
  });

  it.each(["pan=none", "pan=height", "twist=half", "twist=full"])(
    "knows %s",
    (part) => {
      const { params, ignored } = parseVariant(`?${part}`);
      const [key, value] = part.split("=");
      expect(params).toMatchObject({ [key!]: value });
      expect(ignored).toEqual([]);
    },
  );

  it.each([
    "pan=fly",
    "twist=",
    "view=vr",
    "lockpinch=0",
    "locktwist=-4",
    "lockpan=wide",
    "grace=",
    "grace=99999",
  ])("keeps the default for %s and says so", (part) => {
    const variant = parseVariant(`?${part}`);
    expect(variant.params).toEqual(DEFAULT_GESTURE_PARAMS);
    expect(variant.desk).toBe(false);
    expect(variant.ignored).toEqual([part]);
  });
});
