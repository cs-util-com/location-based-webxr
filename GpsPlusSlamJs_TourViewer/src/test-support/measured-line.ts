/**
 * Test-only: one line of 1.87 m as a splat package carries it, and the actions
 * of a recording in which one was measured.
 */
import {
  areaClosed,
  lineFinished,
} from "gps-plus-slam-app-framework/state/measurements-slice";
import { pointActions } from "gps-plus-slam-app-framework/test-utils/measuring-rays";
import type { Vector3 } from "gps-plus-slam-app-framework/core";

import type { SplatMeasurement } from "../splat-view/package-measurements.js";

const point = (id: string, position: Vector3) => ({
  ...{ id, position, errorM: 0.02, isWeak: false },
});

export const LINE: SplatMeasurement = {
  ...{ id: "m1", isClosed: false },
  points: [point("p1", [0, 1, -3]), point("p2", [1.87, 1, -3])],
  segments: [{ fromId: "p1", toId: "p2", lengthM: 1.87, errorM: 0.03 }],
};

/** A line between two places, raw WebXR, aimed at `capturedAt`. */
export const measuredLine = (
  from: Vector3,
  to: Vector3,
  capturedAt: number,
): unknown[] => [
  ...pointActions(from, { capturedAt }),
  ...pointActions(to, { capturedAt }),
  lineFinished(),
];
