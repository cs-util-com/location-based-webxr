/**
 * A small made-up city cut into real map cells, with the real ring, planner
 * and page state around it: what the tests of the cell-by-cell build share.
 *
 * @see city-world-fixture.ts.md
 */

import {
  cityGround,
  enuFrameAt,
  featureKey,
  runSteps,
  TERRAIN_EXTENT_M,
  type LatLng,
  type OsmFeature,
  type OsmTileResult,
} from "osm-h3";

import { fetchedWindow, tileBounds, type Bounds } from "../fetch-extent.js";
import { applyCityUpdate, drawnKeys, EMPTY_CITY } from "../held-city.js";
import { buildArea } from "./build-window.js";
import { cellUnder, cityCells, ringFlower } from "./cell-order.js";
import {
  createCityBuilder,
  type CityRequest,
  type CitySources,
} from "./city-builder.js";
import type { buildCityPart } from "./city-part.js";
import { createRingCells, leaveBehind } from "./ring-cells.js";

type Tags = Readonly<Record<string, string>>;

/** The middle of the made-up city, well inside its cell. */
export const HOME: LatLng = { lat: 47, lng: 8 };
/** The scene's anchor, fixed: no test here walks far enough to move it. */
export const FRAME = enuFrameAt(HOME);

/** Features with ids of their own, at metres from {@link HOME}. */
export function featureMaker() {
  let id = 0;
  const at = (x: number, y: number): LatLng => FRAME.toLatLng({ x, y });
  return {
    node: (tags: Tags, x: number, y: number): OsmFeature => ({
      type: "node",
      id: ++id,
      tags,
      position: at(x, y),
    }),
    way: (
      tags: Tags,
      points: readonly (readonly [number, number])[],
    ): OsmFeature => ({
      type: "way",
      id: ++id,
      tags,
      geometry: points.map(([x, y]) => at(x, y)),
    }),
    /** A closed rectangle from its south-west corner. */
    box(tags: Tags, x: number, y: number, w: number, h: number): OsmFeature {
      return this.way(tags, [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
        [x, y],
      ]);
    },
  };
}

const pointsOf = (feature: OsmFeature): readonly LatLng[] =>
  feature.type === "node"
    ? [feature.position]
    : feature.type === "way"
      ? feature.geometry
      : feature.members.flatMap(
          (member) =>
            member.geometry ??
            (member.position === undefined ? [] : [member.position]),
        );

/** Whether the feature's own box touches the cell's, as its file has it. */
function inFile(box: Bounds, feature: OsmFeature): boolean {
  const points = pointsOf(feature);
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return (
    Math.min(...lats) <= box.north &&
    Math.max(...lats) >= box.south &&
    Math.min(...lngs) <= box.east &&
    Math.max(...lngs) >= box.west
  );
}

/** The file of `cell`: everything of `city` that reaches into its box. */
export const fileOf = (
  cell: string,
  city: readonly OsmFeature[],
  fetchedAt = 1,
): OsmTileResult => ({
  tile: cell,
  features: city.filter((feature) => inFile(tileBounds(cell), feature)),
  fetchedAt,
  sourceId: "fixture",
  schemaVersion: 1,
  skipped: [],
});

/** The keys of a file's features. */
export const keysOf = (file: OsmTileResult): Set<string> =>
  new Set(file.features.map(featureKey));

export interface CityWorldOptions {
  /** The build of a part, without rests. */
  readonly build?: typeof buildCityPart;
  readonly paint?: CitySources["paint"];
  readonly timed?: CitySources["timed"];
  readonly fillWater?: CitySources["fillWater"];
  readonly buildNear?: CitySources["buildNear"];
  /** The ground's water; absent: there is none. */
  readonly water?: CitySources["water"];
  /** Whether every neighbour is there or given up; absent: always. */
  readonly complete?: CitySources["complete"];
  /** What every request of the page says of the city's details. */
  readonly detail?: CityRequest["detail"];
  /** False as with `ring=off`. */
  readonly ring?: boolean;
}

/**
 * The worker's side (index, ring, planner) and the page's side (the held
 * city), joined by the calls the real ones exchange. Files are handed in by
 * the test.
 */
export function cityWorld({
  build,
  paint,
  timed,
  fillWater,
  buildNear,
  complete,
  detail,
  water = {
    relevel: () => undefined,
    stampOf: () => 0,
    heightsFor: () => undefined,
  },
  ring = true,
}: CityWorldOptions = {}) {
  const index = new Map<string, OsmTileResult>();
  const cells = ring ? createRingCells() : undefined;
  let position = HOME;
  let updating = false;
  let stamp = 1;
  let heightM = 0;
  let groundReachM = TERRAIN_EXTENT_M;
  let held = EMPTY_CITY;
  let scheme: CityRequest["scheme"] = "today";
  let tagSoftening: number | undefined;

  const indexed = (cell: string) => index.has(cell);
  const ground: CitySources["ground"] = (origin) => ({
    ...cityGround(enuFrameAt(origin), undefined),
    // Hills, so that a road between two points leaves the ground and what
    // lies on it or under it shows where its height came from.
    groundHeightM(at) {
      const { x, y } = FRAME.toEnu(at);
      return heightM + 8 * Math.sin(x / 40) + 5 * Math.cos(y / 30);
    },
  });
  const sources: CitySources = {
    updating: () => updating,
    held: () => [...index.keys(), ...(cells?.tiles() ?? [])],
    resultOf: (cell) => index.get(cell) ?? cells?.resultOf(cell),
    gridStamp: () => stamp,
    water,
    heightGrid: () => undefined,
    groundReachM: () => groundReachM,
    placement: (frameOrigin) => ({ frameOrigin, referenceHeightM: 0 }),
    ground,
    ...(build === undefined
      ? {}
      : {
          *build(job) {
            yield;
            return build(job);
          },
        }),
    ...(paint === undefined ? {} : { paint }),
    ...(timed === undefined ? {} : { timed }),
    ...(fillWater === undefined ? {} : { fillWater }),
    ...(buildNear === undefined ? {} : { buildNear }),
    ...(complete === undefined ? {} : { complete }),
  };
  const inSteps = createCityBuilder(sources);
  /** The builder without its rests, for the tests that are not about them. */
  const builder = {
    look: (of: CityRequest) => inSteps.look(of),
    forUpdate: (of: CityRequest) => runSteps(inSteps.forUpdate(of)),
    forNextCell: (of: CityRequest) => runSteps(inSteps.forNextCell(of)),
  };

  const request = (): CityRequest => ({
    position,
    frameOrigin: HOME,
    scheme,
    inventedRoofs: true,
    markings: true,
    groundTint: true,
    tagSoftening,
    ...(detail === undefined ? {} : { detail }),
    drawn: drawnKeys(held),
  });

  const world = {
    sources,
    /** The real ring; undefined with `ring: false`. */
    ring: cells,
    builder,
    inSteps,
    /** The build window and the drawn ground the city must be built with. */
    extent() {
      const area = buildArea(position, groundReachM);
      const { clip } = area;
      const { visited } = cityCells(sources.held(), position, area);
      const boxes = [...ringFlower(position), ...visited];
      return { clip, window: fetchedWindow(boxes, clip) ?? clip };
    },
    request,
    held: () => held,
    position: () => position,
    /** The cells the ring still waits for. */
    wanted: () => ringFlower(position).filter((c) => cells?.wants(c) === true),
    setScheme(next: CityRequest["scheme"]) {
      scheme = next;
    },
    setTagSoftening(next: number) {
      tagSoftening = next;
    },
    /** Other heights, in a new grid. */
    raiseGround(byM: number) {
      heightM += byM;
      stamp += 1;
    },
    /** The measured ground ends farther out or nearer, in a new grid. */
    endGroundAt(reachM: number) {
      groundReachM = reachM;
      stamp += 1;
    },
    /** The cells the page has to draw. */
    cells: () =>
      cityCells(sources.held(), position, buildArea(position, groundReachM))
        .all,
    /** The page threw everything away, as after a jump. */
    clearPage() {
      held = EMPTY_CITY;
    },
    /** A neighbour's data; false when nobody wants it. */
    arrive: (file: OsmTileResult): boolean => cells?.accept(file) === true,
    /** The user's cell is downloaded, and nothing is built yet. */
    index: (file: OsmTileResult) => void index.set(file.tile, file),
    /** The first half of an update: the user's place, before its data. */
    startUpdate(at: LatLng = position) {
      position = at;
      updating = true;
      leaveBehind(at, { retain: () => undefined }, cells, {
        hasTile: indexed,
        neighbourTilesFor: () => [],
      });
    },
    /** The second half: the user's cell is there, and the pass builds. */
    finishUpdate(file?: OsmTileResult, { dropped = false } = {}) {
      if (file !== undefined && !indexed(file.tile)) index.set(file.tile, file);
      cells?.follow(position, indexed);
      const reply = builder.forUpdate(request());
      updating = false;
      if (!dropped) held = applyCityUpdate(held, reply);
      return reply;
    },
    /** One more cell, as the page asks for it. */
    next({ dropped = false } = {}) {
      const reply = builder.forNextCell(request());
      if (reply !== undefined && !dropped) held = applyCityUpdate(held, reply);
      return reply;
    },
    /** Asks until nothing is owed; the cells in the order they were built. */
    settle(): string[] {
      const built: string[] = [];
      for (let i = 0; i < 40; i++) {
        const reply = world.next();
        if (reply?.part !== undefined) built.push(reply.part.cell);
        if (reply === undefined || reply.owed === 0) return built;
      }
      throw new Error("the city never settled");
    },
    /** Moves there with the files of `city`, and takes every neighbour in. */
    visit(at: LatLng, city: readonly OsmFeature[]) {
      world.startUpdate(at);
      world.finishUpdate(fileOf(cellUnder(at), city));
      for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
      world.settle();
    },
  };
  return world;
}

export type CityWorld = ReturnType<typeof cityWorld>;
