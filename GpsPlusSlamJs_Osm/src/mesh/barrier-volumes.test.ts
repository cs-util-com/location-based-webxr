/**
 * Barrier volumes — the drawn half of `barriers.ts`.
 *
 * Why these tests matter:
 * `mesh/barriers.ts` and `mesh/barrier-shape.ts` say how tall a wall is and
 * what ground it covers, and `nav/obstacles.ts` blocks agents with that answer.
 * The walls must therefore be DRAWN: an NPC pathing around geometry the viewer
 * cannot see demonstrates nothing. These tests are what make "drawn" a fact
 * rather than an intention.
 *
 * The two invariants that are easy to get wrong and silent when wrong:
 *
 * - **The volume spans ground..ground+height, not 0..height.** A barrier that
 *   ignored terrain would be buried on a hillside and floating in a valley,
 *   which reads as a terrain bug in a different file.
 * - **Ground is sampled PER SEGMENT.** A curtain wall is hundreds of metres
 *   long; one sample for the whole way is exactly the artefact that tore
 *   Cologne Cathedral's spires off the model (`buildings.ts`), and a wall is
 *   longer than a cathedral is wide.
 *
 * @see barrier-volumes.ts.md
 */

import { describe, expect, it } from "vitest";

import { buildBarriers, RETAINED_REACH_M } from "./barrier-volumes.js";
import {
  DEFAULT_BARRIER_HEIGHT_M,
  DEFAULT_CITY_WALL_HEIGHT_M,
} from "./barriers.js";
import { enuFrameAt } from "./enu.js";
import type { LatLng, OsmFeature, OsmWay } from "../model/osm-feature.js";

const HOME = { lat: 50.9413, lng: 6.9583 };
const FRAME = enuFrameAt(HOME);

/** ~0.9 m of latitude. */
const STEP = 0.000008;

// Typed as OsmWay, not OsmFeature: the tests read `.geometry` off it, which the
// union does not expose — the same reason `obstacles.test.ts` gives, where the
// first draft reached it through an `as` cast instead.
const wall = (
  tags: Record<string, string> = {},
  geometry: LatLng[] = [
    { lat: HOME.lat, lng: HOME.lng },
    { lat: HOME.lat, lng: HOME.lng + STEP * 40 },
  ],
): OsmWay => ({
  type: "way",
  id: 1,
  geometry,
  tags: { barrier: "wall", ...tags },
});

/** Every Y coordinate in a mesh — Y is up, per `extrude.ts`'s `addWalls`. */
const heightsOf = (positions: Float32Array): number[] => {
  const out: number[] = [];
  for (let i = 1; i < positions.length; i += 3) out.push(positions[i]!);
  return out;
};

describe("buildBarriers", () => {
  it("extrudes a solid barrier into a volume with triangles", () => {
    const volumes = buildBarriers([wall()], { frame: FRAME });

    expect(volumes.length).toBe(1);
    expect(volumes[0]!.mesh.triangleCount).toBeGreaterThan(0);
  });

  it("ignores everything that is not a solid barrier", () => {
    // A gate is a HOLE in a wall — drawing it solid would seal the one route
    // the demo exists to show an agent taking.
    const volumes = buildBarriers(
      [
        wall({ barrier: "gate" }),
        { type: "way", id: 2, geometry: wall().geometry, tags: {} },
      ],
      { frame: FRAME },
    );

    expect(volumes).toEqual([]);
  });

  it("stands the volume on the default height when nothing is tagged", () => {
    const volumes = buildBarriers([wall()], { frame: FRAME });

    expect(Math.max(...heightsOf(volumes[0]!.mesh.positions))).toBeCloseTo(
      DEFAULT_BARRIER_HEIGHT_M,
      6,
    );
  });

  it("gives a city wall its own taller default", () => {
    // A 2 m city wall is wrong in the exact case the feature exists for, since
    // the design's motivating example is an 8 m curtain wall.
    const volumes = buildBarriers([wall({ barrier: "city_wall" })], {
      frame: FRAME,
    });

    expect(Math.max(...heightsOf(volumes[0]!.mesh.positions))).toBeCloseTo(
      DEFAULT_CITY_WALL_HEIGHT_M,
      6,
    );
  });

  it("prefers a tagged height over any default", () => {
    const volumes = buildBarriers([wall({ height: "8" })], { frame: FRAME });

    expect(Math.max(...heightsOf(volumes[0]!.mesh.positions))).toBeCloseTo(
      8,
      6,
    );
  });

  it("sits the volume ON the terrain rather than at zero", () => {
    // The failure this catches is silent: a wall built at 0..2 on ground at
    // 100 m is not missing, it is under the hill, and it looks like the DEM is
    // wrong rather than the barrier.
    const volumes = buildBarriers([wall()], {
      frame: FRAME,
      groundHeightM: () => 100,
    });

    const heights = heightsOf(volumes[0]!.mesh.positions);
    expect(Math.min(...heights)).toBeCloseTo(100, 6);
    expect(Math.max(...heights)).toBeCloseTo(100 + DEFAULT_BARRIER_HEIGHT_M, 6);
  });

  it("samples the ground PER SEGMENT, so a long wall follows a slope", () => {
    // The whole reason this is not one sample per feature. A wall running up a
    // hill sampled once is buried at one end and floating at the other — the
    // artefact `buildings.ts` records as tearing the cathedral's spires off.
    const east = { lat: HOME.lat, lng: HOME.lng + STEP * 200 };
    const volumes = buildBarriers(
      [
        wall({}, [
          { lat: HOME.lat, lng: HOME.lng },
          { lat: HOME.lat, lng: HOME.lng + STEP * 100 },
          east,
        ]),
      ],
      {
        // A ramp in longitude: 0 m at HOME, rising eastward.
        frame: FRAME,
        groundHeightM: (p: LatLng) => (p.lng - HOME.lng) / STEP,
      },
    );

    const heights = heightsOf(volumes[0]!.mesh.positions);
    // The two segments straddle different parts of the ramp, so the bases
    // differ. One sample for the feature would make this range collapse.
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(
      DEFAULT_BARRIER_HEIGHT_M + 50,
    );
  });

  describe("a retaining wall", () => {
    // WHY THESE TESTS MATTER: such a wall carries a terrace, and at its fixed
    // 1 m it was a kerb at the foot of a slope. It is drawn from the low side,
    // right of its direction by convention; ground that falls the other way
    // says the wall is mapped otherwise, and a guess there builds a screen.
    const topOf = (
      tags: Record<string, string>,
      groundHeightM: (p: LatLng) => number,
    ) => {
      const [volume] = buildBarriers(
        [wall({ barrier: "retaining_wall", ...tags })],
        { frame: FRAME, groundHeightM },
      );
      return Math.max(...heightsOf(volume!.mesh.positions));
    };
    /** The wall runs east, so its right side is south. */
    const northM = (p: LatLng) => FRAME.toEnu(p).y;

    it("reaches the ground it holds up", () => {
      expect(topOf({}, (p) => 20 + 0.5 * northM(p))).toBeCloseTo(
        20 + 0.5 * RETAINED_REACH_M,
        3,
      );
    });

    it("keeps its default height where the ground does not rise behind it", () => {
      expect(topOf({}, () => 20)).toBeCloseTo(21, 4);
      expect(topOf({}, (p) => 20 - 0.5 * northM(p))).toBeCloseTo(21, 3);
      expect(topOf({}, (p) => (northM(p) > 1 ? NaN : 20))).toBeCloseTo(21, 4);
    });

    it("stays low where a tunnel opens in it, and only there", () => {
      // WHY: at a station eight tracks run into the wall of the hill. Grown to
      // the ground behind it, the wall closed their tunnels.
      const at = (x: number, y: number) => FRAME.toLatLng({ x, y });
      const line = (id: number, tags: Record<string, string>, y: number[]) => ({
        type: "way" as const,
        id,
        tags,
        geometry: y.map((north) => at(20, north)),
      });
      const long: OsmFeature = {
        type: "way",
        id: 1,
        tags: { barrier: "retaining_wall" },
        geometry: [at(0, 0), at(60, 0)],
      };
      const groundHeightM = (p: LatLng) => 20 + 0.5 * northM(p);
      const topAt = (features: OsmFeature[], x: number) => {
        const [volume] = buildBarriers(features, {
          frame: FRAME,
          groundHeightM,
        });
        const { positions, indices } = volume!.mesh;
        let top = -Infinity;
        for (let i = 0; i < indices.length; i += 3) {
          const three = [0, 1, 2].map((k) => 3 * indices[i + k]!);
          const xs = three.map((v) => positions[v]!);
          if (Math.min(...xs) > x || Math.max(...xs) < x) continue;
          top = Math.max(top, ...three.map((v) => positions[v + 1]!));
        }
        return top;
      };
      const grown = 20 + 0.5 * RETAINED_REACH_M;
      const track = line(2, { railway: "rail", tunnel: "yes" }, [1, 80]);
      expect(topAt([long, track], 20)).toBeCloseTo(21, 2);
      expect(topAt([long, track], 40)).toBeCloseTo(grown, 2);
      expect(topAt([long, track], 5)).toBeCloseTo(grown, 2);
      // A tunnel that passes far under the wall has no mouth in it.
      const deep = line(3, { railway: "rail", tunnel: "yes" }, [-40, 80]);
      expect(topAt([long, deep], 20)).toBeCloseTo(grown, 2);
    });

    it("keeps a tagged height", () => {
      expect(topOf({ height: "3" }, (p) => 0.5 * northM(p))).toBeCloseTo(3, 3);
    });
  });

  it("skips a way that cannot form a line", () => {
    // A one-node way is ordinary Overpass output, not a bug to throw on.
    const volumes = buildBarriers(
      [wall({}, [{ lat: HOME.lat, lng: HOME.lng }])],
      { frame: FRAME },
    );

    expect(volumes).toEqual([]);
  });

  it("carries the feature key, so a consumer can colour it by its tags", () => {
    // The demo looks the tags up by this key to colour the chunk (barriers
    // are drawn with the buildings).
    const volumes = buildBarriers([wall()], { frame: FRAME });

    expect(volumes[0]!.feature).toBe("way/1");
  });

  it("reports the resolved height alongside the mesh", () => {
    // The same number `nav/obstacles.ts` indexes. If the drawn wall and the
    // indexed wall could disagree, the demo would show an agent detouring
    // around nothing, or walking through something.
    const volumes = buildBarriers([wall({ height: "8" })], { frame: FRAME });

    expect(volumes[0]!.heightM).toBe(8);
  });
});
