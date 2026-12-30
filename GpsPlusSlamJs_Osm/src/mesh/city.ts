/**
 * The city a renderer draws: buildings (with their parts and the barriers
 * drawn among them), coloured per feature and chunked for culling, the
 * trees, and on request the roads and paths.
 *
 * WHY IT IS HERE. OsmDemo's worker assembled this inline from this package's
 * builders. When the globe lab became the package's second consumer, the
 * assembly was the part both needed, so it moved here: the tag inheritance of
 * `building:part`, the colours, the stable shell phase and the chunking now
 * live once. The roads followed, so the globe's city draws what OsmDemo
 * draws. Plates, region slabs, POI markers and the cell grid stay with
 * OsmDemo, which draws them around this.
 *
 * @see city.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTags,
} from "../model/osm-feature.js";
import { barrierColour } from "./barrier-colours.js";
import { buildBarriers, type BarrierVolume } from "./barrier-volumes.js";
import {
  seededBuildingColours,
  type BuildingColours,
} from "./building-palette.js";
import { buildBuildings, type BuildingVolume } from "./buildings.js";
import {
  DEFAULT_CITY_COLOUR_SCHEME,
  MAX_CITY_LOOKS,
  validateCityColourScheme,
  type CityColourScheme,
} from "./colour-scheme.js";
import type { Bbox } from "../spatial/clip.js";
import {
  chunkMeshes,
  linearChunkColours,
  meshCentroidEnu,
  type LookPaint,
  type MeshChunk,
} from "./chunk-meshes.js";
import { withoutDoubledFaces } from "./doubled-faces.js";
import { signedArea2, type EnuFrame, type EnuPoint } from "./enu.js";
import { roofTonesNearby } from "./roof-colours-nearby.js";
import { roadColour } from "./feature-colours.js";
import {
  buildGroundTint,
  type GroundTint,
  type GroundTintLook,
} from "./ground-tint.js";
import { buildPavements, pavementLiftM } from "./pavements.js";
import { buildPedestrianAreas } from "./pedestrian-areas.js";
import {
  buildRailTracks,
  type BuildRailTracksOptions,
  isRailTrack,
  type RailTrackPart,
} from "./rail-tracks.js";
import { buildRoadMarkings } from "./road-markings.js";
import { streetGlow } from "./street-light.js";
import { roadGroundIndex, type RoadGround } from "./road-surface.js";
import {
  ROAD_RANK_STEP_M,
  buildRoads,
  pedestrianAreaLiftM,
  roadMarkingLiftM,
  type BuildRoadsOptions,
  type RoadRibbon,
  isRoad,
  roadWidthM,
} from "./roads.js";
import {
  isBridgeOutline,
  isBridgeWay,
  nodesAmong,
  withBridgeDecks,
} from "./bridge-decks.js";
import { buildTunnelMouths, TUNNEL_DARK_RGB } from "./tunnel-mouths.js";
import { buildBridgePillars } from "./bridge-pillars.js";
import { buildRampWalls } from "./bridge-ramps.js";
import {
  BRIDGE_REACH_M,
  boxOf,
  buildBridgeSurfaces,
  nearestOn,
  segmentsOf,
  SURFACE_DROP_M,
  TRACK_WIDTH_M,
  type DeckLine,
} from "./bridge-surfaces.js";
import type { GroundHeights } from "./ground-for.js";
import type { MeshData } from "./mesh-data.js";
import { shellRandFor } from "./shell-rand.js";
import {
  buildStreetFurniture,
  type FurnitureKind,
  type FurniturePlacement,
} from "./street-furniture.js";
import { buildTrees, type TreePlacement } from "./trees.js";
import type { WaterPillar } from "./water-wakes.js";

export { MAX_CITY_LOOKS } from "./colour-scheme.js";

/**
 * Where the city is built: its frame and the ground under it. `heightFor`
 * absent: `buildCity` settles the bridges over its own features
 * (`withBridgeDecks`).
 */
export interface CityGround extends GroundHeights {
  readonly frame: EnuFrame;
}

/**
 * How much of the city is kept. `withinM`: only volumes, barriers and trees
 * whose own position (a mesh's centroid, a tree's placement) lies within
 * this many metres of the frame's origin in both directions, because a
 * height field covers a window and clamps its edge heights outward beyond it.
 * Absent: everything is kept.
 */
export interface CityOptions {
  /**
   * The bounding box (lat/lng) of the data the caller fetched. Required: a
   * relation reaches far outside any fetch (a forest, a boundary), and what
   * is invented from it is placed only inside this box.
   */
  readonly window: Bbox;
  readonly withinM?: number;
  /**
   * The features another build of the same city draws. What the city draws of
   * a skipped key is left out of every buffer, count and list
   * (`City.knownVolumes` excepted), but the feature itself is still read: it
   * is a neighbour to the roofs, a road under a crossing, a gate in a wall.
   * So a map can be built one cell at a time from downloads that overlap,
   * each cell skipping what an earlier one draws.
   *
   * Asked with the key of the thing drawn, never its parent's: a
   * `building:part` whose outline is skipped is still drawn. Must answer the
   * same for the same key throughout a build. The ground tint ignores it: the
   * tint covers `window`, whoever draws the features on it. Absent: nothing
   * is skipped.
   */
  readonly skip?: (key: OsmFeatureKey) => boolean;
  /**
   * Roads and tracks that another build of the same city draws and `features` lacks. A
   * low bridge is open over them as over its own streets (`streetsBeyond`), and
   * no pillar and no tunnel's ramp stands on them; nothing else reads them.
   */
  readonly streets?: readonly OsmFeature[];
  /**
   * Also build the roads and paths (`buildRoads`: ribbons draped per vertex
   * on the ground, tunnels and highway areas left out), chunked and
   * coloured by class and surface (`roadColour`). Default false: a
   * consumer that draws none builds none. An object builds them with
   * `buildRoads`'s look options (`CityRoadOptions`), so an audit or a
   * before/after page can switch the class lift or the mitre off; `true`
   * and `{}` take the builder's defaults. With roads, the mapped zebra
   * crossings and pedestrian areas go into the same chunks unless
   * `markings: false`, and the railway tracks unless `tracks: false`.
   */
  readonly roads?: boolean | CityRoadOptions;
  /**
   * Every colour the city is painted in (`colour-scheme.ts`).
   * Absent: `DEFAULT_CITY_COLOUR_SCHEME`, today's colours byte for byte.
   * A malformed scheme throws `RangeError`.
   */
  readonly colours?: CityColourScheme;
  /**
   * Also bake the city in up to `MAX_CITY_LOOKS` colour schemes at once, for
   * a renderer that mixes them (a time of day between two looks), with the
   * geometry built once. Each look's colours are exactly those a build with
   * `colours` set to that look gives: `MeshChunk.lookColours` per building
   * and road chunk, `lookColours` per tree, and
   * `GroundTint.lookPalettes` over one class raster. Look 0 is the one
   * `colors`, `colour` and `palette` are painted in, so `colours`, when
   * also given, must be the same object as `looks[0]`. Absent: no look data
   * at all, the build byte for byte as without it. RangeError for an empty
   * list, more than `MAX_CITY_LOOKS`, or a malformed look (named by index).
   */
  readonly looks?: readonly CityColourScheme[];
  /**
   * Paint the land use into a ground tint over `window` (`ground-tint.ts`),
   * in the scheme's `landUse` colours over its `ground`. Default false: no
   * consumer pays for a raster it does not draw (the Globe and the Tour
   * Editor ask for none).
   */
  readonly groundTint?: boolean;
  /**
   * With `groundTint`: cut farmland into toned parcels, tone each meadow and
   * outline both (`BuildGroundTintOptions.parcels`). Default true; false
   * paints the plain class tint, for a consumer whose shipped look has none.
   */
  readonly parcels?: boolean;
  /**
   * With `groundTint`: paint unmapped ground between close buildings as homes
   * (`BuildGroundTintOptions.builtUpGround`). Default false.
   */
  readonly builtUpGround?: boolean;
  /**
   * With `groundTint`: paint the ground between the closed blocks of a city as
   * `town` (`BuildGroundTintOptions.denseTown`). Default false.
   */
  readonly denseTown?: boolean;
  /**
   * With `groundTint`: mark the water's shore for a page that draws the exact
   * water over the paint (`BuildGroundTintOptions.shore`). Default false.
   */
  readonly shore?: boolean;
  /**
   * Invent a roof, or a flat lid at an invented height, for every building
   * the map says nothing about (`buildBuildings`, `invented-roofs.ts`).
   * Default true (on); false draws every building from its tags alone, as
   * before invented roofs. The navigation index takes the same heights by
   * default (`buildObstacleIndex`), so a consumer that switches this off
   * switches it off there too.
   */
  readonly inventedRoofs?: boolean;
  /**
   * The street furniture kinds to build from mapped nodes
   * (`buildStreetFurniture`): lamps, bollards, benches, bins. Default every
   * kind; an empty list builds none (a consumer that draws none, such as the
   * globe, passes `[]`). OsmDemo passes lamps and bollards: its POI layer
   * already draws benches and bins. RangeError for an unknown kind.
   */
  readonly furniture?: readonly FurnitureKind[];
  /**
   * Holds the buildings of an earlier build with the same buildings, heights,
   * `inventedRoofs` and colours, or takes this build's. `skip`, bridges, roads
   * and everything else may differ. Absent: they are built.
   */
  readonly keptBuildings?: KeptBuildings;
}

/**
 * The road look a city may set (`buildRoads`'s options): `rankStepM` the
 * lift between two road classes (0 puts every road on the ground),
 * `mitreLimit` the longest mitre before a join is bevelled (1 bevels every
 * turn). Invalid values throw `RangeError` from the builder. `markings`
 * (default true): also the zebra crossings (`buildRoadMarkings`, in the
 * scheme's `markings` colour, over every road class) and the pedestrian areas
 * (`buildPedestrianAreas`, in their class colour, under every path); false
 * draws none of them. `tracks` (default true): also the railway tracks in use
 * (`buildRailTracks`), in the scheme's `trackBed` and `trackRail`. `glow`
 * (default false): also each vertex's glow at night by its road's class
 * (`streetGlow`), as the chunks' `glow`; a pavement and a zebra have their
 * road's.
 */
export type CityRoadOptions = Pick<
  BuildRoadsOptions,
  "mitreLimit" | "rankStepM"
> & {
  readonly markings?: boolean;
  readonly tracks?: boolean;
  readonly glow?: boolean;
  /**
   * Also a paved band along the streets of a town (`buildPavements`), in the
   * scheme's `sidewalk` colour, under every road. Default false.
   */
  readonly pavements?: boolean;
};

/** The buildings of one build, with what else it learnt of them. */
interface BuiltBuildings {
  readonly volumes: readonly BuildingVolume[];
  /** Whether the town's mapped roofs read as flat; false when nobody asked. */
  readonly flatTown: boolean;
  /** Those not drawn as built, whoever draws them. */
  readonly fallbacks: readonly OsmFeatureKey[];
}

/**
 * Keeps the buildings of a build for the next one (`CityOptions.keptBuildings`).
 * They take half of a dense cell's time and hang on no bridge, so a caller that
 * builds a cell again when more of its bridges is known saves them.
 *
 * ONE KEEPER PER INPUT: it does not look at what it is given. Take a new one
 * when a building, the ground's heights, `inventedRoofs` or the colours differ.
 */
export class KeptBuildings {
  private built: BuiltBuildings | undefined;

  /** The kept buildings, or those `build` makes. */
  get(build: () => BuiltBuildings): BuiltBuildings {
    this.built ??= build();
    return this.built;
  }
}

/** What `buildCity` returns. */
export interface City {
  /** Every building volume (parts in place of their outlines). */
  readonly volumes: readonly BuildingVolume[];
  /**
   * `volumes` and those `skip` left out, in the same order: every building
   * this build knows within `withinM`, for a consumer that looks up what
   * stands at a place. Without `skip` the same array as `volumes`.
   */
  readonly knownVolumes: readonly BuildingVolume[];
  /** The barriers, drawn with the buildings. */
  readonly barriers: readonly BarrierVolume[];
  /** `barriers` and those `skip` left out; see `knownVolumes`. */
  readonly knownBarriers: readonly BarrierVolume[];
  /**
   * Volumes and barriers merged per chunk, with a colour per vertex and the
   * shell attributes (`featureRand`, `height01`). A face two of them share is
   * in one of them only (`doubled-faces.ts`); `volumes` keep theirs whole.
   */
  readonly buildings: readonly MeshChunk[];
  /** One placement per `natural=tree` node. */
  readonly trees: readonly TreePlacement[];
  /**
   * The road and path ribbons merged per chunk, a colour per vertex; empty
   * unless `roads` was asked for.
   */
  readonly roads: readonly MeshChunk[];
  /** Road and path ways built (0 unless asked for). */
  readonly roadCount: number;
  /**
   * Where the bridges' pillars in `roads` stand in open water: what
   * `buildWaterSurface` needs for their wakes. Empty without roads.
   */
  readonly waterPillars: readonly WaterPillar[];
  /**
   * Zebra stripes and pedestrian areas merged into `roads` (0 unless roads
   * with markings were asked for).
   */
  readonly zebraStripeCount: number;
  readonly pedestrianAreaCount: number;
  /** Railway tracks merged into `roads` (0 without them). */
  readonly trackCount: number;
  /**
   * The street furniture of the kinds asked for (`CityOptions.furniture`),
   * in input order, within `withinM`. Never obstacles: the navigation index
   * reads ways and areas, not these nodes.
   */
  readonly furniture: readonly FurniturePlacement[];
  /** The painted land use over `window`, only with `groundTint: true`. */
  readonly groundTint?: GroundTint;
  /**
   * Buildings not drawn as built, because their own build failed
   * (`BuildBuildingsOptions.onFallback`): an invented roof drawn as a flat
   * lid, an outline drawn as its plain volume, or one skipped. Counted over
   * every building built, `withinM` or not, but a skipped one. One building's failure never
   * fails the city.
   */
  readonly fallbackBuildings: number;
}

/**
 * The ground for a frame: the field's height at a position's ENU metres, or
 * flat when there is no field. ONE derivation, so every layer a consumer
 * builds stands on the same surface (two copies of it once put two layers on
 * two surfaces in OsmDemo).
 */
export function cityGround(
  frame: EnuFrame,
  field: { heightAt(point: EnuPoint): number } | undefined,
): CityGround {
  if (field === undefined) return { frame };
  return {
    frame,
    groundHeightM: (position: LatLng) => field.heightAt(frame.toEnu(position)),
  };
}

/** RangeError for options no city can be built with. */
function requireCityOptions(options: CityOptions): void {
  const { window, withinM } = options;
  if (window === undefined) {
    throw new RangeError("buildCity needs a window (the fetched bbox)");
  }
  if (withinM !== undefined && !(withinM > 0)) {
    throw new RangeError(`withinM must be a positive number, got ${withinM}`);
  }
}

/**
 * Builds the city in `features` on `ground`, within `options.withinM` when
 * given. Features that are not buildings, barriers or trees are ignored; a
 * feature whose geometry cannot be built is skipped (the builders'
 * contract). RangeError for a `withinM` that is not a positive number.
 */
export function buildCity(
  features: Iterable<OsmFeature>,
  plainGround: CityGround,
  options: CityOptions,
): City {
  const { withinM } = options;
  const looks = cityLooks(options);
  const colours = cityColours(options, looks);
  requireCityOptions(options);
  const inside = (p: EnuPoint): boolean =>
    withinM === undefined ||
    (Math.abs(p.x) <= withinM && Math.abs(p.y) <= withinM);
  const skipped = options.skip ?? ((): boolean => false);
  const all = [...features];
  const ground = withBridgeDecks(plainGround, all);
  const { keptBuildings = new KeptBuildings() } = options;
  const {
    volumes: built,
    flatTown,
    fallbacks,
  } = keptBuildings.get(() =>
    builtBuildings(all, ground, options, [colours, ...(looks ?? [])]),
  );
  const fallbackBuildings = fallbacks.filter((key) => !skipped(key)).length;
  const knownVolumes = withinWindow(built, inside);
  const volumes = withoutSkipped(knownVolumes, options.skip);
  const knownBarriers = buildBarriers(all, ground).filter((b) =>
    inside(meshCentroidEnu(b.mesh)),
  );
  const barriers = withoutSkipped(knownBarriers, options.skip);
  const treeLooks = treeLookOptions(looks);
  const trees = buildTrees(all, {
    ...ground,
    treePalette: colours.trees,
    ...treeLooks,
  }).filter((t) => !skipped(t.feature) && inside(t.position));
  // TAGS BY KEY: the builders return a feature key, not the tags.
  const tagsByKey = new Map(
    all.map((feature) => [featureKey(feature), feature.tags]),
  );
  // A `building:part` is coloured by its OWN colour tags first and by its
  // outline's when it has none: an untagged part stays the
  // colour of the building it belongs to, so an untagged cathedral is not
  // striped, and a part a mapper coloured is drawn that colour. A barrier has
  // no outline and is simply itself.
  //
  // A part passes its OUTLINE's key, so an untagged
  // cathedral draws one wall tone and one roof tone across all its parts.
  // The tower rule reads the height of the same building, its tallest volume,
  // so a podium and its tower stay one colour too, also when another build
  // draws the tower.
  const tallestByKey = tallestVolumeByKey(knownVolumes);
  // The building's colour for its pieces that have none, for a scheme that
  // reads the mapped colours as house colours.
  const colourOfBuilding = buildingColourTags(knownVolumes, tagsByKey);
  // Asked only by such a scheme too: what the mapped roofs nearby are made of.
  const readsHouseColours = [colours, ...(looks ?? [])].some(
    (scheme) => scheme.houseColours,
  );
  const tonesNearby = readsHouseColours
    ? roofTonesNearby(built, tagsByKey, ground.frame)
    : (): undefined => undefined;
  const painted = [
    ...volumes.map((volume) => {
      const tags = tagsByKey.get(volume.feature) ?? {};
      const outline =
        volume.parentFeature === undefined
          ? undefined
          : tagsByKey.get(volume.parentFeature);
      const building = volume.parentFeature ?? volume.feature;
      const inherited = colourOfBuilding.get(building);
      const nearbyRoofs =
        volume.roofIsInvented && drawsPitchedRoof(volume)
          ? tonesNearby(volume)
          : undefined;
      const paint = (scheme: CityColourScheme): BuildingColours =>
        seededBuildingColours(
          tags,
          scheme.houseColours && inherited !== undefined
            ? { ...outline, "building:colour": inherited }
            : outline,
          building,
          drawsPitchedRoof(volume),
          scheme,
          tallestByKey.get(building),
          flatTown,
          scheme.houseColours ? nearbyRoofs : undefined,
        );
      return {
        whole: volume.mesh,
        mesh: volume.mesh,
        roofVertexRanges: volume.roofVertexRanges,
        claim: {
          tier: volume.parentFeature === undefined ? 1 : 2,
          areaM2: volume.outerRings.reduce(
            (sum, ring) => sum + Math.abs(signedArea2(ring)) / 2,
            0,
          ),
          key: volume.feature,
        },
        ...paint(colours),
        ...(looks === undefined ? {} : { looks: looks.map(paint) }),
      };
    }),
    ...barriers.map((barrier) => {
      const tags = tagsByKey.get(barrier.feature) ?? {};
      return {
        whole: barrier.mesh,
        mesh: barrier.mesh,
        claim: { tier: 0, areaM2: 0, key: barrier.feature },
        // A barrier has no roof block: it is all wall, in its own muted kind
        // colour, not a building's. Only a fountain has a second colour, its
        // water's.
        roofVertexRanges: barrier.water ?? [],
        wall: barrierColour(tags, colours),
        roof: waterOf(barrier, colours),
        ...(looks === undefined
          ? {}
          : {
              looks: looks.map((scheme) => ({
                wall: barrierColour(tags, scheme),
                roof: waterOf(barrier, scheme),
              })),
            }),
      };
    }),
  ];
  // A FACE TWO OF THEM SHARE IS DRAWN ONCE, or it flickers in both colours.
  // Only among what this build draws: a neighbour another build draws may
  // stand differently there, and a gap in a wall is worse.
  const drawn = withoutDoubledFaces(painted);
  const roofPaint = (
    roof: number | undefined,
    vertexRanges: (typeof drawn)[number]["roofVertexRanges"],
  ) => (roof === undefined ? undefined : { colour: roof, vertexRanges });
  // Linear light, as three.js shades. The whole chunk is converted, roof
  // vertices included, so a tagged roof colour is in the same colour space as
  // its walls.
  const buildings = linearChunkColours(
    chunkMeshes(
      drawn,
      (item) => item.mesh,
      // The chunk and the phase come from the whole volume, so neither moves
      // when a neighbour takes a wall.
      (item) => meshCentroidEnu(item.whole),
      undefined,
      (item) => item.wall,
      // The shell shader's phase, from the feature's own geometry, so it is
      // stable across rebuilds (an index would re-shuffle on every refresh).
      (item) => shellRandFor(item.whole),
      (item) => roofPaint(item.roof, item.roofVertexRanges),
      looks === undefined
        ? undefined
        : (item) => buildingLooks(item, roofPaint),
    ),
  );
  const roadOptions = roadBuildOptions(options.roads, ground);
  const cityRoadParts =
    roadOptions === undefined
      ? NO_ROADS
      : cityRoads(all, roadOptions, {
          inside,
          skipped,
          tagsByKey,
          colours,
          looks,
          window: options.window,
          markings: roadPartOn(options.roads, "markings"),
          tracks: roadPartOn(options.roads, "tracks"),
          glow:
            typeof options.roads === "object" && options.roads.glow === true,
          pavements: pavementsOn(options.roads),
          streets: options.streets ?? [],
        });
  const furniture = cityFurniture(all, ground, options, inside).filter(
    (f) => !skipped(f.key),
  );
  const city = {
    volumes,
    knownVolumes,
    barriers,
    knownBarriers,
    buildings,
    trees,
    furniture,
    ...cityRoadParts,
    fallbackBuildings,
  };
  const tint = () => groundTintOf(all, ground, options, colours, looks);
  return withGroundTint(city, options.groundTint, tint);
}

/** The buildings among `all`, and what their build says beside them. */
function builtBuildings(
  all: readonly OsmFeature[],
  ground: CityGround,
  { inventedRoofs }: Pick<CityOptions, "inventedRoofs">,
  schemes: readonly CityColourScheme[],
): BuiltBuildings {
  // ASKED ONLY BY A SCHEME with roof tones for a flat town.
  const asksTownRoofs = schemes.some(
    (scheme) => scheme.flatTownRoofs.length > 0,
  );
  let flatTown = false;
  const fallbacks: OsmFeatureKey[] = [];
  const volumes = buildBuildings(all, {
    ...ground,
    inventedRoofs: inventedRoofs !== false,
    ...(asksTownRoofs
      ? { onTownRoofs: (readFlat: boolean) => (flatTown = readFlat) }
      : {}),
    onFallback: (_error, key) => {
      fallbacks.push(key);
    },
  });
  return { volumes, flatTown, fallbacks };
}

/**
 * The land use painted over the window alone: the `groundTint` of a
 * `buildCity` over the same features, frame and options, without building the
 * city. For a map built one cell at a time, whose ground is one picture over
 * all cells. The same RangeErrors for the colours and a missing window.
 */
export function buildCityGroundTint(
  features: Iterable<OsmFeature>,
  ground: Pick<CityGround, "frame">,
  options: Pick<CityOptions, "colours" | "looks" | keyof GroundPaintOptions>,
): GroundTint {
  const looks = cityLooks(options);
  const colours = cityColours(options, looks);
  if (options.window === undefined) {
    throw new RangeError("a ground tint needs a window (the fetched bbox)");
  }
  return groundTintOf([...features], ground, options, colours, looks);
}

/** The city with its painted land use when that was asked for. */
function withGroundTint<T extends object>(
  city: T,
  wanted: boolean | undefined,
  paint: () => GroundTint,
): T & { readonly groundTint?: GroundTint } {
  return wanted === true ? { ...city, groundTint: paint() } : city;
}

/** The volumes to draw: all of them, the same array, when nothing is skipped. */
function withoutSkipped<T extends { readonly feature: OsmFeatureKey }>(
  volumes: readonly T[],
  skip: CityOptions["skip"],
): readonly T[] {
  if (skip === undefined) return volumes;
  return volumes.filter((volume) => !skip(volume.feature));
}

/** The scheme `colors` is painted in: look 0, `colours`, or the default. */
function cityColours(
  options: CityOptions,
  looks: readonly CityColourScheme[] | undefined,
): CityColourScheme {
  if (looks?.[0] !== undefined) return looks[0];
  return options.colours === undefined
    ? DEFAULT_CITY_COLOUR_SCHEME
    : validateCityColourScheme(options.colours);
}

/** The tree builders' `lookPalettes` option, or nothing without looks. */
function treeLookOptions(looks: readonly CityColourScheme[] | undefined): {
  readonly lookPalettes?: readonly CityColourScheme["trees"][];
} {
  return looks === undefined ? {} : { lookPalettes: looks.map((l) => l.trees) };
}

/** The colour of a fountain's water, or undefined for any other barrier. */
function waterOf(
  barrier: BarrierVolume,
  scheme: CityColourScheme,
): number | undefined {
  return barrier.water === undefined ? undefined : scheme.landUse.get("water");
}

/** A drawn building's or barrier's paint per look, for `chunkMeshes`. */
function buildingLooks<R>(
  item: {
    readonly looks?: readonly {
      readonly wall: number;
      readonly roof?: number | undefined;
    }[];
    readonly roofVertexRanges: R;
  },
  roofPaint: (roof: number | undefined, ranges: R) => LookPaint["roof"],
): LookPaint[] {
  return (item.looks ?? []).map((look) => ({
    colour: look.wall,
    roof: roofPaint(look.roof, item.roofVertexRanges),
  }));
}

/**
 * The validated `looks` of the options, or undefined without any. Each look
 * is validated and named by its index in the error; `colours`, when given
 * too, must be `looks[0]` itself, since look 0 is what `colors` is painted
 * in.
 */
function cityLooks(
  options: CityOptions,
): readonly CityColourScheme[] | undefined {
  const looks: unknown = options.looks;
  if (looks === undefined) return undefined;
  if (!Array.isArray(looks) || looks.length === 0) {
    throw new RangeError("looks must be a non-empty array of colour schemes");
  }
  if (looks.length > MAX_CITY_LOOKS) {
    throw new RangeError(
      `looks has ${looks.length} colour schemes, at most ${MAX_CITY_LOOKS}`,
    );
  }
  const valid = looks.map((look: unknown, i) => {
    try {
      return validateCityColourScheme(look);
    } catch (error) {
      throw new RangeError(
        `looks[${i}]: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  });
  if (options.colours !== undefined && options.colours !== looks[0]) {
    throw new RangeError(
      "colours and looks[0] differ: pass looks alone, or colours as looks[0]",
    );
  }
  return valid;
}

/** The options of the paint itself, beside its colours. */
type GroundPaintOptions = Pick<
  CityOptions,
  "window" | "parcels" | "builtUpGround" | "denseTown" | "shore"
>;

/** The land use painted over the window in the colours of the scheme. */
function groundTintOf(
  all: readonly OsmFeature[],
  ground: Pick<CityGround, "frame">,
  options: GroundPaintOptions,
  colours: CityColourScheme,
  looks: readonly CityColourScheme[] | undefined,
): GroundTint {
  return buildGroundTint(all, {
    frame: ground.frame,
    window: options.window,
    ...(options.parcels === undefined ? {} : { parcels: options.parcels }),
    ...(options.builtUpGround === undefined
      ? {}
      : { builtUpGround: options.builtUpGround }),
    ...(options.denseTown === undefined
      ? {}
      : { denseTown: options.denseTown }),
    ...(options.shore === undefined ? {} : { shore: options.shore }),
    ...tintLook(colours),
    ...(looks === undefined ? {} : { looks: looks.map(tintLook) }),
  });
}

/** The colours of a scheme the ground tint reads. */
function tintLook(scheme: CityColourScheme): GroundTintLook {
  return {
    ground: scheme.ground,
    landUse: scheme.landUse,
    fieldTones: scheme.fieldTones,
    meadowTones: scheme.meadowTones,
    fieldBoundary: scheme.fieldBoundary,
  };
}

/**
 * The street furniture of the kinds asked for, within the window and
 * `withinM` (`buildStreetFurniture`).
 */
function cityFurniture(
  all: readonly OsmFeature[],
  ground: CityGround,
  options: CityOptions,
  inside: (p: EnuPoint) => boolean,
): FurniturePlacement[] {
  return buildStreetFurniture(all, {
    ...ground,
    window: options.window,
    ...(options.furniture === undefined ? {} : { kinds: options.furniture }),
  }).filter((f) => inside(f.position));
}

/** The tallest `totalHeightM` per building key (a part: its outline's). */
function tallestVolumeByKey(
  volumes: readonly BuildingVolume[],
): Map<string, number> {
  const tallest = new Map<string, number>();
  for (const volume of volumes) {
    const k = volume.parentFeature ?? volume.feature;
    const h = volume.heights.totalHeightM;
    tallest.set(k, Math.max(h, tallest.get(k) ?? h));
  }
  return tallest;
}

/** One coloured piece is the exception it was mapped as; two can be a rule. */
const MIN_COLOURED_PIECES = 2;

/**
 * The `building:colour` of each building that has pieces without one: its own,
 * else that of the outline it is nested in, else the one half or more of its
 * coloured pieces share. A building where none of these answers is left out.
 */
function buildingColourTags(
  volumes: readonly BuildingVolume[],
  tagsByKey: ReadonlyMap<OsmFeatureKey, OsmTags>,
): Map<OsmFeatureKey, string> {
  const colourTag = (key: OsmFeatureKey | undefined): string | undefined =>
    key === undefined ? undefined : tagsByKey.get(key)?.["building:colour"];
  const answer = new Map<OsmFeatureKey, string>();
  const pieces = new Map<OsmFeatureKey, string[]>();
  for (const { feature, parentFeature, enclosingFeature } of volumes) {
    const building = parentFeature ?? feature;
    const known = colourTag(building) ?? colourTag(enclosingFeature);
    const own = colourTag(feature);
    if (known !== undefined) answer.set(building, known);
    else if (own !== undefined) {
      const list = pieces.get(building);
      if (list === undefined) pieces.set(building, [own]);
      else list.push(own);
    }
  }
  for (const [building, colours] of pieces) {
    const shared = sharedColour(colours);
    if (shared !== undefined) answer.set(building, shared);
  }
  return answer;
}

/** The colour half or more of the coloured pieces share, if they are enough. */
function sharedColour(colours: readonly string[]): string | undefined {
  if (colours.length < MIN_COLOURED_PIECES) return undefined;
  const common = mostCommon(colours);
  return 2 * common.count >= colours.length ? common.value : undefined;
}

/** The value found most often; of two found as often, the first in order. */
function mostCommon(values: readonly string[]): {
  readonly value: string;
  readonly count: number;
} {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const [value, count] = [...counts].reduce((a, b) =>
    b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a,
  );
  return { value, count };
}

/**
 * True when the ladder drew a sloped roof on some polygon of the volume: the
 * clay and slate tones go on what is drawn, so a pitched tag the ladder had to
 * draw as a flat lid ("flat" cap, "prism") takes the flat greys. A volume
 * without polygons reads as flat.
 */
function drawsPitchedRoof(volume: BuildingVolume): boolean {
  return volume.roofMethods.some((m) => m !== "flat" && m !== "prism");
}

/**
 * `buildRoads`'s options for `CityOptions.roads`, or undefined when no roads
 * are asked for. Only the road look's own keys are taken from an object, so a
 * caller's object carries nothing else (a `frame`, say) into the builder.
 */
function roadBuildOptions(
  roads: CityOptions["roads"],
  ground: CityGround,
): (BuildRoadsOptions & CityGround) | undefined {
  // null arrives from JSON-shaped options and means "no roads", as false does.
  if (roads === undefined || roads === null || roads === false) {
    return undefined;
  }
  if (roads === true) return ground;
  const { mitreLimit, rankStepM } = roads;
  return {
    ...ground,
    ...(mitreLimit === undefined ? {} : { mitreLimit }),
    ...(rankStepM === undefined ? {} : { rankStepM }),
  };
}

/** Whether the road options ask for a part that is drawn by default. */
function roadPartOn(
  roads: CityOptions["roads"],
  part: "markings" | "tracks",
): boolean {
  return !(typeof roads === "object" && roads?.[part] === false);
}

/** Whether the road options ask for the pavements, which are off by default. */
const pavementsOn = (roads: CityOptions["roads"]): boolean =>
  typeof roads === "object" && roads?.pavements === true;

/** The ground of the tracks that are on no bridge, to be asked under one. */
const tracksOnLand = (
  tracks: readonly RailTrackPart[],
  bridges: ReadonlySet<OsmFeatureKey>,
  isAsked: boolean,
): RoadGround =>
  roadGroundIndex(
    tracks
      .filter(
        ({ part, feature }) =>
          isAsked && part === "rails" && !bridges.has(feature),
      )
      .map(({ covers }) => ({ mesh: covers(), liftM: 0 })),
  );

interface CityRoads {
  readonly roads: MeshChunk[];
  readonly roadCount: number;
  readonly waterPillars: readonly WaterPillar[];
  readonly zebraStripeCount: number;
  readonly pedestrianAreaCount: number;
  readonly trackCount: number;
}

const NO_ROADS: CityRoads = {
  roads: [],
  roadCount: 0,
  waterPillars: [],
  zebraStripeCount: 0,
  pedestrianAreaCount: 0,
  trackCount: 0,
};

/**
 * The roads of a city, within its window, merged per chunk with a colour
 * per vertex (class and surface, `roadColour`), and with `markings` the
 * pedestrian areas (their class colour) and zebra stripes (the scheme's
 * `markings`), and with `tracks` the railway tracks, in the same chunks: one
 * draw.
 */
function cityRoads(
  all: readonly OsmFeature[],
  ground: BuildRoadsOptions & CityGround,
  context: {
    readonly inside: (p: EnuPoint) => boolean;
    readonly skipped: (key: OsmFeatureKey) => boolean;
    readonly tagsByKey: ReadonlyMap<string, OsmFeature["tags"]>;
    readonly colours: CityColourScheme;
    readonly looks: readonly CityColourScheme[] | undefined;
    readonly window: Bbox;
    readonly markings: boolean;
    readonly tracks: boolean;
    readonly glow: boolean;
    readonly pavements: boolean;
    readonly streets: readonly OsmFeature[];
  },
): CityRoads {
  const { inside, skipped, tagsByKey, colours, looks } = context;
  const kept = <
    T extends { readonly feature: OsmFeatureKey; readonly mesh: MeshData },
  >(
    items: T[],
  ): T[] =>
    items.filter(
      (item) => !skipped(item.feature) && inside(meshCentroidEnu(item.mesh)),
    );
  // Skipped roads included: what lies on a road takes its height from it,
  // whoever draws the road.
  const allRibbons = buildRoads(all, ground);
  const bridges = new Set(
    all
      .filter(
        (f) =>
          isBridgeWay(f) ||
          ((isRoad(f) || isRailTrack(f)) &&
            ground.heightFor?.(f) !== undefined &&
            // A RAMP IS LAND: a bridge leaves the way on it free.
            ground.wallsFor?.(f) === undefined),
      )
      .map(featureKey),
  );
  const ribbons = kept(allRibbons);
  const rankStepM = ground.rankStepM ?? ROAD_RANK_STEP_M;
  const onRoads = roadsGround(allRibbons, ground, bridges, context);
  const areas = context.markings
    ? kept(
        buildPedestrianAreas(all, {
          ...ground,
          ...(onRoads === undefined ? {} : { groundHeightM: onRoads.under }),
          window: context.window,
          liftM: pedestrianAreaLiftM(rankStepM),
        }),
      )
    : [];
  const tracksOf = (
    from: readonly OsmFeature[],
    roads?: BuildRailTracksOptions["roadHeightsAt"],
  ): RailTrackPart[] =>
    context.tracks
      ? buildRailTracks(from, {
          ...ground,
          ...(roads && { roadHeightsAt: roads }),
        })
      : [];
  const allTracks = tracksOf(all, onRoads?.heightsAt);
  const beyond = context.streets.filter(
    (f) =>
      ground.heightFor?.(f) === undefined || ground.wallsFor?.(f) !== undefined,
  );
  const isLanding = landingsOf([...all, ...beyond], bridges, ground.frame);
  const streetsBeyond = roadGroundIndex(buildRoads(beyond, ground));
  // ALSO FOR AN OUTLINE whose ways are all in other cells.
  const onTracks = tracksOnLand(
    [...allTracks, ...tracksOf(beyond)],
    bridges,
    ground.heightFor !== undefined,
  );
  const surfaces =
    onRoads === undefined
      ? []
      : kept([
          ...buildBridgeSurfaces(all, ground),
          ...buildPedestrianAreas(all, {
            ...ground,
            window: context.window,
            // UNDER the surfaces the ways bring, where a bridge has both.
            liftM: -2 * SURFACE_DROP_M,
            isArea: (feature) =>
              isBridgeOutline(feature) &&
              ground.heightFor?.(feature) !== undefined,
          }),
        ]).map(({ mesh }) =>
          bridgePlate(
            mesh,
            [onRoads.onLand, streetsBeyond, onTracks],
            isLanding,
          ),
        );
  const pillars = kept(buildBridgePillars(all, ground, context.streets));
  const walls = [...kept(buildRampWalls(all, ground)), ...pillars].map(
    ({ mesh }) => mesh,
  );
  const mouths = kept(
    buildTunnelMouths(all, ground, context.streets).map((one) => ({
      ...one,
      mesh: one.dark,
    })),
  );
  const zebras = context.markings
    ? kept(
        buildRoadMarkings(all, {
          ...ground,
          ...(onRoads === undefined ? {} : { groundHeightM: onRoads.over }),
          liftM: roadMarkingLiftM(rankStepM),
        }),
      )
    : [];
  const tracks = kept(allTracks);
  const pavements = context.pavements
    ? kept(
        buildPavements(all, {
          ...ground,
          window: context.window,
          isCarried: (f) => ground.heightFor?.(f) !== undefined,
          liftM: pavementLiftM(rankStepM),
        }),
      )
    : [];
  // One colour per item and look; look 0 is `colours`.
  const painted = [
    ...[...ribbons, ...areas].map((item) => {
      const tags = tagsByKey.get(item.feature) ?? {};
      return {
        mesh: item.mesh,
        colourIn: (scheme: CityColourScheme) => roadColour(tags, scheme),
        glow: streetGlow(tags),
      };
    }),
    // ONE COLOUR for the whole bridge, whichever way brings a piece.
    ...[...surfaces, ...walls].map((mesh) => ({
      mesh,
      colourIn: (scheme: CityColourScheme) => roadColour({}, scheme),
      glow: 0,
    })),
    ...mouths.flatMap(({ frame, dark }) => [
      {
        mesh: frame,
        colourIn: (scheme: CityColourScheme) => roadColour({}, scheme),
        glow: 0,
      },
      { mesh: dark, colourIn: () => TUNNEL_DARK_RGB, glow: 0 },
    ]),
    ...pavements.map(({ mesh, feature }) => ({
      mesh,
      colourIn: (scheme: CityColourScheme) => scheme.sidewalk,
      // The street's lamps stand on it.
      glow: streetGlow(tagsByKey.get(feature) ?? {}),
    })),
    ...zebras.map((zebra) => ({
      mesh: zebra.mesh,
      colourIn: (scheme: CityColourScheme) => scheme.markings,
      // Its road's: paint that glows less would read as a gap in it, and on
      // an unlit road it has no light to throw back. On two roads the darker's.
      glow:
        zebra.roads.length === 0
          ? 0
          : Math.min(
              ...zebra.roads.map((key) => streetGlow(tagsByKey.get(key) ?? {})),
            ),
    })),
    ...tracks.map(({ mesh, part }) => ({
      mesh,
      colourIn: (scheme: CityColourScheme) =>
        part === "bed" ? scheme.trackBed : scheme.trackRail,
      glow: 0,
    })),
  ];
  return {
    roads: chunkMeshes(
      painted,
      (item) => item.mesh,
      (item) => meshCentroidEnu(item.mesh),
      undefined,
      (item) => item.colourIn(colours),
      undefined,
      undefined,
      looks === undefined
        ? undefined
        : (item) => looks.map((scheme) => ({ colour: item.colourIn(scheme) })),
      glowIf(context.glow),
    ),
    roadCount: ribbons.length,
    waterPillars: pillars.flatMap(({ inWater }) => inWater),
    zebraStripeCount: zebras.reduce((sum, z) => sum + z.stripeCount, 0),
    pedestrianAreaCount: areas.length,
    trackCount: tracks.filter(({ part }) => part === "rails").length,
  };
}

/** Reads an item's glow, or nothing where the chunks carry none. */
const glowIf = (on: boolean) =>
  on ? (item: { readonly glow: number }) => item.glow : undefined;

/** The least a bridge's surface is over a street it covers, metres. */
const HEADROOM_M = 2;

/**
 * Streets are looked for this close under it: the narrowest is 2 m wide, but
 * for a path that is tagged narrower.
 */
const LOOK_STEP_M = 2;

/**
 * Whether a point is where a road leads onto a bridge: within half its width,
 * and one look more, of the node it shares with that, or of the stretch
 * between two such nodes of one bridge. There it is no street under the
 * bridge, though the land beside its middle can be lower than that.
 */
function landingsOf(
  all: readonly OsmFeature[],
  bridges: ReadonlySet<OsmFeatureKey>,
  frame: EnuFrame,
): (p: EnuPoint) => boolean {
  const ways = all.filter((f) => f.type === "way");
  const isCarried = nodesAmong(ways.filter((f) => bridges.has(featureKey(f))));
  const landings: { readonly line: DeckLine; readonly reach: number }[] = [];
  for (const road of ways) {
    const isTrack = isRailTrack(road);
    if (!(isTrack || isRoad(road)) || bridges.has(featureKey(road))) continue;
    const at = road.geometry.flatMap((node, i) => (isCarried(node) ? [i] : []));
    const widthM = isRoad(road) ? roadWidthM(road.tags) : TRACK_WIDTH_M;
    const reach = widthM / 2 + LOOK_STEP_M;
    at.forEach((from, k) => {
      const points = road.geometry
        .slice(from, (at[k + 1] ?? from) + 1)
        .map((node) => frame.toEnu(node));
      const length = segmentsOf(points).reduce(
        (sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y),
        0,
      );
      // FARTHER APART they are the two ends of a street that passes under.
      const line = length > BRIDGE_REACH_M ? points.slice(0, 1) : points;
      landings.push({ line: lineThrough(line), reach });
    });
  }
  return (p) =>
    landings.some(
      ({ line, reach }) => nearestOn([line], p, reach) !== undefined,
    );
}

/** A line, or one point, to look for the nearest point of. */
function lineThrough(line: readonly EnuPoint[]): DeckLine {
  const points = line.map((p) => ({ p, height: 0, isJoint: false }));
  const [first] = points;
  const segments = segmentsOf(points);
  return {
    segments: segments.length > 0 ? segments : [[first!, first!]],
    box: boxOf(line),
  };
}

/**
 * A bridge's surface with an underside, open over every street it has no
 * headroom for: there the ground's heights say nothing of the bridge, and it
 * would lie on the street.
 */
function bridgePlate(
  mesh: MeshData,
  streets: readonly RoadGround[],
  isLanding: (p: EnuPoint) => boolean,
): MeshData {
  const { positions, indices } = mesh;
  const cornerOf = (i: number) => ({
    x: positions[3 * i]!,
    height: positions[3 * i + 1]!,
    y: -positions[3 * i + 2]!,
  });
  /** Looks at the triangle on a lattice along its two edges at `a`. */
  const isClear = (a: number, b: number, c: number): boolean => {
    const [p, q, r] = [cornerOf(a), cornerOf(b), cornerOf(c)];
    const [low, high] = [Math.min, Math.max].map((of) => ({
      x: of(p.x, q.x, r.x),
      y: of(p.y, q.y, r.y),
      height: of(p.height, q.height, r.height),
    })) as [typeof p, typeof p];
    // MOST OF A BRIDGE lies over no street, or far over it.
    const near = streets.flatMap(
      (street) =>
        street.highestIn({ ...low, height: low.height - HEADROOM_M }, high) ??
        [],
    );
    if (near.length === 0) return true;
    const [m, n] = [q, r].map((to) =>
      Math.max(1, Math.ceil(Math.hypot(to.x - p.x, to.y - p.y) / LOOK_STEP_M)),
    ) as [number, number];
    for (let i = 0; i <= m; i += 1) {
      for (let j = 0; j / n <= 1 - i / m + 1e-9; j += 1) {
        const [v, w] = [i / m, j / n];
        const at = (axis: "x" | "y" | "height") =>
          p[axis] + v * (q[axis] - p[axis]) + w * (r[axis] - p[axis]);
        const here = { x: at("x"), y: at("y") };
        for (const streetAt of near) {
          // NOT A ROAD OVER IT: one along the bank crosses the bridge's end.
          const room = at("height") - (streetAt(here) ?? Infinity);
          if (room > 0 && room < HEADROOM_M && !isLanding(here)) return false;
        }
      }
    }
    return true;
  };
  const both: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    if (isClear(a, b, c)) both.push(a, b, c, a, c, b);
  }
  return {
    ...mesh,
    indices: Uint32Array.from(both),
    triangleCount: both.length / 3,
  };
}

/**
 * The ground for what lies on the roads (`over`, the paint) and under them
 * (`under`, the squares): the road's own chord where a ribbon covers the
 * point, the ground elsewhere. Undefined on flat ground, where the two agree.
 * A square takes the lower of the road and the ground, so it neither buries
 * a road nor floats over the ground beside it. The paint takes a road before
 * a bridge over it: a zebra under a bridge stays on its road.
 */
function roadsGround(
  ribbons: readonly RoadRibbon[],
  ground: BuildRoadsOptions,
  bridges: ReadonlySet<OsmFeatureKey>,
  asking: { readonly markings: boolean; readonly tracks: boolean },
):
  | {
      readonly over: (position: LatLng) => number;
      readonly under: (position: LatLng) => number;
      /** The roads a track can lie in: those on bridges only for one of these. */
      readonly heightsAt: (
        p: EnuPoint,
        track: OsmFeatureKey,
      ) => readonly number[];
      /** The roads that are on no bridge. */
      readonly onLand: RoadGround;
    }
  | undefined {
  const sample = ground.groundHeightM;
  // ALSO FOR AN OUTLINE whose ways are all in other cells.
  const isAsked =
    asking.markings || asking.tracks || ground.heightFor !== undefined;
  if (sample === undefined || !isAsked) return undefined;
  const index = roadGroundIndex(ribbons);
  const onLand =
    bridges.size === 0
      ? index
      : roadGroundIndex(ribbons.filter((r) => !bridges.has(r.feature)));
  const onBridges = roadGroundIndex(
    ribbons.filter((r) => bridges.has(r.feature)),
  );
  return {
    over: (position) => {
      const p = ground.frame.toEnu(position);
      return onLand.highestAt(p) ?? index.highestAt(p) ?? sample(position);
    },
    under: (position) => {
      const here = sample(position);
      const road = index.lowestAt(ground.frame.toEnu(position));
      return road !== undefined && !(here <= road) ? road : here;
    },
    heightsAt: (p, track) =>
      (bridges.has(track) ? onBridges : onLand).heightsAt(p),
    onLand,
  };
}

/**
 * The volumes whose BUILDING is inside the window (2026-11-07).
 *
 * Decided per building, not per volume: the parts of one outline share one
 * verdict, taken at the mean of their mesh centroids. Per volume, a modelled
 * building on the window's edge kept some parts and lost others, which drew
 * half a cathedral at the globe city's rim. A building is its outline key, or
 * its own key when it has no parent.
 */
function withinWindow(
  volumes: readonly BuildingVolume[],
  inside: (p: EnuPoint) => boolean,
): BuildingVolume[] {
  const sums = new Map<string, { x: number; y: number; n: number }>();
  for (const volume of volumes) {
    const key = volume.parentFeature ?? volume.feature;
    const c = meshCentroidEnu(volume.mesh);
    const sum = sums.get(key) ?? { x: 0, y: 0, n: 0 };
    sum.x += c.x;
    sum.y += c.y;
    sum.n += 1;
    sums.set(key, sum);
  }
  const kept = new Set<string>();
  for (const [key, sum] of sums) {
    if (inside({ x: sum.x / sum.n, y: sum.y / sum.n })) kept.add(key);
  }
  return volumes.filter((v) => kept.has(v.parentFeature ?? v.feature));
}
