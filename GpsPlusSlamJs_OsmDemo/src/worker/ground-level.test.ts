/**
 * WHY THESE TESTS MATTER. The map and the terrain load side by side: on a first
 * visit the ground is there before any water is known, on the next one after
 * it, and the cells around the user bring more water later still. In each order
 * the page has to end on the same level river with the city standing on it, and
 * no cell may be built again for water that lies elsewhere.
 */

import { cellToLatLng } from "h3-js";
import { describe, expect, it, vi } from "vitest";
import {
  heightfieldFrom,
  type HeightfieldData,
  type LatLng,
  type OsmFeature,
} from "osm-h3";

import {
  cityWorld,
  fileOf,
  FRAME,
  HOME,
  type CityWorldOptions,
} from "./city-world-fixture.js";
import { cellUnder, ringFlower } from "./cell-order.js";
import { createGroundLevel, createGroundWater } from "./ground-level.js";
import { createHeldTerrain } from "./held-terrain.js";

const CELL = cellUnder(HOME);
const NEIGHBOURS = ringFlower(HOME).filter((cell) => cell !== CELL);

/** A grid to 2400 m, its low ground at `baseM`, with a ridge of 30 m every 300 m from west to east. */
function ridges(baseM = 10): HeightfieldData {
  const side = 401;
  const heights = new Float32Array(side * side);
  heights.forEach((_, i) => {
    heights[i] = baseM + ((i % side) % 25 === 0 ? 30 : 0);
  });
  return {
    heights,
    side,
    extentM: 2400,
    centreEnu: { x: 0, y: 0 },
    datum: 0,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 30,
    nearReliefM: 30,
  };
}

let nextId = 1;
/** A pond of 600 by 200 m in the middle of a cell. */
function pondIn(cell: string): OsmFeature {
  const [lat, lng] = cellToLatLng(cell);
  const { x, y } = FRAME.toEnu({ lat, lng });
  const corners = [
    [-300, -100],
    [300, -100],
    [300, 100],
    [-300, 100],
    [-300, -100],
  ] as const;
  return {
    type: "way",
    id: nextId++,
    tags: { natural: "water" },
    geometry: corners.map(([dx, dy]) =>
      FRAME.toLatLng({ x: x + dx, y: y + dy }),
    ),
  };
}

/** The highest ground in the middle of a cell. */
function highestIn(field: HeightfieldData, cell: string): number {
  const [lat, lng] = cellToLatLng(cell);
  const { x, y } = FRAME.toEnu({ lat, lng });
  const { heightAt } = heightfieldFrom(field);
  return Math.max(
    ...Array.from({ length: 50 }, (_, i) =>
      heightAt({ x: x - 250 + i * 10, y }),
    ),
  );
}

/** The worker's held terrain and city builder, joined as in the worker. */
function worker() {
  // The parts themselves are not the matter here.
  const build = vi.fn(() => ({ geometry: {} }));
  const map: { world?: ReturnType<typeof cityWorld> } = {};
  const frameOrigin = (): LatLng => HOME;
  const terrain = createHeldTerrain(
    createGroundLevel({
      held: () => map.world?.sources.held() ?? [],
      resultOf: (cell) => map.world?.sources.resultOf(cell),
      frameOrigin,
    }),
  );
  let centre: LatLng | undefined = HOME;
  const world = cityWorld({
    build: build as unknown as NonNullable<CityWorldOptions["build"]>,
    paint: () => undefined as never,
    water: createGroundWater({ terrain, frameOrigin, centre: () => centre }),
  });
  map.world = world;
  return {
    world,
    terrain,
    build,
    land(grid: HeightfieldData) {
      terrain.heightsChanged();
      terrain.hold(grid);
    },
    standElsewhere() {
      centre = { lat: HOME.lat + 1, lng: HOME.lng };
    },
  };
}

describe("the ground under the water of the held cells", () => {
  it("is levelled when the water comes after the terrain, and sent once", () => {
    const { world, terrain, land } = worker();
    land(ridges());
    // WHAT THE TERRAIN'S REPLY CARRIED: nothing is known of the water yet.
    expect(highestIn(terrain.grid!, CELL)).toBeGreaterThan(25);
    const drawn = terrain.version;
    world.startUpdate();
    const reply = world.finishUpdate(fileOf(CELL, [pondIn(CELL)]));
    expect(reply.part?.cell).toBe(CELL);
    expect(reply.heights?.version).not.toBe(drawn);
    expect(highestIn(reply.heights!.field, CELL)).toBe(10);
    // THE RAW HEIGHTS STAY: the next cell's water is levelled from them.
    expect(highestIn(terrain.raw!, CELL)).toBeGreaterThan(25);
    // The page says what it draws, and is not sent it again.
    const { request } = world;
    const { version } = reply.heights!;
    const asked = {
      ...request(),
      drawn: { ...request().drawn!, heights: version },
    };
    const next = world.builder.forNextCell(asked);
    expect(next?.heights).toBeUndefined();
    expect(next?.owed).toBe(0);
  });

  it("is level at once when the terrain comes after the water", () => {
    const { world, terrain, land } = worker();
    world.startUpdate();
    world.finishUpdate(fileOf(CELL, [pondIn(CELL)]));
    land(ridges());
    expect(highestIn(terrain.grid!, CELL)).toBe(10);
  });

  it("cuts no hill beside a coast before its own cell is held", () => {
    // THE COAST OF ONE CELL says nothing of the next one: hills there sank to
    // the sea on every first load and grew back when their cell came.
    const { world, terrain, land } = worker();
    const [far] = NEIGHBOURS;
    const [[, homeLng], [, farLng]] = [cellToLatLng(CELL), cellToLatLng(far!)];
    const north = Math.max(cellToLatLng(CELL)[0], cellToLatLng(far!)[0]) + 0.05;
    // Its sea on the right, so to the south.
    const coast: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { natural: "coastline" },
      geometry: [
        { lat: north, lng: Math.min(homeLng, farLng) - 0.1 },
        { lat: north, lng: Math.max(homeLng, farLng) + 0.1 },
      ],
    };
    land(ridges());
    world.startUpdate();
    world.finishUpdate({ ...fileOf(CELL, []), features: [coast] });
    expect(highestIn(terrain.grid!, CELL)).toBe(10);
    expect(highestIn(terrain.grid!, far!)).toBeGreaterThan(25);
    world.arrive(fileOf(far!, []));
    world.settle();
    expect(highestIn(terrain.grid!, far!)).toBe(10);
  });

  it("takes better heights under known water", () => {
    const { world, terrain, land } = worker();
    land(ridges());
    world.startUpdate();
    world.finishUpdate(fileOf(CELL, [pondIn(CELL)]));
    const stamp = terrain.gridStamp;
    land(ridges(12));
    expect(highestIn(terrain.grid!, CELL)).toBe(12);
    expect(terrain.gridStamp).not.toBe(stamp);
  });

  it("levels a second cell's water without building the first again", () => {
    const { world, terrain, build, land } = worker();
    land(ridges());
    world.startUpdate();
    world.finishUpdate(fileOf(CELL, [pondIn(CELL)]));
    const [far] = NEIGHBOURS;
    // Inside the grid, or there is nothing to level.
    const [lat, lng] = cellToLatLng(far!);
    const { x, y } = FRAME.toEnu({ lat, lng });
    expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(2700);
    world.arrive(fileOf(far!, [pondIn(far!)]));
    expect(world.settle()).toEqual([far]);
    expect(build).toHaveBeenCalledTimes(2);
    expect(highestIn(terrain.grid!, CELL)).toBe(10);
  });

  it("builds a drawn cell again when water changes its own ground", () => {
    // A river of the next cell that runs on into this one, which its own
    // download did not have.
    const { world, land } = worker();
    land(ridges());
    world.startUpdate();
    world.finishUpdate(fileOf(CELL, []));
    const [far] = NEIGHBOURS;
    const late = pondIn(CELL);
    world.arrive({ ...fileOf(far!, []), features: [late] });
    expect(new Set(world.settle())).toEqual(new Set([CELL, far]));
  });

  it("sends no ground of another place", () => {
    const { world, land, standElsewhere } = worker();
    land(ridges());
    standElsewhere();
    world.startUpdate();
    const reply = world.finishUpdate(fileOf(CELL, [pondIn(CELL)]));
    expect(reply.heights).toBeUndefined();
  });

  it("stays raw while nobody knows the grid's frame", () => {
    const grid = ridges();
    const level = createGroundLevel({
      held: () => [CELL],
      resultOf: () => fileOf(CELL, [pondIn(CELL)]),
      frameOrigin: () => undefined,
    });
    expect(level(grid)).toBe(grid);
  });
});
