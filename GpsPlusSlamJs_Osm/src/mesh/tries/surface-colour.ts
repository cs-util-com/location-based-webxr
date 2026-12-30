/** Trial `surface`: a carriageway in the colour of what it is made of. */
import type { OsmTags } from "../../model/osm-feature.js";
import type { Rgb } from "../feature-colours.js";
import { mixedUnit } from "../stable-jitter.js";

const TONES: readonly (readonly [RegExp, Rgb])[] = [
  [/concrete/, 0x97958f],
  [/sett|cobble|unhewn/, 0x756c62],
  [/paving_stones|bricks?/, 0x94867a],
  [/gravel|compacted|pebble|fine/, 0xb3a489],
  [/dirt|ground|earth|mud|sand|unpaved/, 0xa58b68],
  [/grass/, 0x8b9360],
  [/wood/, 0x97795a],
];
const ASPHALT: Readonly<Record<string, Rgb>> = {
  motorway: 0x56575b,
  trunk: 0x56575b,
  primary: 0x595a5e,
  secondary: 0x5d5e62,
  tertiary: 0x626367,
  service: 0x757679,
  track: 0xa58b68,
};

export function trySurface(tags: OsmTags): Rgb {
  const highway = (tags["highway"] ?? "").replace("_link", "");
  const surface = tags["surface"];
  const base =
    TONES.find(([test]) => surface !== undefined && test.test(surface))?.[1] ??
    ASPHALT[highway] ??
    0x68696d;
  // A newer and an older layer: a street keeps its own tone for its length.
  const key = `${tags["name"] ?? tags["ref"] ?? highway}|${surface ?? ""}|${tags["smoothness"] ?? ""}|${tags["lanes"] ?? ""}`;
  const worn =
    (
      { excellent: -0.07, good: -0.02, bad: 0.08, very_bad: 0.12 } as Record<
        string,
        number
      >
    )[tags["smoothness"] ?? ""] ?? 0;
  const f = 1 + (mixedUnit(key, "tone") - 0.5) * 0.1 + worn;
  return [16, 8, 0].reduce(
    (sum, bit) =>
      sum | (Math.min(255, Math.round(((base >> bit) & 255) * f)) << bit),
    0,
  );
}
