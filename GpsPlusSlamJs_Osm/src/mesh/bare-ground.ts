/**
 * Bare ground the land use has no class for: rock, pebbles and open earth, as
 * bytes of their own after the palette of the painted ground. Only a natural
 * ground asks for them; the painted one keeps its classes.
 *
 * @see bare-ground.ts.md
 */
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import {
  enuPolygons,
  fillPolygon,
  GROUND_CLASS_NAMES,
  GROUND_CLASS_TIERS,
  GROUND_TINT_PALETTE_LENGTH,
  polygonAreaM2,
  type GroundDetailInput,
} from "./ground-tint.js";

/** The bytes of `GroundTint.classes` a natural ground adds. */
export const BARE_GROUND = Object.freeze({
  rock: GROUND_TINT_PALETTE_LENGTH,
  shingle: GROUND_TINT_PALETTE_LENGTH + 1,
  earth: GROUND_TINT_PALETTE_LENGTH + 2,
});

/** A map, not an object: tag values are free text. */
const BY_NATURAL: ReadonlyMap<string, number> = new Map([
  ["bare_rock", BARE_GROUND.rock],
  ["rock", BARE_GROUND.rock],
  ["scree", BARE_GROUND.rock],
  ["shingle", BARE_GROUND.shingle],
  ["mud", BARE_GROUND.earth],
]);

/** The byte of bare ground a feature's tags name, or undefined. */
export function bareGroundOf(tags: OsmTags): number | undefined {
  if (tags["building"] !== undefined && tags["building"] !== "no") {
    return undefined;
  }
  if (tags["landuse"] === "flowerbed") return BARE_GROUND.earth;
  return BY_NATURAL.get(tags["natural"] ?? "");
}

/** Where it may lie: on open land and districts, never on water or paving. */
const MAY_COVER = Uint8Array.from({ length: 256 }, (_, byte) => {
  const cls = GROUND_CLASS_NAMES[byte - 1];
  if (cls === undefined) return 1;
  return (GROUND_CLASS_TIERS.get(cls) ?? 0) < 2 ? 1 : 0;
});

/** Paints the bare ground into `classes`, the smaller area on top. */
export function paintBareGround(
  input: Pick<
    GroundDetailInput,
    "features" | "frame" | "plan" | "box" | "classes"
  >,
): void {
  const { features, frame, plan, box, classes } = input;
  features
    .flatMap((feature) => {
      const byte = bareGroundOf(feature.tags);
      if (byte === undefined || isBelowSurface(feature)) return [];
      return enuPolygons(feature, frame).map((polygon) => ({
        byte,
        polygon,
        areaM2: polygonAreaM2(polygon),
      }));
    })
    // BY SIZE AND THEN BY BYTE, never by the order of the data.
    .sort((a, b) => b.areaM2 - a.areaM2 || a.byte - b.byte)
    .forEach(({ byte, polygon }) => {
      fillPolygon(classes, plan, box, polygon, (data, r, c0, c1) => {
        for (let i = r * plan.width + c0; i <= r * plan.width + c1; i++) {
          if (MAY_COVER[data[i]!] === 1) data[i] = byte;
        }
      });
    });
}
