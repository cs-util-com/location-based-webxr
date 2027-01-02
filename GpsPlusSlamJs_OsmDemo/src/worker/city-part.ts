/**
 * Builds the city's geometry from map features: the library's city plus what
 * only this demo draws (areas and markers), with the counters of the status
 * line. Out of `demo-worker.ts`, which a test cannot import (it registers its
 * message listener at import time).
 *
 * @see city-part.ts.md
 */

import {
  annotatePoiHosts,
  buildAreaPlates,
  buildCitySteps,
  buildPoiMarkers,
  buildStreetLights,
  chunkMeshes,
  dropHostedDuplicates,
  featureKey,
  hostDerivedMarkers,
  meshCentroidEnu,
  poiKind,
  poiModelFor,
  runSteps,
  stablePoiScale,
  stableRotationY,
  withBridgeDecks,
  type AreaPlate,
  type BarrierVolume,
  type BuildingVolume,
  type CityBuildings,
  type CityGround,
  type CityOptions,
  type GroundTint,
  type HostCandidate,
  type OsmFeature,
  type Steps,
  type WaterPillar,
} from "osm-h3";

import type { Bounds } from "../fetch-extent.js";
import { demoCityOptions, type DemoCityChoices } from "./city-options.js";
import type { TransferableMesh } from "./protocol.js";

/** What one build reads. */
export interface CityPartJob {
  readonly features: Iterable<OsmFeature>;
  /** The frame the coordinates mean and the heights everything stands on. */
  readonly ground: CityGround;
  /** The drawn ground: areas are cut to it. */
  readonly clip: Bounds;
  readonly choices: DemoCityChoices;
  /**
   * Names what an earlier cell draws: it is left out of every buffer, list
   * and count here. It is still read, because it decides how its neighbours
   * look and which markers stand on it. Absent means everything is drawn.
   */
  readonly skip?: Skip;
  /**
   * Names those of the skipped whose surroundings this cell knows better: a
   * marker of theirs is given all the same, apart from the others.
   */
  readonly settles?: Skip;
  /**
   * Names the pedestrian squares that are built apart (`open-squares.ts`):
   * their surface is left out here, and nothing else of them.
   */
  readonly skipSquares?: Skip;
  /**
   * Ways outside `features` that belong to their bridges: read for the
   * height of a deck whose far bank another cell holds, and not drawn.
   */
  readonly bridgeWays?: readonly OsmFeature[];
  /**
   * Roads of other cells that pass under its bridges: those lie high enough
   * over them, and a low one is open there.
   */
  readonly streets?: readonly OsmFeature[];
  /**
   * Takes the houses as soon as they stand, seconds before the rest. THEY ARE
   * NOT IN THE PART THEN: whoever takes them may move their buffers away.
   */
  readonly onHouses?: (houses: Houses) => void;
}

/** The buildings of a part, and the counters that speak of them. */
export type Houses = Pick<
  TransferableMesh,
  | "buildings"
  | "volumes"
  | "parts"
  | "guessedHeights"
  | "approximateRoofs"
  | "inventedRoofCount"
  | "fallbackBuildings"
  | "barriers"
>;

type Skip = NonNullable<CityOptions["skip"]>;

/** The built geometry, and the land-use paint when it was asked for. */
export interface BuiltCityPart {
  readonly geometry: Omit<TransferableMesh, "regions">;
  readonly groundTint?: GroundTint;
  /** Where the bridges' pillars it draws stand in open water. */
  readonly waterPillars?: readonly WaterPillar[];
}

/** Builds the scene geometry of `job.features` on `job.ground`. */
export function buildCityPart(job: CityPartJob): BuiltCityPart {
  return runSteps(cityPartSteps(job));
}

/** The same in steps, so that the worker can answer a tap in between. */
export function* cityPartSteps(job: CityPartJob): Steps<BuiltCityPart> {
  const all = [...job.features];
  // ONE GROUND for the city, the areas and the markers, so what is mapped as
  // lying on a bridge lies on the deck that is drawn.
  const ground = withBridgeDecks(job.ground, [
    ...all,
    ...(job.bridgeWays ?? []),
    ...(job.streets ?? []),
  ]);
  yield;
  // THE CITY (buildings, the barriers drawn with them, trees, roads) is the
  // library's `buildCity`, so the globe draws the same one. Barriers are
  // drawn because `nav/obstacles.ts` blocks agents with them: dodging
  // geometry the viewer cannot see would look like a fault.
  const { skip, skipSquares, onHouses } = job;
  const notDrawn: Skip = (key) =>
    skip?.(key) === true || skipSquares?.(key) === true;
  const city = yield* buildCitySteps(all, ground, {
    ...demoCityOptions(job.choices),
    skip: notDrawn,
    ...(job.streets === undefined ? {} : { streets: job.streets }),
    ...(onHouses === undefined
      ? {}
      : { onBuildings: (built) => onHouses(housesOf(built)) }),
  });
  yield;
  // ONLY THE AREAS ARE CLIPPED. Ear clipping is quadratic in a ring's size
  // and an area's size is unbounded: one administrative boundary of 25 001
  // points took 2 657 ms of a 2 881 ms build. Buildings and roads are small.
  const knownPlates = buildAreaPlates(all, { ...ground, clipTo: job.clip });
  const plates =
    skip === undefined
      ? knownPlates
      : knownPlates.filter((plate) => !skip(plate.feature));
  yield;
  const markers = cityMarkers(
    all,
    ground,
    [
      ...city.knownVolumes.map(hostOfVolume),
      ...city.knownBarriers.flatMap(hostOfWall),
    ],
    knownPlates,
    job,
  );
  return {
    geometry: {
      ...housesOf(city),
      ...(onHouses === undefined ? {} : { buildings: [] }),
      trees: city.trees,
      furniture: city.furniture,
      // ALSO THOSE ANOTHER CELL HAS: the page draws each once. Left out here,
      // the lamps along a shared road would depend on which cell came first.
      ...(job.choices.nightStreets === true && {
        streetLights: buildStreetLights(all, {
          ...ground,
          window: job.choices.window,
        }),
      }),
      plates: chunkMeshes(
        plates,
        (plate) => plate.mesh,
        (plate) => meshCentroidEnu(plate.mesh),
      ),
      plateCount: plates.length,
      ...markers,
      roads: city.roads,
      roadCount: city.roadCount,
    },
    waterPillars: city.waterPillars,
    ...(city.groundTint === undefined ? {} : { groundTint: city.groundTint }),
  };
}

function housesOf(city: CityBuildings): Houses {
  const { volumes } = city;
  return {
    buildings: city.buildings,
    volumes: volumes.length,
    parts: volumes.filter((v) => v.parentFeature !== undefined).length,
    guessedHeights: volumes.filter((v) => v.heights.heightIsGuessed).length,
    // THE REAL FLAG, not a proxy: a gabled roof on an actual rectangle is
    // exact, and that is the common case.
    approximateRoofs: volumes.filter((v) => v.roofIsApproximate).length,
    inventedRoofCount: volumes.filter((v) => v.roofIsInvented).length,
    fallbackBuildings: city.fallbackBuildings,
    barriers: city.barriers.length,
  };
}

const hostOfVolume = (volume: BuildingVolume): HostCandidate => ({
  layer: "buildings",
  feature: volume.feature,
  footprint: volume.footprint,
  topM: volume.topHeightM,
});

/** A wall that is mapped as a building; it is drawn with the buildings. */
const hostOfWall = ({ feature, place }: BarrierVolume): HostCandidate[] =>
  place === undefined ? [] : [{ layer: "buildings", feature, ...place }];

/**
 * The markers, each with the buildings and areas it stands in, then one for
 * every place that exists only as geometry.
 *
 * A MARKER KNOWS THE HOSTS ANOTHER CELL DRAWS, or it would stand inside a
 * building that is on screen. Its own feature decides who draws it.
 *
 * NOTHING IS DECIDED HERE. Which layers are on is the page's business (a
 * toggle does not build anything), so this only collects the hosts and
 * `resolvePoiPlacement` picks one per draw.
 */
function cityMarkers(
  all: readonly OsmFeature[],
  ground: CityGround,
  buildings: readonly HostCandidate[],
  plates: readonly AreaPlate[],
  {
    skip = () => false,
    settles = () => false,
  }: Pick<CityPartJob, "skip" | "settles">,
): Pick<TransferableMesh, "poi" | "settledPoi"> {
  // FROM WHAT WAS BUILT, not from the features: an area cut away at the edge
  // of the drawn ground exists as a feature and is not drawn, and hiding its
  // marker for it would leave nothing at all.
  // BUILDINGS FIRST: the first enabled host wins, and a building is the more
  // specific claim about a marker on an area inside it.
  const hosts = [
    ...buildings,
    ...plates.map((plate) => ({
      layer: "plates" as const,
      feature: plate.feature,
      footprint: plate.footprint,
      // An area lies on the ground and only ever hides a marker: no top.
      topM: 0,
    })),
  ];
  const nodeMarkers = annotatePoiHosts(buildPoiMarkers(all, ground), hosts);

  // A restaurant mapped as a building and not as a point is ordinary tagging.
  // ONLY KINDS WITH A SYMBOL to float: a car park carries `amenity` like the
  // restaurant does, and an area has no marker to show for it.
  const byKey = new Map(all.map((feature) => [featureKey(feature), feature]));
  const derived = dropHostedDuplicates(
    hostDerivedMarkers(
      hosts.filter((host) => !skip(host.feature)),
      (feature) => {
        const tags = byKey.get(feature)?.tags;
        return tags === undefined ? undefined : poiKind(tags);
      },
      (kind) => poiModelFor(kind)?.symbol !== undefined,
    ),
    nodeMarkers,
  );
  const settledPoi = nodeMarkers.filter(
    ({ feature }) => skip(feature) && settles(feature),
  );
  const poi = [
    ...nodeMarkers.filter((marker) => !skip(marker.feature)),
    ...derived.map((entry) => ({
      feature: entry.feature,
      position: { x: entry.host.x, y: entry.host.y },
      groundHeightM: entry.host.topM,
      kind: entry.kind,
      label: entry.kind.slice(entry.kind.indexOf("=") + 1),
      rotationY: stableRotationY(entry.feature),
      scale: stablePoiScale(entry.feature),
      hosts: [entry.host],
    })),
  ];
  return { poi, ...(settledPoi.length === 0 ? {} : { settledPoi }) };
}
