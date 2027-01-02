/**
 * What stands on a measured line or area: the same words as in the Recorder.
 *
 * @see measured-words.ts.md
 */

import { formatDistance } from "gps-plus-slam-app-framework/utils/format-distance";

import type { SplatMeasurement } from "./package-measurements.js";

type Segment = SplatMeasurement["segments"][number];

/** From 10 m on more digits would promise too much. */
const lengthText = (metres: number): string =>
  formatDistance(metres, {
    metreDecimals: metres < 9.995 ? 2 : 1,
    kilometreAboveM: null,
  });

/** Rounded up, so that it never promises too much. */
const errorText = (metres: number): string =>
  metres < 1
    ? `± ${String(Math.ceil(metres * 100 - 1e-6))} cm`
    : `± ${(Math.ceil(metres * 10 - 1e-6) / 10).toFixed(1)} m`;

/** "1.87 m ± 3 cm", or "? 1.87 m" where nobody knows how far it is off. */
export const segmentText = ({
  lengthM,
  errorM,
  isUncertain,
}: Segment): string =>
  isUncertain === true
    ? `? ${lengthText(lengthM)}`
    : `${lengthText(lengthM)} ${errorText(errorM)}`;

/** "0.27 m²" */
export const areaText = (m2: number): string => `${m2.toFixed(2)} m²`;
