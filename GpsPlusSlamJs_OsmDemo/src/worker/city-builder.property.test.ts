import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { featureKey, type GroundTint, type OsmFeature } from "osm-h3";

import { buildCityPart } from "./city-part.js";
import { cellUnder } from "./cell-order.js";
import {
  cityWorld,
  featureMaker,
  fileOf,
  FRAME,
  HOME,
  keysOf,
  type CityWorld,
} from "./city-world-fixture.js";
import { openSquares } from "./open-squares.js";

/**
 * The city in the end does not depend on how it came about.
 *
 * WHY THIS FILE MATTERS. Downloads arrive in any order, some are refused and
 * tried again, replies are dropped, a build fails, heights and colours change
 * half way, and the user walks on. Each of these alone has a fixed test; the
 * faults of such a scheme sit in their combinations. After any of them the
 * page must hold exactly what building the same cells directly, in the same
 * order, gives: no hole, nothing twice, nothing from before.
 */

const at = (x: number, y: number) => FRAME.toLatLng({ x, y });
/** Two places in neighbouring cells, and one in the first again. */
const PLACES = [HOME, at(2126, 1147), at(150, 300)];
/** Where the measured ground ends, without and with its outer part. */
const REACHES = [2400, 5568];

type Kind =
  | "house"
  | "parted"
  | "tree"
  | "lamp"
  | "road"
  | "park"
  | "cafe"
  | "restaurant"
  | "square";
const KINDS: Kind[] = [
  "house",
  "parted",
  "tree",
  "lamp",
  "road",
  "park",
  "cafe",
  "restaurant",
  "square",
];

/** Things on a grid of 250 m, so that none touches another. */
const cityArb = fc
  .uniqueArray(
    fc.record({
      column: fc.integer({ min: -9, max: 9 }),
      row: fc.integer({ min: -8, max: 8 }),
      kind: fc.constantFrom(...KINDS),
    }),
    {
      selector: ({ column, row }) => `${column},${row}`,
      minLength: 4,
      maxLength: 25,
    },
  )
  .map((slots) => {
    const make = featureMaker();
    return slots.flatMap(({ column, row, kind }): OsmFeature[] => {
      const [x, y] = [column * 250, row * 250];
      switch (kind) {
        case "house":
          return [make.box({ building: "house" }, x, y, 10, 12)];
        case "parted":
          return [
            make.box({ building: "yes" }, x, y, 120, 20),
            make.box({ "building:part": "yes", height: "9" }, x, y, 50, 20),
            make.box(
              { "building:part": "yes", height: "30" },
              x + 50,
              y,
              70,
              20,
            ),
          ];
        case "tree":
          return [make.node({ natural: "tree" }, x, y)];
        case "lamp":
          return [make.node({ highway: "street_lamp" }, x, y)];
        case "road":
          return [
            make.way({ highway: "residential" }, [
              [x, y],
              [x + 200, y + 30],
            ]),
          ];
        case "park":
          return [make.box({ leisure: "park" }, x, y, 80, 60)];
        case "cafe":
          return [
            make.node({ amenity: "cafe" }, x + 60, y + 5),
            make.box({ building: "yes" }, x, y, 120, 20),
          ];
        case "restaurant":
          return [
            make.box({ building: "yes", amenity: "restaurant" }, x, y, 30, 20),
          ];
        // Long enough to lie across a cell's edge, under a path that may not.
        // The path runs along a line of the square's corners (every 12 m).
        case "square":
          return [
            make.box({ highway: "pedestrian", area: "yes" }, x, y, 200, 60),
            make.way({ highway: "footway" }, [
              [Math.round((x + 190) / 12) * 12, y - 20],
              [Math.round((x + 190) / 12) * 12, y + 80],
            ]),
          ];
      }
    });
  });

function replayCity() {
  const make = featureMaker();
  return [
    make.box({ building: "house" }, 0, 0, 10, 12),
    make.box({ building: "house" }, 0, 250, 10, 12),
    make.box({ building: "house" }, 0, -250, 10, 12),
    make.box({ building: "house" }, -250, 0, 10, 12),
  ];
}

type Event =
  | { readonly kind: "arrive"; readonly which: number }
  | { readonly kind: "next"; readonly dropped: boolean }
  | { readonly kind: "pass"; readonly dropped: boolean }
  | { readonly kind: "ask during a pass" }
  | { readonly kind: "walk"; readonly to: number }
  | { readonly kind: "jump"; readonly to: number }
  | { readonly kind: "break"; readonly which: number }
  | { readonly kind: "repair" }
  | { readonly kind: "heights"; readonly byM: number }
  | { readonly kind: "reach"; readonly reachM: number }
  | { readonly kind: "colours"; readonly scheme: "today" | "painted" };

const which = fc.nat({ max: 5 });
const to = fc.nat({ max: PLACES.length - 1 });
const dropped = fc.boolean();
const eventArb: fc.Arbitrary<Event> = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constant("arrive"), which }) },
  { weight: 6, arbitrary: fc.record({ kind: fc.constant("next"), dropped }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("pass"), dropped }) },
  fc.record({ kind: fc.constant("ask during a pass" as const) }),
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("walk"), to }) },
  fc.record({ kind: fc.constant("jump"), to }),
  fc.record({ kind: fc.constant("break"), which }),
  fc.record({ kind: fc.constant("repair") }),
  fc.record({
    kind: fc.constant("heights"),
    byM: fc.integer({ min: 1, max: 9 }),
  }),
  fc.record({
    kind: fc.constant("reach"),
    reachM: fc.constantFrom(...REACHES),
  }),
  fc.record({
    kind: fc.constant("colours"),
    scheme: fc.constantFrom("today", "painted"),
  }),
);

/** Every file of a place has its own day when `disagree`. */
function play(
  city: readonly OsmFeature[],
  events: readonly Event[],
  disagree: boolean,
  /** False builds each correction of a bridge at once, not last. */
  bridgesLast = true,
) {
  let broken: string | undefined;
  const world: CityWorld = cityWorld({
    // AS IN THE APP: while a neighbour is due the user's cell keeps its houses,
    // and no event may leave those of other heights or files on the page.
    complete: () => !bridgesLast || world.wanted().length === 0,
    build(job) {
      const features = [...job.features];
      if (features.some((f) => featureKey(f) === broken)) {
        throw new Error("broken");
      }
      return buildCityPart({ ...job, features });
    },
    // The raster is the library's and slow: what it was given is compared.
    paint: (features, _ground, { window }) =>
      ({
        read: [...features].map(featureKey).sort(),
        window,
      }) as unknown as GroundTint,
  });
  let day = 0;
  const file = (cell: string) => {
    day += 1;
    // A file of another day lacks one thing, another one each time.
    const known = disagree ? city.filter((_f, i) => i % 7 !== day % 7) : city;
    return fileOf(cell, known, disagree ? day : 1);
  };
  const pass = (place = world.position(), drop = false) => {
    world.startUpdate(place);
    world.finishUpdate(file(cellUnder(place)), { dropped: drop });
  };
  const steps: { [K in Event["kind"]]: (e: Event & { kind: K }) => void } = {
    arrive(e) {
      const cell = world.wanted()[e.which];
      if (cell !== undefined) world.arrive(file(cell));
    },
    next: (e) => void world.next(e),
    pass: (e) => pass(undefined, e.dropped),
    "ask during a pass"() {
      const before = world.held();
      world.startUpdate();
      expect(world.next()).toBeUndefined();
      expect(world.held()).toBe(before);
      world.finishUpdate();
    },
    walk: (e) => pass(PLACES[e.to]),
    jump(e) {
      world.clearPage();
      pass(PLACES[e.to]);
    },
    break(e) {
      broken = city[e.which] && featureKey(city[e.which]!);
    },
    repair() {
      broken = undefined;
    },
    heights(e) {
      world.raiseGround(e.byM);
      pass();
    },
    reach(e) {
      world.endGroundAt(e.reachM);
      pass();
    },
    colours(e) {
      world.setScheme(e.scheme);
      pass();
    },
  };
  pass();
  for (const event of events) {
    const drawn = world.held().parts.map((part) => part.cell);
    (steps[event.kind] as (e: Event) => void)(event);
    if (event.kind === "jump") continue;
    // NO STAYING CELL IS EVER WITHOUT A PART, whatever happened to it.
    const staying = world.cells();
    const now = new Set(world.held().parts.map((part) => part.cell));
    expect(drawn.filter((c) => staying.has(c) && !now.has(c))).toEqual([]);
  }
  broken = undefined;
  pass();
  world.settle();
  return world;
}

/** The same cells built directly, one after the other. */
function builtDirectly(world: CityWorld) {
  const { scheme, frameOrigin, inventedRoofs, markings } = world.request();
  const files = world.held().cells.map((cell) => world.sources.resultOf(cell)!);
  const keys = files.map(keysOf);
  const { window, clip } = world.extent();
  const open = files.map(
    (file) => new Set(openSquares(file.tile, file.features).map(featureKey)),
  );
  return files.map(
    ({ features }, i) =>
      buildCityPart({
        features,
        ground: world.sources.ground(frameOrigin),
        clip,
        choices: {
          window,
          scheme,
          inventedRoofs,
          markings,
          groundTint: false,
        },
        skip: (key) => keys.slice(0, i).some((earlier) => earlier.has(key)),
        skipSquares: (key) => open[i]!.has(key),
      }).geometry,
  );
}

/** Bridges in four pieces, many of them over a cell's edge. */
const bridgesArb = fc
  .uniqueArray(
    fc.record({
      column: fc.integer({ min: -4, max: 4 }),
      row: fc.integer({ min: -6, max: 6 }),
      rail: fc.boolean(),
    }),
    {
      selector: ({ column, row }) => `${column},${row}`,
      minLength: 6,
      maxLength: 20,
    },
  )
  .map((slots) => {
    const make = featureMaker();
    return slots.flatMap(({ column, row, rail }): OsmFeature[] => {
      const [x, y] = [column * 600, row * 300];
      const kind: Record<string, string> = rail
        ? { railway: "rail" }
        : { highway: "residential" };
      const piece = (from: number, to: number, bridge: boolean) =>
        make.way(bridge ? { ...kind, bridge: "yes" } : kind, [
          [x + from, y],
          [x + to, y],
        ]);
      return [
        piece(0, 150, false),
        piece(150, 270, true),
        piece(270, 390, true),
        piece(390, 540, false),
      ];
    });
  });

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe("the city after any sequence of events", () => {
  const eventsArb = fc.array(eventArb, { maxLength: 25 });

  it("is what its cells give when they are built directly, in one go", () => {
    fc.assert(
      fc.property(cityArb, eventsArb, fc.boolean(), (city, events, differ) => {
        const world = play(city, events, differ);
        const held = world.held();
        expect(held.owed).toBe(0);
        expect(world.next()).toEqual({ cells: held.cells, owed: 0 });
        // Every cell there is data for, each once.
        expect(new Set(held.cells)).toEqual(world.cells());
        expect(held.parts.map((part) => part.cell)).toEqual(held.cells);
        builtDirectly(world).forEach((geometry, i) => {
          expect(held.parts[i]).toMatchObject(geometry);
        });
      }),
      {
        numRuns: 61,
        // WHY: repairing a build does not retry it. A reply with nothing
        // owed must keep the previous part until the refresh replaces it.
        examples: [
          [
            replayCity(),
            [
              { kind: "break", which: 0 },
              { kind: "heights", byM: 1 },
              { kind: "repair" },
              { kind: "next", dropped: false },
            ],
            false,
          ],
        ],
      },
    );
  }, 60_000);

  it("is the same whether the bridges are corrected last or at once", () => {
    // WHY: only the order may change. A correction that is lost leaves a step
    // in a deck for good, and nothing on the page would ask for it again.
    const quiet = eventsArb.map((events) =>
      // A failed build moves its cell to the end, in each order at another time.
      events.filter(({ kind }) => kind !== "break"),
    );
    fc.assert(
      fc.property(bridgesArb, quiet, (city, events) => {
        const last = play(city, events, false);
        const atOnce = play(city, events, false, false);
        // THE LAST NEIGHBOURS TOO, or bridges may still wait for them.
        for (const world of [last, atOnce]) {
          for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
        }
        last.settle();
        atOnce.settle();
        expect(last.held().parts).toEqual(atOnce.held().parts);
      }),
      { numRuns: 40 },
    );
  }, 60_000);

  it("holds each thing of one build over everything once, where the files agree", () => {
    fc.assert(
      fc.property(cityArb, eventsArb, (city, events) => {
        const world = play(city, events, false);
        const { parts, squares, ground } = world.held();
        const { scheme, frameOrigin } = world.request();
        const { window, clip } = world.extent();
        const merged = new Map(
          world
            .held()
            .cells.flatMap((cell) => world.sources.resultOf(cell)!.features)
            .map((feature) => [featureKey(feature), feature]),
        );
        const { geometry: full } = buildCityPart({
          features: merged.values(),
          ground: world.sources.ground(frameOrigin),
          clip,
          choices: {
            window,
            scheme,
            inventedRoofs: true,
            markings: true,
            groundTint: false,
          },
        });
        const json = (items: readonly unknown[]) =>
          items.map((item) => JSON.stringify(item)).sort();
        expect(json(parts.flatMap((p) => p.trees))).toEqual(json(full.trees));
        expect(json(parts.flatMap((p) => p.furniture))).toEqual(
          json(full.furniture),
        );
        expect(json(parts.flatMap((p) => p.poi.map((m) => m.feature)))).toEqual(
          json(full.poi.map((m) => m.feature)),
        );
        for (const count of ["roadCount", "plateCount", "parts"] as const) {
          expect(sum(parts.map((p) => p[count]))).toBe(full[count]);
        }
        // An outline may be drawn beside parts another cell holds, never less.
        const drawn = sum(parts.map((p) => p.volumes));
        expect(drawn).toBeGreaterThanOrEqual(full.volumes);
        const corners = (chunks: typeof full.roads) =>
          chunks
            .flatMap((chunk) => {
              const { positions: p } = chunk.mesh;
              return Array.from({ length: p.length / 3 }, (_unused, i) =>
                [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join(),
              );
            })
            .sort();
        for (const layer of ["roads", "plates"] as const) {
          const drawnBy = [...parts, ...(squares ? [squares] : [])];
          expect(corners(drawnBy.flatMap((p) => p[layer]))).toEqual(
            corners(full[layer]),
          );
        }
        const { read } = ground!.tint as unknown as { read: string[] };
        expect(read).toEqual([...merged.keys()].sort());
      }),
      { numRuns: 60 },
    );
  }, 60_000);
});
