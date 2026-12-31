/**
 * Roofs that stand on posts: `building=roof` and `building=carport`.
 *
 * The map uses the tag for a roof open at two sides at least, and mostly gives
 * no height where it starts. Such a roof is drawn as a thin slab with an
 * underside and slim posts along its outline. The posts are invented; their
 * places follow from the outline alone, so they are the same at every visit.
 *
 * @see open-roofs.ts.md
 */

import type { OsmTags } from "../model/osm-feature.js";
import type { BuildingHeights } from "./building-heights.js";
import { isCounterClockwise, type EnuPoint } from "./enu.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { offsetRing, simplifyRing } from "./roofscape-rules.js";
import { dropClosingPoint } from "./triangulate.js";
import { addWalls } from "./walls.js";

const SLAB_M = 0.4;
/** A roof with less room than this under it is drawn as the block it was. */
const HEADROOM_M = 2;
const POST_SPACING_M = 7;
/** Posts of a rounded outline come no closer than this. */
const POST_MIN_GAP_M = 2.5;
const POST_WIDTH_M = 0.25;
/** The posts stand this far inside the roof's edge. */
const POST_INSET_M = 0.4;

/** Whether the tags name a roof on posts, whatever its height. */
export const isOpenRoof = (tags: OsmTags): boolean =>
  tags["building"] === "roof" || tags["building"] === "carport";

/**
 * The heights of an open roof: the walls are the slab's edge alone. `undefined`
 * for any other building, one that says where it starts, and one too low.
 */
export function openRoofHeights(
  tags: OsmTags,
  heights: BuildingHeights,
): BuildingHeights | undefined {
  if (!isOpenRoof(tags)) return undefined;
  if (heights.minHeightM > 0) return undefined;
  const { totalHeightM } = heights;
  // An unmapped slope may be taller than the whole roof; it leaves headroom.
  const eaveHeightM = Math.max(
    heights.eaveHeightM,
    Math.min(totalHeightM, HEADROOM_M + SLAB_M),
  );
  const minHeightM = eaveHeightM - SLAB_M;
  return minHeightM < HEADROOM_M - 1e-9
    ? undefined
    : { ...heights, eaveHeightM, minHeightM };
}

/** The posts under a roof with this outline, from `bottomM` to `topM`. */
export function roofPosts(
  outline: readonly EnuPoint[],
  bottomM: number,
  topM: number,
): MeshData {
  const builder = new MeshBuilder();
  const half = POST_WIDTH_M / 2;
  for (const { x, y } of postPlaces(outline)) {
    const square = [
      { x: x - half, y: y - half },
      { x: x + half, y: y - half },
      { x: x + half, y: y + half },
      { x: x - half, y: y + half },
    ];
    addWalls(builder, square, bottomM, topM, true);
  }
  return builder.build(0);
}

/** A post at every corner, and evenly between two corners far apart. */
function postPlaces(outline: readonly EnuPoint[]): EnuPoint[] {
  const open = dropClosingPoint(outline);
  const ccw = isCounterClockwise(open) ? open : [...open].reverse();
  const ring = simplifyRing(ccw, POST_INSET_M);
  const inner =
    offsetRing(
      ring,
      ring.map(() => -POST_INSET_M),
    ) ?? ring;
  const places: EnuPoint[] = [];
  inner.forEach((a, i) => {
    const b = inner[(i + 1) % inner.length] as EnuPoint;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / POST_SPACING_M),
    );
    for (let k = 0; k < steps; k++) {
      const place = {
        x: a.x + ((b.x - a.x) * k) / steps,
        y: a.y + ((b.y - a.y) * k) / steps,
      };
      const last = places.at(-1);
      if (
        last === undefined ||
        Math.hypot(place.x - last.x, place.y - last.y) >= POST_MIN_GAP_M
      ) {
        places.push(place);
      }
    }
  });
  return places;
}
