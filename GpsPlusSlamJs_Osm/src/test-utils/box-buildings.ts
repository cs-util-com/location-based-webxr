/**
 * Buildings made of boxes in metres, and where the city build draws their
 * lowest edge: the vocabulary of the floating-part specs.
 *
 * @see box-buildings.ts.md
 */

import { buildBuildings, type BuildingVolume } from "../mesh/buildings.js";
import { buildCity } from "../mesh/city.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { enuFrameAt } from "../mesh/enu.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { buildingObjects } from "../three/city-objects.js";

/** At the equator; degrees per metre by the frame's own ruler. */
const FRAME = enuFrameAt({ lat: 0, lng: 0 });
const PER_DEGREE = metresPerDegreeAt(0);
export const DEG_PER_METRE_NORTH = 1 / PER_DEGREE.north;
export const DEG_PER_METRE_EAST = 1 / PER_DEGREE.east;

export type Box = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];
export type Tags = Record<string, string>;

export function box(id: number, tags: Tags, [w, s, e, n]: Box): OsmFeature {
  const ring: [number, number][] = [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ];
  return {
    type: "way",
    id,
    tags,
    geometry: ring.map(([east, north]) => ({
      lat: north * DEG_PER_METRE_NORTH,
      lng: east * DEG_PER_METRE_EAST,
    })),
  };
}

export const part = (
  id: number,
  minHeight: number,
  height: number,
  where: Box,
  tags: Tags = {},
): OsmFeature =>
  box(
    id,
    {
      "building:part": "yes",
      height: String(height),
      ...(minHeight > 0 ? { min_height: String(minHeight) } : {}),
      ...tags,
    },
    where,
  );

/** The lowest vertex of each drawn volume, metres over the ground, by key. */
export function bases(features: readonly OsmFeature[]): Record<string, number> {
  return basesOf(buildBuildings(features, { frame: FRAME }));
}

function basesOf(volumes: readonly BuildingVolume[]): Record<string, number> {
  return Object.fromEntries(
    volumes.map((v) => {
      let low = Infinity;
      for (let i = 1; i < v.mesh.positions.length; i += 3) {
        low = Math.min(low, v.mesh.positions[i] as number);
      }
      return [v.feature, Math.round(low * 100) / 100];
    }),
  );
}

export const PLOT: Box = [0, 0, 40, 40];
export const OUTLINE = box(1, { building: "office", height: "200" }, PLOT);

/** The scene objects of a tower whose shaft and crown fall into two chunks. */
export function splitTowerObjects(): ReturnType<typeof buildingObjects> {
  const window = { south: -0.05, west: -0.05, north: 0.05, east: 0.05 };
  const tower = [
    box(1, { building: "office" }, [870, 0, 936, 40]),
    part(2, 0, 150, [870, 0, 930, 40]),
    part(3, 150, 200, [920, 0, 936, 40]),
  ];
  return buildingObjects(
    buildCity(tower, { frame: FRAME }, { window }).buildings,
  );
}
