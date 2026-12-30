/**
 * TRIAL. The wall colour of a house whose colour nobody mapped: that of the
 * mapped houses around it, else one of the colours mapped houses have all
 * over the world, as often as they have it.
 */
import type { OsmFeatureKey, OsmTags } from "../model/osm-feature.js";
import type { BuildingVolume } from "./buildings.js";
import { labToRgb, rgbToLab } from "./cielab.js";
import type { Rgb } from "./feature-colours.js";
import { houseColour } from "./house-colours.js";
import { mixedUnit as unit } from "./stable-jitter.js";

/**
 * Groups of the mapped wall colours of 17 city centres on five continents,
 * each city counted alike, with their share in percent. The darkest groups
 * are lighter here: they are mostly glass and roofs.
 */
const WORLD: readonly (readonly [Rgb, number])[] = [
  [0xe6e4dc, 17],
  [0xefe6cc, 11],
  [0xd9cbb4, 12],
  [0xc3bfb4, 10],
  [0xdcc79c, 9],
  [0xc79f74, 7],
  [0xa87456, 6],
  [0x9a5a45, 6],
  [0xb0b4b0, 5],
  [0xe3b9a4, 5],
  [0xe4dca6, 4],
  [0xb9c4b0, 3],
  [0xb4c0c9, 3],
  [0x8f8574, 2],
];
/** Under a hot sun walls are lighter and warmer. */
const WARM: readonly (readonly [Rgb, number])[] = [
  [0xf0ebdf, 26],
  [0xeee0bd, 14],
  [0xdfcfae, 10],
  [0xe2b98f, 8],
  [0xc98f68, 6],
  [0xe5b3a0, 6],
  [0xc5c1b6, 12],
  [0xb8d0c6, 5],
  [0xb7c8d6, 4],
  [0xe9d58f, 5],
  [0xb06a50, 4],
];
const BRICK: readonly Rgb[] = [
  0x9b5a46, 0xa96a52, 0x8a5040, 0xb27a5e, 0x935f4c,
];
const MATERIALS: Readonly<Record<string, readonly Rgb[]>> = {
  brick: BRICK,
  bricks: BRICK,
  stone: [0xc9bfa8, 0xb9af9c, 0xd3cab5],
  sandstone: [0xd2b98c, 0xc7aa7c, 0xbfa57f],
  limestone: [0xddd5c0, 0xd2c9b3],
  concrete: [0xb9b7b0, 0xa9a8a3, 0xc6c3ba],
  wood: [0x8a6a4c, 0xa88460, 0x76604c],
  glass: [0x8fa3b0, 0x7f95a3, 0x9db0ba],
  metal: [0xa9afb2, 0x9aa1a5],
};
const CELL_M = 220;

const weighted = (
  list: readonly (readonly [Rgb, number])[],
  u: number,
): Rgb => {
  let left = u * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [tone, w] of list) if ((left -= w) < 0) return tone;
  return list[0]![0];
};

const rootOf = (v: BuildingVolume): OsmFeatureKey =>
  v.parentFeature ?? v.feature;

export function townTones(
  known: readonly BuildingVolume[],
  tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>,
  latitudeDeg: number,
): (volume: BuildingVolume) => Rgb | undefined {
  const cells = new Map<string, Rgb[]>();
  const seen = new Set<string>();
  const houses = new Map<string, number>();
  const counted = new Set<string>();
  const cellOf = (v: BuildingVolume): readonly [number, number] => [
    Math.floor(v.footprint[0]!.x / CELL_M),
    Math.floor(v.footprint[0]!.y / CELL_M),
  ];
  for (const v of known) {
    const root = rootOf(v);
    if (!counted.has(root)) {
      counted.add(root);
      const at = cellOf(v).join();
      houses.set(at, (houses.get(at) ?? 0) + 1);
    }
    if (seen.has(root)) continue;
    const tags = tagsByKey.get(root) ?? {};
    const tone =
      houseColour(tags["building:colour"]) ??
      (/^bricks?$/.test(tags["building:material"] ?? "")
        ? BRICK[0]
        : undefined);
    if (tone === undefined) continue;
    // Black is glass or a mistake; it would spread over the block.
    if (rgbToLab(tone).l < 34) continue;
    seen.add(root);
    const key = cellOf(v).join();
    cells.set(key, [...(cells.get(key) ?? []), tone]);
  }
  const world = Math.abs(latitudeDeg) < 38 ? WARM : WORLD;
  return (v) => {
    const root = rootOf(v);
    const own = tagsByKey.get(v.feature) ?? {};
    const outline = tagsByKey.get(root) ?? {};
    if (
      houseColour(own["building:colour"] ?? outline["building:colour"]) !==
      undefined
    )
      return undefined;
    const material =
      MATERIALS[
        (
          own["building:material"] ??
          outline["building:material"] ??
          ""
        ).toLowerCase()
      ];
    const u = unit(root, "tone");
    let tone: Rgb;
    if (material !== undefined)
      tone = material[Math.floor(u * material.length)]!;
    else {
      const [cx, cy] = cellOf(v);
      const near: Rgb[] = [];
      let all = 0;
      for (let i = -1; i <= 1; i += 1)
        for (let j = -1; j <= 1; j += 1) {
          const at = `${cx + i},${cy + j}`;
          near.push(...(cells.get(at) ?? []));
          all += houses.get(at) ?? 0;
        }
      tone =
        near.length >= 12 &&
        // A FEW MAPPED ONES are the odd ones: they count as far as they go.
        unit(root, "tone-near") < Math.min(0.8, (3 * near.length) / all)
          ? near[Math.floor(u * near.length)]!
          : weighted(world, u);
    }
    // NO TWO ALIKE: the paint of one year is not that of another.
    const lab = rgbToLab(tone);
    const shift = (unit(root, "tone-l") - 0.5) * 7;
    return labToRgb({
      l: Math.min(96, lab.l + shift),
      a: lab.a * 0.92,
      b: lab.b * 0.92,
    });
  };
}
