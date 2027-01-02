/**
 * OSM features → building volumes, honouring `building:part`.
 *
 * THE ONE IDEA THAT MAKES THIS WORTH BUILDING. Landmark detail in OSM is not a
 * model file and not a landmark database — it is many `building:part` polygons,
 * each with its own `height` and `min_height`, under the Simple 3D Buildings
 * schema. A naive one-polygon extrusion of Cologne Cathedral gives a box; the
 * SAME extruder applied per part, respecting `min_height`, gives something
 * recognisably cathedral-shaped. The detail is free if you honour the schema.
 *
 * THE RULE FOR COMBINING THEM, taken from OSM2World's `Building.java` because
 * it is the most complete implementation of the schema anywhere:
 *
 * - A building's parts are the `building:part` areas geometrically inside its
 *   outline. OSM2World also accepts `type=building` relation members with role
 *   `part`; WE DO NOT: the tile query does not fetch those relations (they
 *   carry only `type`, so a keyed selector cannot catch them, and the
 *   relation selector is kept keyed on purpose; see `overpass-query.ts`), and
 *   `toGeometry` refuses the type. A part mapped outside its outline is
 *   therefore drawn on its own.
 * - **If a building's parts fill its outline, the outline itself is NOT
 *   extruded** — the parts replace it. Extruding both is the single most
 *   visible S3DB mistake: every detailed building gets a box drawn through it.
 *   "Fill" is {@link PART_COVERAGE_TO_HIDE_OUTLINE} of its area
 *   (`part-coverage.ts`); an outline its mapper only half filled is drawn as
 *   well as its parts, or the rest of the building disappears.
 * - If it has no parts, the outline is its own only part.
 *
 * @see buildings.ts.md
 */

import type {
  LatLng,
  OsmFeature,
  OsmFeatureKey,
  OsmTags,
} from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { toGeometry } from "../model/osm-geometry.js";
import type { OsmGeometry } from "../model/osm-geometry.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { ringToEnu } from "./enu.js";
import { isBelowSurface } from "../model/below-surface.js";
import { containsPoint } from "../spatial/point-in-ring.js";
import { buildHostGrid } from "./host-grid.js";
import type { PlanarPoint } from "../spatial/point-in-ring.js";
import { isTallStructure, tallStructureHeightM } from "./tall-structures.js";
import {
  isBuilding,
  isBuildingPart,
  parseLengthMetres,
  resolveHeights,
} from "./building-heights.js";
import type { BuildingHeights } from "./building-heights.js";
import { extrudeBuilding, mergeMeshes } from "./extrude.js";
import type { HeightAt } from "./ground-for.js";
import type { Passage } from "./passage-walls.js";
import { towerPassages, type PassageOf } from "./tower-passages.js";
import type { ExtrudedBuilding, VertexRange } from "./extrude.js";
import { wallArea } from "./sloped-walls.js";
import { runSteps, type Steps } from "./steps.js";
import type { RoofMethod } from "./roof.js";
import type { MeshData } from "./mesh-data.js";
import {
  PART_COVERAGE_AT_FULL_HEIGHT,
  PART_COVERAGE_TO_HIDE_OUTLINE,
  partCoverage,
} from "./part-coverage.js";
import type { PlanarPolygon } from "./part-coverage.js";
import { basesOfFloating, gapIsMeant } from "./floating-parts.js";
import type { StandingVolume } from "./floating-parts.js";
import {
  inventedRoofMesh,
  inventedTotalM,
  planInventedRoofs,
  planInventedRoofsSteps,
} from "./invented-roofs.js";
import type { InventedFootprint, InventedPlan } from "./invented-roofs.js";
import { openRoofHeights, roofPosts } from "./open-roofs.js";
import { townRoofsReadFlat } from "./roofscape-rules.js";
import type { RoofscapeParams } from "./roofscape-rules.js";

/** One extruded volume, with the provenance to trace it back to OSM. */
export interface BuildingVolume {
  readonly feature: OsmFeatureKey;
  /** The outline this volume belongs to, when it is a part. */
  readonly parentFeature?: OsmFeatureKey;
  /**
   * The outline that one is nested in, for a building with parts: a cathedral
   * around its tower. For colours only; the parts belong to `parentFeature`.
   */
  readonly enclosingFeature?: OsmFeatureKey;
  readonly heights: BuildingHeights;
  readonly mesh: MeshData;
  /**
   * True when the ROOF was approximated rather than generated exactly.
   *
   * Carried up from `buildRoof` so a consumer can count how much of what it
   * draws is real. Substituting "is the shape gabled or hipped?" for this is a
   * different claim — a gabled roof on an actual rectangle is exact, and that
   * is the common case the roof approximation trade rests on.
   */
  readonly roofIsApproximate: boolean;
  /**
   * The roof's vertices in `mesh`, one range per polygon.
   *
   * Carried so `chunkMeshes` paints the roof colour on what the roof builder
   * drew, not on whatever faces up; see `ExtrudedBuilding.roofVertices`.
   */
  readonly roofVertexRanges: readonly VertexRange[];
  /**
   * The ladder step that drew each polygon's roof, in the order of
   * `roofVertexRanges`. A pitched tag drawn as a flat lid ("flat", "prism")
   * takes a flat roof colour under the seeded palette.
   */
  readonly roofMethods: readonly RoofMethod[];
  /**
   * The OUTER ring in ENU metres, kept so a consumer can ask what ground this
   * volume covers.
   *
   * Carried rather than recomputed: the rings already exist at the point this is
   * built, and re-deriving them would repeat the whole geometry conversion.
   * `poi-hosts.ts` is the consumer — it decides whether a POI marker standing
   * here belongs on this building's roof instead of at its own node.
   */
  readonly footprint: readonly EnuPoint[];
  /**
   * EVERY polygon's outer ring in ENU metres: `footprint` is the first of
   * them, and a multipolygon building has one per part.
   *
   * `buildCity` keeps the invented trees out of all of them (excluding
   * `footprint` alone grew woods inside every other part).
   */
  readonly outerRings: readonly (readonly EnuPoint[])[];
  /**
   * The volume's highest point, in the SAME frame as a marker's ground
   * height.
   *
   * WHY IT HAS TO BE CARRIED RATHER THAN DERIVED BY A CONSUMER. `heights` is
   * measured from the building's OWN base, and the base is `ground.lowest` —
   * computed here, passed into `extrudeBuilding`, baked into the mesh positions
   * and then dropped. Adding `totalHeightM` to a marker's own sampled ground
   * height is NOT the same number: on sloped terrain the two differ by the rise
   * under the footprint, which is metres on a hillside. A symbol placed with the
   * wrong one is buried in a roof at the bottom of a hill and floating over one
   * at the top — which reads as a terrain-sampling bug rather than as a marker
   * bug, and would be diagnosed in the wrong file.
   *
   * Carried for the same reason `footprint` is: the number already exists at the
   * point this is built, and re-deriving it outside means re-deriving the whole
   * ground sample.
   */
  readonly topHeightM: number;
  /**
   * True when the map says nothing about this building's roof and the roof
   * drawn is invented (`invented-roofs.ts`, `inventedRoofs: true`). Its
   * `heights` are then the invented ones. A building refused a roof keeps
   * this false: it is drawn with a flat lid at its invented height.
   */
  readonly roofIsInvented: boolean;
}

export interface BuildBuildingsOptions {
  readonly frame: EnuFrame;
  /** Ground elevation per feature, metres. Defaults to 0 everywhere. */
  readonly groundHeightM?: (position: LatLng) => number;
  /**
   * The height of a bridge's deck (`GroundHeights.heightFor`). Given, the
   * towers of a bridge are open where its roads and tracks run through them
   * (`tower-passages.ts`); absent, they are solid.
   */
  readonly heightFor?: (feature: OsmFeature) => HeightAt | undefined;
  /**
   * The share of an outline its parts must cover before the outline is hidden.
   * Defaults to {@link PART_COVERAGE_TO_HIDE_OUTLINE}; an option so the corpus
   * sweep and the lab can vary it, not for production callers.
   */
  readonly partCoverageToHideOutline?: number;
  /**
   * Invent a roof, or a flat lid at an invented height, for every building
   * the map says nothing about (`invented-roofs.ts`). Default false: this
   * builder draws the tags and nothing else unless asked; `buildCity` asks
   * by default.
   */
  readonly inventedRoofs?: boolean;
  /**
   * Called at most once per outline key, with the first error that key met:
   * a defect its invented-roof plan survived (the planner's `onDefect`), an
   * invented roof whose mesh threw (drawn as a flat lid at the planned top),
   * or an outline whose build threw (drawn as its plain volume from the
   * tags, or skipped when that throws too). A later error for a key already
   * reported is not reported. `key` is that outline's. For a consumer's log;
   * `buildCity` counts these. Absent: the building is still isolated, silently.
   */
  readonly onFallback?: (error: unknown, key: OsmFeatureKey) => void;
  /**
   * Called once, before the first volume is built, with whether the buildings
   * given read as a flat-roofed town (`townRoofsReadFlat`). Counted only when
   * given.
   */
  readonly onTownRoofs?: (readFlat: boolean) => void;
}

/**
 * The volume of every outline that is drawn: its library volume, or with
 * `inventedRoofs` its invented roof or lid where it has a plan.
 */
function* outlineVolumes(
  outlines: readonly Footprint[],
  parts: readonly Footprint[],
  claimed: ReadonlySet<OsmFeatureKey>,
  partsByOutline: ReadonlyMap<OsmFeatureKey, readonly Footprint[]>,
  options: BuildBuildingsOptions,
  passageOf: PassageOf,
): Steps<BuildingVolume[]> {
  const volumes: BuildingVolume[] = [];
  const report = reportOncePerKey(options.onFallback);
  const invented =
    options.inventedRoofs === true
      ? yield* planInventedRoofsSteps(
          inventedFootprints(outlines, parts, partsByOutline, claimed),
          {
            frame: options.frame,
            // A house whose plan survived a defect is not drawn as planned.
            ...(report === undefined ? {} : { onDefect: report }),
          },
        )
      : undefined;
  for (const outline of outlines) {
    const key = featureKey(outline.feature);
    // A building whose parts FILL it is not extruded itself — the parts replace
    // it. `claimed` holds only those; a half-filled outline falls through and
    // is drawn on the same ground as its parts.
    // Drawing both is the most visible S3DB mistake there is, and leaving the
    // outline out also fixes the NESTED case: `assignPartsToOutlines` gives
    // each part to the smallest outline containing it, so Cologne Cathedral's
    // `way/645732604` (`building=tower`, height 157, "Nordturm") now owns
    // `way/207377042` and is suppressed right here.
    //
    // A SECOND RULE WAS TRIED AND REMOVED, and the reason is worth keeping:
    // "suppress any outline nested inside a larger outline that owns parts"
    // sounds like the same idea one level up, and it is not. Measured on this
    // repo's own corpus it suppressed NOTHING that the line above had not
    // already suppressed, cost 0.8-4.6 s per build at res-7 scale, and deleted
    // four legitimate buildings — an `industrial` under the cathedral and three
    // `kiosk`s in Heidelberg. Nesting inside a modelled building simply does not
    // imply duplicating it: a kiosk in a station concourse is a real building.
    //
    // WHAT DOES COUNT: a nested outline's ground, and its parts, toward the
    // coverage of an outline that HAS parts somewhere (see `filledOutlines`).
    // That is the 90 % rule measured honestly, not the rule above: an outline
    // with no parts anywhere is never hidden.
    if (claimed.has(key)) continue;
    yield;
    const ground = groundUnder(
      [outline, ...(partsByOutline.get(key) ?? [])],
      options,
    );
    const plain = (): BuildingVolume =>
      volumeFor(
        outline.feature,
        outline.polygons,
        undefined,
        ground,
        passageOf,
      );
    const plan = invented?.get(key);
    const onError =
      report === undefined ? undefined : (error: unknown) => report(error, key);
    const volume =
      plan === undefined
        ? isolated(plain, undefined, onError)
        : isolated(
            () =>
              inventedVolume(
                outline.feature,
                outline.polygons,
                plan,
                ground,
                onError,
              ),
            plain,
            onError,
          );
    if (volume !== undefined) volumes.push(volume);
  }
  return volumes;
}

/**
 * `onFallback` called at most once per key, with the first error reported
 * for it; `undefined` when there is none to call. One building is one
 * report, whichever stage (the planner, the roof mesh, the build) met a
 * defect first, so `buildCity` counts buildings.
 */
function reportOncePerKey(
  onFallback: BuildBuildingsOptions["onFallback"],
): ((error: unknown, key: OsmFeatureKey) => void) | undefined {
  if (onFallback === undefined) return undefined;
  const reported = new Set<OsmFeatureKey>();
  return (error, key) => {
    if (reported.has(key)) return;
    reported.add(key);
    onFallback(error, key);
  };
}

/**
 * ONE BUILDING NEVER BREAKS THE CITY. `build`'s volume; when it throws, the
 * `fallback`'s (the plain volume from the tags); when there is none or it
 * throws too, nothing: the building is skipped. Either way `onError` hears
 * of it, with the first error.
 *
 * A roof that could not be built once failed the whole city build, the map's
 * snapshot with it. A try block costs nothing while nothing throws.
 */
function isolated(
  build: () => BuildingVolume,
  fallback: (() => BuildingVolume) | undefined,
  onError: ((error: unknown) => void) | undefined,
): BuildingVolume | undefined {
  try {
    return build();
  } catch (error) {
    onError?.(error);
    if (fallback === undefined) return undefined;
    try {
      return fallback();
    } catch {
      return undefined;
    }
  }
}

/** Whether `barrier-volumes.ts` draws the feature as a filled wall. */
const isWallArea = (feature: OsmFeature, frame: EnuFrame): boolean =>
  wallArea(feature, frame) !== undefined;

/**
 * The outlines and parts to draw, each part with its outline.
 *
 * NOT A WALL that is tagged as a building too: a house is level, a wall
 * follows its hill, and `barrier-volumes.ts` draws it. BUT A WALL THAT IS A
 * PART is one until the parts are counted (`standingParts` holds it): it
 * replaces its outline and carries what stands on it, as any part does.
 */
function drawnFootprints(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
  hideAtCoverage?: number,
) {
  const found = collectFootprints(features, frame);
  const isNoWall = ({ feature }: Footprint) => !isWallArea(feature, frame);
  const outlines = found.outlines.filter(isNoWall);
  const all = assignPartsToOutlines(outlines, found.parts, hideAtCoverage);
  const parts = found.parts.filter(isNoWall);
  const drawn = new Set(parts);
  const partsByOutline = new Map<OsmFeatureKey, Footprint[]>();
  for (const [key, list] of all.partsByOutline) {
    const own = list.filter((part) => drawn.has(part));
    if (own.length > 0) partsByOutline.set(key, own);
  }
  return {
    outlines,
    parts,
    claimed: all.claimed,
    parentOf: all.parentOf,
    partsByOutline,
    standingParts: found.parts,
    standingByOutline: all.partsByOutline,
  };
}

/**
 * Extrudes every building in `features`, honouring `building:part`.
 *
 * Features that are not buildings are ignored. A feature whose geometry cannot
 * be built is skipped rather than throwing — same contract as the rest of the
 * package, because the planet contains relations that cannot be closed.
 */
export function buildBuildings(
  features: Iterable<OsmFeature>,
  options: BuildBuildingsOptions,
): BuildingVolume[] {
  return runSteps(buildBuildingsSteps(features, options));
}

/** The same in steps: between the stages, and one per building. */
export function* buildBuildingsSteps(
  features: Iterable<OsmFeature>,
  options: BuildBuildingsOptions,
): Steps<BuildingVolume[]> {
  // Read twice below, and an iterator gives its features only once.
  const all = [...features];
  const {
    outlines,
    parts,
    claimed,
    partsByOutline,
    parentOf,
    standingParts,
    standingByOutline,
  } = drawnFootprints(all, options.frame, options.partCoverageToHideOutline);
  yield;
  const tall = tallStructures(
    all,
    standingParts,
    (feature) =>
      isWallArea(feature, options.frame)
        ? undefined
        : toEnuPolygons(feature, options.frame),
    options.partCoverageToHideOutline,
  );
  yield;
  const bases = loweredBases(
    {
      outlines,
      parts: standingParts,
      claimed,
      partsByOutline: standingByOutline,
      tall,
    },
    (p) => p,
  );

  const passageOf = towerPassages(all, options);

  options.onTownRoofs?.(
    townRoofsReadFlat(
      inventedFootprints(outlines, parts, partsByOutline, claimed),
    ),
  );

  const volumes = yield* outlineVolumes(
    outlines,
    parts,
    claimed,
    partsByOutline,
    options,
    passageOf,
  );

  // INDEXED ONCE, for the same reason as `placed` below. `outlineOf` did
  // `outlines.find(...)` — recomputing `featureKey` (a template-literal string
  // allocation) for every candidate — once per outline group, i.e.
  // O(groups × outlines) string builds. `assignPartsToOutlines` already computes
  // this exact key and throws it away.
  const outlineByKey = new Map<OsmFeatureKey, Footprint[]>();
  for (const outline of outlines) {
    outlineByKey.set(featureKey(outline.feature), [outline]);
  }

  const isDrawnOutline = ({ feature }: Footprint) =>
    !claimed.has(featureKey(feature));
  for (const [outlineKey, list] of partsByOutline) {
    yield;
    // ONE GROUND FOR THE WHOLE BUILDING, sampled over the outline AND every
    // part, and handed to each of them unchanged.
    //
    // `min_height` is measured from the BUILDING's base, not from the terrain
    // under one part — so a per-part base displaces the parts of one building
    // relative to each other by the relief between them. That is what tore
    // Cologne Cathedral's spires off the model when the terrain grew from a
    // near-flat 600 m square to 2.8 km of real relief.
    //
    // The outline is included even though it is not extruded: it is part of the
    // building's extent, and excluding it would make the base depend on which
    // parts happened to arrive in this tile.
    const outline = outlineByKey.get(outlineKey) ?? [];
    const group = groundUnder([...outline, ...list], options);
    const below = [...outline.filter(isDrawnOutline), ...list].map(
      (volume) => ({
        volume,
        baseM:
          bases.get(volume) ?? resolveHeights(volume.feature.tags).minHeightM,
        rings: volume.polygons.map((p) => {
          const ring = p[0] ?? [];
          return { ring, bounds: ringBounds(ring) };
        }),
      }),
    );
    // The outline's tags count for its parts: a deck in a bridge is a bridge.
    const airIsMeant = outline.some((o) => gapIsMeant(o.feature.tags));
    for (const part of list) {
      volumes.push(
        volumeFor(part.feature, part.polygons, outlineKey, group, passageOf, {
          baseM: bases.get(part),
          raised: airIsMeant || isCarried(part, below),
        }),
      );
    }
  }

  // A part with no containing outline is still a real volume — a tile boundary
  // can deliver it without its parent. Dropping it would erase the building.
  //
  // It keeps the per-footprint ground, because there is no building to share
  // one with. That is also what makes the grouping above safe to apply
  // unconditionally: the fallback is exactly the old behaviour.
  // BUILT ONCE, not rebuilt per part. This was
  // `[...partsByOutline.values()].some((list) => list.includes(part))`, which
  // re-materialised the whole grouping into a fresh array AND did a linear
  // `includes` for every part — O(parts × placedParts) with an allocation per
  // iteration. `solidBuildingFootprints` already used the set form 150 lines
  // below; this is the same fix in the place that was missed. Reference
  // identity, exactly as `includes` used.
  const placed = new Set([...partsByOutline.values()].flat());
  for (const part of parts) {
    if (placed.has(part)) continue;
    volumes.push(
      volumeFor(
        part.feature,
        part.polygons,
        undefined,
        groundUnder([part], options),
        passageOf,
        { baseM: bases.get(part) },
      ),
    );
  }

  // TALL STRUCTURES THAT ARE NOT BUILDINGS. Cologne's Südturm is
  // `man_made=tower` with no `building` tag, so nothing above selects it and a
  // 157 m landmark renders as nothing — which reads as a failed fetch rather
  // than as a tagging distinction.
  //
  // LAST, AND WITH ITS OWN EXCLUSIONS. `isTallStructure` refuses anything
  // `isBuilding` or `isBuildingPart` already claimed, so the Nordturm — which
  // carries BOTH `building=tower` and `man_made=tower` — is extruded exactly
  // once. Without that the two selectors would each produce a 157 m prism in the
  // same place, which is invisible until it z-fights.
  for (const { feature, polygons, heightM } of tall) {
    volumes.push(
      volumeFor(
        feature,
        polygons,
        undefined,
        groundUnder([{ feature, polygons }], options),
        passageOf,
        { heightM },
      ),
    );
  }

  return volumes.map((volume) => {
    const key = volume.parentFeature ?? volume.feature;
    const enclosingFeature = partsByOutline.has(key)
      ? parentOf.get(key)
      : undefined;
    return enclosingFeature === undefined
      ? volume
      : { ...volume, enclosingFeature };
  });
}

/**
 * The new base of every part that would float (`floating-parts.ts`), by part.
 *
 * ONE ANSWER FOR BOTH FRAMES: the extruder and `solidBuildingFootprints` ask
 * it, so a part drawn down to the street also blocks it. `toMetres` maps the
 * caller's frame to metres. Heights are the TAGS' (`resolveHeights`), also
 * for a neighbour drawn with an invented roof, which only the drawing knows.
 *
 * An outline's own `min_height`, and its tags for a roof or a bridge, speak
 * for the parts inside it.
 */
function loweredBases<F extends PlanarFootprint>(
  city: {
    readonly outlines: readonly F[];
    readonly parts: readonly F[];
    readonly claimed: ReadonlySet<OsmFeatureKey>;
    readonly partsByOutline: ReadonlyMap<OsmFeatureKey, readonly F[]>;
    readonly tall: readonly TallStructure<F["polygons"]>[];
  },
  toMetres: (p: PlanarPoint) => PlanarPoint,
): Map<F, number> {
  const { outlines, parts, claimed, partsByOutline, tall } = city;
  const outlineOf = new Map<F, F>();
  for (const outline of outlines) {
    for (const part of partsByOutline.get(featureKey(outline.feature)) ?? []) {
      outlineOf.set(part, outline);
    }
  }
  const standing = (
    { feature, polygons }: PlanarFootprint,
    {
      heightM,
      floorM = 0,
      ...holds
    }: Pick<StandingVolume, "anchored" | "gapMeant"> & {
      heightM?: number;
      floorM?: number;
    },
  ): StandingVolume => {
    const heights = resolveHeights(feature.tags);
    return {
      outers: polygons.map((rings) => (rings[0] ?? []).map(toMetres)),
      baseM: heights.minHeightM,
      topM: heightM ?? heights.totalHeightM,
      topIsGuess:
        heightM === undefined &&
        (parseLengthMetres(feature.tags["height"]) ?? 0) <= 0,
      floorM,
      ...holds,
    };
  };
  const standingPart = (part: F): StandingVolume => {
    const outline = outlineOf.get(part)?.feature.tags ?? {};
    return standing(part, {
      anchored: false,
      gapMeant: gapIsMeant(part.feature.tags) || gapIsMeant(outline),
      floorM: resolveHeights(outline).minHeightM,
    });
  };
  /** An outline or a tall structure: its own tags speak for all of it. */
  const WHOLE = { anchored: true, gapMeant: false };
  // PARTS FIRST, so an index into the answer is an index into `parts`.
  const lowered = basesOfFloating([
    ...parts.map(standingPart),
    ...outlines
      .filter((outline) => !claimed.has(featureKey(outline.feature)))
      .map((outline) => standing(outline, WHOLE)),
    ...tall.map((t) => standing(t, { ...WHOLE, heightM: t.heightM })),
  ]);
  return new Map([...lowered].map(([i, base]) => [parts[i] as F, base]));
}

/**
 * A footprint in the local ENU frame: every polygon of the feature, each outer
 * ring first, then its holes. One polygon for a way; a multipolygon with
 * several outers keeps them all (one building drawn in two wings).
 */
interface Footprint {
  readonly feature: OsmFeature;
  readonly polygons: EnuPoint[][][];
}

/**
 * A footprint in ANY planar frame — ENU metres, or `x = lng, y = lat`.
 *
 * The outline/part assignment below is pure planar geometry: containment by
 * crossing parity is affine-invariant, and the ENU map scales longitude by a
 * constant `cos(lat)` across a frame, so the AREA ORDER a smallest-containing
 * rule depends on is preserved too. That is what lets `nav/obstacles.ts` apply
 * the identical rule to lat/lng rings without an ENU frame ever entering it.
 */
interface PlanarFootprint {
  readonly feature: OsmFeature;
  readonly polygons: readonly PlanarPolygon[];
}

/** A building volume as the obstacle index sees it: lat/lng, no frame. */
export interface SolidFootprint {
  readonly feature: OsmFeature;
  /** The outline this is a part of, when it is one. */
  readonly parentFeature?: OsmFeatureKey;
  /** Outer ring first, then holes, as `x = lng, y = lat`. */
  readonly rings: readonly (readonly PlanarPoint[])[];
}

/**
 * The building volumes that are SOLID, in lat/lng — parts where an outline has
 * them, the outline itself where it does not.
 *
 * **The same rule `buildBuildings` extrudes, and deliberately the same code**
 * for the part that is subtle: `assignPartsToOutlines`, with its
 * smallest-containing choice and its key tie-break. Two implementations of that
 * would drift, and the drift would show as an agent walking through a building
 * that is plainly drawn on screen.
 *
 * **NO AREA CAP, and that is measured.** A footprint-area threshold above which
 * an outline stops being solid would stop a castle-sized outline sealing its
 * own courtyard. Measured against `testdata/sites/`, there is no such threshold
 * to find:
 *
 * - **The hazard is not in the corpus.** Heidelberg's defensive castle
 *   (`way/254154168`, `historic=castle`, `castle_type=defensive`) carries **no
 *   `building` tag at all**, so it never becomes a volume under any rule. The
 *   way the design cites as `historic=castle` + `building=university`
 *   (`way/32200575`) is **533 m²** — an ordinary building, not an enclosure.
 * - **A cap would break real buildings.** The largest outlines the parts rule
 *   leaves standing are Cologne's train station at ~14 000 m², a Berlin office
 *   block at ~10 200 m² and Tokyo's Keio department store at ~7 200 m². Any cap
 *   low enough to catch a bailey makes all three walk-through, which is a
 *   louder bug than the one it prevents.
 *
 * `site-building-obstacles.test.ts` pins both facts, so a corpus refresh that
 * introduces a real enclosure fails rather than passes quietly.
 *
 * **A volume that starts above the ground does not obstruct it.** `min_height`
 * is what marks an arch or a canopy as passable underneath, and walking under a
 * gateway is the exact move the demo needs at a castle.
 */
export function solidBuildingFootprints(
  input: Iterable<OsmFeature>,
): SolidFootprint[] {
  // Read twice below, and an iterator gives its features only once.
  const features = [...input];
  const { outlines, parts } = collectPlanarFootprints(features);
  const { claimed, partsByOutline } = assignPartsToOutlines(outlines, parts);
  const bases = loweredBases<PlanarFootprint>(
    {
      outlines,
      parts,
      claimed,
      partsByOutline,
      tall: tallStructures(features, parts, toPlanarPolygons),
    },
    metresFromLatLng(parts),
  );
  const solid: SolidFootprint[] = [];

  /**
   * PASSABLE UNDERNEATH, for the two reasons a volume can be.
   *
   * - **`min_height > 0`** is the S3DB form for a gateway or an arch, and
   *   obstructing the ground under one seals the route through it — the design
   *   names walking under a gate as the case that matters.
   * - **`building=roof` is a canopy**: a roof on posts, with the ground under it
   *   walkable by construction. It needs its own rule because most canopies
   *   carry no `min_height` at all, so the first rule misses them — and they are
   *   not small. Cologne's station forecourt canopy is **~16 200 m², the largest
   *   single outline in the whole corpus**, so treating it as solid puts a
   *   building-sized hole in the middle of the one site the demo opens on. The
   *   cost, stated: a roof mapped over solid walls becomes walk-through, which
   *   is rarer than the canopy case and fails towards movement rather than
   *   towards an invisible obstruction.
   *
   * **APPLIED HERE, AFTER THE ASSIGNMENT, AND THAT ORDER IS LOAD-BEARING.**
   * Filtering these out before `assignPartsToOutlines` changes which outlines
   * get CLAIMED: a building whose only parts float would have nothing left to
   * claim it, so its whole outline came back solid while the extruder drew it as
   * a few floating slabs. The corpus test caught it at Cologne and Berlin;
   * nothing in a hand-built fixture would have.
   */
  const obstructsTheGround = (footprint: PlanarFootprint): boolean =>
    (bases.get(footprint) ??
      resolveHeights(footprint.feature.tags).minHeightM) <= 0 &&
    footprint.feature.tags["building"] !== "roof";

  for (const outline of outlines) {
    // An outline its parts FILL is not solid itself — the parts replace it,
    // which is what keeps a courtyard between them open. A half-filled one is
    // solid, because it is drawn.
    if (claimed.has(featureKey(outline.feature))) continue;
    if (!obstructsTheGround(outline)) continue;
    // One entry per polygon: a building in two wings blocks both.
    solid.push(...solidsOf(outline));
  }
  for (const [outlineKey, list] of partsByOutline) {
    for (const part of list) {
      if (!obstructsTheGround(part)) continue;
      solid.push(...solidsOf(part, outlineKey));
    }
  }
  // A part with no containing outline is still a real volume — a tile boundary
  // can deliver it without its parent, and dropping it would erase a building.
  const placed = new Set(
    [...partsByOutline.values()].flat().map((part) => part.feature),
  );
  for (const part of parts) {
    if (placed.has(part.feature)) continue;
    if (!obstructsTheGround(part)) continue;
    solid.push(...solidsOf(part));
  }

  return solid;
}

/** One solid footprint per polygon of `footprint`. */
function solidsOf(
  footprint: PlanarFootprint,
  parentFeature?: OsmFeatureKey,
): SolidFootprint[] {
  return footprint.polygons.map((rings) =>
    parentFeature === undefined
      ? { feature: footprint.feature, rings }
      : { feature: footprint.feature, parentFeature, rings },
  );
}

/**
 * Lat/lng (`x = lng, y = lat`) to metres at the first part's latitude: exact
 * enough for a contact of centimetres between neighbours.
 */
function metresFromLatLng(
  parts: readonly PlanarFootprint[],
): (p: PlanarPoint) => PlanarPoint {
  const lat = parts[0]?.polygons[0]?.[0]?.[0]?.y ?? 0;
  const { north, east } = metresPerDegreeAt(lat);
  return (p) => ({ x: p.x * east, y: p.y * north });
}

/** Splits the buildable features into outlines and parts, in lat/lng. */
function collectPlanarFootprints(features: Iterable<OsmFeature>): {
  outlines: PlanarFootprint[];
  parts: PlanarFootprint[];
} {
  const outlines: PlanarFootprint[] = [];
  const parts: PlanarFootprint[] = [];

  for (const feature of features) {
    // The same below-surface predicate the scorer and the extruder use: one
    // definition, or the disagreement moves rather than going away.
    if (isBelowSurface(feature)) continue;
    const part = isBuildingPart(feature);
    if (!part && !isBuilding(feature)) continue;
    const polygons = toPlanarPolygons(feature);
    if (polygons === undefined) continue;
    (part ? parts : outlines).push({ feature, polygons });
  }
  return { outlines, parts };
}

/** A feature's polygons as `x = lng, y = lat`, or `undefined` when unusable. */
function toPlanarPolygons(feature: OsmFeature): PlanarPolygon[] | undefined {
  const geometry = toGeometry(feature);
  if (!geometry.ok) return undefined;
  const polygons = polygonsOf(geometry.geometry);
  if (polygons.length === 0) return undefined;
  return polygons.map((rings) =>
    rings.map((ring) => ring.map((p) => ({ x: p.lng, y: p.lat }))),
  );
}

/**
 * The tall structures not tagged as buildings that are drawn, in any frame.
 *
 * ITS OWN FUNCTION rather than a fourth loop inside `buildBuildings`, which the
 * complexity gate insisted on and which is right independently: this selects on
 * a different key, resolves height by a different rule, and has no relationship
 * with the outline/part pairing the rest of that function is about.
 *
 * Cologne's Südturm is the case that named it — `man_made=tower` with no
 * `building` tag, a 157 m landmark that rendered as nothing.
 *
 * **A TOWER ITS PARTS FILL IS NOT DRAWN**. The same S3DB rule as for an
 * outline: the Südturm's spire is `building:part`s up to 155 m inside its
 * area, and a prism over them hid the spire. It is the outline's coverage
 * rule too: the parts whose representative point lies inside the area must
 * cover `partCoverageToHideOutline` of it. "Any part inside" hid a whole
 * shaft for one small canopy at its foot; the Südturm is 100 % covered and
 * still goes. The parts are NOT reassigned to the tower, so their ground and
 * parent stay what the outline pass gave them.
 */
function tallStructures<P extends readonly PlanarPolygon[]>(
  features: Iterable<OsmFeature>,
  parts: readonly { readonly polygons: P }[],
  toPolygons: (feature: OsmFeature) => P | undefined,
  hideAtCoverage: number = PART_COVERAGE_TO_HIDE_OUTLINE,
): TallStructure<P>[] {
  const partPoints = parts.map((part) =>
    representativePoint(part.polygons[0]?.[0] ?? []),
  );
  const tall: TallStructure<P>[] = [];
  for (const feature of features) {
    if (!isTallStructure(feature)) continue;
    // NO FALLBACK HEIGHT, deliberately — see `tall-structures.ts`. A tower with
    // no height tag could be 5 m or 300 m, and a guess at that scale is a
    // landmark-sized lie in a view whose whole job is being checked by eye.
    const heightM = tallStructureHeightM(feature);
    if (heightM === undefined) continue;
    const polygons = toPolygons(feature);
    if (polygons === undefined) continue;
    const inside = partsInside(polygons, parts, partPoints);
    if (inside.length > 0 && partCoverage(polygons, inside) >= hideAtCoverage) {
      continue;
    }
    tall.push({ feature, polygons, heightM });
  }
  return tall;
}

/** A tall structure that is drawn, with its tagged height. */
interface TallStructure<P extends readonly PlanarPolygon[]> {
  readonly feature: OsmFeature;
  readonly polygons: P;
  readonly heightM: number;
}

/**
 * The polygons of the `parts` whose point (`points[i]` for `parts[i]`) lies
 * inside any outer ring of `polygons`.
 */
function partsInside<P extends readonly PlanarPolygon[]>(
  polygons: P,
  parts: readonly { readonly polygons: P }[],
  points: readonly PlanarPoint[],
): P[] {
  const outers = polygons.map((polygon) => {
    const outer = polygon[0] ?? [];
    return { outer, bounds: ringBounds(outer) };
  });
  return parts
    .filter((_, i) => {
      const point = points[i];
      return (
        point !== undefined &&
        outers.some(
          ({ outer, bounds }) =>
            withinBounds(bounds, point) && containsPoint(outer, point),
        )
      );
    })
    .map((part) => part.polygons);
}

/** Splits the input into building outlines and `building:part` volumes. */
function collectFootprints(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): { outlines: Footprint[]; parts: Footprint[] } {
  const outlines: Footprint[] = [];
  const parts: Footprint[] = [];

  for (const feature of features) {
    // NOT EXTRUDED IF IT IS NOT ON THE SURFACE. The scorer stopped underground
    // features vetoing the ground above them; without this the geometry still
    // stands an underground structure on the street, so the two halves of the
    // pipeline disagree about the same feature.
    //
    // The same predicate as the scorer, deliberately: one definition of "below
    // the surface", or the disagreement simply moves rather than going away.
    if (isBelowSurface(feature)) continue;
    const part = isBuildingPart(feature);
    if (!part && !isBuilding(feature)) continue;
    const polygons = toEnuPolygons(feature, frame);
    if (polygons === undefined) continue;
    (part ? parts : outlines).push({ feature, polygons });
  }
  return { outlines, parts };
}

/**
 * Assigns each part to the SMALLEST outline containing it.
 *
 * Containment is tested on a REPRESENTATIVE POINT rather than on every vertex:
 * parts routinely share an edge with their outline, so an all-vertices test
 * would reject the common case on a floating-point tie.
 *
 * SMALLEST, NOT FIRST. This was `outlines.find(...)`, and with NESTED outlines
 * that made the answer depend on the order Overpass happened to serialise the
 * payload in. Cologne Cathedral has `way/645732604` (the Nordturm,
 * `building=tower`) inside `way/4532022` (`building=cathedral`); the cathedral
 * sorts first, so it claimed the tower's own `building:part` volumes and the
 * tower was left owning nothing to suppress it with. Area expresses what is
 * actually meant — "the most specific claim about this piece of ground" — where
 * "first" expresses nothing at all.
 *
 * ORDER-INDEPENDENCE IS PART OF THE CONTRACT, not a side effect: equal areas
 * break the tie on the feature key, so the same tile builds identically
 * whatever order its elements arrived in. Without that, a smallest-area rule is
 * still a coin flip wherever two containing outlines are the same size.
 *
 * WHY IT IS ONE PASS WITH A BOX REJECT, and the numbers are the argument.
 * `parts x outlines x vertices` is the shape however it is written, but the
 * first version of this change wrote it as `filter(...)` followed by an argmin
 * over the result — a full scan of every outline for every part, plus a
 * throwaway array each time, where the `find` it replaced had at least stopped
 * early. Measured on a res-7-scale input (each corpus fixture tiled 7x7, since
 * `buildBuildings` has no distance filter and a whole fetch tile really does go
 * in), total build time:
 *
 *   site                  before    filter+argmin    this
 *   heidelberg-altstadt   4699 ms       10 671 ms   630 ms
 *   manhattan-midtown     2580 ms        5 707 ms   328 ms
 *   cologne-cathedral     2018 ms        2 855 ms   344 ms
 *
 * So the naive form was a 2-4x regression, and precomputing each outline's
 * bounding box and area ONCE — then rejecting on the box, and on "cannot beat
 * the best area so far", before running any point-in-polygon test — is 4-7x
 * faster than the code this round started from. Two float comparisons discard
 * the overwhelming majority of (part, outline) pairs on a city tile.
 *
 * `claimed` HOLDS ONLY THE OUTLINES ITS PARTS FILL (2026-11-07): those whose
 * parts cover at least `hideAtCoverage` of them (`part-coverage.ts`).
 * `partsByOutline` still holds every assignment, filled or not, so a
 * half-filled outline and its parts share one ground.
 *
 * EVERY POLYGON OF A MULTIPOLYGON OUTLINE IS INDEXED, under the one key, so a
 * part in either wing of a building drawn in two pieces belongs to it.
 */
function assignPartsToOutlines<F extends PlanarFootprint>(
  outlines: readonly F[],
  parts: readonly F[],
  hideAtCoverage: number = PART_COVERAGE_TO_HIDE_OUTLINE,
): {
  claimed: Set<OsmFeatureKey>;
  partsByOutline: Map<OsmFeatureKey, F[]>;
  /** The outline each nested outline stands in (`enclosingOutlines`). */
  parentOf: Map<OsmFeatureKey, OsmFeatureKey>;
} {
  const partsByOutline = new Map<OsmFeatureKey, F[]>();

  // GENERIC OVER THE FOOTPRINT, so one implementation of this rule serves both
  // frames: `buildBuildings` passes ENU footprints and gets ENU ones back,
  // `solidBuildingFootprints` passes lat/lng and gets lat/lng back. The rule
  // itself is affine-invariant, which is why that is sound rather than merely
  // convenient — see `PlanarFootprint`.

  // Once per outline polygon, not once per (part, outline) pair. The area that
  // ranks a candidate is the whole outline's, so both wings of one building
  // compete as one building.
  const indexed = outlines.flatMap((outline) => {
    const key = featureKey(outline.feature);
    const area = outline.polygons.reduce(
      (sum, polygon) => sum + ringArea(polygon[0] ?? []),
      0,
    );
    return outline.polygons.map((polygon) => {
      const ring = polygon[0] ?? [];
      return { ring, area, bounds: ringBounds(ring), key };
    });
  });

  // INDEXED, NOT SCANNED (2026-08-22). `smallestContaining` used to walk every
  // outline for every part, so the work was `parts × outlines` and both grow
  // with the working set — the same cross product `annotatePoiHosts` had, found
  // by the same profile and answered by the same index.
  //
  // SAFE HERE FOR A STRONGER REASON THAN THERE. The host join depends on
  // candidate ORDER (first enabled host wins), so its index has to promise
  // ascending output. This rule does not: it picks by smallest area with an
  // explicit key tie-break, so it is order-independent by construction and only
  // needs the grid's superset guarantee.
  const grid = buildHostGrid(indexed.map((outline) => outline.bounds));

  for (const part of parts) {
    const point = representativePoint(part.polygons[0]?.[0] ?? []);
    const best = smallestContaining(indexed, grid.candidatesAt(point), point);
    if (best === undefined) continue;
    const list = partsByOutline.get(best) ?? [];
    list.push(part);
    partsByOutline.set(best, list);
  }
  const parentOf = enclosingOutlines(outlines, indexed, grid);
  return {
    claimed: filledOutlines(outlines, partsByOutline, hideAtCoverage, parentOf),
    partsByOutline,
    parentOf,
  };
}

/**
 * Each outline's PARENT: the smallest OTHER outline containing its
 * representative point, ranked strictly above it on (area, key).
 *
 * Strictly above, so the relation is a forest by construction: two identical
 * outlines cannot each be the other's parent, and no chain can loop.
 */
function enclosingOutlines<F extends PlanarFootprint>(
  outlines: readonly F[],
  indexed: readonly IndexedOutline[],
  grid: { candidatesAt(point: PlanarPoint): readonly number[] },
): Map<OsmFeatureKey, OsmFeatureKey> {
  const areaByKey = new Map<OsmFeatureKey, number>();
  for (const entry of indexed) areaByKey.set(entry.key, entry.area);
  const parentOf = new Map<OsmFeatureKey, OsmFeatureKey>();
  for (const outline of outlines) {
    const key = featureKey(outline.feature);
    const point = representativePoint(outline.polygons[0]?.[0] ?? []);
    const parent = smallestContaining(
      indexed,
      grid.candidatesAt(point),
      point,
      {
        area: areaByKey.get(key) ?? 0,
        key,
      },
    );
    if (parent !== undefined) parentOf.set(key, parent);
  }
  return parentOf;
}

/**
 * The keys of the outlines whose parts cover `hideAtCoverage` of them.
 *
 * NESTED OUTLINES COUNT (2026-11-07). A part goes to the SMALLEST containing
 * outline, so a cathedral whose tower is its own nested outline never saw the
 * tower's parts: with the nave modelled and the tower at 15 %, the 157 m
 * cathedral outline was drawn as a box through the model. So an outline's
 * covered ground is its own parts, plus every outline nested in it (at any
 * depth) by its own polygon, plus their parts.
 *
 * ONLY AN OUTLINE WITH PARTS SOMEWHERE IS A CANDIDATE, its own or a nested
 * outline's. Nesting alone hides nothing: the removed nesting rule deleted
 * Heidelberg's kiosks (see `buildBuildings`), and a station with a kiosk in
 * it and no parts anywhere is two real buildings.
 *
 * TWO SIGNS THAT THE PARTS ARE THE WHOLE BUILDING need less than that.
 * `building:part=no` says it in so many words: the outline is not a volume.
 * And parts that end at exactly the outline's tagged height are what that
 * height was measured on, so `PART_COVERAGE_AT_FULL_HEIGHT` is enough: a
 * lattice tower's open lower half is no missing body.
 */
function filledOutlines<F extends PlanarFootprint>(
  outlines: readonly F[],
  partsByOutline: ReadonlyMap<OsmFeatureKey, readonly F[]>,
  hideAtCoverage: number,
  parentOf: ReadonlyMap<OsmFeatureKey, OsmFeatureKey>,
): Set<OsmFeatureKey> {
  const children = new Map<OsmFeatureKey, F[]>();
  for (const outline of outlines) {
    const parent = parentOf.get(featureKey(outline.feature));
    if (parent === undefined) continue;
    const list = children.get(parent) ?? [];
    list.push(outline);
    children.set(parent, list);
  }

  const filled = new Set<OsmFeatureKey>();
  for (const outline of outlines) {
    const key = featureKey(outline.feature);
    const covering = coveringOf(key, children, partsByOutline);
    if (covering === undefined) continue;
    const { tags } = outline.feature;
    if (
      tags["building:part"] === "no" ||
      partCoverage(
        outline.polygons,
        covering.map((footprint) => footprint.polygons),
      ) >=
        (partsReachItsHeight(tags, covering)
          ? Math.min(PART_COVERAGE_AT_FULL_HEIGHT, hideAtCoverage)
          : hideAtCoverage)
    ) {
      filled.add(key);
    }
  }
  return filled;
}

/**
 * What covers the outline `key`: its own parts, every outline nested in it at
 * any depth, and their parts. `undefined` when no part is among them, so the
 * outline is no candidate for hiding (see `filledOutlines`).
 */
function coveringOf<F extends PlanarFootprint>(
  key: OsmFeatureKey,
  children: ReadonlyMap<OsmFeatureKey, readonly F[]>,
  partsByOutline: ReadonlyMap<OsmFeatureKey, readonly F[]>,
): F[] | undefined {
  const own = partsByOutline.get(key) ?? [];
  const covering = [...own];
  let hasParts = own.length > 0;
  // Depth-first; the parent relation is a forest, so this terminates.
  const stack = [...(children.get(key) ?? [])];
  for (let nested = stack.pop(); nested !== undefined; nested = stack.pop()) {
    const nestedKey = featureKey(nested.feature);
    const nestedParts = partsByOutline.get(nestedKey) ?? [];
    if (nestedParts.length > 0) hasParts = true;
    covering.push(nested, ...nestedParts);
    stack.push(...(children.get(nestedKey) ?? []));
  }
  return hasParts ? covering : undefined;
}

/** Heights this close are the same tagged number, metres. */
const SAME_HEIGHT_M = 0.05;

/** Is the highest part's top the height the outline itself is tagged with? */
function partsReachItsHeight(
  tags: OsmTags,
  covering: readonly PlanarFootprint[],
): boolean {
  if (tags["height"] === undefined) return false;
  const tops = covering
    .filter(({ feature }) => isBuildingPart(feature))
    .map(({ feature }) => resolveHeights(feature.tags).totalHeightM);
  return (
    Math.abs(Math.max(...tops) - resolveHeights(tags).totalHeightM) <=
    SAME_HEIGHT_M
  );
}

/**
 * The key of the smallest indexed outline containing `point`, ties on key.
 *
 * With `above`, only outlines ranked strictly above it on (area, key) take
 * part: that is how an outline finds the one it is nested in.
 *
 * `candidates` are indices into `indexed` — whatever the grid says could
 * contain the point. It is a SUPERSET, so the bounds test below is still run:
 * the index removes the outlines on the other side of the city, not the ones
 * that merely share a cell.
 */
function smallestContaining(
  indexed: readonly IndexedOutline[],
  candidates: readonly number[],
  point: PlanarPoint,
  above?: { readonly area: number; readonly key: OsmFeatureKey },
): OsmFeatureKey | undefined {
  let best: IndexedOutline | undefined;

  for (const index of candidates) {
    const candidate = indexed[index] as IndexedOutline;
    if (!withinBounds(candidate.bounds, point)) continue;
    if (above !== undefined && !ranksAbove(candidate, above)) continue;
    // A candidate that does not rank below the best so far (a larger area, or
    // an equal one losing the key tie-break) cannot win, so the polygon test is
    // not worth running.
    if (best !== undefined && !ranksAbove(best, candidate)) continue;
    if (!containsPoint(candidate.ring, point)) continue;
    best = candidate;
  }
  return best?.key;
}

/** Whether `a` ranks strictly above `b` on (area, key). */
function ranksAbove(
  a: { readonly area: number; readonly key: OsmFeatureKey },
  b: { readonly area: number; readonly key: OsmFeatureKey },
): boolean {
  return a.area > b.area || (a.area === b.area && a.key > b.key);
}

function withinBounds(bounds: RingBounds, point: PlanarPoint): boolean {
  return (
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.y >= bounds.minY &&
    point.y <= bounds.maxY
  );
}

interface RingBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface IndexedOutline {
  readonly ring: readonly PlanarPoint[];
  readonly area: number;
  readonly bounds: RingBounds;
  readonly key: OsmFeatureKey;
}

/** Axis-aligned bounds of a ring, for rejecting a point cheaply. */
function ringBounds(ring: readonly PlanarPoint[]): RingBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of ring) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, maxX, minY, maxY };
}

/** Absolute shoelace area of a ring, in square metres of the ENU frame. */
function ringArea(ring: readonly PlanarPoint[]): number {
  if (ring.length < 3) return 0;
  let twice = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a === undefined || b === undefined) continue;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/**
 * The terrain under a BUILDING: where its base sits, and how far the ground rises.
 *
 * SAMPLED AT EVERY OUTER-RING VERTEX, not once at an anchor. One sample was the
 * original behaviour and it is only correct on flat ground: on a slope it leaves
 * the building cut into the hill at one end and floating at the other. That was
 * documented as a known seam and was tolerable while consumers rendered a near-flat
 * 600 m terrain square; once terrain covers a whole city with real relief it goes
 * from rare to routine.
 *
 * TAKES THE WHOLE BUILDING, NOT ONE FOOTPRINT. Every volume of one building has to
 * share a base, because `min_height` is measured from the building's base rather
 * than from the terrain under one part — so sampling per part displaces the parts
 * of one building relative to each other by the relief between them. On Cologne
 * Cathedral that is metres, and it is what made the spires read as separate
 * low-polygon objects stuck on top of the model.
 *
 * Only the OUTER ring of each footprint is sampled. Inner rings are holes —
 * courtyards — and are by definition inside the outer ring's extent, so they cannot
 * lower the base or raise the rise. Sampling them would cost work and change
 * nothing.
 *
 * `rise` is 0 on flat ground, which is what keeps the common case byte-identical to
 * the previous behaviour.
 */
function groundUnder(
  footprints: readonly Footprint[],
  options: BuildBuildingsOptions,
): { lowest: number; rise: number } {
  const sample = options.groundHeightM;
  if (sample === undefined) return { lowest: 0, rise: 0 };

  let lowest = Infinity;
  let highest = -Infinity;
  const outers = footprints.flatMap((footprint) =>
    footprint.polygons.map((polygon) => polygon[0] ?? []),
  );
  for (const outer of outers) {
    for (const point of outer) {
      const height = sample(options.frame.toLatLng(point));
      // A provider that answers NaN would otherwise poison every vertex of the
      // building through the comparison below, and a NaN position silently drops a
      // triangle rather than reporting anything.
      if (!Number.isFinite(height)) continue;
      if (height < lowest) lowest = height;
      if (height > highest) highest = height;
    }
  }
  if (!Number.isFinite(lowest)) return { lowest: 0, rise: 0 };
  return { lowest, rise: highest - lowest };
}

/**
 * `heights` with the walls of a dome of unmapped height ending where a half
 * ball over the footprint starts. Here and not in `resolveHeights`, which has
 * no footprint: the top does not move, so whoever asks the tags alone (the
 * obstacle index, the floating parts) still has the drawn one.
 *
 * A building on the ground keeps at least half its height as walls, a modern
 * hall's glass dome being shallow; a part that starts above it may be all dome.
 */
function withDomeRise(
  heights: BuildingHeights,
  tags: OsmTags,
  polygons: readonly PlanarPolygon[],
): BuildingHeights {
  const { roofShape, totalHeightM, minHeightM } = heights;
  const mapped = tags["roof:height"] ?? tags["roof:levels"];
  if (roofShape !== "dome" || mapped !== undefined) return heights;
  // The radius of the circle with the footprint's area.
  const radius = Math.sqrt(ringArea(polygons[0]?.[0] ?? []) / Math.PI);
  const own = totalHeightM - minHeightM;
  const rise = Math.min(radius, minHeightM > 0 ? own : own / 2);
  return { ...heights, eaveHeightM: totalHeightM - rise };
}

function volumeFor(
  feature: OsmFeature,
  /**
   * Every polygon of the feature. Each is extruded with the same heights and
   * the meshes are merged, so a building in two wings is ONE volume with one
   * key: consumers index volumes by feature key.
   */
  polygons: EnuPoint[][][],
  parentFeature: OsmFeatureKey | undefined,
  /**
   * The ground for the whole BUILDING this volume belongs to.
   *
   * Passed in rather than computed here, which is the entire change: computing
   * it here is what made it per-footprint, and per-footprint is what displaced
   * the parts of one building relative to each other.
   */
  ground: { lowest: number; rise: number },
  /** Where a bridge runs through it, when it is the tower of one. */
  passageOf: PassageOf,
  /**
   * `baseM`: where the walls start when not at the tagged `min_height`, for a
   * part that would float (`loweredBases`).
   *
   * `heightM`: an externally-resolved total height, metres.
   *
   * Only the tall-structure path passes one. A `man_made=tower` has no
   * `building` tag, so `resolveHeights` would treat it as an untagged building
   * and hand back `DEFAULT_BUILDING_HEIGHT_M` — a 157 m landmark drawn 6 m
   * tall, which is a worse answer than not drawing it. Passing the height in
   * keeps the S3DB resolution untouched for everything that really is a
   * building.
   */
  override: {
    readonly heightM?: number;
    readonly baseM?: number | undefined;
    /** Whether it goes up with the ground: it lies on another volume of the
     * building, or the building's own tags mean the air under it. */
    readonly raised?: boolean;
  } = {},
): BuildingVolume {
  const { heightM: overrideHeightM, baseM } = override;
  const tagged = resolveHeights(feature.tags);
  const resolved = withDomeRise(
    baseM === undefined ? tagged : { ...tagged, minHeightM: baseM },
    feature.tags,
    polygons,
  );
  const heights =
    overrideHeightM === undefined
      ? resolved
      : {
          ...resolved,
          eaveHeightM: overrideHeightM,
          totalHeightM: overrideHeightM,
          // A tower is a shaft: no roof shape is claimed, and the height is
          // tagged rather than guessed, so neither flag should say otherwise.
          roofShape: "flat" as const,
          heightIsGuessed: false,
        };

  const open = openRoofHeights(feature.tags, heights);
  if (open !== undefined) return openRoof(feature, polygons, open, ground);
  // On a PART only: on a whole building `wall=no` has been used for other
  // things (a building without a wall around its plot), and it would lose its
  // walls.
  const omitWalls = isBuildingPart(feature) && feature.tags["wall"] === "no";
  // WITH NOTHING UNDER IT a part keeps its height over the lowest ground: over
  // the highest it would hover above the street on the low side.
  const hangs =
    heights.minHeightM > 0 &&
    override.raised !== true &&
    !gapIsMeant(feature.tags);
  const baseRise = hangs ? 0 : ground.rise;
  const meshes = polygons.map((rings) =>
    extrudeOne(
      rings,
      heights,
      ground,
      omitWalls,
      baseRise,
      passageOf(feature, rings, {
        baseM:
          ground.lowest +
          heights.minHeightM +
          (heights.minHeightM > 0 ? baseRise : 0),
        eaveM: ground.lowest + heights.eaveHeightM + ground.rise,
        reliefM: ground.rise,
      }),
    ),
  );
  return assembleVolume(feature, polygons, parentFeature, heights, meshes, {
    ground,
    roofIsInvented: false,
  });
}

/** A roof on posts (`open-roofs.ts`): the slab over the highest ground. */
function openRoof(
  feature: OsmFeature,
  polygons: EnuPoint[][][],
  heights: BuildingHeights,
  ground: { lowest: number; rise: number },
): BuildingVolume {
  const meshes = polygons.map((rings): ExtrudedBuilding => {
    const roof = extrudeOne(rings, heights, ground);
    const posts = roofPosts(
      rings[0] ?? [],
      ground.lowest,
      ground.lowest + ground.rise + heights.minHeightM,
    );
    // The posts come last, so the roof's vertex range stays where it is.
    return { ...roof, ...mergeMeshes([roof, posts]) };
  });
  // The volume starts where its posts stand, at the ground.
  const whole = { ...heights, minHeightM: 0 };
  return assembleVolume(feature, polygons, undefined, whole, meshes, {
    ground,
    roofIsInvented: false,
  });
}

/**
 * The volume of a building whose roof, or lid, is invented: the plan's
 * heights in place of the tags' (the 6 m default among them), on the
 * building's ground. Only a one-polygon outline is ever planned.
 */
function inventedVolume(
  feature: OsmFeature,
  polygons: EnuPoint[][][],
  plan: InventedPlan,
  ground: { lowest: number; rise: number },
  /** Hears of a roof drawn as a lid because its mesh threw. */
  onFallback?: (error: unknown) => void,
): BuildingVolume {
  const resolved = resolveHeights(feature.tags);
  if (plan.kind === "lid") {
    const heights: BuildingHeights = {
      ...resolved,
      eaveHeightM: plan.heightM,
      totalHeightM: plan.heightM,
      roofShape: "flat",
    };
    const meshes = polygons.map((rings) => extrudeOne(rings, heights, ground));
    return assembleVolume(feature, polygons, undefined, heights, meshes, {
      ground,
      roofIsInvented: false,
    });
  }
  const heights: BuildingHeights = {
    ...resolved,
    eaveHeightM: plan.eaveM,
    totalHeightM: inventedTotalM(plan),
    roofShape: plan.style === "gable" ? "gabled" : "hipped",
  };
  let roofed: ExtrudedBuilding;
  try {
    roofed = inventedRoofMesh(plan, ground);
  } catch (error) {
    // THE LAST GUARD, for ANY throw while meshing the roof (a roof that did
    // not close, or a defect in its walls, soffits, build or placement): the
    // planner grants only roofs whose mesh closed where it checked them. A
    // flat lid at the planned top keeps the drawn top where the obstacle
    // index puts it, which the plain volume from the tags would not.
    let lid: BuildingVolume;
    try {
      lid = inventedVolume(
        feature,
        polygons,
        { kind: "lid", why: "no closed roof", heightM: inventedTotalM(plan) },
        ground,
      );
    } catch {
      // Reported once, by `isolated`, which falls back to the plain volume.
      throw error;
    }
    onFallback?.(error);
    return lid;
  }
  return assembleVolume(feature, polygons, undefined, heights, [roofed], {
    ground,
    roofIsInvented: true,
  });
}

/** One volume from its polygons' meshes, in polygon order. */
function assembleVolume(
  feature: OsmFeature,
  polygons: EnuPoint[][][],
  parentFeature: OsmFeatureKey | undefined,
  heights: BuildingHeights,
  meshes: readonly ExtrudedBuilding[],
  extra: {
    readonly ground: { lowest: number; rise: number };
    readonly roofIsInvented: boolean;
  },
): BuildingVolume {
  const { ground, roofIsInvented } = extra;
  const mesh =
    meshes.length === 1 ? (meshes[0] as MeshData) : mergeMeshes(meshes);
  const roofIsApproximate = meshes.some((m) => m.roofIsApproximate);
  // `mergeMeshes` keeps the order, so each polygon's roof moves by the
  // vertices of the polygons before it.
  const roofVertexRanges: VertexRange[] = [];
  let offset = 0;
  for (const m of meshes) {
    roofVertexRanges.push({
      start: m.roofVertices.start + offset,
      end: m.roofVertices.end + offset,
    });
    offset += m.positions.length / 3;
  }
  const roofMethods = meshes.map((m) => m.roofMethod);
  const footprint = polygons[0]?.[0] ?? [];
  const outerRings = polygons.map((rings) => rings[0] ?? []);
  // The absolute top: the base the walls actually stand on, plus the height the
  // roof reaches above that base.
  const topHeightM = ground.lowest + heights.totalHeightM + ground.rise;
  return parentFeature === undefined
    ? {
        feature: featureKey(feature),
        heights,
        mesh,
        roofIsApproximate,
        roofVertexRanges,
        roofMethods,
        footprint,
        outerRings,
        topHeightM,
        roofIsInvented,
      }
    : {
        feature: featureKey(feature),
        parentFeature,
        heights,
        footprint,
        outerRings,
        mesh,
        roofIsApproximate,
        roofVertexRanges,
        roofMethods,
        topHeightM,
        roofIsInvented,
      };
}

/**
 * Every outline and part as the invented-roof planner sees it: each part
 * names the outline it was assigned to, each outline whether it has any. An
 * outline that is not drawn because what stands inside it fills it
 * (`claimed`, which a nested outline can do without any part of its own)
 * counts as having parts: it is never planned, so no invented height reaches
 * the obstacle index for a building the screen does not show.
 */
function inventedFootprints(
  outlines: readonly Footprint[],
  parts: readonly Footprint[],
  partsByOutline: ReadonlyMap<OsmFeatureKey, readonly Footprint[]>,
  claimed: ReadonlySet<OsmFeatureKey>,
): InventedFootprint[] {
  const ownerOf = new Map<Footprint, OsmFeatureKey>();
  for (const [key, list] of partsByOutline) {
    for (const part of list) ownerOf.set(part, key);
  }
  const of = (f: Footprint): InventedFootprint => {
    const key = featureKey(f.feature);
    const owner = ownerOf.get(f);
    return {
      key,
      tags: f.feature.tags,
      at: representativePoint(f.polygons[0]?.[0] ?? []),
      polygons: f.polygons,
      hasParts: partsByOutline.has(key) || claimed.has(key),
      ...(owner === undefined ? {} : { outlineKey: owner }),
    };
  };
  return [...outlines.map(of), ...parts.map(of)];
}

/**
 * The invented height (base to top, metres) of every building that takes an
 * invented roof or lid in `features`: the numbers `buildBuildings` with
 * `inventedRoofs: true` draws, in any frame (the planner does not depend on
 * it; `frame` only needs to be near the buildings), for the obstacle index
 * (`nav/obstacles.ts`). One planner, so an agent's walls are the drawn ones.
 */
export function inventedRoofTotals(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): Map<OsmFeatureKey, number> {
  const totals = new Map<OsmFeatureKey, number>();
  for (const [key, plan] of inventedRoofPlans(features, frame)) {
    totals.set(key, inventedTotalM(plan));
  }
  return totals;
}

/**
 * The invented-roof plan (a roof or a lid) of every building the planner
 * takes in `features`, as `buildBuildings` with `inventedRoofs: true`
 * plans them; `params` (default `ROOFSCAPE_DEFAULTS`) lets a sweep move
 * one rule. In any frame near the buildings, as `inventedRoofTotals`.
 */
export function inventedRoofPlans(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
  params?: RoofscapeParams,
): Map<OsmFeatureKey, InventedPlan> {
  const { outlines, parts, claimed, partsByOutline } = drawnFootprints(
    features,
    frame,
  );
  return planInventedRoofs(
    inventedFootprints(outlines, parts, partsByOutline, claimed),
    { frame, ...(params === undefined ? {} : { params }) },
  );
}

/** One polygon extruded on the building's ground. */
function extrudeOne(
  rings: EnuPoint[][],
  heights: BuildingHeights,
  ground: { lowest: number; rise: number },
  omitWalls = false,
  baseRise = ground.rise,
  passage?: Passage,
): ExtrudedBuilding {
  return extrudeBuilding(rings, {
    omitWalls,
    passage,
    // A PART THAT STARTS HIGHER UP IS RAISED AS THE ROOFS ARE: left at its
    // height over the lowest ground it reached down over the wall of the part
    // below, by the whole rise, and the two walls flickered in one plane.
    minHeightM: heights.minHeightM + (heights.minHeightM > 0 ? baseRise : 0),
    // THE WALLS RUN DOWN TO THE LOWEST GROUND, THE ROOF STAYS ABOVE THE HIGHEST.
    // Both halves are needed and neither alone is right: basing at the minimum
    // without lengthening the walls drops the roof below its tagged height on the
    // high side, and lengthening without re-basing leaves the building floating on
    // the low side. Together, nothing floats and nothing is buried.
    //
    // The tagged height is measured from the building's OWN base, not from the
    // lowest point of the terrain under it, so on steep ground the wall is
    // legitimately taller than `height=`. That is the accepted consequence of
    // one base per building.
    eaveHeightM: heights.eaveHeightM + ground.rise,
    totalHeightM: heights.totalHeightM + ground.rise,
    roofShape: heights.roofShape,
    ...(heights.roofDirectionDeg === undefined
      ? {}
      : { roofDirectionDeg: heights.roofDirectionDeg }),
    ...(heights.roofOrientation === undefined
      ? {}
      : { roofOrientation: heights.roofOrientation }),
    groundHeightM: ground.lowest,
  });
}

/** A feature's polygons in the local ENU frame, or `undefined` if it has none. */
function toEnuPolygons(
  feature: OsmFeature,
  frame: EnuFrame,
): EnuPoint[][][] | undefined {
  const geometry = toGeometry(feature);
  if (!geometry.ok) return undefined;
  const polygons = polygonsOf(geometry.geometry);
  if (polygons.length === 0) return undefined;
  return polygons.map((rings) => rings.map((ring) => ringToEnu(ring, frame)));
}

/**
 * The polygons of an areal geometry, each outer ring first, then its holes.
 *
 * EVERY POLYGON OF A MULTIPOLYGON (2026-11-07). This used to keep only the
 * first, on the belief that several outers are a data error. They are not: the
 * multipolygon wiki page draws one building in separate pieces this way (a
 * building over a road, two wings joined underground), and the tags, heights
 * included, apply to every outer. Dropping all but one erased real walls.
 */
function polygonsOf(
  geometry: OsmGeometry,
): readonly (readonly (readonly LatLng[])[])[] {
  switch (geometry.kind) {
    case "polygon":
      return geometry.rings.length === 0 ? [] : [geometry.rings];
    case "multipolygon":
      return geometry.polygons.filter((polygon) => polygon.length > 0);
    default:
      return [];
  }
}

/** A point guaranteed to lie inside a simple ring, for containment tests. */
function representativePoint(ring: readonly PlanarPoint[]): PlanarPoint {
  if (ring.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of ring) {
    x += p.x;
    y += p.y;
  }
  // The centroid is inside for convex rings and for the great majority of real
  // building parts. A concave part whose centroid falls outside is assigned to
  // no outline and extruded standalone — visible, and not wrong.
  return { x: x / ring.length, y: y / ring.length };
}

/** Whether another volume of the building lies under most of `part`. */
function isCarried(
  part: Footprint,
  volumes: readonly {
    readonly volume: Footprint;
    readonly baseM: number;
    readonly rings: readonly {
      readonly ring: readonly PlanarPoint[];
      readonly bounds: RingBounds;
    }[];
  }[],
): boolean {
  const own = volumes.find(({ volume }) => volume === part);
  if (own === undefined || own.baseM <= 0) return false;
  // Only what can lie under it: a building of 1500 parts asks this 1500 times.
  const under = volumes
    .filter((o) => o !== own && o.baseM < own.baseM)
    .flatMap((o) => o.rings)
    .filter(({ bounds: u }) =>
      own.rings.some(
        ({ bounds: b }) =>
          u.minX <= b.maxX &&
          u.maxX >= b.minX &&
          u.minY <= b.maxY &&
          u.maxY >= b.minY,
      ),
    );
  let inside = 0;
  let held = 0;
  for (const polygon of part.polygons) {
    const ring = polygon[0] ?? [];
    const b = ringBounds(ring);
    for (let i = 0; i < 8; i += 1) {
      for (let j = 0; j < 8; j += 1) {
        const p = {
          x: b.minX + ((i + 0.5) / 8) * (b.maxX - b.minX),
          y: b.minY + ((j + 0.5) / 8) * (b.maxY - b.minY),
        };
        if (!containsPoint(ring, p)) continue;
        inside += 1;
        if (
          under.some(
            (u) => withinBounds(u.bounds, p) && containsPoint(u.ring, p),
          )
        ) {
          held += 1;
        }
      }
    }
  }
  return held * 2 >= inside;
}
