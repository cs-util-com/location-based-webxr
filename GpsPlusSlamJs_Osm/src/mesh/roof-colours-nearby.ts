/**
 * The colour of an invented sloped roof, from the mapped roofs around it.
 *
 * A town's roofs share their material: clay in Porto, lead and slate in London.
 * Where enough roofs nearby name a colour or a material, the most frequent of
 * three kinds decides; elsewhere the scheme's own list stays.
 *
 * @see roof-colours-nearby.ts.md
 */

import type { OsmFeatureKey, OsmTags } from "../model/osm-feature.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import type { BuildingVolume } from "./buildings.js";
import { rgbToLab } from "./cielab.js";
import type { EnuFrame } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import { houseColour, roofMaterialTones } from "./house-colours.js";
import {
  isHouseRoof,
  pointsWithin,
  ROOFSCAPE_DEFAULTS,
  type RoofPoint,
} from "./roofscape-rules.js";

/** What most roofs of a town are covered with. */
export type RoofKind = "clay" | "slate" | "grey";

/**
 * The tones of each kind; a building picks one by its key. The grey is darker and
 * without the blue of mapped metal: the sky adds that, and a whole block of it
 * looked pale blue.
 */
export const ROOF_KIND_TONES: Readonly<Record<RoofKind, readonly Rgb[]>> = {
  clay: [0x8c6152, 0x7c5a4e, 0x96705f, 0x86604f],
  slate: [0x5c5a5c, 0x54575b, 0x64656a],
  grey: [0x8b8a87, 0x7e7d7b, 0x94928e],
};

/** Below this CIE chroma a roof is grey or slate, above it has a hue. */
const HUED_CHROMA = 9;
/** Below this CIE L* a roof without a hue is slate, above it grey. */
const SLATE_BELOW_L = 48;
/** The hues of clay, CIE degrees: from wine red over brown to ochre. */
const CLAY_HUES = [-20, 85] as const;

/**
 * The kind of roof these tags name by colour, else by material; `undefined` for
 * none, for stone (its wall's colour) and for green or blue, which is the copper
 * and the paint of single buildings.
 */
export function roofKindOf(tags: OsmTags): RoofKind | undefined {
  const tone =
    houseColour(tags["roof:colour"]) ??
    roofMaterialTones(tags["roof:material"], NaN)?.[0];
  if (tone === undefined || Number.isNaN(tone)) return undefined;
  const { l, a, b } = rgbToLab(tone);
  if (Math.hypot(a, b) < HUED_CHROMA)
    return l < SLATE_BELOW_L ? "slate" : "grey";
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  return hue >= CLAY_HUES[0] && hue <= CLAY_HUES[1] ? "clay" : undefined;
}

interface KindPoint extends RoofPoint {
  readonly kind: RoofKind | undefined;
}

/** Of two kinds found as often, the first in this order. */
const KINDS = ["clay", "slate", "grey"] as const;

/**
 * The tones for the invented roof of a volume, or `undefined` where fewer than
 * `priorMinEvidence` mapped house roofs with a kind lie within `priorRadiusM`,
 * and then within `wideRadiusM`: the reach that decides the roof's shape too.
 */
export function roofTonesNearby(
  volumes: readonly BuildingVolume[],
  tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>,
  frame: EnuFrame,
): (volume: BuildingVolume) => readonly Rgb[] | undefined {
  const { priorRadiusM, wideRadiusM, priorMinEvidence } = ROOFSCAPE_DEFAULTS;
  const there = metresPerDegreeAt(frame.origin.lat);
  const pointOf = (volume: BuildingVolume): KindPoint | undefined => {
    const at = volume.footprint[0];
    if (at === undefined) return undefined;
    // ON THE GROUND, so that a frame anchored elsewhere finds the same roofs.
    const here = metresPerDegreeAt(frame.toLatLng(at).lat);
    const tags = tagsByKey.get(volume.feature) ?? {};
    return {
      at,
      xScale: here.east / there.east,
      yScale: here.north / there.north,
      kind:
        volume.parentFeature === undefined && isHouseRoof(tags["roof:shape"])
          ? roofKindOf(tags)
          : undefined,
    };
  };
  const mapped = volumes
    .map(pointOf)
    .filter((p): p is KindPoint => p?.kind !== undefined);
  if (mapped.length < priorMinEvidence) return () => undefined;
  const circles = [priorRadiusM, wideRadiusM].map((radiusM) =>
    pointsWithin(mapped, radiusM),
  );
  return (volume) => {
    const self = pointOf(volume);
    if (self === undefined) return undefined;
    for (const within of circles) {
      const kinds = within(self).map((p) => p.kind);
      if (kinds.length < priorMinEvidence) continue;
      const count = (kind: RoofKind): number =>
        kinds.filter((k) => k === kind).length;
      const most = KINDS.reduce((a, b) => (count(b) > count(a) ? b : a));
      return ROOF_KIND_TONES[most];
    }
    return undefined;
  };
}
