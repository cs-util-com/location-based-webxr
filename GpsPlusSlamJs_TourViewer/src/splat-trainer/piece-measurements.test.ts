import {
  composePose,
  invertPose,
  type Pose,
} from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { Vector3 } from "gps-plus-slam-app-framework/core";
import {
  areaClosed,
  rayFired,
} from "gps-plus-slam-app-framework/state/measurements-slice";
import {
  pointActions,
  raysAt,
} from "gps-plus-slam-app-framework/test-utils/measuring-rays";
import { distance } from "gps-plus-slam-app-framework/utils/spacing";
import { describe, expect, it } from "vitest";

import { pieceMeasurements } from "./piece-measurements.js";

/**
 * Why these tests matter: a splat is trained on corrected camera positions, and
 * a line on the recorded ones stands beside the thing it measures. In a walk of
 * several pieces each has a correction of its own.
 */

/** A photo a second, a metre apart. */
const PHOTOS = 40;
const at = (second: number): number => 1_700_000_000_000 + second * 1000;
const turned = (deg: number): Pose["rotation"] => {
  const half = (deg * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
};

/** The error of the tracking after so many seconds: what takes a recorded
 *  place to the true one. It grows to 20 cm and 2 degrees. */
const errorAt = (second: number): Pose => ({
  position: [(0.2 * second) / PHOTOS, 0, (-0.1 * second) / PHOTOS],
  rotation: turned((2 * second) / PHOTOS),
});
const truePose = (second: number): Pose => ({
  position: [0, 1.5, -second],
  rotation: [0, 0, 0, 1],
});
const recordedPose = (second: number): Pose =>
  composePose(invertPose(errorAt(second)), truePose(second));

const captures = Array.from({ length: PHOTOS }, (_, i) => ({
  entry: `${String(i)}.jpg`,
  capturedAt: at(i) as number | null,
}));
const placesOf = (pose: (second: number) => Pose, step = 1) =>
  captures.flatMap(({ entry }, i) =>
    i % step === 0 ? [{ entry, pose: pose(i) }] : [],
  );

/** The rays at a true place, as the phone with that error recorded them, a
 *  second apart. */
const recordedPoint = (mark: Vector3, second: number) =>
  raysAt(mark, { fromM: 2 }).map((ray, i, all) => {
    const back = invertPose(errorAt(second + i));
    const origin = composePose(back, {
      position: ray.origin,
      rotation: [0, 0, 0, 1],
    }).position;
    const ahead = composePose(
      { position: [0, 0, 0], rotation: back.rotation },
      { position: ray.direction, rotation: [0, 0, 0, 1] },
    ).position;
    return rayFired({
      ray: { ...ray, origin, direction: ahead, capturedAt: at(second + i) },
      completesPoint: i === all.length - 1,
    });
  });

const whole = [{ core: captures.map((_, i) => i) }];
const A: Vector3 = [1, 1, -32];
const B: Vector3 = [1, 1, -34];

/** How far the two ends of the one line are from their true places. */
const missOf = (found: ReturnType<typeof pieceMeasurements>): number[] =>
  [A, B].map((mark, i) => distance(found[0]!.points[i]!.position, mark));

describe("the measured lines of a piece", () => {
  const actions = [...recordedPoint(A, 25.4), ...recordedPoint(B, 27.7)];
  const ask = { actions, captures, windows: whole, index: 0 };
  const recorded = placesOf(recordedPose);

  // Why: this is the whole point of the correction. Uncorrected the ends are
  // off by more than the width of a door frame.
  it.each([1, 3, 8])(
    "go with the photos' correction, a photo every %i s",
    (step) => {
      const trained = placesOf(truePose, step);
      const before = missOf(
        pieceMeasurements({ ...ask, recorded, trained: null }),
      );
      const after = missOf(pieceMeasurements({ ...ask, recorded, trained }));
      for (const m of before) expect(m).toBeGreaterThan(0.5);
      for (const m of after) expect(m).toBeLessThan(0.01);
    },
  );

  // Why: who measures after the last photo has nothing to go by but that photo.
  // The line then lags behind by what the error grew since, and no more.
  it("go like the last photo when aimed after it", () => {
    const late = [...recordedPoint(A, 30.4), ...recordedPoint(B, 33.7)];
    const missed = (trained: ReturnType<typeof placesOf> | null) =>
      missOf(pieceMeasurements({ ...ask, actions: late, recorded, trained }));
    for (const m of missed(null)) expect(m).toBeGreaterThan(0.5);
    for (const m of missed(placesOf(truePose, 8))) expect(m).toBeLessThan(0.15);
  });

  // Why: a splat on the recorded positions needs the lines where they were
  // recorded, and photos that did not move must move no line.
  it("stay where they are when no photo moved", () => {
    const plain = pieceMeasurements({ ...ask, recorded, trained: null });
    const same = pieceMeasurements({ ...ask, recorded, trained: recorded });
    plain[0]!.points.forEach(({ position }, i) => {
      expect(distance(same[0]!.points[i]!.position, position)).toBeLessThan(
        1e-4,
      );
    });
  });

  // Why: a line in two splats at once would be there twice, a little apart; in
  // none, it is lost.
  it("belong to the piece in which most of their points were aimed at", () => {
    const line = (from: number, to: number) => [
      ...pointActions(A, { capturedAt: at(from) }),
      ...pointActions(B, { capturedAt: at(from) }),
      ...pointActions([2, 1, -34], { capturedAt: at(to) }),
      areaClosed(),
    ];
    const windows = [0, 1].map((n) => ({
      core: captures.map((_, i) => i).filter((i) => i >= 20 === (n === 1)),
    }));
    const idsIn = (index: number) =>
      pieceMeasurements({
        ...{ actions: [...line(5, 30), ...line(25, 5), ...line(900, 900)] },
        ...{ captures, windows, index, recorded, trained: null },
      }).map((m) => m.id);
    expect(idsIn(0)).toEqual(["m1"]);
    expect(idsIn(1)).toEqual(["m5", "m9"]);
  });

  // Why: photos without a time say nothing about when; the lines are still
  // worth showing.
  it("stay, in the first piece, where the photos carry no time", () => {
    const untimed = captures.map((c) => ({ ...c, capturedAt: null }));
    const windows = [...whole, ...whole];
    const of = (index: number) =>
      pieceMeasurements({
        ...{ ...ask, captures: untimed, windows, index },
        ...{ recorded, trained: placesOf(truePose) },
      });
    expect(of(0)).toEqual(
      pieceMeasurements({ ...ask, recorded, trained: null }),
    );
    expect(of(1)).toEqual([]);
  });

  it("are none where nothing was measured", () => {
    expect(
      pieceMeasurements({ ...ask, actions: [], recorded, trained: null }),
    ).toEqual([]);
  });
});
