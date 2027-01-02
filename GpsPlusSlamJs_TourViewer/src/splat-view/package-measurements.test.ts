/**
 * Why these tests matter: the list comes from a file a person picked or from
 * the browser's storage. A NaN in it blanks the picture, and a claim of a
 * million points would hang the page; the splat beside it is good either way.
 */
import { describe, expect, it } from "vitest";

import { LINE } from "../test-support/measured-line.js";
import { measurementsIn } from "./package-measurements.js";

const [start, end] = LINE.points;
const [segment] = LINE.segments;
const AREA = {
  ...{ ...LINE, id: "a", isClosed: true, areaM2: 0.27 },
  segments: [{ ...segment, isUncertain: true }],
};

describe("measurementsIn", () => {
  it("gives back what the format names, and nothing beside it", () => {
    const more = { ...LINE, later: 1, points: [{ ...start, at: 5 }, end] };
    expect(measurementsIn([more, AREA])).toEqual([LINE, AREA]);
    expect(measurementsIn([])).toEqual([]);
  });

  it.each([
    ["no list", LINE],
    ["nothing", undefined],
    ["a list of nothing", [null]],
    ["a place that is no number", [with_({ position: [0, NaN, 0] })]],
    ["a place of two numbers", [with_({ position: [0, 1] })]],
    ["an error below zero", [with_({ errorM: -1 })]],
    ["a point without a name", [with_({ id: 1 })]],
    ["an area that is no number", [{ ...AREA, areaM2: "large" }]],
    [
      "a length to a point that is not there",
      [{ ...LINE, segments: [{ ...segment, toId: "p9" }] }],
    ],
    [
      "more lengths than an area has sides",
      [{ ...LINE, segments: [segment, segment, segment] }],
    ],
    ["more points than anybody measures", Array(1001).fill(LINE)],
  ])("refuses %s", (_, value) => {
    expect(measurementsIn(value)).toBeNull();
  });

  function with_(change: object): unknown {
    return { ...LINE, points: [{ ...start, ...change }, end] };
  }
});
