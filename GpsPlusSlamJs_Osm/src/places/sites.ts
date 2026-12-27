/**
 * The corpus of places the demo is tested at — ONE table, two consumers.
 *
 * WHY THIS EXISTS. The demo was once looked at in exactly one spot, and that is
 * the condition that let a wrong fix ship: a fix for a defect that was not the
 * reported one, because nothing could reproduce the reported one. The answer is a
 * small set of places chosen for **what makes them awkward**, not for coverage.
 *
 * WHY ONE TABLE RATHER THAN TWO. The offline fixture suite needs a place to
 * capture an extract for; the demo's location picker needs a place to offer a
 * human. Those were nearly built as two lists — and two lists drift, so the
 * places you can *see* stop being the places that are *tested*, which is exactly
 * the blind spot this corpus exists to remove. One table, and the picker and the
 * capture script both read it.
 *
 * WHY THE `reason` FIELD IS NOT DECORATION. "Why is this place in the corpus" is
 * the first thing lost and the hardest to recover: a later reader looking at six
 * coordinates cannot tell whether a site may be swapped for a prettier one. The
 * `trait` makes that machine-checkable, the `reason` makes it human-readable, and
 * `sites.test.ts` asserts both.
 *
 * THIS TABLE IS NOT A LIST OF NICE VIEWS. Several entries are deliberately
 * unphotogenic. A site earns its place by being hard to render correctly.
 *
 * @see sites.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";

/**
 * What a site is in the corpus FOR. Exactly one per site, and the union is
 * closed — adding a seventh kind of awkwardness is a decision, not an edit.
 */
export type CorpusTrait =
  /**
   * Dense `building:part` with pyramidal spires — the towers that drew
   * flat-topped.
   */
  | "landmark-parts"
  /** Real terrain relief, which Cologne's flat centre cannot exercise. */
  | "relief"
  /** Multipolygon buildings, tunnels, `layer` values. */
  | "messy-tagging"
  /** `natural=coastline`, where the ground stops being ground. */
  | "coastline"
  /** Tall buildings packed together, the worst case for the far field. */
  | "dense-highrise"
  /** A tagging culture that is not the one every fixture so far was captured in. */
  | "non-european-tagging"
  /**
   * A way CARRIED BY masonry, where crossing in plan says nothing about passing.
   *
   * The hazard `barrier-gates.ts` refuses to cut gaps on: a road that crosses
   * a barrier or a building footprint on the map is normally running above or
   * below it, and a rule that opened a hole there would let an agent walk
   * through a wall that is really there.
   */
  | "bridge-structure"
  /**
   * A landmark ENCLOSED by mapped barriers carrying gates and entrances.
   *
   * The case it does cut on, and the one the corpus could not exercise: the gap
   * rule fires only where OSM maps a gate node on the barrier's own way.
   */
  | "gated-perimeter";

export interface CorpusSite {
  /** Stable, filename- and URL-safe. Becomes `testdata/sites/<id>.json`. */
  readonly id: string;
  /** Shown in the demo's location picker. */
  readonly name: string;
  readonly position: LatLng;
  readonly trait: CorpusTrait;
  /** Why this place is in the corpus, in a sentence a later reader can act on. */
  readonly reason: string;
  /**
   * H3 resolution of the captured extract.
   *
   * PER-SITE, and that is a measurement rather than a preference. A res-10 cell
   * is ~114 m across the flats and Cologne Cathedral's footprint is 144 x 86 m —
   * so the one site the corpus exists for does not fit in the resolution the
   * rest of the corpus uses, and capturing it at res 10 would produce an extract
   * that clips the very building whose clipping is being investigated.
   */
  readonly captureRes: number;
}

/**
 * The sites the corpus is captured at.
 *
 * The set is wide on purpose, at a cost: each extract is committed bytes and a
 * maintenance surface, and nothing yet says the extra sites find anything. The
 * reason to accept it anyway is that single-site testing is what let the
 * cathedral's defect stand.
 *
 * The coordinates are this file's call; the TRAITS are binding.
 */
export const CORPUS_SITES: readonly CorpusSite[] = [
  {
    id: "cologne-cathedral",
    name: "Cologne Cathedral",
    position: { lat: 50.9413, lng: 6.9583 },
    trait: "landmark-parts",
    reason:
      "Dense building:part with pyramidal spires on a strongly cruciform outline — the towers that drew flat-topped, reproducible offline only here.",
    // Res 9 (~348 m across) rather than the corpus default: the footprint is
    // 144 x 86 m and does not fit a res-10 cell. See `captureRes`.
    captureRes: 9,
  },
  {
    id: "heidelberg-altstadt",
    name: "Heidelberg Altstadt",
    position: { lat: 49.4118, lng: 8.7106 },
    trait: "relief",
    reason:
      "The old town sits under a castle hillside with tens of metres of relief inside one tile — the terrain case Cologne's flat centre cannot exercise, and where per-part building bases actually differ.",
    captureRes: 9,
  },
  {
    id: "berlin-alexanderplatz",
    name: "Berlin Alexanderplatz",
    position: { lat: 52.5219, lng: 13.4132 },
    trait: "messy-tagging",
    reason:
      "Stacked U-Bahn and S-Bahn infrastructure with real `layer`, `tunnel` and `covered` values over multipolygon buildings — `plates.ts` handles none of those tags today.",
    captureRes: 9,
  },
  {
    id: "sylt-westerland",
    name: "Sylt — Westerland beach",
    position: { lat: 54.907, lng: 8.2985 },
    trait: "coastline",
    reason:
      "`natural=coastline` with `natural=beach` and `surface=sand` behind it — where the ground stops being ground, and already the package's surface oracle as the `beach` fixture.",
    captureRes: 9,
  },
  {
    id: "manhattan-midtown",
    name: "Manhattan — Midtown",
    position: { lat: 40.7549, lng: -73.984 },
    trait: "dense-highrise",
    reason:
      "Tall buildings packed at a density no European centre reaches — the worst case for the far field, for the draw-call budget, and for buildings whose tagged height dwarfs everything around them.",
    captureRes: 9,
  },
  {
    id: "tokyo-shinjuku",
    name: "Tokyo — Shinjuku",
    position: { lat: 35.6896, lng: 139.7006 },
    trait: "non-european-tagging",
    reason:
      "A different tagging culture: multilingual names, different amenity and building value distributions, and address conventions no fixture captured in Germany exercises.",
    captureRes: 9,
  },
  // THE TWO LONDONS. The picker offers London, and without it in the corpus
  // every number for the barriers seen there came from other places. The two
  // picker entries are different shapes, so both are captured. The ids match
  // the picker's, which is what makes `?site=` reach them.
  {
    id: "london-tower-bridge",
    name: "London — Tower Bridge",
    position: { lat: 51.5055, lng: -0.0754 },
    trait: "bridge-structure",
    reason:
      "Two masonry towers over the Thames with a road deck between them: ways that cross buildings and barriers in plan while running above or below them, which is exactly the case where no gap is cut.",
    captureRes: 9,
  },
  {
    id: "london-westminster",
    name: "London — Westminster",
    position: { lat: 51.5007, lng: -0.1246 },
    trait: "gated-perimeter",
    reason:
      "A palace enclosed by mapped walls and railings carrying gate and entrance nodes — the case where a gate DOES open a gap in a barrier, and the one no other corpus site exercises at scale.",
    captureRes: 9,
  },
];

/**
 * A site by id, or `undefined`.
 *
 * `undefined` rather than a throw, deliberately: the id is a candidate for a URL
 * parameter, and an unrecognised one means "fall back to the default position",
 * not "the app is broken". The same reasoning as `parseStartPosition`.
 */
export function siteById(id: string): CorpusSite | undefined {
  return CORPUS_SITES.find((site) => site.id === id);
}
