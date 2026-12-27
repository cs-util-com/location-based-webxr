/**
 * How steep the ground is, from one fixed source of heights.
 *
 * @see slope.ts.md
 */

import { enuFrameAt } from "../mesh/enu.js";
import type { LatLng } from "../model/osm-feature.js";
import {
  DEFAULT_TERRARIUM_ZOOM,
  TERRARIUM_ATTRIBUTION,
  TERRARIUM_URL_TEMPLATE,
  TerrariumProvider,
  type TerrariumProviderOptions,
  fromWorldPixel,
  toTilePixel,
  toWorldPixel,
} from "./terrarium.js";

/** The heights are read so far to each side: 30 m in all. */
const SIDE_M = 15;

/**
 * The size of a height tile, in the pixels of `toTilePixel` and in those of its
 * image. `acrossTheRim` counts on both being the same.
 */
const TILE_PX = 256;

/**
 * What a caller may choose. Not the address and not the zoom: another source
 * has other heights, and a place would be steep on one phone and flat on the
 * next.
 */
export type SlopeSourceOptions = Pick<
  TerrariumProviderOptions,
  "decodePng" | "fetchImpl" | "requestTimeoutMs" | "maxCachedTiles"
>;

export interface SlopeSource {
  readonly attribution: string;
  /**
   * The slope at each position in percent, `undefined` where a height is not
   * known. Never throws for a height that is missing; an abort rejects.
   */
  slopesAt(
    positions: readonly LatLng[],
    signal?: AbortSignal,
  ): Promise<readonly (number | undefined)[]>;
}

export function createSlopeSource(options: SlopeSourceOptions): SlopeSource {
  const heights = new TerrariumProvider({
    ...options,
    decodePng: async (bytes) => {
      const image = await options.decodePng(bytes);
      if (image.width === TILE_PX && image.height === TILE_PX) return image;
      // Counts as a tile that could not be read, so the slope is not known.
      throw new Error(
        `A height tile of ${image.width}x${image.height} pixels is not of the fixed source`,
      );
    },
    urlTemplate: TERRARIUM_URL_TEMPLATE,
    zoom: DEFAULT_TERRARIUM_ZOOM,
    sourceId: "slope",
  });
  return {
    attribution: TERRARIUM_ATTRIBUTION,
    slopesAt: (positions, signal) => slopesAt(heights, positions, signal),
  };
}

async function slopesAt(
  heights: TerrariumProvider,
  positions: readonly LatLng[],
  signal: AbortSignal | undefined,
): Promise<(number | undefined)[]> {
  const asked: LatLng[] = [];
  /** For each position its four sides, each with the points it rests on. */
  const sides = positions.map((position) =>
    sidesAround(position).map((side) => {
      const from = asked.length;
      asked.push(side, ...acrossTheRim(side));
      return { from, to: asked.length };
    }),
  );
  const found = await heights.elevationAt(asked, signal);
  return sides.map((four) => {
    const [east, west, north, south] = four.map(({ from, to }) =>
      found.slice(from, to).includes(undefined) ? undefined : found[from],
    );
    if (
      east === undefined ||
      west === undefined ||
      north === undefined ||
      south === undefined
    ) {
      return undefined;
    }
    return (Math.hypot(east - west, north - south) / (2 * SIDE_M)) * 100;
  });
}

function sidesAround(position: LatLng): LatLng[] {
  const frame = enuFrameAt(position);
  return [
    frame.toLatLng({ x: SIDE_M, y: 0 }),
    frame.toLatLng({ x: -SIDE_M, y: 0 }),
    frame.toLatLng({ x: 0, y: SIDE_M }),
    frame.toLatLng({ x: 0, y: -SIDE_M }),
  ];
}

/**
 * The pixels around a point at the rim of its height tile. Asking for them
 * brings the next tile. Without it the height would differ by whether that
 * tile happens to be there.
 */
function acrossTheRim(point: LatLng): LatLng[] {
  const { px, py } = toTilePixel(point, DEFAULT_TERRARIUM_ZOOM);
  const inside = (at: number) => at >= 0.5 && at < TILE_PX - 0.5;
  if (inside(px) && inside(py)) return [];
  const { x, y } = toWorldPixel(point, DEFAULT_TERRARIUM_ZOOM);
  return [-0.5, 0.5].flatMap((dx) =>
    [-0.5, 0.5].map((dy) =>
      fromWorldPixel({ x: x + dx, y: y + dy }, DEFAULT_TERRARIUM_ZOOM),
    ),
  );
}
