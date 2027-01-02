/**
 * Decides which map cell of the city is built next, builds it, and says how
 * many the page still has to ask for.
 *
 * ONE CELL PER CALL, AND EACH CALL IN STEPS, so the worker can answer something
 * else in between. What is due is read off the keys
 * of the parts the page draws, so a reply that was dropped on the way, a
 * changed file, better heights and another colour scheme all need no
 * bookkeeping of their own: the key differs, and the cell is owed again.
 *
 * @see city-builder.ts.md
 */

import {
  bridgeWaysBeyond,
  buildCityGroundTint,
  featureKey,
  mergeTiles,
  streetsBeyond,
  streetsOf,
  waysAtBridges,
  type CityGround,
  type GroundTint,
  type HeightfieldData,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
  type OsmTileResult,
  type Steps,
  type WaterPillar,
} from "osm-h3";

import {
  fetchedWindow,
  tileBounds,
  touches,
  type Bounds,
} from "../fetch-extent.js";
import { NO_CITY_DETAIL, type CityDetail } from "../city-detail.js";
import type { LookChoice } from "../look-choice.js";
import { buildArea, type BuildArea } from "./build-window.js";
import {
  cellUnder,
  cityCells,
  planOrder,
  ringFlower,
  userFirst,
} from "./cell-order.js";
import { buildCityNear } from "./city-near.js";
import { buildCityWater, type CityWaterJob } from "./city-water.js";
import { demoCityOptions, type DemoCityChoices } from "./city-options.js";
import { cityPartSteps, type CityPartJob } from "./city-part.js";
import { knowsBetter } from "./edge-markers.js";
import { openSquares, roadsOver } from "./open-squares.js";
import type {
  CityPlacement,
  CityBuildFailure,
  CityPart,
  CityUpdate,
  DrawnCityKeys,
  DrawnHeights,
} from "./protocol.js";

/** What a request says about the city it wants to see. */
export interface CityRequest {
  /** Where the user is. */
  readonly position: LatLng;
  /** Where the scene's frame is anchored. */
  readonly frameOrigin: LatLng;
  readonly scheme: LookChoice;
  readonly inventedRoofs: boolean;
  readonly markings: boolean;
  /** False where no ground plane is drawn. */
  readonly groundTint: boolean;
  /** Whether the page draws the exact water. */
  readonly water?: boolean;
  /** The ground of towns and what is drawn near the camera; absent is none. */
  readonly detail?: CityDetail;
  /** The asked softening of mapped colours; absent keeps the scheme's. */
  readonly tagSoftening?: number | undefined;
  /** Whether to build what is lit at night; absent builds none of it. */
  readonly nightStreets?: boolean | undefined;
  /** The builds the page draws; absent when it draws none. */
  readonly drawn?: DrawnCityKeys | undefined;
}

/** Where the builder reads the world from. */
export interface CitySources {
  /**
   * True while a full pass runs. It plans the city itself, and while it
   * fetches, a cell the user walked into is in neither the ring nor the
   * index: a plan made then would take its place in the order away.
   */
  updating(): boolean;
  /** The cells whose data is held, in any order. */
  held(): Iterable<string>;
  /** A held cell's data as it was fetched. */
  resultOf(cell: string): OsmTileResult | undefined;
  /** Moves with every replacement of the height grid by different heights. */
  gridStamp(): number;
  /** The water in that grid, which the held cells' own data levels. */
  readonly water: GroundWater;
  /**
   * Whether every neighbour is held or given up, so that nothing more comes for
   * this place. Absent: always.
   */
  readonly complete?: () => boolean;
  /** The levelled heights; undefined is flat ground. */
  heightGrid(): HeightfieldData | undefined;
  /** How far measured heights reach from the ground's centre, metres. */
  groundReachM(): number;
  /** What coordinates and heights built now at this origin mean. */
  placement(frameOrigin: LatLng): CityPlacement;
  /** The frame at an origin, with the held heights. */
  ground(frameOrigin: LatLng): CityGround;
  /** Replaced by tests that need a build to fail. */
  readonly build?: typeof cityPartSteps;
  readonly paint?: typeof buildCityGroundTint;
  readonly fillWater?: typeof buildCityWater;
  readonly buildNear?: typeof buildCityNear;
  /**
   * Starts a step's clock and returns what stops it (`worker-times.ts`): a
   * step that fails is never stopped. Absent times none.
   */
  readonly timed?: (step: "cell" | "paint" | "water" | "near") => () => void;
}

/** What the builder needs of the ground's water (`ground-level.ts`). */
export interface GroundWater {
  /** Levels what the held cells have brought since the last call. */
  relevel(): void;
  /** Moves when water changes a height in or right beside this cell. */
  stampOf(cell: string): number;
  /** The heights for a page at this place; undefined when they are another's. */
  heightsFor(position: LatLng): DrawnHeights | undefined;
}

export interface CityBuilder {
  /**
   * What a full pass can say of the city before it builds anything: its cells,
   * how many are owed, and the heights they stand on. A refresh starts here,
   * so what failed before is tried again.
   */
  look(request: CityRequest): CityUpdate;
  /**
   * For a full pass: builds the cell under the user when it is due.
   *
   * IN STEPS, like `forNextCell`, and only one of all of them at a time: a
   * caller that rests between two steps drops the build when it takes up
   * another request.
   *
   * With `ahead` the houses of that cell are given to it as soon as they
   * stand, in a part of their own, when the page draws nothing of the cell. The
   * part of the reply then lacks them (`CityPart.housesAhead`).
   */
  forUpdate(
    request: CityRequest,
    ahead?: (city: CityUpdate) => void,
  ): Steps<CityUpdate>;
  /**
   * Builds the next owed cell, the user's first, then the nearest. Undefined
   * while a full pass runs.
   */
  forNextCell(request: CityRequest): Steps<CityUpdate | undefined>;
}

interface Features {
  readonly version: string;
  readonly byKey: ReadonlyMap<string, OsmFeature>;
  /** The squares that the cell's own data cannot place (`open-squares.ts`). */
  readonly open: ReadonlyMap<string, OsmFeature>;
  /** Its bridges and the ways that meet them. */
  readonly atBridges: ReturnType<typeof waysAtBridges>;
  readonly streets: ReturnType<typeof streetsOf>;
}

/** What other cells know of one cell's bridges, and its short form for a key. */
interface CellBridges {
  readonly ways: readonly OsmFeature[];
  /** The streets under them that only others have. */
  readonly streets: readonly OsmFeature[];
  readonly stamps: readonly string[];
}

/** What a part lacks while only its houses stand. */
const NO_THINGS = {
  restIsDue: true,
  trees: [],
  furniture: [],
  plates: [],
  plateCount: 0,
  poi: [],
  roads: [],
  roadCount: 0,
} as const;

/** The key of the border squares where there are none to draw. */
const NO_SQUARES = "none";

/** The key of the open water or the details where the page wants none. */
const NOT_WANTED = "none";

/** One look at the city: its cells in order, and each one's build key. */
interface Plan {
  readonly request: CityRequest;
  /** What of the world it was made from (`worldNow`). */
  readonly world: string;
  readonly order: readonly string[];
  readonly failedCells: readonly string[];
  readonly window: Bounds;
  readonly area: BuildArea;
  /** The key each cell of `order` has to be drawn with. */
  readonly keys: ReadonlyMap<string, string>;
  /** How that key begins: all of it but what other cells know of its bridges. */
  readonly bases: ReadonlyMap<string, string>;
  readonly bridges: ReadonlyMap<string, CellBridges>;
  /** What a cell is built from, whatever the cells before it draw. */
  ownKey(cell: string): string;
  /** The key of everything that is built from all cells of `order`. */
  readonly wholeKey: string;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The library options of a request over `window`. */
const choicesOf = (request: CityRequest, window: Bounds): DemoCityChoices => ({
  window,
  scheme: request.scheme,
  groundTint: request.groundTint,
  inventedRoofs: request.inventedRoofs,
  markings: request.markings,
  water: request.water === true,
  ...(request.detail === undefined ? {} : { detail: request.detail }),
  tagSoftening: request.tagSoftening,
  nightStreets: request.nightStreets,
});

/** Every feature once, as the first list that has it says. */
function firstOfEach(lists: Iterable<Iterable<OsmFeature>>): OsmFeature[] {
  const byKey = new Map<string, OsmFeature>();
  for (const list of lists) {
    for (const feature of list) {
      const key = featureKey(feature);
      if (!byKey.has(key)) byKey.set(key, feature);
    }
  }
  return [...byKey.values()];
}

/** What of a line decides how a deck lies, short: its course and these tags. */
function lineStamp(feature: OsmFeature): string {
  // AN OUTLINE can be a relation; a node is never one of these.
  const line =
    feature.type === "way"
      ? feature.geometry
      : feature.type === "relation"
        ? feature.members.flatMap(({ geometry }) => geometry ?? [])
        : [];
  // MIXED, not added up: in a sum a move north can cancel one west.
  const mix = (hash: number, degrees: number): number =>
    Math.imul(hash ^ Math.round(degrees * 1e7), 16_777_619);
  const course = line.reduce(
    (hash, { lat, lng }) => mix(mix(hash, lat), lng),
    0,
  );
  const { highway, railway, bridge, layer, area } = feature.tags;
  const { width, lanes, gauge } = feature.tags;
  return JSON.stringify([
    featureKey(feature),
    course,
    [highway, railway, bridge, layer, area, width, lanes, gauge],
  ]);
}

export function createCityBuilder(sources: CitySources): CityBuilder {
  const build = sources.build ?? cityPartSteps;
  const paint = sources.paint ?? buildCityGroundTint;
  const fillWater = sources.fillWater ?? buildCityWater;
  const buildNear = sources.buildNear ?? buildCityNear;
  const timed = sources.timed ?? (() => () => undefined);
  let order: readonly string[] = [];
  /**
   * Cells whose last build failed, each with what it was built from. WITHOUT
   * the earlier cells in it: a neighbour's arrival is no reason to try a
   * broken cell again.
   */
  const failed = new Map<string, string>();
  /** The paint that last failed, so it is not tried on every reply. */
  let failedPaint: string | undefined;
  /** The planned cells' features by key: both the build and `skip` read them. */
  const features = new Map<string, Features>();
  /** The border squares that last failed, for the same reason. */
  let failedSquares: string | undefined;
  /**
   * The details built from the user's cell alone (`overAllCells`). ALL of
   * them: a reply the page discards leaves an older one drawn.
   */
  const earlyKeys = new Set<string>();
  /**
   * The pillars in the water by cell, as its part was last built: the wakes lie
   * behind what is drawn, and are not worked out from the map a second time.
   */
  const pillars = new Map<string, readonly WaterPillar[]>();
  /** The water and the details that last failed, likewise. */
  const failedWhole = new Map<"water" | "near", string>();

  /** Which download a cell's data is: another one may hold other features. */
  const versionOf = (cell: string): string => {
    const result = sources.resultOf(cell);
    return `${cell}@${result?.sourceId ?? ""}@${result?.fetchedAt ?? ""}`;
  };

  const featuresOf = (cell: string): Features => {
    const version = versionOf(cell);
    const known = features.get(cell);
    if (known?.version === version) return known;
    const result = sources.resultOf(cell);
    const byKey = mergeTiles(result === undefined ? [] : [result]).features;
    const open = new Map(
      openSquares(cell, byKey.values()).map((one) => [featureKey(one), one]),
    );
    const atBridges = waysAtBridges(byKey.values());
    const streets = streetsOf(byKey.values());
    const read = { version, byKey, open, atBridges, streets };
    features.set(cell, read);
    return read;
  };

  /** What `bridgesOf` last found, and the cells and versions it is for. */
  let bridges: { of: string; byCell: ReadonlyMap<string, CellBridges> } = {
    of: "",
    byCell: new Map(),
  };

  /**
   * What the other cells of `cells` know of each one's bridges: the far bank
   * decides how a deck lies on this side. KEPT until a cell or a version
   * changes, for a plan is made on every request.
   */
  const bridgesOf = (cells: readonly string[], versions: readonly string[]) => {
    const of = JSON.stringify(versions);
    if (bridges.of !== of) {
      const all = cells.map(featuresOf);
      const beyond = bridgeWaysBeyond(all.map(({ atBridges }) => atBridges));
      const passing = streetsBeyond(all.map(({ streets }) => streets));
      const byCell = new Map(
        cells.map((cell, i) => {
          const { atBridges, byKey } = all[i]!;
          const isKnown = (key: string) => byKey.has(key);
          // ONLY WHAT THE CELL LACKS: it reads its own ways itself.
          const ways = beyond(atBridges, isKnown);
          // ALSO UNDER THE BRIDGES OF OTHERS: a street there lifts a bridge,
          // and with it the ways of this cell behind its end.
          const streets = passing([...atBridges, ...ways], isKnown);
          const stamps = [...ways, ...streets].map(lineStamp).sort();
          return [cell, { ways, streets, stamps }];
        }),
      );
      bridges = { of, byCell };
    }
    return bridges.byCell;
  };

  /** The held downloads, the heights, and whether more is on its way. */
  const worldNow = (): string =>
    JSON.stringify([
      [...sources.held()].map(versionOf).sort(),
      sources.gridStamp(),
      isComplete(),
    ]);

  const plan = (request: CityRequest): Plan => {
    const { position, frameOrigin, scheme, inventedRoofs, markings } = request;
    // BEFORE ANY KEY: the cell that just came may hold a river.
    sources.water.relevel();
    const area = buildArea(position, sources.groundReachM());
    const { clip } = area;
    const { visited, all } = cityCells(sources.held(), position, area);
    // NOT FROM THE CELLS THAT ARRIVED, or every arrival would move the window
    // and with it every cell that is built already.
    const window =
      fetchedWindow([...ringFlower(position), ...visited], clip) ?? clip;
    const inputs = [
      window,
      // ALSO THE BOX: areas are cut to it, and it can move inside a window.
      clip,
      frameOrigin,
      sources.gridStamp(),
      scheme,
      inventedRoofs,
      markings,
      request.tagSoftening,
      request.nightStreets === true,
      request.detail?.cityGround,
    ];
    const ownKey = (cell: string): string =>
      JSON.stringify([versionOf(cell), ...inputs]);
    const cells = new Set<string>();
    const failedCells: string[] = [];
    for (const cell of all) {
      if (failed.get(cell) === ownKey(cell)) failedCells.push(cell);
      else cells.add(cell);
    }
    // A PAGE THAT DRAWS NOTHING has nothing to keep a place for: at boot, and
    // after a jump, where the cell under the user must come first.
    const nothingDrawn = Object.keys(request.drawn?.parts ?? {}).length === 0;
    order = planOrder(nothingDrawn ? [] : order, cells, position);
    for (const cell of [...features.keys()]) {
      if (cells.has(cell)) continue;
      features.delete(cell);
      pillars.delete(cell);
    }
    const versions = order.map(versionOf);
    const byCell = bridgesOf(order, versions);
    const waters = order.map((cell) => sources.water.stampOf(cell));
    const bases = new Map(
      order.map((cell, i) => [
        cell,
        JSON.stringify([
          versions[i],
          versions.slice(0, i),
          // ITS OWN WATER ONLY: that of a cell farther on builds nothing anew.
          waters[i],
          ...inputs,
        ]),
      ]),
    );
    return {
      request,
      world: worldNow(),
      order,
      failedCells,
      window,
      area,
      bridges: byCell,
      ownKey,
      wholeKey: JSON.stringify([versions, waters, ...inputs]),
      bases,
      keys: new Map(
        order.map((cell) => [
          cell,
          // A BRIDGE SETTLES when its far bank arrives, whoever drew first.
          bases.get(cell)! + JSON.stringify(byCell.get(cell)!.stamps),
        ]),
      ),
    };
  };

  const isComplete = (): boolean => sources.complete?.() !== false;

  /**
   * The cells the page has to ask for, `built` counted as drawn.
   *
   * BRIDGES LAST. A drawn cell that lacks nothing but what others know of its
   * bridges waits until no cell is missing and no neighbour is due: each
   * arrival can tell more of them, and a correction costs as much as a cell.
   */
  const owedCells = (planned: Plan, built?: string): string[] => {
    const drawnKey = (cell: string) => planned.request.drawn?.parts[cell];
    const owed = planned.order.filter(
      (cell) => cell !== built && drawnKey(cell) !== planned.keys.get(cell),
    );
    const now = owed.filter(
      (cell) => drawnKey(cell)?.startsWith(planned.bases.get(cell)!) !== true,
    );
    return now.length > 0 || !isComplete() ? now : owed;
  };

  /** Builds a part from `features`, without what the two predicates name. */
  function* buildPart(
    planned: Plan,
    cell: string,
    buildKey: string,
    job: Pick<
      CityPartJob,
      "features" | "skip" | "settles" | "skipSquares" | "bridgeWays" | "streets"
    >,
    ahead?: (houses: CityPart) => void,
  ): Steps<CityPart> {
    const { request, window, area } = planned;
    // BEFORE THE FIRST STEP, together with the ground it builds on: other
    // heights can come in a rest, and their zero is not this part's.
    const made = {
      cell,
      ...sources.placement(request.frameOrigin),
      colourScheme: request.scheme,
      inventedRoofs: request.inventedRoofs,
      markings: request.markings,
    };
    // ANOTHER KEY THAN THE PART'S: houses alone are a cell that is still owed.
    const housesKey = `houses of ${buildKey}`;
    let housesAhead: string | undefined;
    const { geometry, waterPillars = [] } = yield* build({
      ...job,
      ...(ahead === undefined
        ? {}
        : {
            onHouses(houses) {
              housesAhead = housesKey;
              ahead({ ...NO_THINGS, ...made, buildKey: housesKey, ...houses });
            },
          }),
      ground: sources.ground(request.frameOrigin),
      clip: area.clip,
      // THE PAINT IS ONE PICTURE over all cells, so no part brings its own.
      choices: { ...choicesOf(request, window), groundTint: false },
    });
    pillars.set(cell, waterPillars);
    return {
      ...made,
      buildKey,
      ...(housesAhead === undefined ? {} : { housesAhead }),
      ...geometry,
    };
  }

  const buildCell = (
    planned: Plan,
    cell: string,
    ahead?: (houses: CityPart) => void,
  ): Steps<CityPart> => {
    const earlier = planned.order
      .slice(0, planned.order.indexOf(cell))
      .map((other) => ({ ...featuresOf(other), box: tileBounds(other) }));
    const { byKey, open } = featuresOf(cell);
    const box = tileBounds(cell);
    const job = {
      features: byKey.values(),
      skip: (key: OsmFeatureKey) => earlier.some((of) => of.byKey.has(key)),
      settles(key: OsmFeatureKey) {
        const feature = byKey.get(key);
        if (feature?.type !== "node") return false;
        const holding = earlier.filter((of) => of.byKey.has(key));
        const boxes = holding.map((of) => of.box);
        return knowsBetter(box, boxes, feature.position);
      },
      skipSquares: (key: OsmFeatureKey) => open.has(key),
      bridgeWays: planned.bridges.get(cell)!.ways,
      streets: planned.bridges.get(cell)!.streets,
    };
    return buildPart(planned, cell, planned.keys.get(cell)!, job, ahead);
  };

  /** The squares no cell can place alone, each as the cell that draws it has it. */
  const borderSquares = (planned: Plan) => {
    const squares = new Map<string, OsmFeature>();
    if (!planned.request.markings) return squares;
    const cells = planned.order.map(featuresOf);
    cells.forEach(({ open }, i) => {
      for (const [key, square] of open) {
        if (!cells.slice(0, i).some((earlier) => earlier.byKey.has(key))) {
          squares.set(key, square);
        }
      }
    });
    return squares;
  };

  /**
   * The border squares when the page has others, or what went wrong. NOT WHILE
   * CELLS ARE OWED, unless the page has none: they would be built again with
   * every cell, and a move would take the old ones away under the old parts.
   */
  function* squaresOf(
    planned: Plan,
    owed: number,
  ): Steps<Pick<CityUpdate, "squares" | "squaresFailed">> {
    const drawn = planned.request.drawn?.squares;
    if (owed > 0 && drawn !== undefined) return {};
    const squares = borderSquares(planned);
    const key = squares.size === 0 ? NO_SQUARES : planned.wholeKey;
    if ((drawn ?? NO_SQUARES) === key || failedSquares === key) return {};
    const roads = roadsOver(
      [...squares.values()],
      firstOfEach(planned.order.map((cell) => featuresOf(cell).byKey.values())),
    );
    try {
      const part = yield* buildPart(planned, "squares", key, {
        features: [...squares.values(), ...roads],
        skip: (feature) => !squares.has(feature),
        bridgeWays: planned.order.flatMap((c) => featuresOf(c).atBridges),
      });
      failedSquares = undefined;
      return { squares: part };
    } catch (error) {
      failedSquares = key;
      return {
        squaresFailed: `building the squares failed: ${messageOf(error)}`,
      };
    }
  }

  /** The cells of the plan, for a reply after which `owed` are left. */
  const cellsOf = (planned: Plan, owed: number) => ({
    cells: planned.order,
    // The page may have missed the reply that reported the failure.
    ...(planned.failedCells.length ? { failedCells: planned.failedCells } : {}),
    owed,
  });

  /** What a reply says of the whole city once `owed` cells are left. */
  function* wholeCity(planned: Plan, owed: number): Steps<CityUpdate> {
    yield;
    const ground = groundOf(planned);
    yield;
    const squares = yield* squaresOf(planned, owed);
    yield;
    const water = openWaterOf(planned, owed);
    yield;
    const near = nearOf(planned, owed);
    // WHAT CAME IN A REST is in no plan yet, so the page has to ask once more.
    const more = planned.world === worldNow() ? 0 : 1;
    return {
      ...cellsOf(planned, owed + more),
      ...ground,
      ...squares,
      ...water,
      ...near,
      ...heightsOf(planned),
    };
  }

  /** The heights under this city when the page has others. */
  const heightsOf = ({ request }: Plan): Pick<CityUpdate, "heights"> => {
    const heights = sources.water.heightsFor(request.position);
    return heights === undefined || heights.version === request.drawn?.heights
      ? {}
      : { heights };
  };

  /**
   * The ground the paint shows, and every held cell that reaches into it, also
   * one whose buildings failed.
   */
  const paintedGround = (planned: Plan) => {
    const { clip, holdsRing } = planned.area;
    const held = [...new Set([...planned.order, ...sources.held()])];
    const within = (box: Bounds): string[] =>
      held.filter((cell) => touches(tileBounds(cell), box));
    const ring = new Set(ringFlower(planned.request.position));
    // THE SEVEN CELLS ALONE where the ground holds them whole: the picture then
    // stays while the user walks about the cell. The visited ones would widen
    // it, and it has a fixed number of texels.
    const shown = holdsRing ? held.filter((cell) => ring.has(cell)) : held;
    const window = fetchedWindow(
      shown.filter((cell) => touches(tileBounds(cell), clip)),
      clip,
    );
    return { window: window ?? clip, reached: within(window ?? clip) };
  };

  /** The ground of the user's cell, and that cell. */
  const ownGround = ({ request, area }: Plan) => {
    const own = cellUnder(request.position);
    return {
      window: fetchedWindow([own], area.clip) ?? area.clip,
      reached: [own],
    };
  };

  /** The land-use paint when the page has another one, or what went wrong. */
  const groundOf = (
    planned: Plan,
  ): Pick<CityUpdate, "ground" | "paintFailed"> => {
    const { request } = planned;
    if (!request.groundTint) {
      const key = "none";
      return request.drawn?.ground === key
        ? {}
        : { ground: { key, frameOrigin: request.frameOrigin } };
    }
    const { window, reached } = paintedGround(planned);
    const key = JSON.stringify([
      window,
      request.frameOrigin,
      request.scheme,
      reached.map(versionOf),
      request.water === true,
      request.detail?.cityGround,
    ]);
    if (request.drawn?.ground === key || failedPaint === key) return {};
    try {
      const stop = timed("paint");
      const tint: GroundTint = paint(
        firstOfEach(
          reached.map((cell) => sources.resultOf(cell)?.features ?? []),
        ),
        sources.ground(request.frameOrigin),
        demoCityOptions(choicesOf(request, window)),
      );
      stop();
      failedPaint = undefined;
      return { ground: { key, frameOrigin: request.frameOrigin, tint } };
    } catch (error) {
      failedPaint = key;
      return {
        paintFailed: `painting the ground failed: ${messageOf(error)}`,
      };
    }
  };

  /**
   * What is built from all cells at once and drawn on the painted ground, when
   * the page has another one, or what went wrong. ONCE AT THE START AND ONCE AT
   * THE END of a load, like the squares: it is one mesh over all cells.
   *
   * With `waits` the one at the start is of the USER'S CELL ALONE, and comes
   * once that cell is on screen. What lies in the cells around it can take
   * minutes to download, one after the other. Other heights build it again, an
   * arrival does not, and it never takes the place of one over all cells.
   */
  const overAllCells = <T>(
    planned: Plan,
    owed: number,
    ask: {
      readonly step: "water" | "near";
      readonly isWanted: boolean;
      /** Not with the first cell, and over all cells only when all are there. */
      readonly waits: boolean;
      readonly drawn: string | undefined;
      /** What it hangs on beside the map and the heights. */
      readonly choices: unknown;
      readonly build: (job: CityWaterJob) => T;
    },
  ):
    | { readonly answer: CityPlacement & { key: string; built?: T } }
    | { readonly failure: string }
    | undefined => {
    const { request } = planned;
    const { step, drawn } = ask;
    const placement = sources.placement(request.frameOrigin);
    if (!ask.isWanted || !request.groundTint) {
      return (drawn ?? NOT_WANTED) === NOT_WANTED
        ? undefined
        : { answer: { key: NOT_WANTED, ...placement } };
    }
    const hasNone = drawn === undefined || drawn === NOT_WANTED;
    const isEarly = ask.waits && (owed > 0 || !isComplete());
    if (isEarly) {
      const own = cellUnder(request.position);
      // ITS DATA TOO: a refused download can leave the old part without any.
      const isShown =
        planned.order.includes(own) && request.drawn?.parts[own] !== undefined;
      if (!isShown || !(hasNone || earlyKeys.has(drawn))) return undefined;
    } else if (owed > 0 && !hasNone) {
      return undefined;
    }
    const { window, reached } = isEarly
      ? ownGround(planned)
      : paintedGround(planned);
    const key = JSON.stringify([
      window,
      request.frameOrigin,
      sources.gridStamp(),
      reached.map((cell) => [versionOf(cell), sources.water.stampOf(cell)]),
      ask.choices,
    ]);
    if (drawn === key || failedWhole.get(step) === key) return undefined;
    if (isEarly) earlyKeys.add(key);
    try {
      const stop = timed(step);
      const built = ask.build({
        features: firstOfEach(
          reached.map((cell) => sources.resultOf(cell)?.features ?? []),
        ),
        ground: sources.ground(request.frameOrigin),
        grid: sources.heightGrid(),
        window,
      });
      stop();
      failedWhole.delete(step);
      return { answer: { key, ...placement, built } };
    } catch (error) {
      failedWhole.set(step, key);
      return { failure: messageOf(error) };
    }
  };

  /** The exact water (`city-water.ts`). */
  const openWaterOf = (
    planned: Plan,
    owed: number,
  ): Pick<CityUpdate, "openWater" | "waterFailed"> => {
    const { request } = planned;
    const standing = planned.order.flatMap((cell) => pillars.get(cell) ?? []);
    const reply = overAllCells(planned, owed, {
      step: "water",
      isWanted: request.water === true,
      waits: false,
      drawn: request.drawn?.openWater,
      choices: standing.map(({ x, y }) => [Math.round(x), Math.round(y)]),
      build: (job) => fillWater({ ...job, pillars: standing }),
    });
    if (reply === undefined) return {};
    return "failure" in reply
      ? { waterFailed: `building the water failed: ${reply.failure}` }
      : { openWater: reply.answer };
  };

  /** What is seen near the camera only (`city-near.ts`). */
  const nearOf = (
    planned: Plan,
    owed: number,
  ): Pick<CityUpdate, "near" | "nearFailed"> => {
    const { request } = planned;
    const { scheme, detail = NO_CITY_DETAIL } = request;
    const reply = overAllCells(planned, owed, {
      step: "near",
      isWanted: detail.near,
      // SMALL THINGS: they do not keep the first cell's city back, and an
      // arrival does not build them all again.
      waits: true,
      drawn: request.drawn?.near,
      choices: [scheme, detail.graves, detail.laneLines],
      build: (job) => buildNear({ ...job, scheme, detail }),
    });
    if (reply === undefined) return {};
    return "failure" in reply
      ? { nearFailed: `building the details failed: ${reply.failure}` }
      : { near: reply.answer };
  };

  /** Builds `cell` of the plan, and answers for the whole city. */
  function* answer(
    planned: Plan,
    cell: string | undefined,
    ahead?: (city: CityUpdate) => void,
  ): Steps<CityUpdate> {
    const { request } = planned;
    if (cell === undefined) {
      return yield* wholeCity(planned, owedCells(planned).length);
    }
    try {
      const stop = timed("cell");
      // ONLY WHERE NOTHING IS DRAWN: an older drawing has streets and trees,
      // and would lose them for as long as this build takes.
      const isBare = request.drawn?.parts[cell] === undefined;
      const sendHouses = (houses: CityPart) =>
        ahead?.({
          ...cellsOf(planned, owedCells(planned).length),
          part: houses,
        });
      const part = yield* buildCell(
        planned,
        cell,
        ahead !== undefined && isBare ? sendHouses : undefined,
      );
      stop();
      return {
        part,
        ...(yield* wholeCity(planned, owedCells(planned, cell).length)),
      };
    } catch (error) {
      const { scheme, inventedRoofs, markings } = request;
      const failure: CityBuildFailure = {
        cell,
        message: `building the city failed: ${messageOf(error)}`,
        ...(error instanceof Error && error.stack !== undefined
          ? { stack: error.stack }
          : {}),
        failedBuild: { colourScheme: scheme, inventedRoofs, markings },
      };
      failed.set(cell, planned.ownKey(cell));
      // PLANNED AGAIN WITHOUT IT: what it would have drawn of the shared
      // ground now falls to the cells behind it.
      const without = plan(request);
      return {
        failed: failure,
        ...(yield* wholeCity(without, owedCells(without).length)),
      };
    }
  }

  const tryAllAgain = (): void => {
    failed.clear();
    failedPaint = undefined;
    failedSquares = undefined;
    failedWhole.clear();
  };

  return {
    look(request) {
      tryAllAgain();
      const planned = plan(request);
      return {
        ...cellsOf(planned, owedCells(planned).length),
        ...heightsOf(planned),
      };
    },
    *forUpdate(request, ahead) {
      tryAllAgain();
      const planned = plan(request);
      const own = cellUnder(request.position);
      return yield* answer(
        planned,
        owedCells(planned).includes(own) ? own : undefined,
        ahead,
      );
    },
    *forNextCell(request) {
      if (sources.updating()) return undefined;
      const planned = plan(request);
      return yield* answer(
        planned,
        userFirst(owedCells(planned), request.position)[0],
      );
    },
  };
}
