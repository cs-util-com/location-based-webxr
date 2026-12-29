/**
 * WHY THESE TESTS MATTER. The height data keeps a bridge as part of the ground,
 * so a river climbed a hill of up to 60 m under it, and the bridge over that
 * hill. Every builder reads the grid that is levelled here: what it gets wrong
 * moves houses, streets and people.
 */

import { gridDisk, latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import type { HeightfieldData } from "../elevation/heightfield.js";
import type { OsmFeature, OsmTags } from "../model/osm-feature.js";
import { enuFrameAt } from "./enu.js";
import { createLevelWater, levelledByAmong } from "./level-water.js";

const FRAME = enuFrameAt({ lat: 41, lng: -8 });
const SPACING = 12;

type Heights = (x: number, y: number) => number;

/** A grid to 480 m around `centreEnu`. */
function gridOf(heightAt: Heights, centreEnu = { x: 0, y: 0 }) {
  const side = 81;
  const extentM = 480;
  const heights = new Float32Array(side * side);
  for (let i = 0; i < heights.length; i += 1) {
    const x = (i % side) * SPACING - extentM + centreEnu.x;
    const y = Math.floor(i / side) * SPACING - extentM + centreEnu.y;
    heights[i] = heightAt(x, y);
  }
  return {
    heights,
    side,
    extentM,
    centreEnu,
    datum: 7,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 0,
    nearReliefM: 0,
  } satisfies HeightfieldData;
}

/** The stored height of the post at an ENU point. */
function postAt(grid: HeightfieldData, x: number, y: number): number {
  const at = (v: number, centre: number) =>
    Math.round((v - centre + grid.extentM) / SPACING);
  const { x: cx, y: cy } = grid.centreEnu;
  return grid.heights[at(y, cy) * grid.side + at(x, cx)]!;
}

let nextId = 1;
function box(
  tags: OsmTags,
  [west, south, east, north]: readonly [number, number, number, number],
): OsmFeature {
  const corners = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ] as const;
  return {
    type: "way",
    id: nextId++,
    tags,
    geometry: corners.map(([x, y]) => FRAME.toLatLng({ x, y })),
  };
}

const RIVER = box({ natural: "water" }, [-900, -50, 900, 50]);
/** The map cells all of a test grid lies in. */
const CELLS = gridDisk(latLngToCell(41, -8, 7), 1);
const level = (grid: HeightfieldData, ...features: OsmFeature[]) =>
  createLevelWater()(grid, FRAME, levelledByAmong(features), CELLS);

/** A bridge along `x` that goes on far over both banks of the river. */
const deckOver = (x: number): OsmFeature => ({
  type: "way",
  id: nextId++,
  tags: { highway: "tertiary", bridge: "yes" },
  geometry: [-300, 300].map((y) => FRAME.toLatLng({ x, y })),
});

/** A hill of 30 m along x = 0, as a bridge leaves it in the heights. */
const hump = (x: number) => Math.max(0, 30 - Math.abs(x));

describe("createLevelWater", () => {
  it("takes the hump of a bridge out of the river, and leaves the land behind the bank", () => {
    const raw = gridOf((x) => hump(x));
    const grid = level(raw, RIVER);
    expect(postAt(grid, 0, 0)).toBe(0);
    expect(postAt(grid, 0, 48)).toBe(0);
    expect(postAt(grid, 0, 72)).toBe(30);
    // THE RAW GRID IS KEPT: the next map cell levels it again.
    expect(postAt(raw, 0, 0)).toBe(30);
    expect(grid.datum).toBe(raw.datum);
  });

  it("takes the foot of a bridge off the bank, and leaves a quay and a cliff", () => {
    // It runs along x = 0, far over both banks.
    const bridge = deckOver(0);
    // Behind the bank the bridge goes on over land, as wide as the grid sees.
    const abutment = (x: number, y: number) =>
      y > 50 ? (Math.abs(x) < 13 ? 40 : 6) : 0;
    const cut = level(gridOf(abutment), RIVER, bridge);
    expect(postAt(cut, 0, 60)).toBe(40);
    const narrow = (x: number, y: number) =>
      y > 50 ? (Math.abs(x) < 7 ? 40 : 6) : 0;
    const grid = level(gridOf(narrow), RIVER, bridge);
    expect(postAt(grid, 0, 60)).toBe(6);
    // ONLY BESIDE THE WATER: farther in it may be a house or a rock.
    expect(postAt(grid, 0, 72)).toBe(40);
    // A quay that ends, and a low mound, are real as often as not.
    const mound = (x: number, y: number) =>
      y > 50 ? (Math.abs(x) < 7 ? 13 : 6) : 0;
    expect(postAt(level(gridOf(mound), RIVER, bridge), 0, 60)).toBe(13);
    const cliff = (_: number, y: number) => (y > 50 ? 60 : 0);
    expect(postAt(level(gridOf(cliff), RIVER, bridge), 0, 60)).toBe(60);
    // A ROCK where no bridge is near is a rock.
    expect(postAt(level(gridOf(narrow), RIVER), 0, 60)).toBe(40);
    expect(postAt(level(gridOf(narrow), RIVER, deckOver(45)), 0, 60)).toBe(40);
    expect(postAt(level(gridOf(narrow), RIVER, deckOver(25)), 0, 60)).toBe(6);
  });

  it("levels a river across, whose banks the heights smear into it", () => {
    const grid = level(
      gridOf((_, y) => Math.abs(y) / 5),
      RIVER,
    );
    expect(postAt(grid, 100, 48)).toBe(postAt(grid, 100, 0));
  });

  it("does not spread wrong pits in the heights", () => {
    // ONE HEIGHT SOURCE HOLDS PITS of hundreds of metres in New York's rivers.
    // Between two of them, or at a river's end, all the water sank to them.
    const pits: Heights = (x, y) =>
      Math.abs(x) === 144 && y === 0 ? -864 : hump(x);
    const grid = level(gridOf(pits), RIVER);
    expect(postAt(grid, 144, 0)).toBe(-864);
    for (const x of [-60, -12, 0, 12]) expect(postAt(grid, x, 0)).toBe(0);
    // THE CASPIAN SEA lies at -28 m, and is levelled.
    const low = level(
      gridOf((x) => hump(x) - 28),
      RIVER,
    );
    expect(postAt(low, 0, 0)).toBe(-28);
  });

  it("lets a river fall along its way, and drop at a weir", () => {
    // ONE LEVEL PER RIVER would put its lower end on a dam.
    const fall: Heights = (x) => x / 100 + (x > 0 ? 3 : 0);
    const raw = gridOf((x) => fall(x, 0) + hump(x - 240));
    const grid = level(raw, RIVER);
    for (const x of [-240, -12, 12, 120]) {
      expect(postAt(grid, x, 0)).toBeCloseTo(fall(x, 0), 4);
    }
    expect(Math.abs(postAt(grid, 240, 0) - fall(240, 0))).toBeLessThan(0.7);
  });

  it("gives a pond on a slope one level, its lowest", () => {
    const pond = box({ natural: "water" }, [-40, -40, 40, 40]);
    const grid = level(
      gridOf((x) => x / 10),
      pond,
    );
    const levels = [-36, 0, 36].map((x) => postAt(grid, x, 0));
    expect(new Set(levels).size).toBe(1);
    expect(levels[0]).toBeCloseTo(-3.6, 4);
  });

  it("keeps two waters apart that do not touch", () => {
    // A LOCK, A RESERVOIR above its dam: near each other, not on one level.
    const lower = box({ natural: "water" }, [-300, -50, -20, 50]);
    const upper = box({ natural: "water" }, [20, -50, 300, 50]);
    const grid = level(
      gridOf((x) => (x < 0 ? 0 : 20)),
      lower,
      upper,
    );
    expect(postAt(grid, 36, 0)).toBe(20);
    expect(postAt(grid, -36, 0)).toBe(0);
  });

  it("levels the sea beside a coast", () => {
    const coast: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { natural: "coastline" },
      geometry: [-900, 900].map((x) => FRAME.toLatLng({ x, y: 5 })),
    };
    const grid = level(
      gridOf((x) => hump(x)),
      coast,
    );
    expect(postAt(grid, 0, -60)).toBe(0);
    expect(postAt(grid, 0, 60)).toBe(30);
  });

  it("leaves the ground at both ends of a bridge", () => {
    // MAPPED FROM QUAY TO QUAY it often ends over the edge of the water. Its
    // ends sank to the river with the posts round them, by a metre in every
    // tenth bridge: the street dived into the water, and the deck was torn.
    const deck = (from: number, to: number): OsmFeature => ({
      type: "way",
      id: nextId++,
      tags: { highway: "tertiary", bridge: "yes" },
      geometry: [from, to].map((y) => FRAME.toLatLng({ x: 0, y })),
    });
    const raw = gridOf((x) => hump(x));
    const grid = level(raw, RIVER, deck(-46, 46));
    for (const y of [-48, 48]) expect(postAt(grid, 0, y)).toBe(30);
    for (const y of [-24, 0, 24]) expect(postAt(grid, 0, y)).toBe(0);
    // IN TWO WAYS it still has two ends, and none in the river.
    const two = level(raw, RIVER, deck(-46, 1), deck(1, 46));
    expect(two.heights).toEqual(grid.heights);
    // The second way comes with a later map cell.
    const levels = createLevelWater();
    const [first, second] = [deck(-46, 1), deck(1, 46)];
    levels(raw, FRAME, levelledByAmong([RIVER, first]), CELLS);
    const all = levelledByAmong([RIVER, first, second]);
    expect(levels(raw, FRAME, all, CELLS).heights).toEqual(grid.heights);
  });

  it("does not take the bridge above for the ground at a bridge's end", () => {
    // TWO DECKS, ONE OVER THE OTHER: the heights hold the upper one, 40 m up, also
    // where the lower one meets the bank. Kept there, it stood as a cone in the
    // river, and street and water climbed it.
    const over = (layer: string, x: number, reach: number): OsmFeature => ({
      type: "way",
      id: nextId++,
      tags: { highway: "tertiary", bridge: "yes", layer },
      geometry: [-reach, reach].map((y) => FRAME.toLatLng({ x, y })),
    });
    // A deck two posts wide, over banks of 6 m.
    const decks: Heights = (x, y) =>
      Math.abs(x) < 13 ? 40 : Math.abs(y) > 50 ? 6 : 0;
    const raw = gridOf(decks);
    const grid = level(raw, RIVER, over("1", 1, 49), over("2", 3, 300));
    for (const y of [-60, -48, 0, 48, 60]) {
      for (const x of [0, 12]) expect(postAt(grid, x, y)).toBeLessThan(7);
    }
    // WITHOUT A HIGHER BRIDGE there it is what the bridge stands on: a cliff.
    for (const other of [[], [over("1", 3, 300)], [over("2", 60, 300)]]) {
      const alone = level(raw, RIVER, over("1", 1, 49), ...other);
      expect(postAt(alone, 0, 48)).toBe(40);
    }
    // A real cliff stays under a higher bridge too: it is no narrow peak.
    const cliff = gridOf((_, y) => (Math.abs(y) > 40 ? 40 : 0));
    const high = level(cliff, RIVER, over("1", 1, 49), over("2", 3, 300));
    expect(postAt(high, 0, 48)).toBe(40);
    expect(postAt(high, 0, 60)).toBe(40);
  });

  it("takes feet off the bank only where the posts are close", () => {
    // IN THE COARSE RING a peak one post wide is 48 m wide: a hill.
    const foot = (spacing: number) => {
      const heights = gridOf(() => 0).heights.map((_, i) => {
        const [col, row] = [i % 81, Math.floor(i / 81)];
        if (row < 45) return 0;
        return col === 40 ? 40 : 6;
      });
      const extentM = 40 * spacing;
      const grid = { ...gridOf(() => 0), heights, extentM };
      const water = box({ natural: "water" }, [
        -99 * spacing,
        -99 * spacing,
        99 * spacing,
        4.5 * spacing,
      ]);
      return level(grid, water, deckOver(0)).heights[45 * 81 + 40];
    };
    expect(foot(12)).toBe(6);
    expect(foot(48)).toBe(40);
  });

  it("levels a narrow canal through the ends of its bridges", () => {
    // TWO POSTS WIDE, it is closed from bank to bank by the posts that keep
    // their ground there: the water behind a bridge stayed metres too high.
    const canal = box({ natural: "water" }, [-900, -6, 900, 18]);
    const decks = [-30, 30].map((x): OsmFeature => ({
      type: "way",
      id: nextId++,
      tags: { highway: "residential", bridge: "yes" },
      geometry: [-5, 17].map((y) => FRAME.toLatLng({ x, y })),
    }));
    const raw = gridOf((x) => hump(x / 2));
    const grid = level(raw, canal, ...decks);
    for (const y of [0, 12]) {
      for (const x of [-48, -12, 0, 12, 48]) expect(postAt(grid, x, y)).toBe(0);
      // THE ENDS KEEP THEIRS, in the water as on the bank.
      for (const x of [-36, -24, 24, 36]) {
        expect(postAt(grid, x, y)).toBe(postAt(raw, x, y));
      }
    }
  });

  it("takes nothing for sea where no map cell is held", () => {
    // BEYOND THE LOADED MAP the nearest coast only guesses: real hills on the
    // far shore of a bay were cut down to the water until their cell came.
    const coast: OsmFeature = {
      type: "way",
      id: nextId++,
      tags: { natural: "coastline" },
      geometry: [-9000, 9000].map((x) => FRAME.toLatLng({ x, y: 5 })),
    };
    // The edge between two cells runs through this grid.
    const home = latLngToCell(41, -8, 7);
    const cellAt = (x: number, y: number) => {
      const { lat, lng } = FRAME.toLatLng({ x, y });
      return latLngToCell(lat, lng, 7);
    };
    let edge = 0;
    while (cellAt(edge, -60) === home) edge += SPACING;
    const centre = { x: edge, y: 0 };
    const raw = gridOf(
      (x) => hump(x - edge + 240) + hump(x - edge - 240),
      centre,
    );
    const levels = createLevelWater();
    const water = levelledByAmong([coast]);
    expect(levels(raw, FRAME, water, [])).toBe(raw);
    const first = levels(raw, FRAME, water, [home]);
    expect(postAt(first, edge - 240, -60)).toBe(0);
    expect(postAt(first, edge + 240, -60)).toBe(30);
    // ITS CELL ARRIVES, and brings no water of its own.
    const both = levels(raw, FRAME, water, [home, cellAt(edge + 240, -60)]);
    expect(postAt(both, edge + 240, -60)).toBe(0);
    expect(postAt(both, edge + 240, 60)).toBe(30);
  });

  it("reads the water where the grid lies, not at the frame's origin", () => {
    // THE WINDOW FOLLOWS THE USER, the frame stays.
    const lake = box({ natural: "water" }, [300, -50, 600, 50]);
    const raw = gridOf((x) => hump(x - 450), { x: 240, y: 0 });
    const grid = level(raw, lake);
    expect(postAt(grid, 456, 0)).toBe(0);
    expect(postAt(grid, 456, 72)).toBe(postAt(raw, 456, 72));
    expect(postAt(grid, 216, 0)).toBe(postAt(raw, 216, 0));
  });

  it("is the same grid where no water changes a height", () => {
    // A NEW GRID MEANS A NEW CITY: every cell is built again.
    const flat = gridOf(() => 4);
    expect(level(flat, RIVER)).toBe(flat);
    const hill = gridOf((x) => hump(x));
    expect(level(hill)).toBe(hill);
    expect(
      level(hill, box({ natural: "water", tunnel: "yes" }, [-90, -50, 90, 50])),
    ).toBe(hill);
  });

  it("reaches as far in the coarse ring as in the middle", () => {
    // THE RING HAS A POST EVERY 48 M: counted in posts, the reach was four
    // times as long there and flattened a falling river.
    const fine = gridOf((x) => x / 10);
    const pad = 10;
    const side = fine.side + 2 * pad;
    const offset = (i: number) =>
      i < pad
        ? -480 - (pad - i) * 48
        : i > pad + 80
          ? 480 + (i - pad - 80) * 48
          : (i - pad) * SPACING - 480;
    const heights = Float32Array.from(
      { length: side * side },
      (_, i) => offset(i % side) / 10,
    );
    const ringed: HeightfieldData = {
      ...fine,
      heights,
      side,
      extentM: 960,
      fine: { side: fine.side, extentM: fine.extentM },
    };
    const grid = level(
      ringed,
      box({ natural: "water" }, [-2000, -500, 2000, 500]),
    );
    const row = ((side - 1) / 2) * side;
    // The upper end is the one place where a falling river is lowered. WHERE THE
    // SPACINGS MEET it is too, by less than it falls to the next post.
    for (let col = 0; offset(col) < 960 - 192; col += 1) {
      const lowered = offset(col) / 10 - grid.heights[row + col]!;
      expect(lowered).toBeLessThan(4.8);
      expect(lowered).toBeGreaterThan(-0.001);
    }
    expect(grid.heights[row + side - 1]).toBeGreaterThan(96 - 25);
  });

  it("ends the same in whatever order the water comes", () => {
    // THE MAP ARRIVES CELL BY CELL, the heights before, between or after it.
    const raw = gridOf((x) => hump(x));
    const north = box({ natural: "water" }, [-900, 100, 900, 200]);
    const [first, second] = [[RIVER], [RIVER, north]].map(levelledByAmong);
    const levels = createLevelWater();
    expect(levels(raw, FRAME, [], CELLS)).toBe(raw);
    const once = levels(raw, FRAME, first!, CELLS);
    expect(postAt(once, 0, 0)).toBe(0);
    expect(postAt(once, 0, 144)).toBe(30);
    // NOTHING NEW is the same grid again: nothing has to be built for it.
    expect(levels(raw, FRAME, first!, CELLS)).toBe(once);
    const both = levels(raw, FRAME, second!, CELLS);
    expect(both.heights).toEqual(level(raw, north, RIVER).heights);
    // BETTER HEIGHTS under known water, and a window that moved on.
    const better = gridOf((x) => hump(x) + 1);
    expect(postAt(levels(better, FRAME, first!, CELLS), 0, 0)).toBe(1);
    const moved = gridOf((x) => hump(x), { x: 240, y: 24 });
    expect(postAt(levels(moved, FRAME, second!, CELLS), 0, 0)).toBe(0);
    expect(postAt(levels(moved, FRAME, second!, CELLS), 0, 72)).toBe(30);
  });

  it("never raises a post, and of the land lowers only high narrow banks (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 40 }), {
          minLength: 81,
          maxLength: 81,
        }),
        (profile) => {
          const raw = gridOf((x) => profile[Math.round((x + 480) / SPACING)]!);
          const grid = level(raw, RIVER);
          raw.heights.forEach((height, i) => {
            const y = Math.floor(i / raw.side) * SPACING - 480;
            const after = grid.heights[i]!;
            const isWater = Math.abs(y) < 50;
            const isBank = Math.abs(y) === 60;
            const isFoot = isBank && height - after >= 8;
            expect(isWater ? after <= height : after === height || isFoot).toBe(
              true,
            );
          });
          // Levelled again it stays: a further cell does not lower it more.
          expect(level(grid, RIVER)).toBe(grid);
        },
      ),
      { numRuns: 20 },
    );
  });
});
