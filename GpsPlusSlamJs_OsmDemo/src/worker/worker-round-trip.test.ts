/**
 * What crosses the worker boundary must survive `structuredClone`.
 *
 * WHY THESE TESTS MATTER, AND WHY THEY ARE HERE RATHER THAN IN A TYPE. The
 * structured-clone algorithm is a RUNTIME contract that TypeScript cannot check:
 * a class instance, a getter or a method type-checks perfectly and then either
 * throws `DataCloneError` or — worse — arrives silently stripped, as an object
 * whose shape looks right until something calls the method that is no longer
 * there. `Heightfield.heightAt` is exactly that case, which is why the boundary
 * carries `HeightfieldData` and rebuilds the sampler on the far side.
 *
 * `toStrictEqual`, never `toEqual`: `toEqual` ignores object TYPE, so a class
 * instance compares equal to the plain object it clones into and the assertion
 * passes for precisely the value that would have failed. That hole was found in
 * this repo before, in the snapshot serialisability guard.
 */

import { describe, expect, it } from "vitest";
import { enuFrameAt } from "osm-h3";
import type { ElevationProvider, LatLng } from "osm-h3";

import { planRoute } from "../agent-route.js";
import { buildHeightfieldData, heightfieldFrom, outerPoints } from "osm-h3";
import { withOuterPart } from "./outer-heights.js";
import { transferablesOf, transferablesOfStep } from "./mesh-transfer.js";
import type { UpdateResult, UpdateStep } from "./protocol.js";

const FRAME = enuFrameAt({ lat: 50.9413, lng: 6.9583 });

/** A provider whose height varies with longitude, so the field has real relief. */
function slopingProvider(): ElevationProvider {
  return {
    attribution: "test",
    sourceId: "test",
    elevationAt: (positions: readonly LatLng[]) =>
      Promise.resolve(positions.map((p) => (p.lng - 6.9583) * 100_000)),
  };
}

describe("the heightfield across the worker boundary", () => {
  it("survives structuredClone as plain data", async () => {
    const data = await buildHeightfieldData(slopingProvider(), {
      frame: FRAME,
      extentM: 120,
      spacingM: 40,
    });

    // The whole claim: no DataCloneError, and nothing quietly changed type.
    const cloned = structuredClone(data);
    expect(cloned).toStrictEqual(data);
    expect(cloned.heights).toBeInstanceOf(Float32Array);
  });

  it("samples IDENTICALLY after the round trip, including outside the extent", async () => {
    // WHY THIS TEST MATTERS. This is the assertion that the rebuilt sampler is
    // the same function, not merely a similar one. The datum is the easy thing
    // to lose — it used to be captured in a closure and is now a field, so a
    // rebuild that forgot to subtract it would return ALTITUDE instead of
    // relief: ~53 m at Cologne, which lifts the whole city off a camera looking
    // at y = 10 and reads as "the terrain broke" rather than "the datum moved".
    //
    // The out-of-extent probes matter for the same reason the clamp exists: both
    // sides must agree about the edge value, or the ground plane and the meshes
    // that stand on it would disagree at the boundary.
    const data = await buildHeightfieldData(slopingProvider(), {
      frame: FRAME,
      extentM: 120,
      spacingM: 40,
    });
    const original = heightfieldFrom(data);
    const rebuilt = heightfieldFrom(structuredClone(data));

    const probes = [
      { x: 0, y: 0 },
      { x: 37, y: -14 },
      { x: -119, y: 119 },
      // Deliberately outside: the clamp is a documented behaviour, so it is
      // part of the contract that has to round-trip.
      { x: 5000, y: -5000 },
    ];
    for (const probe of probes) {
      expect(rebuilt.heightAt(probe)).toBe(original.heightAt(probe));
    }
    // And the field really does vary, or the assertion above is trivially true
    // for a flat zero surface.
    expect(Math.abs(original.heightAt({ x: 100, y: 0 }))).toBeGreaterThan(0.5);
  });

  it("samples a grid with an outer part identically after the round trip", async () => {
    // Why this test matters: the far ground has posts at another spacing. A
    // clone that lost where the spacing changes would still look like a grid
    // and put every hill in the wrong place.
    const near = await buildHeightfieldData(slopingProvider(), {
      frame: FRAME,
      extentM: 120,
      spacingM: 12,
    });
    const ring = { extentM: 240, spacingM: 24 };
    const outer = outerPoints(near, ring).map((point) => ({
      ...point,
      height: (FRAME.toLatLng(point).lng - 6.9583) * 100_000,
    }));
    const data = withOuterPart(near, ring, outer);
    expect(data.extentM).toBe(240);
    const original = heightfieldFrom(data);
    const rebuilt = heightfieldFrom(structuredClone(data));
    for (const x of [-239, -121, -37, 0, 50, 130, 400]) {
      const probe = { x, y: x / 2 };
      expect(rebuilt.heightAt(probe)).toBe(original.heightAt(probe));
    }
    expect(original.heightAt({ x: 200, y: 0 })).toBeGreaterThan(
      original.heightAt({ x: 100, y: 0 }) + 50,
    );
  });

  it("rebuilds a FAILED field as flat rather than as sea level", async () => {
    // `hasData: false` must sample 0 relief, not "0 metres altitude" — a DEM
    // outage rendered as sea level is a hole shaped exactly like the outage,
    // which reads as terrain and buries the buildings standing in it.
    const failing: ElevationProvider = {
      attribution: "test",
      sourceId: "test",
      elevationAt: () => Promise.reject(new Error("DEM down")),
    };
    const data = await buildHeightfieldData(failing, {
      frame: FRAME,
      extentM: 120,
      spacingM: 40,
    });
    expect(data.hasData).toBe(false);

    const rebuilt = heightfieldFrom(structuredClone(data));
    expect(rebuilt.heightAt({ x: 50, y: 50 })).toBe(0);
    expect(rebuilt.hasData).toBe(false);
    // Still cloneable — a failure path that cannot cross the boundary would
    // turn a DEM outage into a dead worker.
    expect(structuredClone(data)).toStrictEqual(data);
  });

  it("carries a planned route back as plain data", () => {
    // WHY THIS TEST MATTERS. `planRoute` is the third handler that runs in the
    // worker because its STATE cannot cross — `ObstacleIndex` exposes
    // `obstaclesIn` as a method — so the whole design rests on the RESULT being
    // cloneable when the index is not. `RoutePoint[]` is plain objects and
    // numbers today; anything that later grew a class instance or a getter here
    // would throw `DataCloneError` inside the worker, where an exception rejects
    // nothing and the click would simply never settle.
    //
    // `toStrictEqual`, not `toEqual`: `toEqual` ignores object TYPE, so a class
    // instance compares equal to the plain object it clones into — passing for
    // precisely the value that would have failed.
    const route = planRoute(
      [],
      { lat: 50.9413, lng: 6.9583 },
      { lat: 50.9415, lng: 6.9583 },
      { frame: FRAME, field: undefined },
    );
    expect(route).toBeDefined();

    expect(structuredClone(route)).toStrictEqual(route);
    expect(structuredClone(route)?.[0]?.position.lat).toBeTypeOf("number");
  });

  it("computes relief for a field past the spread-argument limit", async () => {
    // WHY THIS TEST MATTERS (found while refactoring for the worker). `reliefM`
    // was `Math.max(...known) - Math.min(...known)`, and a spread passes ONE
    // ARGUMENT PER ELEMENT. Measured in this Node, `Math.max(...arr)` starts
    // throwing `RangeError: Maximum call stack size exceeded` between 100 000 and
    // 125 000 elements.
    //
    // To be accurate about the risk: W8's extent (~2.8 km at 12 m) is ~55 000
    // posts, so the spread was NOT yet broken. But it is within ~2x of the
    // limit, and an ordinary follow-up change reaches it — the same extent at
    // 8 m spacing is ~123 000 posts. The failure mode would be a `RangeError`
    // thrown from inside terrain loading, surfacing only after the spacing
    // changed and looking like a bug in the spacing change.
    //
    // 160 000 posts is past the measured limit, so this pins the FOLD rather
    // than the accident of today's grid size. It goes through
    // `buildHeightfieldData` deliberately: asserting on a hand-built
    // `HeightfieldData` would never run the code that does the reducing.
    const data = await buildHeightfieldData(slopingProvider(), {
      frame: FRAME,
      extentM: 399,
      spacingM: 2, // side = 2*399/2 + 1 = 400, so 160 000 posts
    });

    expect(data.total).toBe(160_000);
    expect(data.hasData).toBe(true);
    expect(Number.isFinite(data.reliefM)).toBe(true);
    expect(data.reliefM).toBeGreaterThan(0);
  });
});

describe("a time-of-day build across the worker boundary", () => {
  /** One building chunk baked in two looks, shaped as `chunkMeshes` gives it. */
  function lookedReply() {
    const chunk = {
      mesh: {
        positions: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array(3),
        colors: new Float32Array(9),
      },
      lookColours: [
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
        new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1]),
      ],
    };
    const reply = {
      city: {
        part: { buildings: [chunk], plates: [], roads: [chunk] },
        cells: ["city"],
        owed: 0,
      },
    } as unknown as UpdateResult;
    return { chunk, reply };
  }

  // WHY: a buffer left out of the transfer list is silently COPIED; the
  // look colours are four extra code buffers per chunk, so each must be
  // moved like the geometry, and the page must receive them intact.
  it("moves every look colour buffer and delivers the codes intact", () => {
    const { chunk, reply } = lookedReply();
    const transfer = transferablesOf("update", reply);
    for (const codes of chunk.lookColours) {
      expect(transfer).toContain(codes.buffer);
    }
    // The colours stay copied (see `mesh-transfer.ts`).
    expect(transfer).not.toContain(chunk.mesh.colors.buffer);
    const unique = [...new Set(transfer)];
    const arrived = structuredClone(reply, { transfer: unique }) as unknown as {
      city: { part: { buildings: { lookColours: Uint8Array[] }[] } };
    };
    expect(
      arrived.city.part.buildings[0]?.lookColours.map((c) => Array.from(c)),
    ).toEqual([
      [1, 2, 3, 4, 5, 6, 7, 8, 9],
      [9, 8, 7, 6, 5, 4, 3, 2, 1],
    ]);
    // Moved, not copied: the worker's side is detached.
    expect(chunk.lookColours[0]?.byteLength).toBe(0);
  });
});

describe("a single city part across the worker boundary", () => {
  // WHY: the part is the same megabytes whichever call brought it. A kind the
  // list does not know is copied, which nothing but the clock would show.
  it("moves the same buffers as a full pass, and nothing when busy", () => {
    const buffer = () => new Float32Array(3);
    const chunk = {
      mesh: {
        positions: buffer(),
        normals: buffer(),
        indices: new Uint32Array(3),
      },
    };
    const city = { part: { buildings: [chunk], plates: [], roads: [] } };
    const moved = transferablesOf("cityPart", { kind: "built", city });
    expect(moved).toHaveLength(3);
    expect(moved).toEqual(transferablesOf("update", { city }));
    expect(transferablesOf("cityPart", { kind: "busy" })).toEqual([]);
    // The squares over the cells' edges come with a part or without one.
    const squares = { buildings: [], plates: [], roads: [chunk] };
    const alone = { kind: "built", city: { squares } };
    expect(transferablesOf("cityPart", alone)).toEqual(moved);
    // What is lit at night, where it was built, moves too.
    const glow = new Uint8Array(3);
    const streetLights = buffer();
    const night = {
      buildings: [],
      plates: [],
      roads: [{ ...chunk, glow }],
      streetLights,
    };
    const lit = transferablesOf("update", { city: { part: night } });
    expect(lit).toContain(glow.buffer);
    expect(lit).toContain(streetLights.buffer);
  });

  // WHY THIS TEST MATTERS: every tap sends the areas, a full circle of them
  // about a megabyte, and a pass that built no city part sends them alone. A
  // buffer left out is copied, which shows in nothing but the time.
  it("moves the areas' tiles, with and without a city part", () => {
    const tiles = {
      positions: new Float32Array(9),
      edges: new Float32Array(6),
      indices: new Uint32Array(3),
      triangleCount: 1,
    };
    const reply = {
      city: { cells: [], owed: 0 },
      slabs: { regions: [{ medianScore: 1, id: "r", tiles }] },
    } as unknown as UpdateResult;
    const buffers = [
      tiles.positions.buffer,
      tiles.edges.buffer,
      tiles.indices.buffer,
    ];
    expect(transferablesOf("update", reply)).toEqual(buffers);
    // The same areas ahead of the reply, while the houses are built.
    const step = { scene: reply } as unknown as UpdateStep;
    expect(transferablesOfStep(step)).toEqual(buffers);
    expect(transferablesOfStep({})).toEqual([]);
  });

  // WHY: a city of canals has four megabytes of water. Copied, the page stops
  // for it.
  it("moves the exact water's buffers", () => {
    const surface = {
      positions: new Float32Array(9),
      waves: new Float32Array(3),
      shoreM: new Float32Array(3),
      surf: new Float32Array(3),
      flow: new Float32Array(6),
      wake: new Float32Array(3),
      indices: new Uint32Array(3),
      blocks: new Float32Array(4),
    };
    const city = { openWater: { key: "w", built: { surface, jets: [] } } };
    expect(transferablesOf("cityPart", { kind: "built", city })).toEqual(
      Object.values(surface).map(({ buffer }) => buffer),
    );
  });

  // WHY: a harbour city has some megabytes of steps and jetties, a city with a
  // large cemetery as much again in stones.
  it("moves the buffers of the details near the camera", () => {
    const mesh = {
      positions: new Float32Array(9),
      paint: new Uint8Array(12),
      indices: new Uint32Array(3),
      blocks: new Float32Array(7),
    };
    const graves = {
      places: new Float32Array(4),
      looks: new Uint8Array(6),
      blocks: new Float32Array(6),
    };
    const moved = (built: object) =>
      transferablesOf("cityPart", {
        kind: "built",
        city: { near: { key: "n", built } },
      });
    const buffers = (of: object) =>
      Object.values(of).map(({ buffer }: { buffer: ArrayBuffer }) => buffer);
    expect(moved({ mesh })).toEqual(buffers(mesh));
    const models = {
      corners: new Float32Array(1),
      places: new Float32Array(2),
      modelOf: new Uint16Array(1),
      tints: new Uint8Array(3),
    };
    expect(moved({ mesh, models })).toEqual([
      ...buffers(mesh),
      ...buffers(models),
    ]);
    const birds = {
      flocks: new Float32Array(10),
      perches: new Float32Array(3),
      groups: new Float32Array(7),
    };
    expect(moved({ mesh, life: { paths: [], birds } })).toEqual([
      ...buffers(mesh),
      ...buffers(birds),
    ]);
    expect(moved({ mesh, graves })).toEqual([
      ...buffers(mesh),
      ...buffers(graves),
    ]);
    const network = {
      points: new Float32Array(3),
      lanes: new Float32Array(4),
      links: new Float32Array(5),
    };
    const traffic = { network, parked: new Float32Array(8), left: false };
    expect(moved({ mesh, traffic })).toEqual([
      ...buffers(mesh),
      ...buffers(network),
      traffic.parked.buffer,
    ]);
  });
});

describe("a forest tile across the worker boundary", () => {
  // WHY: a forest tile's words are the reply's own copy (the worker's cache
  // keeps its buffer), so they are moved rather than copied, and the page
  // must receive every word. A reply without a tile moves nothing.
  it("moves the tile's words and delivers them intact", () => {
    const words = new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const reply = {
      status: "ok",
      tile: { key: "16/1/2", words },
      source: "built",
      generationMs: 1,
      provisional: false,
      cacheBytes: 32,
    };
    const transfer = transferablesOf("forestTile", reply);
    expect(transfer).toEqual([words.buffer]);
    const arrived = structuredClone(reply, { transfer });
    expect(Array.from(arrived.tile.words)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(words.byteLength).toBe(0);
    expect(transferablesOf("forestTile", { status: "not-ready" })).toEqual([]);
  });
});
