import { readFileSync } from "node:fs";
import { gridDisk } from "h3-js";
import { describe, expect, it } from "vitest";
import {
  buildCity,
  enuFrameAt,
  featureKey,
  parseOverpassJson,
  type LatLng,
  type OsmFeature,
} from "osm-h3";

import { fetchedWindow, tileBounds } from "../fetch-extent.js";
import { demoCityOptions, type DemoCityChoices } from "./city-options.js";
import { buildCityPart } from "./city-part.js";
import { fileOf, keysOf } from "./city-world-fixture.js";

/**
 * Two real city quarters built cell by cell, against one build of the whole.
 *
 * WHY THIS FILE MATTERS. A cell that draws a building cut by the edge of its
 * data does not know the neighbours or the parts beyond that edge, so the
 * building can look different than in one build. That is accepted, as long as
 * it stays rare. Made-up cities show which differences exist; only real
 * mapping shows how many there are. A change that lets more through has to
 * change a number here and say why.
 *
 * The extracts hold everything that touches one small cell. Its six neighbours
 * come first here, so nearly everything is drawn by a cell that saw only a
 * strip of the quarter: far more cut edges than the demo's large cells have.
 */

const SITES = {
  "manhattan-midtown": {
    outlinesBesideTheirParts: 2,
    otherBuildings: 6,
    otherBarriers: 0,
    markersWithOtherHosts: 1,
    additionalMarkers: 2,
  },
  "heidelberg-altstadt": {
    outlinesBesideTheirParts: 1,
    otherBuildings: 10,
    otherBarriers: 1,
    markersWithOtherHosts: 2,
    additionalMarkers: 0,
  },
};

function extract(site: string) {
  const path = new URL(
    `../../../GpsPlusSlamJs_Osm/src/testdata/sites/${site}.json`,
    import.meta.url,
  );
  const { payload, centre, tile } = JSON.parse(readFileSync(path, "utf8")) as {
    payload: unknown;
    centre: LatLng;
    tile: string;
  };
  return { features: parseOverpassJson(payload).features, centre, tile };
}

/** One build: the list of everything in it, and what the demo draws of it. */
function built(
  features: Iterable<OsmFeature>,
  site: { centre: LatLng; window: DemoCityChoices["window"] },
  skip: (key: string) => boolean = () => false,
) {
  const frame = enuFrameAt(site.centre);
  const ground = {
    frame,
    // Curved, so that a road's height differs from the ground's beside it.
    groundHeightM(position: LatLng) {
      const { x, y } = frame.toEnu(position);
      return 8 * Math.sin(x / 40) + 5 * Math.cos(y / 30);
    },
  };
  const choices: DemoCityChoices = {
    window: site.window,
    scheme: "today",
    groundTint: false,
    inventedRoofs: true,
    markings: true,
  };
  const all = [...features];
  return {
    city: buildCity(all, ground, { ...demoCityOptions(choices), skip }),
    drawn: buildCityPart({
      features: all,
      ground,
      clip: site.window,
      choices,
      skip,
    }).geometry,
  };
}

type Build = ReturnType<typeof built>;

/** What each key looks like, one entry per drawing of it. */
function looks<T>(
  builds: readonly Build[],
  of: (build: Build) => readonly T[],
  key: (item: T) => string,
  look: (item: T) => unknown,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const item of builds.flatMap(of)) {
    const at = key(item);
    out.set(at, [...(out.get(at) ?? []), JSON.stringify(look(item))].sort());
  }
  return out;
}

function compared(
  whole: ReadonlyMap<string, string[]>,
  cells: ReadonlyMap<string, string[]>,
) {
  return {
    missing: [...whole.keys()].filter((key) => !cells.has(key)),
    twice: [...cells].filter(
      ([key, seen]) => seen.length > (whole.get(key)?.length ?? 1),
    ),
    additional: [...cells.keys()].filter((key) => !whole.has(key)),
    other: [...whole].filter(
      ([key, seen]) => cells.has(key) && cells.get(key)!.join() !== seen.join(),
    ),
  };
}

const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe("a real quarter built cell by cell", () => {
  it.each(Object.entries(SITES))(
    "%s differs from one build only as often as pinned",
    (site, pinned) => {
      const { features, centre, tile } = extract(site);
      const cells = gridDisk(tile, 1).reverse();
      expect(cells.at(-1)).toBe(tile);
      const files = cells.map((cell) => fileOf(cell, features));
      const boxes = cells.map(tileBounds);
      const all = {
        south: Math.min(...boxes.map((b) => b.south)),
        west: Math.min(...boxes.map((b) => b.west)),
        north: Math.max(...boxes.map((b) => b.north)),
        east: Math.max(...boxes.map((b) => b.east)),
      };
      const place = { centre, window: fetchedWindow(cells, all)! };
      const held = files.map(keysOf);
      const whole = [
        built(
          new Map(
            files.flatMap((file) =>
              file.features.map((f) => [featureKey(f), f] as const),
            ),
          ).values(),
          place,
        ),
      ];
      const parts = files.map((file, i) =>
        built(file.features, place, (key) =>
          held.slice(0, i).some((earlier) => earlier.has(key as never)),
        ),
      );
      const compare = <T>(
        of: (build: Build) => readonly T[],
        key: (item: T) => string,
        look: (item: T) => unknown,
      ) => compared(looks(whole, of, key, look), looks(parts, of, key, look));

      const volumes = compare(
        (b) => b.city.volumes,
        (v) => v.feature,
        (v) => [[...v.mesh.positions], [...v.mesh.indices]],
      );
      const barriers = compare(
        (b) => b.city.barriers,
        (v) => v.feature,
        (v) => [...v.mesh.positions],
      );
      const markers = compare(
        (b) => b.drawn.poi,
        (m) => m.feature,
        (m) => m,
      );
      const trees = compare(
        (b) => b.drawn.trees,
        (t) => t.feature,
        (t) => t,
      );
      const furniture = compare(
        (b) => b.drawn.furniture,
        (f) => f.key,
        (f) => f,
      );

      // NOTHING MISSING, NOTHING TWICE, and these the same to the last byte.
      for (const layer of [volumes, barriers, markers, trees, furniture]) {
        expect(layer.missing).toEqual([]);
        expect(layer.twice).toEqual([]);
      }
      for (const layer of [trees, furniture]) {
        expect([layer.other, layer.additional]).toEqual([[], []]);
      }
      expect(barriers.additional).toEqual([]);
      for (const count of ["roadCount", "plateCount", "parts"] as const) {
        expect(total(parts.map((p) => p.drawn[count]))).toBe(
          whole[0]!.drawn[count],
        );
      }
      for (const count of [
        "zebraStripeCount",
        "pedestrianAreaCount",
      ] as const) {
        expect(total(parts.map((p) => p.city[count]))).toBe(
          whole[0]!.city[count],
        );
      }
      // AN ADDITIONAL VOLUME is an outline whose parts another cell holds.
      const parents = new Set(
        whole[0]!.city.volumes.map((v) => v.parentFeature as string),
      );
      expect(volumes.additional.filter((key) => !parents.has(key))).toEqual([]);

      expect({
        outlinesBesideTheirParts: volumes.additional.length,
        otherBuildings: volumes.other.length,
        otherBarriers: barriers.other.length,
        markersWithOtherHosts: markers.other.length,
        additionalMarkers: markers.additional.length,
      }).toEqual(pinned);
    },
    60_000,
  );
});
