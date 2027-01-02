import { enuFrameAt } from "osm-h3";
import { describe, expect, it } from "vitest";

import { cityPart, FIXTURE_ORIGIN } from "./city-part-fixture.js";
import {
  applyCityUpdate,
  cityTroubleNote,
  drawnKeys,
  EMPTY_CITY,
  fallbackBuildingsOf,
  inFrame,
  partShift,
  placedCity,
  sameDrawing,
  type HeldCity,
  wholeCityPart,
  withoutAnswer,
  withoutTrouble,
} from "./held-city.js";
import type { CityPart, CityUpdate } from "./worker/protocol.js";

const part = (cell: string, buildKey = "1", over: Partial<CityPart> = {}) =>
  cityPart({ cell, buildKey, ...over });
const names = (city: HeldCity) =>
  city.parts.map((one) => `${one.cell}${one.buildKey}`);

/** A city of `cells`, every one built. */
function cityOf(...cells: string[]): HeldCity {
  return cells.reduce(
    (city, cell, i) =>
      applyCityUpdate(city, {
        part: part(cell),
        cells,
        owed: cells.length - 1 - i,
      }),
    EMPTY_CITY,
  );
}

describe("applyCityUpdate", () => {
  // WHY: a tap or an arriving cell must not touch what is already drawn; a
  // copied part would be uploaded to the GPU again.
  it("replaces the part of the same cell and keeps the others as they are", () => {
    const before = cityOf("a", "b");
    const after = applyCityUpdate(before, {
      part: part("b", "2"),
      cells: ["a", "b"],
      owed: 0,
    });
    expect(names(after)).toEqual(["a1", "b2"]);
    expect(after.parts[0]).toBe(before.parts[0]);
  });

  // WHY: after a move the cells that left still fill the view until the new
  // ones stand; dropped at once they leave a hole for seconds.
  it("keeps the part of a cell that left until nothing is owed", () => {
    const moved = { cells: ["b", "c"], owed: 1 };
    const between = applyCityUpdate(cityOf("a", "b"), moved);
    expect(names(between)).toEqual(["b1", "a1"]);
    const done = applyCityUpdate(between, {
      part: part("c"),
      cells: ["b", "c"],
      owed: 0,
    });
    expect(names(done)).toEqual(["b1", "c1"]);
  });

  // WHY: a cell whose build failed is left out of the cells, so without this
  // the failure would also take away the older build that still stands.
  it("keeps what was drawn of a cell whose new build failed", () => {
    const after = applyCityUpdate(cityOf("a", "b"), {
      cells: ["a"],
      owed: 0,
      failed: {
        cell: "b",
        message: "no",
        failedBuild: {
          colourScheme: "today",
          inventedRoofs: true,
          markings: true,
        },
      },
    });
    expect(names(after)).toEqual(["a1", "b1"]);
  });

  // WHY: the reply that told of the failure can be lost. The list every reply
  // carries must then hold the drawing and say what is missing, and must let
  // go of the drawing once the cell is out of view.
  it("keeps and names a failed cell for as long as replies list it", () => {
    const listed = applyCityUpdate(cityOf("a", "b"), {
      cells: ["a"],
      owed: 0,
      failedCells: ["b"],
    });
    expect(names(listed)).toEqual(["a1", "b1"]);
    expect(cityTroubleNote(listed)).toBe("⚠ map cells not built: b");
    const gone = applyCityUpdate(listed, { cells: ["a"], owed: 0 });
    expect(names(gone)).toEqual(["a1"]);
  });

  it("keeps the ground paint unless a new one came", () => {
    const painted = applyCityUpdate(EMPTY_CITY, {
      cells: [],
      owed: 0,
      ground: { key: "g", frameOrigin: FIXTURE_ORIGIN },
    });
    expect(applyCityUpdate(painted, { cells: [], owed: 0 }).ground?.key).toBe(
      "g",
    );
  });
});

/**
 * WHY THESE TESTS MATTER. The houses of a new cell come seconds before its
 * streets. Their buffers moved to the page then, so the part that follows has
 * none: joined wrongly, a cell ends with streets and no house.
 */
describe("the houses ahead of their cell", () => {
  const buildings = [{} as CityPart["buildings"][number]];
  const houses = part("a", "houses of 1", { buildings, volumes: 3 });
  const rest = part("a", "1", {
    housesAhead: "houses of 1",
    volumes: 3,
    roadCount: 2,
  });
  const cells = ["a"];

  it("stay as they are when the rest comes", () => {
    const first = applyCityUpdate(EMPTY_CITY, { part: houses, cells, owed: 1 });
    expect(drawnKeys(first).parts).toEqual({ a: "houses of 1" });
    const whole = applyCityUpdate(first, { part: rest, cells, owed: 0 });
    expect(names(whole)).toEqual(["a1"]);
    expect(whole.parts[0]?.roadCount).toBe(2);
    // THE SAME LIST, or they go to the GPU a second time.
    expect(whole.parts[0]?.buildings).toBe(buildings);
  });

  it("are asked for again when they are not the ones the rest belongs to", () => {
    for (const before of [EMPTY_CITY, cityOf("a")]) {
      const after = applyCityUpdate(before, { part: rest, cells, owed: 0 });
      expect(after.parts).toEqual(before.parts);
    }
  });
});

describe("wholeCityPart", () => {
  // WHY: a switch that rebuilds the city says "Applying" until this names a
  // part. Told of the first rebuilt cell, it would say done and unlock while
  // the cells around it still show the old choice, for seconds in a big city.
  it("names none until every cell is built with the choice, then one of them", () => {
    const toggled = applyCityUpdate(cityOf("a", "b"), {
      part: part("a", "2", { markings: false }),
      cells: ["a", "b"],
      owed: 1,
    });
    expect(wholeCityPart(toggled)).toBeUndefined();
    const done = applyCityUpdate(toggled, {
      part: part("b", "2", { markings: false }),
      cells: ["a", "b"],
      owed: 0,
    });
    expect(wholeCityPart(done)?.markings).toBe(false);
  });

  // WHY: the part of a cell that could not be rebuilt still shows the old
  // choice. Read from it, the switch would wait for ever.
  it("never names the old part of a cell whose build failed", () => {
    const after = applyCityUpdate(
      applyCityUpdate(cityOf("a", "b"), {
        part: part("b", "2"),
        cells: ["a", "b"],
        owed: 1,
      }),
      {
        cells: ["b"],
        owed: 0,
        failed: {
          cell: "a",
          message: "no",
          failedBuild: {
            colourScheme: "today",
            inventedRoofs: true,
            markings: true,
          },
        },
      },
    );
    expect(wholeCityPart(after)?.buildKey).toBe("2");
    expect(wholeCityPart(EMPTY_CITY)).toBeUndefined();
  });
});

describe("the squares over the cells' edges", () => {
  const squares = (buildKey: string) => ({
    ...part("squares", buildKey),
    roadCount: 0,
  });
  const drawn = applyCityUpdate(cityOf("a"), {
    cells: ["a"],
    owed: 0,
    squares: squares("s"),
  });

  // WHY: they belong to no cell. Taken for a part of one that left, they
  // would go with the next reply; drawn without a key, they would be built
  // and sent with every reply.
  it("stay until others come, named to the worker and drawn with the city", () => {
    const later = applyCityUpdate(drawn, { cells: ["a"], owed: 0 });
    expect(later.squares).toBe(drawn.squares);
    expect(names(later)).toEqual(["a1"]);
    expect(drawnKeys(later)).toEqual({ parts: { a: "1" }, squares: "s" });
    const placed = placedCity(later, {
      frameOrigin: enuFrameAt(FIXTURE_ORIGIN).toLatLng({ x: 10, y: 0 }),
    });
    expect(placed.parts.map((p) => [p.part, p.held])).toEqual([
      [later.parts[0], true],
      [drawn.squares, true],
    ]);
    expect(placed.parts[1]!.shift).toEqual(placed.parts[0]!.shift);
    expect(sameDrawing(drawn, later)).toBe(true);
    const other = applyCityUpdate(later, {
      cells: ["a"],
      owed: 0,
      squares: squares("t"),
    });
    expect(sameDrawing(later, other)).toBe(false);
  });

  it("are named as missing until they come", () => {
    const failed = applyCityUpdate(drawn, {
      cells: ["a"],
      owed: 0,
      squaresFailed: "no ring",
    });
    expect(failed.squares).toBe(drawn.squares);
    const later = applyCityUpdate(failed, { cells: ["a"], owed: 0 });
    expect(cityTroubleNote(later)).toBe("⚠ some squares may be missing");
    const come = { cells: ["a"], owed: 0, squares: squares("t") };
    expect(cityTroubleNote(applyCityUpdate(later, come))).toBe("");
  });
});

describe("drawnKeys", () => {
  // WHY: the worker builds what these keys lack. A cell that left but is
  // still drawn must be named: coming back to it must not build it again.
  it("names every drawn part, a left cell's too, and the paint", () => {
    const city = applyCityUpdate(cityOf("a", "b"), {
      cells: ["b"],
      owed: 1,
      ground: { key: "g", frameOrigin: FIXTURE_ORIGIN },
    });
    expect(drawnKeys(city)).toEqual({ parts: { a: "1", b: "1" }, ground: "g" });
    expect(drawnKeys(EMPTY_CITY)).toEqual({ parts: {} });
  });
});

describe("partShift", () => {
  const at = (referenceHeightM?: number, frameOrigin = FIXTURE_ORIGIN) => ({
    frameOrigin,
    ...(referenceHeightM === undefined ? {} : { referenceHeightM }),
  });

  // WHY: heights are sent relative to their grid's reference. Two parts on
  // two references must meet at one absolute height.
  it("keeps a point at its absolute height when the reference moves", () => {
    const absolute = 57;
    const built = absolute - 50;
    expect(partShift(at(50), at(60))).toEqual({ x: 0, y: 0, up: -10 });
    expect(60 + built + partShift(at(50), at(60)).up).toBe(absolute);
  });

  // WHY: without terrain data a side stands on zero, not on a height; a step
  // taken from a missing number would lift the city by its altitude.
  it("moves nothing up when either side has no terrain data", () => {
    expect(partShift(at(), at(60)).up).toBe(0);
    expect(partShift(at(50), at()).up).toBe(0);
  });

  // WHY: a walk past the anchor's limit moves the frame; what stands around
  // the user must be in place exactly there.
  it("puts a place at the new origin where the old frame had it", () => {
    const next = { lat: FIXTURE_ORIGIN.lat + 0.05, lng: FIXTURE_ORIGIN.lng };
    const user = enuFrameAt(FIXTURE_ORIGIN).toEnu(next);
    const shift = partShift(at(50), at(50, next));
    expect(user.x + shift.x).toBeCloseTo(0, 9);
    expect(user.y + shift.y).toBeCloseTo(0, 9);
    expect(Math.abs(shift.y)).toBeGreaterThan(5000);
  });

  it("is exactly zero for a part built here and now", () => {
    expect(partShift(at(50), at(50))).toEqual({ x: 0, y: 0, up: 0 });
  });
});

describe("cityTroubleNote", () => {
  const failed = (cell: string) => ({
    cell,
    message: "boom",
    failedBuild: {
      colourScheme: "today",
      inventedRoofs: true,
      markings: true,
    },
  });

  // WHY: the cells around the user are built without a message of their own.
  // A hole in the city that nothing explains reads as empty land.
  it("names every cell that could not be built, until its part comes", () => {
    let city = applyCityUpdate(EMPTY_CITY, {
      failed: failed("a"),
      cells: ["b"],
      owed: 1,
    });
    city = applyCityUpdate(city, { part: part("b"), cells: ["b"], owed: 0 });
    expect(cityTroubleNote(city)).toBe("⚠ map cells not built: a");
    city = applyCityUpdate(city, {
      part: part("a"),
      cells: ["b", "a"],
      owed: 0,
    });
    expect(cityTroubleNote(city)).toBe("");
  });

  it("says that the ground is not painted until a paint comes", () => {
    let city = applyCityUpdate(EMPTY_CITY, {
      cells: [],
      owed: 0,
      paintFailed: "no canvas",
    });
    city = applyCityUpdate(city, { cells: [], owed: 0 });
    expect(cityTroubleNote(city)).toBe("⚠ ground paint missing");
    city = applyCityUpdate(city, {
      cells: [],
      owed: 0,
      ground: { key: "g", frameOrigin: FIXTURE_ORIGIN },
    });
    expect(cityTroubleNote(city)).toBe("");
  });

  it("says that asking failed until an answer comes", () => {
    const city = withoutAnswer(cityOf("a"));
    expect(cityTroubleNote(city)).toBe("⚠ the city may be incomplete");
    expect(
      cityTroubleNote(applyCityUpdate(city, { cells: ["a"], owed: 0 })),
    ).toBe("");
  });

  // WHY: every refresh tries what failed again, so its answer starts anew; a
  // note kept over it would name cells far behind the user.
  it("is empty again when a refresh answered", () => {
    const city = applyCityUpdate(EMPTY_CITY, {
      failed: failed("a"),
      cells: [],
      owed: 0,
      paintFailed: "no canvas",
    });
    expect(cityTroubleNote(withoutTrouble(city))).toBe("");
  });
});

describe("sameDrawing", () => {
  // WHY: each refresh is followed by one question that usually brings
  // nothing. Drawing the city again for it would hold the page for nothing.
  it("is true only when a reply changed nothing that is drawn", () => {
    const city = cityOf("a", "b");
    const same = { cells: ["a", "b"], owed: 0 };
    const after = (update: Partial<CityUpdate>) =>
      applyCityUpdate(city, { ...same, ...update });
    expect(sameDrawing(city, after({}))).toBe(true);
    expect(sameDrawing(city, after({ part: part("b", "2") }))).toBe(false);
    expect(sameDrawing(city, after({ cells: ["a"] }))).toBe(false);
    // Still drawn, no longer counted.
    expect(sameDrawing(city, after({ cells: ["a"], owed: 1 }))).toBe(false);
    expect(
      sameDrawing(
        city,
        after({ ground: { key: "g", frameOrigin: FIXTURE_ORIGIN } }),
      ),
    ).toBe(false);
  });
});

describe("inFrame", () => {
  const tint = {
    width: 2,
    height: 2,
    texelM: 2,
    originX: -100,
    originY: -200,
    classes: new Uint8Array(4),
    palette: [],
    shares: {},
    skipped: 0,
  };
  const painted = applyCityUpdate(EMPTY_CITY, {
    cells: [],
    owed: 0,
    ground: { key: "g", frameOrigin: FIXTURE_ORIGIN, tint },
  });

  // WHY: the paint lies on the ground. Left at its old numbers after the
  // frame moved, the streets' land use would slide away by kilometres until
  // the next paint arrives.
  it("keeps the ground paint on its place when the frame moves", () => {
    const next = {
      lat: FIXTURE_ORIGIN.lat + 0.05,
      lng: FIXTURE_ORIGIN.lng + 0.02,
    };
    const { x: east, y: north } = enuFrameAt(FIXTURE_ORIGIN).toEnu(next);
    const moved = inFrame(painted, next).ground!;
    expect(north).toBeGreaterThan(5000);
    expect(east).toBeGreaterThan(1000);
    expect(moved.tint!.originY).toBeCloseTo(-200 - north, 6);
    expect(moved.tint!.originX).toBeCloseTo(-100 - east, 6);
    expect(moved.tint!.classes).toBe(tint.classes);
    // And not twice, when it is placed there again.
    expect(inFrame(inFrame(painted, next), next).ground).toEqual(moved);
  });

  // WHY: another object is another texture upload.
  it("hands back the same city when the frame stands", () => {
    expect(inFrame(painted, { ...FIXTURE_ORIGIN })).toBe(painted);
    expect(inFrame(EMPTY_CITY, FIXTURE_ORIGIN)).toBe(EMPTY_CITY);
  });
});

describe("placedCity", () => {
  // WHY: the status line counts the city the user is in; a left cell's
  // buildings would be counted on top of it while it waits to be replaced.
  it("marks the part of a left cell as not held, and counts without it", () => {
    const two = applyCityUpdate(
      applyCityUpdate(EMPTY_CITY, {
        part: part("a", "1", { fallbackBuildings: 2 }),
        cells: ["a"],
        owed: 0,
      }),
      { part: part("b", "1", { fallbackBuildings: 3 }), cells: ["b"], owed: 1 },
    );
    const placed = placedCity(two, { frameOrigin: FIXTURE_ORIGIN });
    expect(placed.parts.map((p) => [p.part.cell, p.held])).toEqual([
      ["b", true],
      ["a", false],
    ]);
    expect(placed.slabs).toBeUndefined();
    expect(fallbackBuildingsOf(two)).toBe(3);
  });
});

describe("the exact water", () => {
  const water = (key: string) => ({ key, frameOrigin: { lat: 50, lng: 7 } });
  const reply = { cells: [], owed: 0 };

  // WHY: a reply without water says "as before". Dropped then, the river goes
  // back to pixels with every cell; not named in the next request, it is built
  // and sent again with every cell.
  it("stays until another comes, and is named in the next request", () => {
    const drawn = applyCityUpdate(EMPTY_CITY, {
      ...reply,
      openWater: water("a"),
    });
    const later = applyCityUpdate(drawn, reply);
    expect(later.openWater).toBe(drawn.openWater);
    expect(drawnKeys(later).openWater).toBe("a");
    expect(sameDrawing(drawn, later)).toBe(true);
    const next = applyCityUpdate(later, { ...reply, openWater: water("b") });
    expect(sameDrawing(later, next)).toBe(false);
  });

  // WHY: painted water looks whole, so only the note tells that some is missing.
  it("is noted as missing until it comes", () => {
    const failed = applyCityUpdate(EMPTY_CITY, {
      ...reply,
      waterFailed: "no shore",
    });
    expect(cityTroubleNote(failed)).toContain("the water is only painted");
    expect(cityTroubleNote(applyCityUpdate(failed, reply))).not.toBe("");
    const came = applyCityUpdate(failed, { ...reply, openWater: water("a") });
    expect(cityTroubleNote(came)).toBe("");
  });
});

describe("the details near the camera", () => {
  const near = (key: string) => ({ key, frameOrigin: { lat: 50, lng: 7 } });
  const reply = { cells: [], owed: 0 };

  // WHY: as for the water: a reply that does not name them says "as before".
  it("stay until others come, and are named in the next request", () => {
    const drawn = applyCityUpdate(EMPTY_CITY, { ...reply, near: near("a") });
    const later = applyCityUpdate(drawn, reply);
    expect(drawnKeys(later).near).toBe("a");
    expect(sameDrawing(drawn, later)).toBe(true);
    const next = applyCityUpdate(later, { ...reply, near: near("b") });
    expect(sameDrawing(later, next)).toBe(false);
  });

  it("are noted as missing until they come", () => {
    const failed = applyCityUpdate(EMPTY_CITY, {
      ...reply,
      nearFailed: "no step",
    });
    expect(cityTroubleNote(failed)).toContain("details near the camera");
    const came = applyCityUpdate(failed, { ...reply, near: near("a") });
    expect(cityTroubleNote(came)).toBe("");
  });
});
