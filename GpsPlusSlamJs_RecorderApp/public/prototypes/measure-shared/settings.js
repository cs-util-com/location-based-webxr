// Every threshold of the measuring pages, in one object. All of them are
// provisional: how steadily a hand aims a phone is not measured yet. Each can
// be set for a visit by its name in the address, `?sigmaAngDeg=0.5`.

export const SETTINGS = Object.freeze({
  // Rays of a point (solve.js, model.js).
  /** From this many rays on a point can be accepted. */
  accept: 3,
  /** A good point with this many rays finishes by itself. With three rays a
   * miss of 2 degrees often goes unnoticed. */
  finish: 4,
  maxRays: 6,
  /** Below this largest angle between two rays there is no point at all. */
  refuseAngleDeg: 10,
  /** A good point's expected error is within the larger of these two. */
  goodErrorM: 0.05,
  goodErrorPart: 0.02,
  /** Below this angle a weak point is helped most by a step to the side. */
  wideAngleDeg: 60,
  /** Assumed aiming error of one ray, per axis. */
  sigmaAngDeg: 0.3,
  /** Assumed error of the phone's own position, per axis. */
  sigmaPosM: 0.01,
  /** A ray that misses the point by more than this disagrees with it. */
  residualWarnDeg: 1,
  minAheadM: 0.1,
  maxDistanceM: 50,

  // Areas (shape.js).
  /** Up to this tilt an area is named by its level size. */
  levelTiltDeg: 10,
  /** An outline is bent when a corner is further off than the larger one. */
  bentM: 0.03,
  bentPart: 0.02,

  // The view (stage.js).
  steadyMs: 300,
  steadyDeg: 0.5,
  steadyM: 0.015,
  /** A step this long between two frames is a jump of the tracking. */
  jumpM: 0.2,
  /** Simulated room only: shaking hand, and error of the reported position. */
  tremorDeg: 0,
  positionNoiseM: 0,
});

const MAY_BE_ZERO = new Set(['tremorDeg', 'positionNoiseM']);

/** The settings with the numbers of an address query; bad values are ignored. */
export function readSettings(search = '') {
  const query = new URLSearchParams(search);
  const read = { ...SETTINGS };
  for (const name of Object.keys(SETTINGS)) {
    const text = query.get(name);
    const value = text ? Number(text) : NaN;
    if (value > 0 || (value === 0 && MAY_BE_ZERO.has(name))) {
      if (Number.isFinite(value)) read[name] = value;
    }
  }
  return Object.freeze(read);
}
