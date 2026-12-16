/**
 * The tree shape variants the comparison page shows, A, "A wide" and B to G,
 * and what each costs. A variant names a crown shape per leaf form for each
 * distance ring around the eye: one ring to `NEAR_M` for most, two for the
 * close-up detail variant (its detail shape within `DETAIL_M`, a plainer one
 * beyond). "A wide" keeps today's meshes and changes only the data: its
 * `needleWidthM` is the fir crown width range the tile data would give, in
 * place of today's.
 *
 * The costs are for the forest renderer's near crowns, which draw every tree
 * of a near tile as an instance of one non-indexed crown: a tree's cost is
 * its crown's triangles, its vertex work three vertices a triangle, and a
 * shape in a ring the tree is not in still costs its vertex work, because the
 * renderer collapses an undrawn instance in the vertex shader instead of
 * skipping it.
 *
 * @see variants.js.md
 */

import { TREE_SHAPES } from "./tree-shapes.js";

/**
 * The near crown radius the costs are counted for, in metres: the renderer's
 * ring on a phone that cannot hold its wide one.
 */
export const NEAR_M = 400;

/** The close-up detail ring's radius in metres. */
export const DETAIL_M = 120;

/** The forest tiles' default trees per hectare (woodDensityPerHa). */
export const DEFAULT_DENSITY_PER_HA = 60;

const ring = (shape, untilM) => Object.freeze({ shape, untilM });
const plainFir = Object.freeze([ring("referenceFir", NEAR_M)]);
const plainBroadleaf = Object.freeze([ring("referenceBroadleaf", NEAR_M)]);

/** Every variant, in the order the page lists them. */
export const VARIANTS = Object.freeze([
  Object.freeze({
    id: "A",
    name: "Today",
    note: "The fir and broadleaf crowns the map draws now.",
    needle: plainFir,
    broad: plainBroadleaf,
  }),
  Object.freeze({
    id: "A wide",
    name: "Wider fir data",
    note: "Today's meshes; only the tile data's fir widths are wider, 6.5-11 m instead of 4.5-7 m, for crowns about 1:2 instead of about 1:3 on average against 13-22 m tall. Each tree draws its width and height apart, as the tile data does, so single firs range from about 1:3.4 to 1:1.2.",
    needle: plainFir,
    broad: plainBroadleaf,
    needleWidthM: Object.freeze([6.5, 11]),
  }),
  Object.freeze({
    id: "B",
    name: "Blunt fir",
    note: "A convex outline and a rounded top.",
    needle: Object.freeze([ring("bluntFir", NEAR_M)]),
    broad: plainBroadleaf,
  }),
  Object.freeze({
    id: "C",
    name: "Tiered fir",
    note: "Three stacked skirts, a stepped outline.",
    needle: Object.freeze([ring("tieredFir", NEAR_M)]),
    broad: plainBroadleaf,
  }),
  Object.freeze({
    id: "D",
    name: "Leaning fir",
    note: "Fuller, six-sided, a slight lean, uneven sides.",
    needle: Object.freeze([ring("leaningFir", NEAR_M)]),
    broad: plainBroadleaf,
  }),
  Object.freeze({
    id: "E",
    name: "Cluster crown",
    note: "Broadleaf crowns as three lumpy balls.",
    needle: plainFir,
    broad: Object.freeze([ring("clusterCrown", NEAR_M)]),
  }),
  Object.freeze({
    id: "F",
    name: "Faceted crown",
    note: "Broadleaf crowns as an uneven six-sided dome.",
    needle: plainFir,
    broad: Object.freeze([ring("facetedCrown", NEAR_M)]),
  }),
  Object.freeze({
    id: "G",
    name: "Close-up detail",
    note: `Four skirts and five lumps within ${DETAIL_M} m, C and E beyond.`,
    needle: Object.freeze([ring("detailFir", DETAIL_M), ring("tieredFir", NEAR_M)]),
    broad: Object.freeze([ring("detailCrown", DETAIL_M), ring("clusterCrown", NEAR_M)]),
  }),
]);

/** Hectares of a disc of `radiusM` metres. */
const discHa = (radiusM) => (Math.PI * radiusM * radiusM) / 10000;

/**
 * What one leaf form of a variant costs at `densityPerHa` trees a hectare:
 * - `closeTriangles`: triangles of the tree nearest the eye;
 * - `perHa`: triangles a hectare of forest close to the eye;
 * - `nearRing`: triangles drawn when the whole near disc is forest;
 * - `vertexWorkPerTree`: vertices the GPU runs for each tree of a near tile,
 *   counting every ring's shape, drawn or collapsed.
 * `trianglesOf` maps a shape name to its triangles a tree (the shape table by
 * default). Throws a `RangeError` for a density not above 0 and a
 * `TypeError` for an empty `rings`.
 */
export function leafCost(rings, densityPerHa, trianglesOf = shapeTriangles) {
  if (!(densityPerHa > 0)) throw new RangeError("density must be above 0");
  if (rings.length < 1) throw new TypeError("a leaf form needs at least one ring");
  let innerM = 0;
  let nearRing = 0;
  let vertexWorkPerTree = 0;
  for (const { shape, untilM } of rings) {
    const t = trianglesOf(shape);
    nearRing += (discHa(untilM) - discHa(innerM)) * densityPerHa * t;
    vertexWorkPerTree += 3 * t;
    innerM = untilM;
  }
  const closeTriangles = trianglesOf(rings[0].shape);
  return {
    closeTriangles,
    perHa: closeTriangles * densityPerHa,
    nearRing: Math.round(nearRing),
    vertexWorkPerTree,
  };
}

/** Both leaf forms' costs of a variant. */
export function variantCost(variant, densityPerHa = DEFAULT_DENSITY_PER_HA) {
  return {
    needle: leafCost(variant.needle, densityPerHa),
    broad: leafCost(variant.broad, densityPerHa),
  };
}

/** A shape's triangles a tree, from the shape table. */
export function shapeTriangles(shape) {
  const entry = TREE_SHAPES[shape];
  if (!entry) throw new RangeError(`unknown tree shape: ${shape}`);
  return entry.triangles;
}
