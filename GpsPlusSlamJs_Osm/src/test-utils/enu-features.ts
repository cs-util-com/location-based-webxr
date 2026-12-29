/**
 * Map features laid out in metres round one point, for the tests of what is
 * drawn on the ground.
 *
 * @see enu-features.ts.md
 */

import type { OsmFeature } from "../model/osm-feature.js";
import { enuFrameAt } from "../mesh/enu.js";
import {
  NEAR_BLOCK_FIELDS,
  type NearDetailMesh,
} from "../mesh/near-details.js";

type Metres = readonly [east: number, north: number];

export const FRAME = enuFrameAt({ lat: 40, lng: 10 });

/** A box of 1 km around the point. */
export const BOX = { minX: -500, minY: -500, maxX: 500, maxY: 500 };

const at = ([x, y]: Metres) => FRAME.toLatLng({ x, y });

export const wayOf = (
  id: number,
  tags: Record<string, string>,
  points: readonly Metres[],
): OsmFeature & { type: "way" } => ({
  type: "way",
  id,
  tags,
  geometry: points.map(at),
});

/** A closed way: `corners` without the first one again. */
export const areaOf = (
  id: number,
  tags: Record<string, string>,
  corners: readonly Metres[],
) => wayOf(id, tags, [...corners, corners[0]!]);

/** The rectangle of `length` by `width` round the point, turned by `degrees`. */
export function rectOf(
  id: number,
  tags: Record<string, string>,
  [length, width]: Metres,
  degrees = 0,
) {
  const angle = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a, b]): Metres => {
    const [x, y] = [(a! * length) / 2, (b! * width) / 2];
    return [x * c - y * s, x * s + y * c];
  });
  return areaOf(id, tags, corners);
}

export const nodeOf = (
  id: number,
  tags: Record<string, string>,
  place: Metres,
): OsmFeature => ({ type: "node", id, tags, position: at(place) });

/** Ground as a function of metres east and north. */
export const groundOf =
  (height: (x: number, y: number) => number) =>
  (position: { readonly lat: number; readonly lng: number }): number => {
    const { x, y } = FRAME.toEnu(position);
    return height(x, y);
  };

/** A corner in ENU metres with its height. */
export interface Corner {
  readonly x: number;
  readonly y: number;
  readonly h: number;
}

/** The triangles of a mesh with their colour, upward part and reach. */
export function trianglesOf({
  positions,
  paint,
  indices,
  blocks,
}: NearDetailMesh) {
  const reachAt = (place: number): number => {
    for (let b = 0; b < blocks.length; b += NEAR_BLOCK_FIELDS) {
      const [reach, , start, count] = blocks.subarray(b + 4, b + 8);
      if (place >= start! && place < start! + count!) return reach!;
    }
    return Number.NaN;
  };
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const corners = [0, 1, 2].map((k): Corner => {
      const v = indices[t * 3 + k]! * 3;
      return { x: positions[v]!, h: positions[v + 1]!, y: -positions[v + 2]! };
    }) as [Corner, Corner, Corner];
    const [a, b, c] = corners;
    const v = indices[t * 3]! * 4;
    return {
      corners,
      rgb: (paint[v]! << 16) | (paint[v + 1]! << 8) | paint[v + 2]!,
      /** Twice the area seen from above; below 0 for a face that looks down. */
      up: (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x),
      reachM: reachAt(t * 3),
    };
  });
}
