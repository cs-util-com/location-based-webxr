/**
 * The single mapped trees with a form of their own, for the tree trial: from
 * the species where one is named, else from the kind of leaf and the latitude.
 * A trial: no sidecar and no test yet.
 */
import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmTags,
} from "../model/osm-feature.js";
import { parseLengthMetres } from "./building-heights.js";
import type { EnuFrame } from "./enu.js";
import { mixedUnit } from "./stable-jitter.js";
import { isTree, treeClass } from "./trees.js";

/** The forms, in the order of `TrialTrees.form`. */
export const TRIAL_TREE_FORMS = [
  "round",
  "tall",
  "column",
  "cone",
  "spreading",
  "weeping",
  "birch",
  "palm",
  "small",
  "pine",
] as const;
export type TrialTreeForm = (typeof TRIAL_TREE_FORMS)[number];

/** Form, x, height of the ground, y, turn, height, crown width, leaf rgb. */
export const TRIAL_TREE_FIELDS = 8;

interface Kind {
  readonly form: TrialTreeForm;
  readonly heightM: number;
  /** Crown width over height. */
  readonly crown: number;
  readonly leaf: number;
}

const k = (
  form: TrialTreeForm,
  heightM: number,
  crown: number,
  leaf: number,
): Kind => ({ form, heightM, crown, leaf });

/** The usual size and form of a grown street or park tree of each genus. */
const GENERA: ReadonlyMap<string, Kind> = new Map([
  ["Platanus", k("spreading", 17, 0.75, 0x7d9448)],
  ["Tilia", k("tall", 15, 0.55, 0x5f8238)],
  ["Aesculus", k("round", 15, 0.7, 0x4d7030)],
  ["Acer", k("round", 12, 0.7, 0x6b8d3a)],
  ["Quercus", k("spreading", 16, 0.8, 0x587332)],
  ["Fagus", k("tall", 18, 0.65, 0x527034)],
  ["Fraxinus", k("tall", 15, 0.55, 0x6d8c42)],
  ["Ulmus", k("tall", 15, 0.6, 0x5a7c38)],
  ["Celtis", k("round", 12, 0.75, 0x6a8a40)],
  ["Robinia", k("tall", 13, 0.5, 0x86a350)],
  ["Gleditsia", k("spreading", 12, 0.75, 0x93ab4e)],
  ["Styphnolobium", k("spreading", 13, 0.75, 0x6c8d42)],
  ["Sophora", k("spreading", 13, 0.75, 0x6c8d42)],
  ["Jacaranda", k("spreading", 10, 0.9, 0x8b7fc0)],
  ["Tipuana", k("spreading", 13, 1, 0x7f9c44)],
  ["Ficus", k("round", 11, 0.95, 0x3f6430)],
  ["Betula", k("birch", 13, 0.42, 0x91ab56)],
  ["Populus", k("column", 20, 0.28, 0x6f9040)],
  ["Carpinus", k("column", 11, 0.42, 0x5f8038)],
  ["Cupressus", k("column", 14, 0.2, 0x35522f)],
  ["Ginkgo", k("cone", 12, 0.45, 0x95ae4a)],
  ["Liquidambar", k("cone", 13, 0.5, 0x6d8c3c)],
  ["Corylus", k("cone", 11, 0.5, 0x5f7f3a)],
  ["Alnus", k("cone", 13, 0.45, 0x527236)],
  ["Salix", k("weeping", 11, 1, 0x9ab25c)],
  ["Prunus", k("small", 6, 0.85, 0x7c9244)],
  ["Malus", k("small", 5.5, 0.9, 0x76933f)],
  ["Pyrus", k("cone", 9, 0.5, 0x6e8f42)],
  ["Sorbus", k("small", 7.5, 0.65, 0x7a9546)],
  ["Crataegus", k("small", 6, 0.8, 0x5f7d3a)],
  ["Magnolia", k("small", 7, 0.85, 0x4f7434)],
  ["Lagerstroemia", k("small", 5.5, 0.8, 0xb2708f)],
  ["Olea", k("small", 5.5, 0.9, 0x8d9a78)],
  ["Citrus", k("small", 4, 0.85, 0x41692f)],
  ["Picea", k("cone", 17, 0.35, 0x2f4d33)],
  ["Abies", k("cone", 17, 0.35, 0x355539)],
  ["Pseudotsuga", k("cone", 22, 0.3, 0x365437)],
  ["Taxus", k("small", 6, 0.8, 0x2f4a2a)],
  ["Thuja", k("column", 9, 0.3, 0x47683a)],
  ["Platycladus", k("column", 7, 0.4, 0x4d6c3a)],
  ["Larix", k("cone", 18, 0.4, 0x84a052)],
  ["Metasequoia", k("cone", 18, 0.35, 0x7d9b4a)],
  ["Pinus", k("pine", 14, 0.65, 0x46643a)],
  ["Cedrus", k("pine", 15, 0.8, 0x4d6a52)],
  ["Eucalyptus", k("tall", 19, 0.55, 0x7d8f66)],
  ...[
    "Phoenix",
    "Washingtonia",
    "Trachycarpus",
    "Cocos",
    "Roystonea",
    "Sabal",
    "Syagrus",
    "Livistona",
    "Butia",
    "Chamaerops",
  ].map((genus): [string, Kind] => [genus, k("palm", 10, 0.45, 0x6d8c42)]),
]);

const PALM = k("palm", 10, 0.45, 0x6d8c42);

/** What grows where nobody says: by the kind of leaf and how warm it is. */
function guess(tags: OsmTags, latDeg: number, dice: number): Kind {
  const { leafType } = treeClass(tags);
  const lat = Math.abs(latDeg);
  if (tags["leaf_type"] === "palm" || tags["trees"] === "palm") return PALM;
  if (leafType === "needleleaved") {
    return lat < 44
      ? k("pine", 13, 0.65, 0x46643a)
      : k("cone", 14, 0.38, 0x355539);
  }
  if (lat < 24) {
    // THE TROPICS: wide, dark, evergreen crowns, a palm now and then.
    if (leafType === "unknown" && dice < 0.18) return PALM;
    return dice < 0.65
      ? k("spreading", 11, 1, 0x4f7530)
      : k("round", 10, 0.85, 0x3f6a2e);
  }
  if (lat < 36) {
    return dice < 0.4
      ? k("spreading", 10, 0.85, 0x6c8440)
      : k("round", 9, 0.8, 0x5b7a38);
  }
  if (dice < 0.4) return k("round", 11, 0.7, 0x67883c);
  if (dice < 0.75) return k("tall", 12, 0.58, 0x5c7e38);
  if (dice < 0.9) return k("small", 7, 0.8, 0x7a9446);
  return k("birch", 11, 0.45, 0x8aa552);
}

function genusOf(tags: OsmTags): string | undefined {
  const raw = tags["genus"] ?? tags["species"] ?? tags["taxon"];
  const word = raw?.trim().split(/[\s;]+/)[0];
  if (word === undefined || word === "") return undefined;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function buildTrialTrees(
  features: readonly OsmFeature[],
  frame: EnuFrame,
  groundHeightM: ((position: LatLng) => number) | undefined,
  within: (p: { x: number; y: number }) => boolean,
): Float32Array {
  const out: number[] = [];
  for (const f of features) {
    if (f.type !== "node" || !isTree(f)) continue;
    const p = frame.toEnu(f.position);
    if (!within(p)) continue;
    const key = featureKey(f);
    const tags = f.tags;
    const genus = genusOf(tags);
    const kind =
      (genus === undefined ? undefined : GENERA.get(genus)) ??
      guess(tags, frame.origin.lat, mixedUnit(key, "kind"));
    const columnar = /fastigiata|italica|pyramidalis/i.test(
      `${tags["species"] ?? ""} ${tags["taxon"] ?? ""} ${tags["cultivar"] ?? ""}`,
    );
    const form = columnar ? "column" : kind.form;
    // THE TRUNK TELLS THE AGE: a girth of 60 cm is a young tree, 200 cm a
    // grown one.
    const girth = parseLengthMetres(tags["circumference"]);
    const girthM =
      girth === undefined ? undefined : girth > 8 ? girth / 100 : girth;
    const grown =
      girthM === undefined || !(girthM > 0.05)
        ? 0.72 + mixedUnit(key, "h") * 0.45
        : Math.min(1.35, Math.max(0.35, 0.32 + girthM * 0.42));
    const mapped = parseLengthMetres(tags["height"]);
    const heightM =
      mapped !== undefined && mapped > 1 && mapped <= 60
        ? mapped
        : kind.heightM * grown;
    const crownTag = parseLengthMetres(tags["diameter_crown"]);
    const crownM =
      crownTag !== undefined && crownTag > 0.5 && crownTag <= 40
        ? crownTag
        : heightM *
          (columnar ? 0.28 : kind.crown) *
          (0.85 + mixedUnit(key, "w") * 0.3);
    out.push(
      TRIAL_TREE_FORMS.indexOf(form),
      p.x,
      groundHeightM?.(f.position) ?? 0,
      p.y,
      mixedUnit(key, "yaw") * Math.PI * 2,
      heightM,
      crownM,
      kind.leaf,
    );
  }
  return Float32Array.from(out);
}
