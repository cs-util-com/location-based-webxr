/**
 * How wide a way is by its `width` tag, for every kind of way that has one: a
 * number the kind can have, or nothing.
 *
 * ONE PLACE, because a mistyped width is believed by whoever forgets to ask.
 * A footpath of 3000 m is drawn over the town, keeps every gravestone away and
 * fills the memory with the steps on it.
 *
 * @see mapped-width.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import { parseLengthMetres } from "./building-heights.js";

/**
 * The widest each kind really gets, metres. `carriageway`: twenty lanes, as at
 * a toll station. `path`: a promenade. `square`: a flight of steps before a
 * cathedral, or a pedestrian street that is a long square. `running-track`: a
 * stadium's straight with its margins. `jetty`: a pier for ships.
 */
const WIDEST_M = {
  carriageway: 60,
  path: 30,
  square: 100,
  "running-track": 60,
  jetty: 100,
} as const;

/** The kinds of way that differ in how wide they can be. */
export type WidthKind = keyof typeof WIDEST_M;

/**
 * The mapped width of a way of this kind, metres; undefined where none is
 * mapped, where it is no length, and where no such way is that wide.
 */
export function mappedWidthM(
  tags: OsmTags,
  kind: WidthKind,
): number | undefined {
  const widthM = parseLengthMetres(tags["width"]);
  return widthM !== undefined && widthM > 0 && widthM <= WIDEST_M[kind]
    ? widthM
    : undefined;
}
