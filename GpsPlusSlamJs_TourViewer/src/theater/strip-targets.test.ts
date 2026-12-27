/**
 * Why these tests matter: a finger is wider than most of what it aims at. One
 * that is read wrong moves a speech where the end of it was meant.
 */
import { describe, expect, it } from "vitest";
import type { Lane } from "./speech-lanes";
import { isPulled, targetAt, type LaneTarget } from "./strip-targets";

const speech = (index: number, at: number, len: number) => ({
  ...{ takeId: "k", index, at, len, from: at, cutA: 0, cutB: 0 },
});
/** One take from 0 to 20 with three speeches, the third close behind the
 *  second. */
const LANE: Lane = {
  actorId: "king",
  speeches: [speech(0, 4, 4), speech(1, 12, 0.5), speech(2, 13, 4)],
  takes: [{ takeId: "k", at: 0, len: 20, isRead: true }],
};
/** 20 px a second: second 4 is at 80 px. */
const VIEW = { start: 0, perS: 20 };
const at = (x: number, picked: number | null = null, view = VIEW) =>
  targetAt(LANE, picked === null ? null : speech(picked, 0, 0), view, x);
const id = (index: number, end?: "start" | "end") => ({
  ...{ takeId: "k", index, ...(end && { end }) },
});

describe("a finger in a lane", () => {
  it("means the speech it is on", () => {
    expect(at(120)).toEqual({ is: "speech", spot: id(0) });
  });

  it("means the grip before a speech, up to its edge", () => {
    expect(at(67)).toEqual({ is: "grip", spot: id(0) });
    expect(at(48)).toEqual({ is: "grip", spot: id(0) });
    expect(at(82)).toEqual({ is: "speech", spot: id(0) });
  });

  it("means a handle where the speech was tapped", () => {
    expect(at(67, 0)).toEqual({ is: "grip", spot: id(0, "start") });
    expect(at(173, 0)).toEqual({ is: "grip", spot: id(0, "end") });
  });

  it("finds a short speech between its two handles", () => {
    expect(at(245, 1)).toEqual({ is: "speech", spot: id(1) });
    expect(at(225, 1)).toEqual({ is: "grip", spot: id(1, "start") });
  });

  it("means the take where nobody speaks, and nothing behind it", () => {
    expect(at(20)).toEqual({ is: "take", takeId: "k" });
    expect(at(500)).toEqual({ is: "empty" });
    expect(targetAt(undefined, null, VIEW, 20)).toEqual({ is: "empty" });
  });

  it("counts from where the lanes are", () => {
    const view = { start: 4, perS: 20 };
    expect(at(40, null, view)).toEqual({ is: "speech", spot: id(0) });
  });

  // Why: a grip between two speeches that nearly touch covers both.
  it("finds no grip in a narrow rest", () => {
    expect(at(255)).toEqual({ is: "take", takeId: "k" });
  });
});

it("changes nothing from afar, but at the handles", () => {
  const far = { start: 0, perS: 11 };
  const body: LaneTarget = at(66, null, far);
  expect(body.is).toBe("speech");
  expect(isPulled(body, far)).toBe(false);
  expect(isPulled(at(66, null, { start: 0, perS: 12 }), VIEW)).toBe(true);
  // There is no grip either.
  expect(at(31, null, far).is).toBe("take");
  expect(isPulled(at(31, 0, far), far)).toBe(true);
  expect(isPulled({ is: "take", takeId: "k" }, VIEW)).toBe(false);
});
