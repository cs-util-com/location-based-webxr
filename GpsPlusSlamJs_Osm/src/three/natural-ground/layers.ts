/**
 * How the noise picture lies on the Earth: five sizes of it, each turned its
 * own way, all counted from a fixed point of the globe. The same meadow so
 * looks the same from every link, and after the scene moved its origin.
 *
 * @see layers.ts.md
 */
import { metresPerDegreeAt } from "../../spatial/metres-per-degree.js";

/** One size of the picture: its side in metres and its turn in radians. */
interface NoiseLayer {
  readonly sideM: number;
  readonly turn: number;
}

/** Sides without a common measure, so two never repeat together. */
export const NOISE_LAYERS: readonly NoiseLayer[] = [
  { sideM: 1130, turn: 0.35 },
  { sideM: 397, turn: 1.9 },
  { sideM: 149, turn: 1.02 },
  { sideM: 21.7, turn: 2.64 },
  { sideM: 2.9, turn: 0.71 },
];

/**
 * The steps of latitude whose ruler the pattern is measured with. In
 * the frame's own one the pattern of a place would depend on the link.
 */
const BAND_DEG = 0.25;

export interface GroundLayers {
  /** What the frame's metres east are multiplied with, within 1 % of 1. */
  readonly eastScale: number;
  /** Per layer: cosine and sine over the side, then the offset, 0 to 1. */
  readonly layers: readonly (readonly [number, number, number, number])[];
}

const part = (x: number): number => x - Math.floor(x);

/**
 * The layers for a scene whose metres east and north count from `origin`.
 * RangeError for a latitude outside -85..85 or a longitude that is no number.
 */
export function groundLayersAt(origin: {
  readonly lat: number;
  readonly lng: number;
}): GroundLayers {
  const { lat, lng } = origin;
  if (!(Math.abs(lat) <= 85) || !Number.isFinite(lng)) {
    throw new RangeError(`no ground pattern at ${lat}, ${lng}`);
  }
  // THE FRAME'S OWN RULER, of the ellipsoid: on a sphere the pattern would
  // slide by 3 m for each kilometre the origin moves.
  const band = metresPerDegreeAt(Math.round(lat / BAND_DEG) * BAND_DEG);
  const east = lng * band.east;
  const north = lat * band.north;
  return {
    eastScale: band.east / metresPerDegreeAt(lat).east,
    layers: NOISE_LAYERS.map(({ sideM, turn }) => {
      const c = Math.cos(turn) / sideM;
      const s = Math.sin(turn) / sideM;
      return [
        c,
        s,
        part(c * east - s * north),
        part(s * east + c * north),
      ] as const;
    }),
  };
}
