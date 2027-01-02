/** Test-only: buildings and streets in metres, and the fronts they get. */

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { buildBuildings } from "./buildings.js";
import { enuFrameAt } from "./enu.js";
import { wallFronts, type WallFront } from "./wall-fronts.js";
import { layoutFront, type FrontLayout } from "./window-layout.js";

export type Point = readonly [x: number, y: number];

export const frame = enuFrameAt({ lat: 50, lng: 8 });
export const flats = { building: "apartments", "building:levels": "5" };

const way = (
  id: number,
  tags: OsmTags,
  line: readonly Point[],
): OsmFeature => ({
  type: "way",
  id,
  tags,
  geometry: line.map(([x, y]) => frame.toLatLng({ x, y })),
});

export const building = (
  id: number,
  tags: OsmTags,
  ring: readonly Point[],
): OsmFeature => way(id, tags, [...ring, ring[0]!]);

export const street = (
  id: number,
  line: readonly Point[],
  highway = "residential",
): OsmFeature => way(id, { highway }, line);

export const box = (x: number, y: number, w: number, d: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];

export const round = (radiusM: number, corners: number): Point[] =>
  Array.from({ length: corners }, (_, i) => {
    const t = (i / corners) * 2 * Math.PI;
    return [radiusM * Math.cos(t), radiusM * Math.sin(t)] as const;
  });

/** The fronts of everything in `features`, or of one building. */
export function frontsOf(
  features: readonly OsmFeature[],
  key?: string,
  groundHeightM?: (p: { lat: number; lng: number }) => number,
): WallFront[] {
  const volumes = buildBuildings(features, {
    frame,
    inventedRoofs: false,
    ...(groundHeightM === undefined ? {} : { groundHeightM }),
  });
  return wallFronts({
    known: volumes,
    drawn: volumes,
    features,
    frame,
  }).filter((front) => key === undefined || front.volume.feature === key);
}

export const layoutsOf = (...of: Parameters<typeof frontsOf>): FrontLayout[] =>
  frontsOf(...of).map(layoutFront);

/** The fronts that look to one side: "e", "w", "n" or "s". */
export const facing = <T extends { readonly normal: { x: number; y: number } }>(
  fronts: readonly T[],
  side: "e" | "w" | "n" | "s",
): T[] => {
  const [x, y] = { e: [1, 0], w: [-1, 0], n: [0, 1], s: [0, -1] }[side];
  return fronts.filter((f) => f.normal.x * x! + f.normal.y * y! > 0.9);
};
