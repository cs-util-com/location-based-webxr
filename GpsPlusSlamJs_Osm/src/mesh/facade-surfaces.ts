/**
 * TRIAL. What a wall and a roof are made of, as a code in the packed fronts
 * (`wall-fronts.ts`): two low bits of a front's random number for a wall, the
 * style byte of a vertex without bays for a roof.
 */
import type { OsmTags } from "../model/osm-feature.js";
import type { BuildingVolume } from "./buildings.js";
import { rgbToLab } from "./cielab.js";
import { FRONT_PATTERN } from "./front-rules.js";
import { mixedUnit as unit } from "./stable-jitter.js";
import { WALL_FRONT_BYTES, type PlacedFront } from "./wall-fronts.js";

/** Roof codes: how the surface is laid. */
export const ROOF_CODE = { tiles: 1, slate: 2, seam: 3, flat: 4, thatch: 5 };
const GLASS = [0x7d93a3, 0x8fa2ad, 0x6f8894, 0x91a7a6, 0x7b8a9c] as const;

/** The body colour of a front that is all glass. */
export function glassTone(
  tries: ReadonlySet<string>,
  front: PlacedFront | undefined,
  key: string,
  tags: OsmTags,
): number | undefined {
  // A MAPPED COLOUR stays: the panes only mirror over it.
  if (tags["building:colour"] !== undefined) return undefined;
  if (!tries.has("glass") || front === undefined) return undefined;
  if (front.choice.pattern !== FRONT_PATTERN.curtain) return undefined;
  return GLASS[Math.floor(unit(key, "glass") * GLASS.length)];
}

function roofCode(tags: OsmTags, roof: number, pitched: boolean): number {
  const material = tags["roof:material"] ?? "";
  if (!pitched) return ROOF_CODE.flat;
  if (/tile/.test(material)) return ROOF_CODE.tiles;
  if (/slate|shingle|wood/.test(material)) return ROOF_CODE.slate;
  if (/thatch|reed/.test(material)) return ROOF_CODE.thatch;
  if (/metal|copper|zinc|tin|steel|lead|alumin/.test(material))
    return ROOF_CODE.seam;
  const { l, a, b } = rgbToLab(roof);
  if (a > 5 && b > 0) return ROOF_CODE.tiles;
  if (a < -4 || l > 52) return ROOF_CODE.seam;
  return ROOF_CODE.slate;
}

function wallCode(tags: OsmTags, wall: number): number {
  const material = tags["building:material"] ?? "";
  if (/brick/.test(material)) return 1;
  if (/stone|granite|marble/.test(material)) return 2;
  if (/wood|timber/.test(material)) return 3;
  if (material !== "") return 0;
  const { l, a, b } = rgbToLab(wall);
  // Red-brown walls are brick nearly everywhere.
  return a > 11 && b > 8 && l < 58 ? 1 : 0;
}

export function withSurfaces(
  tries: ReadonlySet<string>,
  volume: BuildingVolume,
  fronts: Uint8Array | undefined,
  of: {
    readonly tags: OsmTags;
    readonly wall: number;
    readonly roof: number;
    readonly pitched: boolean;
  },
): Uint8Array | undefined {
  if (!tries.has("roofs") && !tries.has("walls")) return fronts;
  const count = volume.mesh.positions.length / 3;
  const bytes = fronts ?? new Uint8Array(count * WALL_FRONT_BYTES);
  const roof = tries.has("roofs") ? roofCode(of.tags, of.roof, of.pitched) : 0;
  const wall = tries.has("walls") ? wallCode(of.tags, of.wall) : 0;
  const isRoof = (i: number): boolean =>
    volume.roofVertexRanges.some((r) => i >= r.start && i < r.end);
  const seed = Math.floor(unit(volume.feature, "roof-seed") * 255);
  for (let i = 0; i < count; i += 1) {
    const at = i * WALL_FRONT_BYTES;
    if (bytes[at + 4] !== 0) {
      bytes[at + 11] = (bytes[at + 11]! & 252) | wall;
    } else if (isRoof(i)) {
      bytes[at + 7] = roof;
      bytes[at + 11] = seed;
    } else if (Math.abs(volume.mesh.normals[i * 3 + 1]!) < 0.05) {
      // A WALL WITHOUT WINDOWS: above the roof codes.
      bytes[at + 7] = 16 + wall;
      bytes[at + 11] = seed;
    }
  }
  return bytes;
}
