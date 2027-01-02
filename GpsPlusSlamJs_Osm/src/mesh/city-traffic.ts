/**
 * The traffic of a city from its map: the lanes cars drive in and the cars
 * that stand beside them, from one look at the streets.
 *
 * BOTH OR NEITHER: a town of cars that all stand still looks dead, and one
 * whose kerbs are bare looks unreal.
 *
 * @see city-traffic.ts.md
 */

import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import type { EnuFrame } from "./enu.js";
import { withBridgeDecks } from "./bridge-decks.js";
import type { EnuBox } from "./ground-tint.js";
import { isInBox } from "./near-details.js";
import { buildParkedCars } from "./parked-cars.js";
import { mixedUnit } from "./stable-jitter.js";
import {
  buildTrafficNetwork,
  trafficRoads,
  type TrafficNetwork,
} from "./traffic-network.js";
import {
  cyclistsPerKm,
  drivesLeft,
  vehicleAreaAt,
  type VehicleArea,
} from "./vehicle-kinds.js";

export interface CityTrafficOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** Traffic is built inside it only. */
  readonly box: EnuBox;
  /** Metres the page draws its roads over the ground. */
  readonly roadLiftM: number;
}

/** Plain values and buffers: this crosses a worker boundary. */
export interface CityTraffic {
  readonly network: TrafficNetwork;
  /** `PARKED_FIELDS` numbers per parked car. */
  readonly parked: Float32Array;
  /** Whether traffic keeps left here. */
  readonly left: boolean;
  /** What drives here. */
  readonly area: VehicleArea;
  /** What the buses of this town look like, 0 to 1. */
  readonly livery: number;
}

/**
 * Traffic is built so far from the middle of the box, metres: the camera is up
 * to 480 m from there before the next build, and sees cars for 370 m.
 */
const REACH_M = 850;

function innerBox({ minX, minY, maxX, maxY }: EnuBox): EnuBox {
  const [x, y] = [(minX + maxX) / 2, (minY + maxY) / 2];
  return {
    minX: Math.max(minX, x - REACH_M),
    minY: Math.max(minY, y - REACH_M),
    maxX: Math.min(maxX, x + REACH_M),
    maxY: Math.min(maxY, y + REACH_M),
  };
}

/** Whether any point of a feature lies in the box. */
function reaches(feature: OsmFeature, box: EnuBox, frame: EnuFrame): boolean {
  const isIn = (place: LatLng): boolean => isInBox(box, frame.toEnu(place));
  if (feature.type === "node") return isIn(feature.position);
  if (feature.type === "way") return feature.geometry.some(isIn);
  return feature.members.some(({ geometry }) => geometry?.some(isIn) === true);
}

/** The traffic in a box, or undefined where no car drives or stands. */
export function buildCityTraffic(
  all: readonly OsmFeature[],
  options: CityTrafficOptions,
): CityTraffic | undefined {
  const { frame, groundHeightM, roadLiftM } = options;
  const box = innerBox(options.box);
  // MOST OF A TOWN is out of reach, and every step below looks at all it gets.
  const features = all.filter((feature) => reaches(feature, box, frame));
  const middle = frame.toLatLng({
    x: (box.minX + box.maxX) / 2,
    y: (box.minY + box.maxY) / 2,
  });
  const left = drivesLeft(middle);
  const area = vehicleAreaAt(middle);
  const on = {
    ...withBridgeDecks(
      { frame, ...(groundHeightM && { groundHeightM }) },
      features,
    ),
    box,
    roadLiftM,
    left,
    cyclistsPerKm: cyclistsPerKm(middle),
  };
  const roads = trafficRoads(features, on);
  const network = buildTrafficNetwork(features, roads, on);
  const parked = buildParkedCars(features, roads, {
    ...on,
    area,
  });
  return network.lanes.length === 0 && parked.length === 0
    ? undefined
    : {
        network,
        parked,
        left,
        area,
        // THE SAME for a town from wherever in it one looks.
        livery: mixedUnit(
          `${String(Math.round(middle.lat * 2))},${String(Math.round(middle.lng * 2))}`,
          "livery",
        ),
      };
}
