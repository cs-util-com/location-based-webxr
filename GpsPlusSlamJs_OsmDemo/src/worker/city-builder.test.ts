import { cellToLatLng, gridDisk } from "h3-js";
import { describe, expect, it, vi } from "vitest";
import {
  buildCity,
  featureKey,
  runSteps,
  TERRAIN_EXTENT_M,
  type buildCityGroundTint,
  type GroundTint,
  type MeshChunk,
  type OsmFeature,
  type WaterSurfaceMesh,
} from "osm-h3";

import { fetchedWindow, tileBounds } from "../fetch-extent.js";
import {
  applyCityUpdate,
  drawnKeys,
  EMPTY_CITY,
  wholeCityPart,
  type HeldCity,
} from "../held-city.js";
import { clipBoxAround, groundCentre } from "./build-window.js";
import { demoCityOptions } from "./city-options.js";
import { createCityBuilder } from "./city-builder.js";
import { OUTER_RING } from "./outer-heights.js";
import { buildCityPart } from "./city-part.js";
import type { CityDetails } from "osm-h3";
import { NO_CITY_DETAIL, type CityDetail } from "../city-detail.js";
import type { buildCityNear } from "./city-near.js";
import type { CityUpdate, DrawnHeights } from "./protocol.js";
import type { buildCityWater } from "./city-water.js";
import { cellUnder, nearestFirst, ringFlower } from "./cell-order.js";
import {
  cityWorld,
  featureMaker,
  fileOf,
  FRAME,
  HOME,
  type CityWorld,
} from "./city-world-fixture.js";

/**
 * Which cell of the city is built, when, and what it leaves to the others.
 *
 * WHY THESE TESTS MATTER. The worker builds each map cell once. It can go
 * wrong in two directions: a cell built again for nothing gives the seconds
 * back that the whole scheme saves, and a cell not built again leaves a hole
 * or yesterday's houses. `city-builder.property.test.ts` plays any order of
 * events; the cases here are the ones with a name.
 */

const at = (x: number, y: number) => FRAME.toLatLng({ x, y });
const own = cellUnder(HOME);

/** A lamp per cell centre region, and a house that two cells share. */
function smallCity(): OsmFeature[] {
  const make = featureMaker();
  return [
    make.box({ building: "house" }, 0, 0, 10, 10),
    // Reaches into the eastern neighbour's file too.
    make.box({ building: "house" }, 900, 500, 10, 10),
    make.box({ building: "house" }, 2000, 500, 10, 10),
    make.box({ building: "house" }, -2500, 500, 10, 10),
    make.node({ highway: "street_lamp" }, 900, 520),
  ];
}

const volumes = (world: CityWorld): number =>
  world.held().parts.reduce((sum, part) => sum + part.volumes, 0);
const cellsOf = (world: CityWorld): string[] =>
  world.held().parts.map((part) => part.cell);

describe("the order of the cells", () => {
  it("builds the user's cell with the pass and the nearest neighbour next", () => {
    const world = cityWorld();
    const city = smallCity();
    world.startUpdate();
    // All neighbours came first, from a warm cache.
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    const reply = world.finishUpdate(fileOf(own, city));
    expect(reply.part?.cell).toBe(own);
    expect(reply.owed).toBe(6);
    const built = world.settle();
    expect([own, ...built]).toEqual(world.held().cells);
    expect(new Set(built).size).toBe(6);
    expect(volumes(world)).toBe(4);
  });

  it("appends a late neighbour and leaves every built cell alone", () => {
    // WHY: the nearest cell may be the last to download. Given the place its
    // distance asks for, it would make every cell behind it be built again.
    const world = cityWorld();
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    const wanted = world.wanted();
    for (const cell of [...wanted].reverse()) {
      world.arrive(fileOf(cell, city));
      expect(world.settle()).toEqual([cell]);
    }
    expect(world.held().cells).toEqual([own, ...[...wanted].reverse()]);
  });

  it("keeps place and version of a held neighbour the user walks into", () => {
    // WHY: the ring lets go of the new centre before the index has it. A plan
    // made in between would move the cell to the end, and everything that was
    // built after it would be built again.
    const world = cityWorld();
    const city = smallCity();
    world.visit(HOME, city);
    const before = world.held();
    const east = at(2126, 1147);
    const next = cellUnder(east);
    expect(before.cells).toContain(next);

    world.startUpdate(east);
    expect(world.sources.resultOf(next)).toBeUndefined();
    expect(world.next()).toBeUndefined();
    const reply = world.finishUpdate(fileOf(next, city));
    expect(reply.cells).toEqual(
      before.cells.filter(
        (cell) => cell === own || ringFlower(east).includes(cell),
      ),
    );
  });

  it("builds the cells nearest to the user first when all are outdated", () => {
    // WHY: the user looks at what is near, not at what was built first at the
    // place before.
    const world = cityWorld();
    const city = smallCity();
    world.visit(HOME, city);
    const north = at(-300, 1800);
    world.raiseGround(1);
    world.startUpdate(north);
    world.finishUpdate();
    expect(cellUnder(north)).toBe(own);
    const owed = world.held().cells.filter((cell) => cell !== own);
    expect(world.settle()).toEqual(nearestFirst(owed, north));
    expect(nearestFirst(owed, north)).not.toEqual(owed);
  });

  it("starts anew once the page draws nothing", () => {
    // WHY: after a jump to a chosen place nothing is on screen whose place
    // would have to be kept, and the cell under the user comes first.
    const world = cityWorld();
    const city = smallCity();
    world.visit(HOME, city);
    const east = at(2126, 1147);
    world.clearPage();
    world.startUpdate(east);
    const reply = world.finishUpdate(fileOf(cellUnder(east), city));
    expect(reply.cells[0]).toBe(cellUnder(east));
    expect(reply.part?.cell).toBe(cellUnder(east));
  });

  it("draws the seven and six more visited cells, the nearest", () => {
    // WHY: the index never drops a place. Without the limit a long walk would
    // rebuild every cell it ever passed on every further step.
    const world = cityWorld({ ring: false });
    let x = 0;
    for (; x < 24_000; x += 1500) {
      world.startUpdate(at(x, -150));
      world.finishUpdate(fileOf(cellUnder(at(x, 0)), []));
      world.settle();
    }
    const seven = ringFlower(world.position());
    const visited = world.held().cells.filter((c) => !seven.includes(c));
    expect(visited).toHaveLength(6);
    expect(world.sources.resultOf(own)).toBeDefined();
    expect(world.held().cells).not.toContain(own);
    expect(world.held().parts).toHaveLength(world.held().cells.length);
  });
});

describe("the houses of a cell nothing is drawn of", () => {
  // WHY: the streets take as long again as the houses, and the user looks at
  // bare ground meanwhile. Put together wrongly the cell has no house in the
  // end, or keeps a key that says it is finished when the streets are missing.
  const playHouses = (world: CityWorld) => {
    const steps: CityUpdate[] = [];
    const reply = runSteps(
      world.inSteps.forUpdate(world.request(), (step) => steps.push(step)),
    );
    return { steps, reply };
  };

  it("come ahead, and with the rest make the part of a build in one go", () => {
    const city = smallCity();
    const world = cityWorld({ ring: false });
    world.startUpdate();
    world.index(fileOf(own, city));
    const { steps, reply } = playHouses(world);
    const whole = world.finishUpdate().part!;
    expect(whole.volumes).toBeGreaterThan(0);

    expect(steps).toHaveLength(1);
    // Still owed: a pass the page gives up must not leave houses alone.
    expect(steps[0]).toMatchObject({ cells: [own], owed: 1 });
    expect(steps[0]?.part).toMatchObject({
      cell: own,
      volumes: whole.volumes,
      roadCount: 0,
    });
    const first = applyCityUpdate(EMPTY_CITY, steps[0]!);
    expect(drawnKeys(first).parts[own]).not.toBe(whole.buildKey);
    const { housesAhead, ...joined } = applyCityUpdate(first, reply).parts[0]!;
    expect(housesAhead).toBeDefined();
    expect(joined).toEqual(whole);
  });

  it("do not take the place of an older drawing", () => {
    // WHY: its streets and trees would go from the screen for seconds.
    const world = cityWorld({ ring: false });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    world.raiseGround(1);
    const { steps, reply } = playHouses(world);
    expect(steps).toEqual([]);
    expect(reply.part?.housesAhead).toBeUndefined();
  });
});

describe("a user's cell whose download failed", () => {
  it("does not keep the neighbours off the screen", () => {
    // WHY: offline, with the neighbours in the cache, the city around the
    // missing cell is there to be drawn.
    const world = cityWorld();
    const city = smallCity();
    world.startUpdate();
    expect(world.finishUpdate()).toMatchObject({ cells: [], owed: 0 });
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    expect(world.settle()).toHaveLength(6);
    world.startUpdate();
    expect(world.finishUpdate(fileOf(own, city)).part?.cell).toBe(own);
    expect(world.held().owed).toBe(0);
    expect(volumes(world)).toBe(4);
  });
});

describe("when a cell is built again", () => {
  const ready = () => {
    const world = cityWorld();
    world.visit(HOME, smallCity());
    return world;
  };

  it("builds nothing for a pass that changes nothing", () => {
    // The widening rings of one click, and another category.
    const world = ready();
    world.startUpdate();
    expect(world.finishUpdate()).toEqual({
      cells: world.held().cells,
      owed: 0,
    });
  });

  it("builds a dropped reply again", () => {
    const world = cityWorld();
    const file = fileOf(own, smallCity());
    world.startUpdate();
    world.finishUpdate(file, { dropped: true });
    expect(world.held().parts).toEqual([]);
    expect(world.next({ dropped: true })?.part?.cell).toBe(own);
    expect(world.next()?.part?.cell).toBe(own);
    expect(world.next()).toEqual({ cells: [own], owed: 0 });
  });

  it.each([
    ["other heights", (world: CityWorld) => world.raiseGround(5)],
    ["another colour scheme", (world: CityWorld) => world.setScheme("night")],
    [
      "another softening of mapped colours",
      (world: CityWorld) => world.setTagSoftening(0),
    ],
  ])("builds every cell again for %s", (_name, change) => {
    const world = ready();
    const keys = world.held().parts.map((part) => part.buildKey);
    change(world);
    world.startUpdate();
    expect(world.finishUpdate().part?.cell).toBe(own);
    expect(world.held().parts).toHaveLength(7);
    expect(world.settle()).toHaveLength(6);
    for (const part of world.held().parts) {
      expect(keys).not.toContain(part.buildKey);
    }
  });

  it("ends on the newest heights when they change between two cells", () => {
    const world = cityWorld();
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    world.next();
    world.raiseGround(40);
    world.settle();
    const low = world
      .held()
      .parts.flatMap((part) => part.buildings)
      .map((chunk) => Math.min(...everyThird(chunk.mesh.positions)));
    expect(low.length).toBeGreaterThan(0);
    // Every house starts at the new ground, whatever it sinks into it.
    for (const bottom of low) expect(bottom).toBeGreaterThan(30);
  });

  it("builds nothing for a walk or a tap inside the user's cell", () => {
    // WHY: a build of the seven cells costs half a minute of the worker's time,
    // and wherever in the cell the user goes the picture is the same.
    const world = ready();
    world.endGroundAt(OUTER_RING.extentM);
    world.startUpdate();
    world.finishUpdate();
    world.settle();
    const { parts } = world.held();
    const places = [at(0, 300), at(-300, 1800), at(-300, 600), HOME];
    for (const place of places) {
      expect(cellUnder(place)).toBe(own);
      world.startUpdate(place);
      expect(world.finishUpdate()).toEqual({
        cells: world.held().cells,
        owed: 0,
      });
    }
    expect(world.held().parts).toEqual(parts);
  });

  it("follows the user into another cell", () => {
    // WHY: the drawn ground moves with the user's cell. Areas cut to the old
    // box would end on it.
    const world = ready();
    const east = at(2126, 1147);
    expect(cellUnder(east)).not.toBe(own);
    world.startUpdate(east);
    const { part } = world.finishUpdate(fileOf(cellUnder(east), smallCity()));
    expect(part?.cell).toBe(cellUnder(east));
  });
});

describe("a look at the city before anything is built", () => {
  it("names the cells and what is owed, and builds nothing", () => {
    // WHY: the areas go to the page with this answer. One build inside it and
    // they wait for houses again.
    const build = vi.fn(buildCityPart);
    const paint = vi.fn<typeof buildCityGroundTint>();
    const world = cityWorld({ build, paint });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()), { dropped: true });
    build.mockClear();
    paint.mockClear();
    const { builder } = world;
    expect(builder.look(world.request())).toEqual({ cells: [own], owed: 1 });
    expect(build).not.toHaveBeenCalled();
    expect(paint).not.toHaveBeenCalled();
    // It takes nothing away from the build that follows.
    expect(builder.forUpdate(world.request()).part?.cell).toBe(own);
  });

  it("levels the water first and brings the heights the page lacks", () => {
    // WHY: the areas are put on the ground right after this. On the heights
    // from before the levelling they would hang over a river bed.
    const events: string[] = [];
    const heights = { version: 7 } as unknown as DrawnHeights;
    const world = cityWorld({
      water: {
        relevel: () => events.push("level"),
        stampOf: () => 0,
        heightsFor: () => (events.push("read"), heights),
      },
    });
    const { builder } = world;
    expect(builder.look(world.request()).heights).toBe(heights);
    expect(events).toEqual(["level", "read"]);
    const drawn = { parts: {}, heights: 7 };
    expect(builder.look({ ...world.request(), drawn })).not.toHaveProperty(
      "heights",
    );
  });
});

describe("what happens while a build rests", () => {
  /**
   * WHY THESE TESTS MATTER. The worker answers other messages between two steps
   * of a build, so the map and the ground can change under it. The page asks
   * again only when a reply says that something is owed: a neighbour or better
   * heights that came in a rest would never be drawn.
   */
  function resting(during: (world: CityWorld) => void) {
    const world = cityWorld();
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city), { dropped: true });
    const steps = world.inSteps.forNextCell(world.request());
    steps.next();
    during(world);
    return { world, city, reply: runSteps(steps)! };
  }

  it("owes nothing more when nothing came", () => {
    expect(resting(() => undefined).reply.owed).toBe(0);
  });

  it("owes one more question for a neighbour that came", () => {
    const { reply } = resting((world) => {
      const [next] = world.wanted();
      world.arrive(fileOf(next!, smallCity()));
    });
    expect(reply.part?.cell).toBe(own);
    // The plan is from before: its cells do not name the neighbour yet.
    expect(reply.cells).toEqual([own]);
    expect(reply.owed).toBe(1);
  });

  it("owes one more question for other heights, and keeps the part's own zero", () => {
    let referenceHeightM = 50;
    const { world, reply } = resting((it) => {
      it.raiseGround(5);
    });
    expect(reply.owed).toBe(1);
    // The part's key is that of the ground it began on, so it is built again.
    expect(world.next()?.part).toBeDefined();

    const builder = createCityBuilder({
      ...world.sources,
      placement: (frameOrigin) => ({ frameOrigin, referenceHeightM }),
    });
    const steps = builder.forNextCell({
      ...world.request(),
      drawn: { parts: {} },
    });
    // Into the build itself, past the plan.
    steps.next();
    steps.next();
    referenceHeightM = 70;
    expect(runSteps(steps)?.part?.referenceHeightM).toBe(50);
  });
});

describe("the build window", () => {
  it("reaches a visited cell beyond the seven", () => {
    // WHY: near a corner of the cell the drawn ground is wider than the seven
    // boxes. A visited cell fills that strip, and its land use is cut to the
    // window.
    const north = at(-400, 2100);
    const build = vi.fn(buildCityPart);
    const clip = clipBoxAround(groundCentre(north), TERRAIN_EXTENT_M);
    const boxes = (cells: readonly string[]) => fetchedWindow(cells, clip)!;
    const seven = boxes(ringFlower(north));
    const visited = gridDisk(own, 2).find(
      (cell) => boxes([...ringFlower(north), cell]).north > seven.north,
    );
    const [lat, lng] = cellToLatLng(visited!);
    const world = cityWorld({ build, ring: false });
    world.startUpdate({ lat, lng });
    world.finishUpdate(fileOf(visited!, []));
    world.startUpdate(north);
    world.finishUpdate(fileOf(own, []));
    expect(build.mock.lastCall![0].choices.window).toEqual(
      boxes([...ringFlower(north), visited!]),
    );
  });
});

describe("a cell that cannot be built", () => {
  /** A world whose builds throw while `broken()` names the cell's feature. */
  function brittle(city: readonly OsmFeature[]) {
    let broken: OsmFeature | undefined;
    const build = vi.fn<typeof buildCityPart>((job) => {
      const features = [...job.features];
      if (broken !== undefined && features.includes(broken)) {
        throw new Error("no roof");
      }
      return buildCityPart({ ...job, features });
    });
    const world = cityWorld({ build });
    return {
      world,
      build,
      breakOn(feature: OsmFeature | undefined) {
        broken = feature;
      },
      city,
    };
  }

  // WHY: the page can miss the failure itself. Later replies still have
  // to distinguish that cell from one the user has left.
  it("keeps the previous part even when the failure reply was dropped", () => {
    const city = smallCity();
    const { world, breakOn } = brittle(city);
    world.startUpdate();
    const previous = world.finishUpdate(fileOf(own, city)).part!;
    breakOn(city[0]);
    world.raiseGround(1);
    world.startUpdate();
    expect(world.finishUpdate(undefined, { dropped: true }).failed?.cell).toBe(
      own,
    );
    breakOn(undefined);
    expect(world.next()?.owed).toBe(0);
    expect(world.held().cells).toEqual([]);
    expect(world.held().parts[0]).toBe(previous);
    world.startUpdate();
    const replacement = world.finishUpdate().part!;
    expect(replacement.cell).toBe(own);
    expect(world.held().parts).toEqual([replacement]);
  });

  it("leaves it out, builds the others, and does not try it again", () => {
    // WHY: one cell with a broken feature must cost its own ground and not
    // the city, nor the worker's time at every arrival.
    const city = smallCity();
    const { world, build, breakOn } = brittle(city);
    // Only the western neighbours hold it.
    const western = city[3]!;
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    breakOn(western);
    const holders = world
      .held()
      .cells.concat(ringFlower(HOME))
      .filter((cell, i, all) => all.indexOf(cell) === i)
      .filter((cell) => fileOf(cell, city).features.includes(western));
    expect(holders.length).toBeGreaterThan(0);

    const failures = Array.from({ length: 12 }, () => world.next()).flatMap(
      (reply) => reply?.failed ?? [],
    );
    expect(failures.map(({ cell }) => cell).sort()).toEqual(holders.sort());
    for (const failure of failures) {
      expect(failure).toMatchObject({
        message: "building the city failed: no roof",
        failedBuild: {
          colourScheme: "today",
          inventedRoofs: true,
          markings: true,
        },
      });
    }
    expect(world.held().owed).toBe(0);
    expect(cellsOf(world)).toHaveLength(7 - holders.length);
    const calls = build.mock.calls.length;
    world.next();
    expect(build.mock.calls).toHaveLength(calls);

    // A refresh by the user tries again, and the cells come back at the end.
    breakOn(undefined);
    world.startUpdate();
    expect(world.finishUpdate().owed).toBe(holders.length);
    expect(world.settle().sort()).toEqual(holders.sort());
    expect(cellsOf(world)).toHaveLength(7);
  });

  // WHY: a switch in the page waits until the whole city shows its choice, and
  // reads that from the first held part. A cell that failed after the switch
  // keeps its old part on the page; taken for the city's, it would hold the
  // switch in its "Applying" state for good.
  it.each(["the user's own cell", "a cell of the city loop"])(
    "lets a switch finish on the other cells when %s fails",
    (which) => {
      const city = smallCity();
      const { world, breakOn } = brittle(city);
      world.visit(HOME, city);
      expect(wholeCityPart(world.held())?.colourScheme).toBe("today");

      const broken = which.startsWith("the") ? city[0]! : city[3]!;
      breakOn(broken);
      world.setScheme("night");
      world.startUpdate();
      const pass = world.finishUpdate();
      const failed = pass.failed === undefined ? [] : [pass.failed.cell];
      let last = pass;
      while (last.owed > 0) {
        last = world.next()!;
        if (last.failed !== undefined) failed.push(last.failed.cell);
      }

      expect(failed.length).toBeGreaterThan(0);
      expect(failed.includes(own)).toBe(which.startsWith("the"));
      for (const cell of failed) expect(last.cells).not.toContain(cell);
      // The old parts are still held, and none of them speaks for the city.
      expect(
        world.held().parts.some((part) => part.colourScheme === "today"),
      ).toBe(true);
      expect(wholeCityPart(world.held())?.colourScheme).toBe("night");
    },
  );

  it("tells the pass about the user's own cell and goes on with the rest", () => {
    const city = smallCity();
    const { world, breakOn } = brittle(city);
    breakOn(city[0]);
    world.startUpdate();
    const reply = world.finishUpdate(fileOf(own, city));
    expect(reply.part).toBeUndefined();
    expect(reply.failed?.cell).toBe(own);
    const [first] = world
      .wanted()
      .filter((cell) => !fileOf(cell, city).features.includes(city[0]!));
    world.arrive(fileOf(first!, city));
    expect(world.next()?.part?.cell).toBe(first);
  });
});

describe("what a cell leaves to an earlier one", () => {
  it("draws the house of an older file that its neighbour lost", () => {
    // WHY: two files of different days disagree. What the earlier cell does
    // not know, the later one must draw, or the house is gone from the map.
    const make = featureMaker();
    const shared = make.box({ building: "house" }, 900, 500, 10, 10);
    const moved = make.box({ building: "house" }, 900, 600, 10, 10);
    const movedOld = { ...moved, geometry: shiftEast(moved, 20) };
    const area = make.box({ building: "house" }, 900, 700, 10, 10);
    const areaOld = { ...area, tags: { leisure: "park" } } as OsmFeature;
    const now = [shared, moved, area];
    const then = [movedOld, areaOld];
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, then));
    const [first] = world
      .wanted()
      .filter((cell) => fileOf(cell, now).features.length === 3);
    world.arrive(fileOf(first!, now, 2));
    world.settle();
    const [mine, theirs] = world.held().parts;
    // The moved house once, as the first cell knows it; the area as an area.
    expect(mine).toMatchObject({ volumes: 1, plateCount: 1 });
    expect(theirs).toMatchObject({ volumes: 1, plateCount: 0 });
  });

  it("gives a house back to a later cell when a newer file lacks it", () => {
    // WHY: a held neighbour the user walks into can come from the server
    // again, newer, in its old place. The cells behind it left out what its
    // old file drew, and must draw what the new one does not.
    const make = featureMaker();
    const x = [...Array(500).keys()].find(
      (x) => cellUnder(at(x + 1, -150)) !== own,
    )!;
    const second = cellUnder(at(x + 1, -150));
    // In the boxes of that cell and of the eastern one, not in the first.
    const house = make.box({ building: "house" }, 1500, 100, 10, 10);
    const added = make.box({ building: "house" }, 1500, -1000, 10, 10);
    const world = cityWorld();
    world.startUpdate(at(x, -150));
    world.finishUpdate(fileOf(own, [house]));
    world.arrive(fileOf(second, [house]));
    world.next();
    for (const cell of world.wanted()) world.arrive(fileOf(cell, [house]));
    world.settle();
    const drawers = () =>
      world
        .held()
        .parts.filter((part) => part.volumes > 0)
        .map((part) => part.cell);
    const holders = world
      .held()
      .cells.filter((cell) => fileOf(cell, [house]).features.length > 0);
    expect(holders.length).toBeGreaterThan(1);
    expect(holders[0]).toBe(second);
    expect(drawers()).toEqual([second]);

    world.startUpdate(at(x + 1, -150));
    world.finishUpdate(fileOf(second, [added], 2));
    world.settle();
    expect(drawers()).toEqual([second, holders[1]]);
    expect(volumes(world)).toBe(2);
  });

  it("has another key behind a newer file of an earlier cell", () => {
    // WHY: what a cell draws depends on what the files before it hold. Were only
    // its own file in its key, a part that leaves out a house no longer drawn
    // elsewhere would pass for the right one.
    const keys = [1, 2].map((fetchedAt) => {
      const world = cityWorld();
      world.startUpdate();
      world.finishUpdate(fileOf(own, [], fetchedAt));
      world.arrive(fileOf(world.wanted()[0]!, []));
      world.settle();
      return world.held().parts.map((part) => part.buildKey);
    });
    expect(keys.map((of) => of.length)).toEqual([2, 2]);
    expect(keys[0]![1]).not.toBe(keys[1]![1]);
  });

  it("draws a building whose parts are spread over two files once each", () => {
    const make = featureMaker();
    const outline = make.box({ building: "yes" }, 940, 500, 80, 20);
    const west = make.box(
      { "building:part": "yes", height: "8" },
      940,
      500,
      20,
      20,
    );
    const east = make.box(
      { "building:part": "yes", height: "30" },
      990,
      500,
      30,
      20,
    );
    const city = [outline, west, east];
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    expect(fileOf(own, city).features).toEqual([outline, west]);
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    world.settle();
    expect(volumes(world)).toBeGreaterThanOrEqual(2);
    expect(world.held().parts.reduce((sum, part) => sum + part.parts, 0)).toBe(
      2,
    );
  });

  it("draws an outline the first file holds no part or all of", () => {
    // The first cell's file has one part and not the outline: the outline
    // comes with the next cell, which must not draw the part again.
    const make = featureMaker();
    const outline = make.box({ building: "yes" }, 900, 500, 40, 20);
    const part = make.box(
      { "building:part": "yes", height: "8" },
      900,
      500,
      40,
      20,
    );
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, [part]));
    const [first] = world
      .wanted()
      .filter((cell) => fileOf(cell, [outline, part]).features.length === 2);
    world.arrive(fileOf(first!, [outline, part], 2));
    world.settle();
    expect(volumes(world)).toBe(1);
  });
});

describe("a bridge between two cells", () => {
  const edge = FRAME.toEnu({
    lat: HOME.lat,
    lng: tileBounds(own).east,
  }).x;
  const BRIDGE = { highway: "residential", bridge: "yes" };

  /** A bridge in three pieces; only the neighbour knows the far two. */
  const bridgeCity = () => {
    const make = featureMaker();
    const near = make.way(BRIDGE, [
      [edge - 120, 0],
      [edge - 60, 0],
      [edge - 10, 0],
    ]);
    const all = [
      make.way({ highway: "residential" }, [
        [edge - 200, 0],
        [edge - 120, 0],
      ]),
      near,
      make.way(BRIDGE, [
        [edge - 10, 0],
        [edge + 80, 0],
      ]),
      make.way({ highway: "residential" }, [
        [edge + 80, 0],
        [edge + 200, 0],
      ]),
    ];
    const known = fileOf(own, all);
    return {
      all,
      // The first cell's download lacks what lies beyond the bridge's joint.
      known: { ...known, features: all.slice(0, 2) },
    };
  };

  /** The road corners one cell draws. */
  const roadsOf = (world: CityWorld, cell: string): number[] =>
    world
      .held()
      .parts.filter((part) => part.cell === cell)
      .flatMap((part) => part.roads)
      .flatMap((chunk) => [...chunk.mesh.positions]);

  it("raises a way of a cell that has no bridge itself", () => {
    // WHY: the track behind the bridge's end is drawn by the first cell that
    // has it. Built without the bridge it falls to the ground, and the
    // neighbour's half of the same track ends metres over it.
    const make = featureMaker();
    const track = make.way({ railway: "rail" }, [
      [edge - 200, 0],
      [edge - 20, 0],
      [edge + 20, 0],
    ]);
    const all = [
      track,
      make.way({ railway: "rail", bridge: "yes" }, [
        [edge + 20, 0],
        [edge + 120, 0],
      ]),
      make.way({ railway: "rail" }, [
        [edge + 120, 0],
        [edge + 200, 0],
      ]),
    ];
    // The ground is 5 m lower everywhere but at the bridge's end.
    const heightAt = (x: number) => (x > edge + 10 ? 5 : 0);
    const world = cityWorld();
    const ground = world.sources.ground.bind(world.sources);
    world.sources.ground = (origin) => {
      const flat = ground(origin);
      return {
        ...flat,
        groundHeightM: (p) => heightAt(flat.frame.toEnu(p).x),
      };
    };
    const known = fileOf(own, all);
    world.startUpdate();
    world.finishUpdate({ ...known, features: [track] });
    const highest = (): number =>
      Math.max(
        ...roadsOf(world, own).filter(
          (_, i, corners) => i % 3 === 1 && corners[i - 1]! < edge - 15,
        ),
      );
    expect(highest()).toBeLessThan(1);
    const [far] = nearestFirst(world.wanted(), at(edge + 100, 0));
    world.arrive(fileOf(far!, all));
    expect(world.settle()).toContain(own);
    // 4 % down from the ground's edge at 5 m, 35 m and more before it.
    expect(highest()).toBeGreaterThan(3);
  });

  it("settles when its far bank arrives, and builds no other cell again", () => {
    // WHY: the first cell draws the bridge before it knows where it ends. Left
    // like that, its half hangs level and meets the other half in a step.
    const { all, known } = bridgeCity();
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(known);
    const alone = roadsOf(world, own);
    expect(alone.length).toBeGreaterThan(0);
    const [far, ...rest] = nearestFirst(world.wanted(), at(edge + 100, 0));
    world.arrive(fileOf(far!, all));
    expect(new Set(world.settle())).toEqual(new Set([own, far]));
    const settled = roadsOf(world, own);
    expect(settled).not.toEqual(alone);

    // AS ONE BUILD over everything has it.
    const whole = buildCity(all, world.sources.ground(HOME), {
      window: world.extent().window,
      roads: true,
    }).roads.flatMap((chunk) => [...chunk.mesh.positions]);
    const heightsAt = (corners: readonly number[], x: number) =>
      corners.filter(
        (_, i) => i % 3 === 1 && Math.abs(corners[i - 1]! - x) < 0.1,
      );
    const joint = heightsAt(whole, edge - 60);
    expect(joint.length).toBeGreaterThan(0);
    expect(heightsAt(settled, edge - 60)).toEqual(joint);

    for (const cell of rest) world.arrive(fileOf(cell, []));
    expect(world.settle()).not.toContain(own);
  });

  describe("corrected last", () => {
    /** The user's cell on screen, and `complete` in the test's hand. */
    const loading = () => {
      let complete = false;
      const { all, known } = bridgeCity();
      const world = cityWorld({ complete: () => complete });
      world.startUpdate();
      world.finishUpdate(known);
      const [far, ...rest] = nearestFirst(world.wanted(), at(edge + 100, 0));
      return {
        world,
        rest,
        far: far!,
        arrive: (cell: string) => world.arrive(fileOf(cell, all.slice(2))),
        setComplete: () => (complete = true),
      };
    };

    it("builds every missing cell before it corrects a drawn one", () => {
      // WHY: a correction moves a deck by a metre or two at a cell's edge, and
      // costs as much as a whole cell that is still an empty hole.
      const { world, far, rest, arrive, setComplete } = loading();
      arrive(far);
      expect(world.settle()).toEqual([far]);
      // The page rests until the next cell comes.
      expect(world.next()).toMatchObject({ owed: 0 });
      for (const cell of rest) arrive(cell);
      setComplete();
      const reply = world.next()!;
      expect(reply.part?.cell).not.toBe(own);
      // SAID WITH THE LAST MISSING CELL, or the page would not ask again.
      const built = [reply.part!.cell, ...world.settle()];
      expect(built.at(-1)).toBe(own);
      expect(new Set(built)).toEqual(new Set([own, ...rest]));
    });

    it("corrects a cell once, when the last neighbour is given up", () => {
      // WHY: a failed neighbour brings no cell to build, so nothing but the
      // end of the wait makes the correction due.
      const { world, far, arrive, setComplete } = loading();
      arrive(far);
      world.settle();
      setComplete();
      expect(world.settle()).toEqual([own]);
      expect(world.settle()).toEqual([]);
    });

    it("corrects again for a neighbour that a later try brings", () => {
      const { world, far, arrive, setComplete } = loading();
      setComplete();
      expect(world.settle()).toEqual([]);
      arrive(far);
      expect(world.settle()).toEqual([far, own]);
    });

    it.each([
      ["other heights", (world: CityWorld) => world.raiseGround(5)],
      ["other colours", (world: CityWorld) => world.setScheme("night")],
      ["another softening", (world: CityWorld) => world.setTagSoftening(0)],
    ])("does not hold back %s", (_name, change) => {
      // WHY: a whole city on old heights while a neighbour hangs is no matter
      // of a deck's end. The cell built for them takes its far bank with it.
      const { world, far, arrive, setComplete } = loading();
      arrive(far);
      world.settle();
      change(world);
      world.startUpdate();
      expect(world.finishUpdate().part?.cell).toBe(own);
      expect(world.settle()).toEqual([far]);
      setComplete();
      expect(world.settle()).toEqual([]);
    });

    it("leaves nothing uncorrected when the user walks on during the load", () => {
      // WHY: the new place has neighbours of its own to wait for, and the cell
      // left behind is no longer the user's.
      const { all, known } = bridgeCity();
      const world: CityWorld = cityWorld({
        complete: () => world.wanted().length === 0,
      });
      const today = cityWorld();
      for (const one of [world, today]) {
        one.startUpdate();
        one.finishUpdate(known);
        const [far] = nearestFirst(one.wanted(), at(edge + 100, 0));
        one.arrive(fileOf(far!, all));
        one.settle();
        one.startUpdate(at(2126, 1147));
        one.finishUpdate(fileOf(cellUnder(at(2126, 1147)), all));
        one.settle();
        for (const cell of one.wanted()) one.arrive(fileOf(cell, all));
        one.settle();
      }
      expect(world.held().parts).toEqual(today.held().parts);
      expect(roadsOf(world, own).length).toBeGreaterThan(0);
    });
  });

  it("settles in the far cell too when that one arrives first", () => {
    // WHY: offline the neighbour can come from the cache before the user's own
    // cell, and then the far half is the one that hangs without its bank.
    const { all, known } = bridgeCity();
    const world = cityWorld();
    world.startUpdate();
    const [far] = nearestFirst(world.wanted(), at(edge + 100, 0));
    world.arrive(fileOf(far!, all.slice(2)));
    world.finishUpdate();
    world.settle();
    const alone = roadsOf(world, far!);
    expect(alone.length).toBeGreaterThan(0);
    world.startUpdate();
    world.finishUpdate(known);
    world.settle();
    const whole = buildCity(all, world.sources.ground(HOME), {
      window: world.extent().window,
      roads: true,
    }).roads.flatMap((chunk) => [...chunk.mesh.positions]);
    const heightAt = (corners: readonly number[], x: number) =>
      corners.find(
        (_, i) => i % 3 === 1 && Math.abs(corners[i - 1]! - x) < 0.1,
      );
    const joint = heightAt(whole, edge - 10);
    expect(joint).toBeDefined();
    expect(heightAt(roadsOf(world, far!), edge - 10)).toBeCloseTo(joint!, 3);
    expect(heightAt(alone, edge - 10)).not.toBeCloseTo(joint!, 3);
  });

  it("keeps room over a street of the other cell, whichever arrives first", () => {
    // WHY: the bridge lay on it for good when its own cell came first.
    const make = featureMaker();
    const across = (y: number) =>
      [
        [BRIDGE, edge - 60, edge + 60],
        [{ highway: "residential" }, edge - 90, edge - 60],
      ].map(([tags, from, to]) =>
        make.way(tags as Record<string, string>, [
          [from as number, y],
          [to as number, y],
        ]),
      );
    const near = [...across(0), ...across(9)];
    const street = make.way({ highway: "residential" }, [
      [edge + 50, -80],
      [edge + 50, 0],
      [edge + 50, 9],
      [edge + 50, 80],
    ]);
    const all = [...near, street];
    const known = { ...fileOf(own, all), features: near };
    /** The top of the own cell's bridge over the middle of the street. */
    const over = (world: CityWorld): number => {
      const [x, y] = [edge + 50, 4.5];
      let top = -Infinity;
      for (const part of world.held().parts) {
        if (part.cell !== own) continue;
        for (const { mesh } of part.roads) {
          const { positions: p, indices } = mesh;
          for (let t = 0; t < indices.length; t += 3) {
            const sides = [0, 1, 2].map((k) => {
              const a = 3 * indices[t + k]!;
              const b = 3 * indices[t + ((k + 1) % 3)]!;
              return (
                (p[b]! - p[a]!) * (-y - p[a + 2]!) -
                (p[b + 2]! - p[a + 2]!) * (x - p[a]!)
              );
            });
            if (sides.every((s) => s > 0) || sides.every((s) => s < 0)) {
              const corners = [0, 1, 2].map((k) => p[3 * indices[t + k]! + 1]!);
              top = Math.max(top, ...corners);
            }
          }
        }
      }
      return top;
    };
    const ownFirst = cityWorld();
    ownFirst.startUpdate();
    ownFirst.finishUpdate(known);
    const low = over(ownFirst);
    expect(low).toBeGreaterThan(-Infinity);
    const [far] = nearestFirst(ownFirst.wanted(), at(edge + 100, 0));
    ownFirst.arrive(fileOf(far!, all));
    ownFirst.settle();
    const high = over(ownFirst);
    expect(high).toBeGreaterThan(low + 1);

    const farFirst = cityWorld();
    farFirst.startUpdate();
    // The far cell lacks the bridge, or it would draw it.
    farFirst.arrive({ ...fileOf(far!, all), features: [street] });
    farFirst.finishUpdate(known);
    farFirst.settle();
    expect(over(farFirst)).toBeCloseTo(high, 3);
  });

  it("has another key when the same ways run elsewhere or turn to stairs", () => {
    // WHY: a newer file of the far cell can move the far bank and keep every
    // id. With the ids alone in the key, this side would keep the old deck.
    const { all, known } = bridgeCity();
    // The joint of the bridge and the road behind it, 20 m farther out.
    const joint = at(edge + 80, 0);
    const moved = all.map((feature) =>
      feature.type === "way"
        ? {
            ...feature,
            geometry: feature.geometry.map((p) =>
              p.lng === joint.lng ? at(edge + 100, 0) : p,
            ),
          }
        : feature,
    );
    // Stairs do not hold a deck, a road does.
    const stairs = all.map((feature) =>
      feature === all[3] ? { ...feature, tags: { highway: "steps" } } : feature,
    );
    // The road's far end moved 1 west for 7 north: a stamp that adds the two up
    // with a weight would not see it.
    const slid = all.map((feature) =>
      feature === all[3] && feature.type === "way"
        ? {
            ...feature,
            geometry: feature.geometry.map(({ lat, lng }, i) =>
              i === 0 ? { lat, lng } : { lat: lat + 7e-5, lng: lng - 1e-5 },
            ),
          }
        : feature,
    );
    // The width decides how far the surface of the bridge reaches.
    const wide = all.map((feature) =>
      feature === all[3]
        ? { ...feature, tags: { ...feature.tags, width: "9" } }
        : feature,
    );
    // The gauge decides how wide a track opens the surface.
    const railAt = (gauge: string) =>
      all.map((feature) =>
        feature === all[3]
          ? { ...feature, tags: { railway: "rail", gauge } }
          : feature,
      );
    const cities = [all, moved, stairs, slid, wide];
    cities.push(railAt("1435"), railAt("1000"));
    const keys = cities.map((city) => {
      const world = cityWorld();
      world.startUpdate();
      world.finishUpdate(known);
      const [far] = nearestFirst(world.wanted(), at(edge + 100, 0));
      world.arrive(fileOf(far!, city));
      world.settle();
      return drawnKeys(world.held())?.parts[own];
    });
    expect(keys[0]).toBeDefined();
    expect(new Set(keys).size).toBe(7);
  });
});

describe("the squares at a cell's edge", () => {
  const SQUARE = { highway: "pedestrian", area: "yes" };
  // The own cell's box ends here.
  const edge = FRAME.toEnu({
    lat: HOME.lat,
    lng: tileBounds(own).east,
  }).x;
  /** A square over the edge, and a path on it that only the neighbour knows. */
  const squareCity = () => {
    const make = featureMaker();
    const square = make.box(SQUARE, edge - 60, 0, 100, 60);
    // On a line of the square's corners, which lie 12 m apart.
    const x = Math.round((edge + 30) / 12) * 12;
    const path = make.way({ highway: "footway" }, [
      [x, -20],
      [x, 80],
    ]);
    const inside = make.box(SQUARE, 0, 0, 40, 40);
    return { square, path, inside, all: [square, path, inside] };
  };
  const corners = (chunks: readonly MeshChunk[]) =>
    chunks
      .flatMap(({ mesh: { positions: p } }) =>
        Array.from({ length: p.length / 3 }, (_unused, i) =>
          [...p.slice(i * 3, i * 3 + 3)].join(),
        ),
      )
      .sort();
  /** Every surface the page draws, against one build of the whole. */
  const drawn = ({ parts, squares }: HeldCity) =>
    corners([...parts, ...(squares ? [squares] : [])].flatMap((p) => p.roads));
  const whole = (world: CityWorld, features: readonly OsmFeature[]) => {
    const { window, clip } = world.extent();
    const { scheme, frameOrigin } = world.request();
    return corners(
      buildCityPart({
        features,
        ground: world.sources.ground(frameOrigin),
        clip,
        choices: {
          window,
          scheme,
          inventedRoofs: true,
          markings: true,
          groundTint: false,
        },
      }).geometry.roads,
    );
  };
  const neighbour = (world: CityWorld, path: OsmFeature) =>
    world.wanted().find((cell) => fileOf(cell, [path]).features.length > 0)!;

  it("lie under a path that only a later neighbour brings", () => {
    // WHY: the square is drawn by the cell that came first. Placed from that
    // cell's data alone it stands on the ground, and the neighbour's path,
    // which cuts straight through the hill, is buried under it.
    const { path, all } = squareCity();
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, all));
    expect(fileOf(own, [path]).features).toEqual([]);
    expect(drawn(world.held())).toEqual(
      whole(world, fileOf(own, all).features),
    );
    const before = world.held();
    for (const cell of world.wanted()) world.arrive(fileOf(cell, all));
    world.settle();
    expect(drawn(world.held())).toEqual(whole(world, all));
    // Only the square was replaced, not the cell that draws it.
    expect(world.held().parts[0]).toBe(before.parts[0]);
  });

  it("are the only ones built apart, from the roads near them alone", () => {
    const { square, path, inside, all } = squareCity();
    const far = featureMaker().way({ highway: "footway" }, [
      [-300, -300],
      [-200, -300],
    ]);
    const build = vi.fn(buildCityPart);
    const world = cityWorld({ build });
    world.startUpdate();
    world.finishUpdate(fileOf(own, [...all, { ...far, id: 99 }]));
    world.arrive(fileOf(neighbour(world, path), all));
    world.settle();
    expect([...build.mock.lastCall![0].features]).toEqual([square, path]);
    expect(build.mock.lastCall![0].skip!(featureKey(inside))).toBe(true);
  });

  it("are built again for other data and heights, and for nothing else", () => {
    const { path, all } = squareCity();
    const world = cityWorld();
    world.startUpdate();
    expect(world.finishUpdate(fileOf(own, all)).squares).toBeDefined();
    expect(world.next()!.squares).toBeUndefined();
    world.arrive(fileOf(neighbour(world, path), all));
    expect(world.next()!.squares).toBeDefined();
    world.startUpdate();
    expect(world.finishUpdate().squares).toBeUndefined();
    world.raiseGround(3);
    world.settle();
    expect(drawn(world.held())).toEqual(whole(world, all));
  });

  it("wait for the last owed cell while old ones are drawn", () => {
    // WHY: after a move the parts of the cells left behind stay until the new
    // ones stand. Their squares have to stay as long, or the old ground shows
    // holes; and building them with every cell would cost their time again.
    const { all } = squareCity();
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, all));
    const before = world.held().squares;
    for (const cell of world.wanted()) world.arrive(fileOf(cell, all));
    while (world.next()!.owed > 0) expect(world.held().squares).toBe(before);
    expect(world.held().squares).not.toBe(before);
  });

  it("are gone where no pedestrian area is drawn", () => {
    const { all } = squareCity();
    const world = cityWorld();
    world.startUpdate();
    world.finishUpdate(fileOf(own, all));
    const off = { ...world.request(), markings: false };
    const none = { ...off, drawn: undefined };
    expect(world.builder.forUpdate(none).squares).toBeUndefined();
    const reply = world.builder.forUpdate(off);
    expect(reply.squares?.roads).toEqual([]);
    const drawnKey = reply.squares!.buildKey;
    expect(
      world.builder.forUpdate({
        ...off,
        drawn: { ...off.drawn!, squares: drawnKey },
      }).squares,
    ).toBeUndefined();
  });

  it("are not mentioned where there are none", () => {
    const world = cityWorld();
    world.visit(HOME, smallCity());
    expect(world.held().squares).toBeUndefined();
  });

  it("fail alone, are named once, and are tried again by a refresh", () => {
    const { square, all } = squareCity();
    const build = vi.fn((job: Parameters<typeof buildCityPart>[0]) => {
      const features = [...job.features];
      if (features.length === 1 && features[0] === square) {
        throw new Error("no ring");
      }
      return buildCityPart({ ...job, features });
    });
    const world = cityWorld({ build });
    world.startUpdate();
    const reply = world.finishUpdate(fileOf(own, all));
    expect(reply.part?.cell).toBe(own);
    expect(reply.failed).toBeUndefined();
    expect(reply.squaresFailed).toBe("building the squares failed: no ring");
    const tries = build.mock.calls.length;
    expect(world.next()?.squaresFailed).toBeUndefined();
    expect(build).toHaveBeenCalledTimes(tries);
    world.startUpdate();
    expect(world.finishUpdate().squaresFailed).toBeDefined();
  });
});

describe("the exact water", () => {
  const surface = {
    positions: new Float32Array(9),
    waves: new Float32Array(3),
    shoreM: new Float32Array(3),
    surf: new Float32Array(3),
    flow: new Float32Array(6),
    wake: new Float32Array(3),
    indices: Uint32Array.from([0, 1, 2]),
    blocks: new Float32Array(4),
  };
  const wet = (water = true) => {
    const fillWater = vi.fn((job: Parameters<typeof buildCityWater>[0]) => ({
      surface,
      jets: [],
      features: job.features.length,
    }));
    const world = cityWorld({ fillWater });
    return {
      fillWater,
      world,
      request: () => ({ ...world.request(), water }),
    };
  };

  // WHY: it is one mesh over all cells. Built with each of the seven it would
  // cost seven times, built at the end alone the river stays pixels for as
  // long as the load takes.
  it("comes with the first cell and again with the last one", () => {
    const { world, fillWater, request } = wet();
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const first = world.builder.forUpdate(request());
    expect(first.openWater?.built?.surface).toBe(surface);
    expect(first.openWater?.referenceHeightM).toBe(0);
    const drawn = { ...request().drawn!, openWater: first.openWater!.key };
    expect(
      world.builder.forUpdate({ ...request(), drawn }).openWater,
    ).toBeUndefined();
    fillWater.mockClear();
    for (const cell of world.wanted()) {
      world.arrive(fileOf(cell, smallCity()));
    }
    const parts: Record<string, string> = { ...drawn.parts };
    let owed = 1;
    while (owed > 0) {
      const reply = world.builder.forNextCell({
        ...request(),
        drawn: { ...drawn, parts },
      })!;
      if (reply.part) parts[reply.part.cell] = reply.part.buildKey;
      owed = reply.owed;
      expect(reply.openWater === undefined).toBe(owed > 0);
    }
    expect(fillWater).toHaveBeenCalledTimes(1);
  });

  // WHY: a wake lies behind a pillar that is drawn. The part's own list says
  // where, and other pillars have to bring other water.
  it("is told of the pillars that the parts draw in it", () => {
    const pillar = {
      x: 12,
      y: -7,
      along: { x: 1, y: 0 },
      alongM: 1.2,
      acrossM: 5,
    };
    const fillWater = vi.fn((_job: Parameters<typeof buildCityWater>[0]) => ({
      surface,
      jets: [],
    }));
    let waterPillars = [pillar];
    const world = cityWorld({
      fillWater,
      build: (job) => ({ ...buildCityPart(job), waterPillars }),
    });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const request = () => ({ ...world.request(), water: true });
    const first = world.builder.forUpdate(request()).openWater!;
    expect(fillWater.mock.lastCall![0].pillars).toEqual([pillar]);
    waterPillars = [{ ...pillar, x: 40 }];
    const again = world.builder.forUpdate({
      ...request(),
      drawn: { parts: {}, openWater: first.key },
    }).openWater;
    expect(again?.key).not.toBe(first.key);
    expect(fillWater.mock.lastCall![0].pillars).toEqual(waterPillars);
  });

  // WHY: AR and a phone ask for none. What the page still draws has to go,
  // and nothing may be built.
  it("goes when the page wants none, and is not mentioned otherwise", () => {
    const { world, fillWater, request } = wet(false);
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    expect(world.builder.forUpdate(request()).openWater).toBeUndefined();
    const drawn = { ...request().drawn!, openWater: "a river" };
    const gone = world.builder.forUpdate({ ...request(), drawn }).openWater;
    expect(gone?.built).toBeUndefined();
    expect(gone?.key).toBeDefined();
    expect(fillWater).not.toHaveBeenCalled();
  });

  // WHY: the shore of the paint is given up to the surface. The paint of a
  // page without one has to be the whole water.
  it("asks for the paint that goes with it", () => {
    const paint = vi.fn(() => {
      throw new Error("not needed");
    });
    const world = cityWorld({ paint });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    paint.mockClear();
    const shoreOf = (water: boolean): unknown => {
      world.builder.forUpdate({ ...world.request(), water });
      const [, , options] = paint.mock.calls.at(-1) as unknown as [
        unknown,
        unknown,
        { shore?: boolean },
      ];
      return options.shore;
    };
    expect(shoreOf(true)).toBe(true);
    expect(shoreOf(false)).toBeUndefined();
  });

  // WHY: a map error in one lake must not take the city, and must not be
  // tried again on every reply.
  it("fails alone, is named once, and is tried again by a refresh", () => {
    const fillWater = vi.fn(() => {
      throw new Error("no shore");
    });
    const world = cityWorld({ fillWater });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const request = { ...world.request(), water: true };
    const reply = world.builder.forUpdate(request);
    expect(reply.waterFailed).toBe("building the water failed: no shore");
    expect(world.builder.forNextCell(request)?.waterFailed).toBeUndefined();
    expect(world.builder.forUpdate(request).waterFailed).toBeDefined();
  });
});

describe("the details near the camera", () => {
  const detail = { ...NO_CITY_DETAIL, near: true };
  const seen = (more: Partial<CityDetail> = {}) => {
    const buildNear = vi.fn(() => ({ mesh: {} }) as CityDetails);
    const world = cityWorld({ buildNear });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const ask = (over: Partial<CityDetail> = more, drawn?: string) =>
      world.builder.forUpdate({
        ...world.request(),
        detail: { ...detail, ...over },
        drawn: {
          ...world.request().drawn!,
          ...(drawn === undefined ? {} : { near: drawn }),
        },
      }).near;
    return { buildNear, ask, world };
  };

  // WHY: they are one mesh over all cells, kept until something they are made
  // of changes. Another switch in the link is another build.
  it("come once, and again when a choice changes", () => {
    const { ask, buildNear } = seen();
    const first = ask()!;
    expect(first.built).toBeDefined();
    expect(ask({}, first.key)).toBeUndefined();
    expect(ask({ graves: true }, first.key)?.built).toBeDefined();
    expect(ask({ laneLines: true }, first.key)?.built).toBeDefined();
    expect(buildNear).toHaveBeenCalledTimes(3);
  });

  /** A page that loads: its neighbours are still on their way. */
  const loading = () => {
    const buildNear = vi.fn(
      (_job: Parameters<typeof buildCityNear>[0]) =>
        ({ mesh: {} }) as CityDetails,
    );
    let isComplete = false;
    const world = cityWorld({
      buildNear,
      complete: () => isComplete,
      // The cells' requests ask for none, so that `ask` alone brings them.
      detail: { ...detail, near: false },
    });
    world.startUpdate();
    const ask = (drawn?: string, near = true) =>
      world.builder.forUpdate({
        ...world.request(),
        detail: { ...detail, near },
        drawn: {
          ...world.request().drawn!,
          ...(drawn === undefined ? {} : { near: drawn }),
        },
      }).near;
    return { buildNear, world, ask, complete: () => (isComplete = true) };
  };

  // WHY: the neighbours are downloaded one after the other, for a minute and
  // more, and until the last one was built a cemetery at the user's feet stood
  // empty. Nor may they come with the first cell itself: they would keep the
  // city back.
  it("come for the user's cell as soon as it is drawn", () => {
    const { world, ask, buildNear } = loading();
    expect(ask()).toBeUndefined();
    world.finishUpdate(fileOf(own, smallCity()));
    expect(ask()?.built).toBeDefined();
    expect(buildNear.mock.lastCall![0].features).toEqual(
      fileOf(own, smallCity()).features,
    );
  });

  // WHY: a build over many cells takes up to a second. One at every arrival
  // would hold up the very cells the user waits for.
  it("stay while neighbours arrive, and come once more with the last", () => {
    const { world, ask, buildNear, complete } = loading();
    world.finishUpdate(fileOf(own, smallCity()));
    const early = ask()!.key;
    for (const cell of world.wanted()) {
      world.arrive(fileOf(cell, smallCity()));
      expect(ask(early)).toBeUndefined();
      world.settle();
      expect(ask(early)).toBeUndefined();
    }
    complete();
    const whole = ask(early);
    expect(whole?.built).toBeDefined();
    expect(buildNear).toHaveBeenCalledTimes(2);
    expect(buildNear.mock.lastCall![0].features.length).toBeGreaterThan(
      buildNear.mock.calls[0]![0].features.length,
    );
    expect(ask(whole!.key)).toBeUndefined();
  });

  // WHY: better heights come within the first seconds, long before the last
  // neighbour. The stones would float over the new ground or lie under it.
  it("follow other heights while neighbours are on their way", () => {
    const { world, ask } = loading();
    world.finishUpdate(fileOf(own, smallCity()));
    const early = ask()!.key;
    world.raiseGround(2);
    expect(ask(early)?.built).toBeDefined();
  });

  // WHY: the page discards a reply it has already asked past. It goes on
  // drawing the stones of the reply before, and those must still give way, or
  // they stay at the old height until the last neighbour is there.
  it("follow other heights also when the page discarded a reply", () => {
    const { world, ask } = loading();
    world.finishUpdate(fileOf(own, smallCity()));
    const early = ask()!.key;
    world.raiseGround(2);
    expect(ask(early)?.built).toBeDefined();
    expect(ask(early)?.built).toBeDefined();
  });

  // WHY: after a walk into the next cell the page draws those of all cells
  // around the last place. The new cell's alone would take most of them away.
  it("of all cells stay until every new neighbour is there and built", () => {
    const { world, ask, buildNear, complete } = loading();
    world.finishUpdate(fileOf(own, smallCity()));
    expect(ask("those of before")).toBeUndefined();
    // What is not wanted goes at once.
    expect(ask("those of before", false)).toBeDefined();
    expect(ask("those of before", false)?.built).toBeUndefined();
    complete();
    // A cell that is there but not built yet is waited for as well.
    world.arrive(fileOf(world.wanted()[0]!, smallCity()));
    expect(ask("those of before")).toBeUndefined();
    expect(buildNear).not.toHaveBeenCalled();
    world.settle();
    expect(ask("those of before")?.built).toBeDefined();
  });

  // WHY: AR asks for none, and what the page still draws has to go.
  it("go when the page wants none", () => {
    const { ask, buildNear } = seen({ near: false });
    expect(ask()).toBeUndefined();
    const gone = ask({ near: false }, "steps");
    expect(gone?.built).toBeUndefined();
    expect(gone?.key).toBeDefined();
    expect(buildNear).not.toHaveBeenCalled();
  });

  // WHY: one broken flight of stairs must not take the city or the water.
  it("fail alone", () => {
    const world = cityWorld({
      buildNear: () => {
        throw new Error("no step");
      },
    });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const request = { ...world.request(), detail };
    const reply = world.builder.forUpdate(request);
    expect(reply.nearFailed).toBe("building the details failed: no step");
    expect(reply.part).toBeDefined();
    expect(world.builder.forNextCell(request)?.nearFailed).toBeUndefined();
  });

  // WHY: the pavement lies in each cell's roads, the town's ground in the
  // paint: a key without the choice would keep the old picture for ever.
  it("ask for the paint and the cells of the ground they name", () => {
    const { world } = seen();
    const keys = (cityGround: CityDetail["cityGround"]) => {
      const reply = world.builder.forUpdate({
        ...world.request(),
        detail: { ...detail, cityGround },
      });
      return [reply.ground?.key, reply.part?.buildKey];
    };
    const [off, both] = [keys("off"), keys("both")];
    expect(off.every((key) => key !== undefined)).toBe(true);
    expect(both[0]).not.toBe(off[0]);
    expect(both[1]).not.toBe(off[1]);
  });
});

describe("what lies on the ground of all cells", () => {
  // WHY: better heights come late, and so does the water of a neighbour that
  // levels the ground. Without both in the key the water and the steps stay on
  // the ground of before, under the new one or over it.
  it("is built again on other heights and on ground the water levels", () => {
    let stamp = 0;
    const surface = { indices: new Uint32Array(3) } as WaterSurfaceMesh;
    const world = cityWorld({
      fillWater: () => ({ surface, jets: [] }),
      buildNear: () => ({ mesh: {} }) as CityDetails,
      water: {
        relevel: () => undefined,
        stampOf: () => stamp,
        heightsFor: () => undefined,
      },
    });
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    const keys = () => {
      const { openWater, near } = world.builder.forUpdate({
        ...world.request(),
        water: true,
        detail: { ...NO_CITY_DETAIL, near: true },
      });
      return [openWater!.key, near!.key];
    };
    const first = keys();
    expect(keys()).toEqual(first);
    world.raiseGround(2);
    const raised = keys();
    stamp = 1;
    const levelled = keys();
    for (const i of [0, 1]) {
      expect(new Set([first[i], raised[i], levelled[i]]).size).toBe(3);
    }
  });
});

describe("the times of the steps", () => {
  // WHY: a cell's time must hold everything that cell costs the worker, and
  // neither the paint nor the squares, or the log blames the wrong step.
  it("times each cell build and each paint, and nothing else", () => {
    const steps: string[] = [];
    const world = cityWorld({
      paint: () => {
        steps.push("painting");
        return {} as GroundTint;
      },
      timed: (step) => {
        steps.push(step);
        return () => steps.push(`${step} done`);
      },
    });
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    expect(steps).toEqual([
      "cell",
      "cell done",
      "paint",
      "painting",
      "paint done",
    ]);
    steps.length = 0;
    world.next();
    expect(steps).toEqual([]);
  });
});

describe("the ground paint", () => {
  const painted = () => {
    // Only what it is asked to paint is read here.
    const paint = vi.fn<typeof buildCityGroundTint>(() => ({}) as GroundTint);
    return { paint, world: cityWorld({ paint }) };
  };

  it("is painted once per change of data, and not for other heights", () => {
    const { paint, world } = painted();
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    expect(paint).toHaveBeenCalledTimes(1);
    const [cell] = world.wanted();
    world.arrive(fileOf(cell!, city));
    world.settle();
    expect(paint).toHaveBeenCalledTimes(2);
    world.raiseGround(3);
    world.startUpdate();
    world.finishUpdate();
    world.settle();
    expect(paint).toHaveBeenCalledTimes(2);
    world.setScheme("night");
    world.startUpdate();
    world.finishUpdate();
    expect(paint).toHaveBeenCalledTimes(3);
  });

  it("takes a feature of two files once, from the earlier cell", () => {
    const { paint, world } = painted();
    const make = featureMaker();
    const park = make.box({ leisure: "park" }, 900, 500, 40, 20);
    const old = { ...park, tags: { landuse: "forest" } } as OsmFeature;
    world.startUpdate();
    world.finishUpdate(fileOf(own, [old]));
    for (const cell of world.wanted()) world.arrive(fileOf(cell, [park], 2));
    world.settle();
    expect([...paint.mock.lastCall![0]]).toEqual([old]);
  });

  it("also covers a cell whose buildings failed", () => {
    // WHY: the two are built apart, so the failure of one is no reason to
    // leave the other's ground bare.
    const paint = vi.fn<typeof buildCityGroundTint>(() => ({}) as GroundTint);
    const world = cityWorld({
      paint,
      build: () => {
        throw new Error("no roof");
      },
    });
    const city = smallCity();
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    expect([...paint.mock.lastCall![0]]).toEqual(fileOf(own, city).features);
  });

  it("stays for a step on the far ground, and shows the seven cells", () => {
    // WHY: painting costs a phone seconds. The picture of the seven cells is
    // the same wherever in the user's cell the user stands. The visited cells
    // would make it wider and so every texel coarser.
    const { paint, world } = painted();
    const city = smallCity();
    const [lat, lng] = cellToLatLng(
      gridDisk(own, 2).find((cell) => !ringFlower(HOME).includes(cell))!,
    );
    world.endGroundAt(5568);
    world.visit({ lat, lng }, city);
    world.visit(HOME, city);
    expect(world.held().cells.length).toBeGreaterThan(7);
    const seven = fetchedWindow(ringFlower(HOME), world.extent().clip);
    expect(paint.mock.lastCall![2].window).toEqual(seven);
    const built = world.held().parts.map((part) => part.buildKey);
    paint.mockClear();
    world.startUpdate(at(0, 250));
    world.finishUpdate();
    world.settle();
    expect(world.held().parts.map((part) => part.buildKey)).toEqual(built);
    expect(paint).not.toHaveBeenCalled();
    // On the near ground alone the picture ends where the ground does.
    world.endGroundAt(2400);
    world.startUpdate(HOME);
    world.finishUpdate();
    world.settle();
    expect(paint.mock.lastCall![2].window).toEqual(world.extent().window);
  });

  it("fails alone, is named once, and is tried again by a refresh", () => {
    const { paint, world } = painted();
    paint.mockImplementation(() => {
      throw new Error("no canvas");
    });
    world.startUpdate();
    const reply = world.finishUpdate(fileOf(own, smallCity()));
    expect(reply.part?.cell).toBe(own);
    expect(reply.failed).toBeUndefined();
    expect(reply.paintFailed).toBe("painting the ground failed: no canvas");
    expect(world.next()?.paintFailed).toBeUndefined();
    expect(paint).toHaveBeenCalledTimes(1);
    world.startUpdate();
    expect(world.finishUpdate().paintFailed).toBeDefined();
  });

  // WHY: the painted ground is what a page opens on, and it alone reads the
  // BUILDINGS too: unmapped ground is town where houses stand close. Painted
  // apart from them, a town cut by a cell's edge must become the one town a
  // full build paints as soon as the neighbour is there.
  it("is the picture a full build paints, houses across the edge included", () => {
    const make = featureMaker();
    const edge = FRAME.toEnu({ ...HOME, lng: tileBounds(own).east }).x;
    const town = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((column) =>
      [0, 1, 2, 3].map((row) =>
        make.box(
          { building: "house" },
          edge - 80 + column * 30,
          row * 30,
          12,
          12,
        ),
      ),
    );
    const city = [...town, make.box({ leisure: "park" }, 300, 300, 80, 60)];
    const world = cityWorld();
    const expectFullPicture = () => {
      const { scheme, frameOrigin } = world.request();
      const { clip } = world.extent();
      const { cells, ground } = world.held();
      const files = cells.map((cell) => world.sources.resultOf(cell)!);
      const all = new Map(
        files.flatMap((f) => f.features).map((f) => [featureKey(f), f]),
      );
      const { groundTint } = buildCity(
        [...all.values()],
        world.sources.ground(frameOrigin),
        demoCityOptions({
          window: fetchedWindow(cells, clip)!,
          scheme,
          groundTint: true,
          inventedRoofs: true,
          markings: true,
        }),
      );
      // Millions of texels: compared as bytes, the rest as it is.
      const { classes, ...rest } = ground!.tint!;
      const { classes: full, ...fullRest } = groundTint!;
      expect(rest).toEqual(fullRest);
      expect(Buffer.compare(classes, full)).toBe(0);
      return groundTint!;
    };
    world.setScheme("painted");
    world.startUpdate();
    world.finishUpdate(fileOf(own, city));
    const alone = expectFullPicture();
    for (const cell of world.wanted()) world.arrive(fileOf(cell, city));
    world.settle();
    const joined = expectFullPicture();
    const townM2 = ({ shares, width, height, texelM }: GroundTint) =>
      (shares.residential ?? 0) * width * height * texelM ** 2;
    expect(townM2(alone)).toBeGreaterThan(0);
    expect(townM2(joined)).toBeGreaterThan(1.2 * townM2(alone));
    // The switch to a scheme without the town rule, and back.
    for (const scheme of ["today", "painted"] as const) {
      world.setScheme(scheme);
      world.startUpdate();
      world.finishUpdate();
      world.settle();
      const { shares } = expectFullPicture();
      expect((shares.residential ?? 0) > 0).toBe(scheme === "painted");
    }
  });

  it("is absent where no ground is drawn, and said so once", () => {
    const { paint, world } = painted();
    const drawn = { parts: {} };
    world.startUpdate();
    world.finishUpdate(fileOf(own, smallCity()));
    paint.mockClear();
    const request = { ...world.request(), groundTint: false, drawn };
    const builder = world.builder;
    const { ground } = builder.forUpdate(request);
    expect(ground).toEqual({
      key: "none",
      frameOrigin: request.frameOrigin,
    });
    expect(
      builder.forUpdate({
        ...request,
        drawn: { ...drawn, ground: "none" },
      }).ground,
    ).toBeUndefined();
    expect(paint).not.toHaveBeenCalled();
  });
});

function everyThird(positions: Float32Array): number[] {
  return [...positions].filter((_value, i) => i % 3 === 1);
}

function shiftEast(feature: OsmFeature, metres: number) {
  if (feature.type !== "way") throw new Error(featureKey(feature));
  return feature.geometry.map((p) => {
    const { x, y } = FRAME.toEnu(p);
    return FRAME.toLatLng({ x: x + metres, y });
  });
}
