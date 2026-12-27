/**
 * How much of their cover the globe's clouds keep at a camera height:
 * the way out from a city goes up through the clouds, and the one
 * over the looked-at place would hide it until the camera is far above. Inside
 * the deck none are left, as one round the camera is the whole picture; close
 * above it there are few, and they come back further out. Pure numbers; `world-globe.ts` hands them to the globe's
 * clouds, whose shadows and shell take the same share.
 *
 * @see world-cloud-veil.ts.md
 */
import { smoothstep } from "./easing.js";

/** Heights over the sea, metres. */
export const WORLD_CLOUD_VEIL = Object.freeze({
  /** Below here nothing changes: the clouds over a street are its sky. */
  fallFromM: 2600,
  /** The underside of the globe's cloud deck: no cloud from here ... */
  baseM: 2800,
  /** ... to its top: one round the camera would be all it sees. */
  topM: 3200,
  /** Few clouds from here, 400 m above the deck ... */
  clearFromM: 3600,
  /** ... to here. */
  clearToM: 6000,
  /** All of them again from here on. */
  wholeFromM: 20_000,
  /** What is left of the cover: a closed sky still shows the place. */
  lowShare: 0.2,
});

/** How far `x` is from `from` to `to` by equal factors, eased, 0 to 1. */
function way(from: number, to: number, x: number): number {
  const t = Math.log(x / from) / Math.log(to / from);
  return smoothstep(Math.min(1, Math.max(0, t)));
}

/**
 * The share of the clouds' cover at a camera height over the sea, from
 * 0 to 1. An unknown height (NaN) keeps the clouds whole.
 */
export function cloudCoverShareAt(altitudeM: number): number {
  const v = WORLD_CLOUD_VEIL;
  if (!(altitudeM > v.fallFromM && altitudeM < v.wholeFromM)) return 1;
  if (altitudeM < v.topM) return 1 - way(v.fallFromM, v.baseM, altitudeM);
  return (
    v.lowShare * way(v.topM, v.clearFromM, altitudeM) +
    (1 - v.lowShare) * way(v.clearToM, v.wholeFromM, altitudeM)
  );
}
