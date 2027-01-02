/**
 * Where cars have to wait on a street: the line at traffic lights and stop
 * signs, and the broken one where they give way, before the junction or the
 * crossing and on the side they come from.
 *
 * @see road-stops.ts.md
 */

import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { oneWayOf } from "./lane-layout.js";
import {
  nodeKey,
  type Junction,
  type Street,
  type StreetPlan,
} from "./road-network.js";

export interface RoadStop {
  /** The way of the cars that wait: 1 as the street is drawn, -1 against it. */
  readonly way: 1 | -1;
  /** The edge of the line the cars reach first, metres along the street. */
  readonly atM: number;
  readonly isYield: boolean;
  /** To where the street stays free of lines: across the junction or crossing. */
  readonly untilM: number;
}

/** The signs of the map by the node they stand on. */
export interface RoadSigns {
  readonly at: ReadonlyMap<string, OsmTags>;
  /** The nodes where a path crosses on paint, each with what it is painted in. */
  readonly crossings: ReadonlyMap<string, string>;
}

/** Half a crossing's depth and the gap before it, metres. */
export const CROSSING_HALF_M = 2;
const BEFORE_CROSSING_M = 1;
/** A crossing this close before a junction belongs to it, metres. */
const CROSSING_REACH_M = 14;
/** A sign with no direction is for the junction this close, metres. */
const SIGN_REACH_M = 45;
/** Of two stops for one way this close, only the first is painted, metres. */
const APART_M = 18;
/** From the end of a street no line is painted closer than this, metres. */
const LEAST_M = 1.5;

const isSign = (tags: OsmTags): boolean =>
  ["traffic_signals", "stop", "give_way"].includes(tags["highway"] ?? "") ||
  tags["crossing"] === "traffic_signals";

const isPaintedCrossing = (tags: OsmTags): boolean => {
  const markings = tags["crossing:markings"];
  if (markings !== undefined) return markings !== "no";
  return !["unmarked", "no"].includes(tags["crossing"] ?? "");
};

const markingsOf = (tags: OsmTags): string => tags["crossing:markings"] ?? "";

/** Reads the signs and the crossings once for all streets. */
export function roadSigns(features: readonly OsmFeature[]): RoadSigns {
  const at = new Map<string, OsmTags>();
  const crossings = new Map<string, string>();
  for (const feature of features) {
    const { tags } = feature;
    if (feature.type === "node") {
      const key = nodeKey(feature.position);
      if (isSign(tags)) at.set(key, tags);
      if (tags["highway"] === "crossing" && isPaintedCrossing(tags)) {
        crossings.set(key, markingsOf(tags));
      }
    } else if (
      feature.type === "way" &&
      tags["footway"] === "crossing" &&
      tags["crossing:markings"] !== undefined &&
      isPaintedCrossing(tags)
    ) {
      for (const node of feature.geometry.slice(1, -1)) {
        crossings.set(nodeKey(node), markingsOf(tags));
      }
    }
  }
  return { at, crossings };
}

/** The ways a sign is for, among those the street is driven. */
function waysOf(
  tags: OsmTags,
  street: Street,
  atM: number,
  junctions: readonly Junction[],
): readonly (1 | -1)[] {
  const oneWay = oneWayOf(street.feature.tags);
  const said = tags["traffic_signals:direction"] ?? tags["direction"];
  const named = said === "forward" ? 1 : said === "backward" ? -1 : undefined;
  if (oneWay !== 0) return named === -oneWay ? [] : [oneWay];
  if (named !== undefined) return [named];
  if (tags["crossing"] === "traffic_signals") return [1, -1];
  const near = junctions
    .map((junction) => junction.atM - atM)
    .filter((away) => Math.abs(away) < SIGN_REACH_M)
    .sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  return near === undefined ? [] : [near > 0 ? 1 : -1];
}

/** The stops on a street, each way's first one where several follow closely. */
export function roadStops(
  street: Street,
  plan: StreetPlan,
  signs: RoadSigns,
): RoadStop[] {
  const { lengthM, nodes } = plan;
  const junctions = plan.junctions.filter(({ isMinor }) => !isMinor);
  const crossings = nodes.filter(({ key }) => signs.crossings.has(key));
  const found: RoadStop[] = [];

  /** A line for `way` before `edgeM`, and before a crossing just before that. */
  const stopBefore = (
    way: 1 | -1,
    edgeM: number,
    untilM: number,
    isYield: boolean,
  ): void => {
    // COUNTED ALONG THE CARS' OWN WAY from here on.
    const own = (m: number): number => (way === 1 ? m : lengthM - m);
    const first = crossings
      .map(({ atM }) => own(atM))
      .filter((m) => m > own(edgeM) - CROSSING_REACH_M && m < own(edgeM) + 2)
      .map((m) => m - CROSSING_HALF_M - BEFORE_CROSSING_M);
    const at = Math.min(own(edgeM), ...first);
    if (at < LEAST_M || at > lengthM) return;
    found.push({ way, atM: own(at), untilM, isYield });
  };

  const oneWay = oneWayOf(street.feature.tags);
  const ways: readonly (1 | -1)[] = oneWay === 0 ? [1, -1] : [oneWay];
  for (const { key, atM } of nodes) {
    const tags = signs.at.get(key);
    if (tags === undefined) continue;
    const isYield = tags["highway"] === "give_way";
    const own = junctions.find((junction) => junction.atM === atM);
    if (own !== undefined) {
      // A STOP SIGN on the junction itself does not say who has to stop.
      if (tags["highway"] === "stop" && tags["stop"] !== "all") continue;
      if (isYield) continue;
      for (const way of ways) {
        const [edge, until] =
          way === 1 ? [own.from, own.to] : [own.to, own.from];
        stopBefore(way, edge, until, false);
      }
      continue;
    }
    for (const way of waysOf(tags, street, atM, junctions)) {
      // A LIGHT BEHIND THE JUNCTION repeats the one before it.
      const isBehind = junctions.some((one) => {
        const end = way === 1 ? one.to : one.from;
        const past = (atM - end) * way;
        return (one.atM - atM) * way < 0 && past < 4;
      });
      if (isBehind) continue;
      const next = junctions
        .map((one) => (way === 1 ? one.from : one.to))
        .filter((edge) => {
          const away = (edge - atM) * way;
          return away > -6 && away < SIGN_REACH_M / 2;
        })
        .sort((a, b) => (a - b) * way)[0];
      const isOn = signs.crossings.has(key);
      stopBefore(
        way,
        atM,
        next ?? atM + way * (isOn ? CROSSING_HALF_M : 0),
        isYield,
      );
    }
  }
  // WHO COMES TO A ROUNDABOUT gives way to those on it.
  for (const ring of junctions.filter(({ isRing }) => isRing)) {
    for (const way of ways) {
      const isAhead =
        way === 1 ? ring.atM > lengthM / 2 : ring.atM < lengthM / 2;
      if (!isAhead) continue;
      const [edge, until] =
        way === 1 ? [ring.from, ring.to] : [ring.to, ring.from];
      stopBefore(way, edge, until, true);
    }
  }
  return firstOfEach(found);
}

/** Of stops that follow closely the first one a driver meets, lights before signs. */
function firstOfEach(stops: readonly RoadStop[]): RoadStop[] {
  const kept: RoadStop[] = [];
  const order = ([1, -1] as const).flatMap((way) =>
    stops
      .filter((stop) => stop.way === way)
      .sort(
        (a, b) =>
          Number(a.isYield) - Number(b.isYield) || (a.atM - b.atM) * way,
      ),
  );
  for (const stop of order) {
    const isTaken = kept.some(
      (one) => one.way === stop.way && Math.abs(one.atM - stop.atM) < APART_M,
    );
    if (!isTaken) kept.push(stop);
  }
  return kept;
}
