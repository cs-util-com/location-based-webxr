/**
 * Applies the looks of `statues=` and `signs=` to the markers of one map cell:
 * collects the walls, doors and streets they are placed by.
 *
 * @see town.ts.md
 */

import {
  featureKey,
  isRoad,
  type BuildingVolume,
  type CityGround,
  type EnuPoint,
  type OsmFeature,
  type PoiMarker,
} from "osm-h3";

import type { VariantChoice } from "./choice.js";
import { houseWalls } from "./house-walls.js";
import type { LookMarker } from "./pieces.js";
import { placeSigns } from "./signs.js";
import { statueForm, statuePieces } from "./statues.js";

/** A plaque or a picture this near to a wall hangs on it, metres. */
const WALL_REACH_M = 6;
/** A street this far away is before a house, metres. */
const STREET_REACH_M = 30;
/** Doors nobody enters a shop by. */
const NO_DOOR: ReadonlySet<string> = new Set([
  "no",
  "garage",
  "emergency",
  "exit",
  "service",
]);

/** The way from a place to the nearest street within reach. */
function streetFinder(
  features: readonly OsmFeature[],
  frame: CityGround["frame"],
): (p: EnuPoint) => EnuPoint | undefined {
  const square = (metres: number) => Math.floor(metres / STREET_REACH_M);
  const grid = new Map<string, (readonly [EnuPoint, EnuPoint])[]>();
  for (const feature of features) {
    if (feature.type !== "way" || !isRoad(feature)) continue;
    if (feature.tags["tunnel"] !== undefined) continue;
    const line = feature.geometry.map((at) => frame.toEnu(at));
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      for (
        let x = square(Math.min(a.x, b.x));
        x <= square(Math.max(a.x, b.x));
        x++
      ) {
        for (
          let y = square(Math.min(a.y, b.y));
          y <= square(Math.max(a.y, b.y));
          y++
        ) {
          const key = `${x},${y}`;
          const held = grid.get(key);
          if (held === undefined) grid.set(key, [[a, b]]);
          else held.push([a, b]);
        }
      }
    }
  }
  return (p) => {
    let best: EnuPoint | undefined;
    let bestM = STREET_REACH_M;
    for (let x = square(p.x) - 1; x <= square(p.x) + 1; x++) {
      for (let y = square(p.y) - 1; y <= square(p.y) + 1; y++) {
        for (const [a, b] of grid.get(`${x},${y}`) ?? []) {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const length2 = dx * dx + dy * dy;
          if (length2 === 0) continue;
          const t = Math.max(
            0,
            Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2),
          );
          const way = { x: a.x + t * dx - p.x, y: a.y + t * dy - p.y };
          const metres = Math.hypot(way.x, way.y);
          if (metres < bestM) [best, bestM] = [way, metres];
        }
      }
    }
    return best;
  };
}

/** The markers in the looks of `choice`, in the same order. */
export function markersInLooks(
  markers: readonly PoiMarker[],
  choice: VariantChoice,
  city: {
    readonly features: readonly OsmFeature[];
    readonly ground: CityGround;
    readonly volumes: readonly BuildingVolume[];
  },
): readonly LookMarker[] {
  if (choice.statues === 0 && choice.signs === 0) return markers;
  const { features, ground, volumes } = city;
  const { frame } = ground;
  const walls = houseWalls(volumes);
  let drawn: readonly LookMarker[] = markers;
  if (choice.statues > 0) {
    const tagsByKey = new Map(features.map((f) => [featureKey(f), f.tags]));
    drawn = drawn.map((marker) => {
      const tags = tagsByKey.get(marker.feature) ?? {};
      if (statueForm(tags) === undefined) return marker;
      const pieces = statuePieces(
        choice.statues,
        { tags, yaw: marker.rotationY, position: marker.position },
        walls.nearest(marker.position, WALL_REACH_M),
      );
      return pieces === undefined ? marker : { ...marker, pieces };
    });
  }
  if (choice.signs === 0) return drawn;
  const doors = features.flatMap((feature) => {
    if (feature.type !== "node") return [];
    const entrance = feature.tags["entrance"] ?? feature.tags["door"];
    if (entrance === undefined || NO_DOOR.has(entrance)) return [];
    return [frame.toEnu(feature.position)];
  });
  return placeSigns(choice.signs, drawn, {
    walls,
    doors,
    street: streetFinder(features, frame),
    groundAt: (p) => {
      const height = ground.groundHeightM?.(frame.toLatLng(p)) ?? 0;
      return Number.isFinite(height) ? height : 0;
    },
  });
}
