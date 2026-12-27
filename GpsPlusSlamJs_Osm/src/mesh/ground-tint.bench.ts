import { describe, test } from "vitest";

import { parseOverpassJson } from "../model/overpass-parser.js";
import type { OsmFeature } from "../model/osm-feature.js";
import type { Bbox } from "../spatial/clip.js";
import { metresPerDegreeAt } from "../spatial/metres-per-degree.js";
import { loadSite } from "../test-utils/load-fixtures.js";
import { groundTintTexture } from "../three/ground-tint.js";
import { buildCity } from "./city.js";
import { DEFAULT_CITY_COLOUR_SCHEME } from "./colour-scheme.js";
import { enuFrameAt, type EnuFrame } from "./enu.js";
import { buildGroundTint, type GroundTint } from "./ground-tint.js";

/**
 * What the land-use tint costs a full build, so a caller can decide where to
 * skip it (the OSM demo's AR passes draw no ground plane and skip it).
 *
 * Why this bench matters: the tint was built on every full pass, including
 * passes where nothing draws it. Four terms make up its cost, and only the
 * first runs in the worker: the rasterise (`buildGroundTint`), the class bytes
 * copied across the worker boundary (`width * height`, logged below), the
 * main-thread expansion to RGBA (`groundTintTexture`), and the texture's GPU
 * bytes (`width * height * 4`, plus a third for the mip chain, logged).
 *
 * TWO WINDOW SIZES per site, because the cost is per texel and the demo's
 * window is larger than any fixture: the fixture's own bbox, and the demo's
 * largest window (`clipBoxAround(centre, 2400)` in its worker, a 4.8 km
 * square; the 2048-texel cap then coarsens the texel). Two sites: Heidelberg
 * (dense old town, many small land-use areas) and Meggen (a suburb with large
 * meadows and woods). Neither fixture holds farmland, so a third, made-up
 * site covers the demo window with fields and meadows (the worst case for
 * the parcels: every texel is a parcel texel), and every case runs with the
 * parcels on (the default) and off. Means are in `ground-tint.ts.md`; run with
 * `pnpm run bench src/mesh/ground-tint.bench.ts --reporter=verbose` to see
 * the tables and the size lines (the default reporter hides both).
 */

/** A fixed budget so the medians recorded in the sidecar stay comparable. */
const BUDGET = { iterations: 10, warmupIterations: 3 } as const;

const SITES = ["heidelberg-altstadt", "lucerne-meggen"] as const;
const DEMO_REACH_M = 2400;

function demoWindow(centre: { lat: number; lng: number }): Bbox {
  const perDegree = metresPerDegreeAt(centre.lat);
  const dLat = DEMO_REACH_M / perDegree.north;
  const dLng = DEMO_REACH_M / perDegree.east;
  return {
    south: centre.lat - dLat,
    north: centre.lat + dLat,
    west: centre.lng - dLng,
    east: centre.lng + dLng,
  };
}

interface Case {
  readonly label: string;
  readonly features: readonly OsmFeature[];
  readonly frame: EnuFrame;
  readonly window: Bbox;
  readonly tint: GroundTint;
}

/** The colours a tint takes from the default scheme. */
const LOOK = {
  ground: DEFAULT_CITY_COLOUR_SCHEME.ground,
  landUse: DEFAULT_CITY_COLOUR_SCHEME.landUse,
  fieldTones: DEFAULT_CITY_COLOUR_SCHEME.fieldTones,
  meadowTones: DEFAULT_CITY_COLOUR_SCHEME.meadowTones,
  fieldBoundary: DEFAULT_CITY_COLOUR_SCHEME.fieldBoundary,
};

/**
 * Made-up farmland: the demo window tiled with fields of 300 x 400 m, each
 * turned a little, every fourth a meadow, so the whole window is parcels.
 */
function fieldSite(centre: { lat: number; lng: number }): OsmFeature[] {
  const perDegree = metresPerDegreeAt(centre.lat);
  const out: OsmFeature[] = [];
  let id = 1;
  for (let y = -DEMO_REACH_M; y < DEMO_REACH_M; y += 400) {
    for (let x = -DEMO_REACH_M; x < DEMO_REACH_M; x += 300) {
      const a = ((id * 37) % 11) * 0.02 - 0.1;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ring = [
        [0, 0],
        [300, 0],
        [300, 400],
        [0, 400],
        [0, 0],
      ].map(([u = 0, v = 0]) => ({
        lat: centre.lat + (y + u * s + v * c) / perDegree.north,
        lng: centre.lng + (x + u * c - v * s) / perDegree.east,
      }));
      out.push({
        type: "way",
        id,
        tags: { landuse: id % 4 === 0 ? "meadow" : "farmland" },
        nodes: ring.map((_, i) => id * 10 + (i % 4)),
        geometry: ring,
      } as unknown as OsmFeature);
      id++;
    }
  }
  return out;
}

const FIELD_CENTRE = { lat: 47, lng: 8 };
const SOURCES = [
  ...SITES.map((id) => {
    const site = loadSite(id);
    return {
      id,
      features: parseOverpassJson(site.payload).features,
      centre: site.centre,
      windows: [
        ["fixture bbox", site.bbox],
        ["demo 4.8 km", demoWindow(site.centre)],
      ] as const,
    };
  }),
  {
    id: "made-up fields",
    features: fieldSite(FIELD_CENTRE),
    centre: FIELD_CENTRE,
    windows: [["demo 4.8 km", demoWindow(FIELD_CENTRE)]] as const,
  },
];

const CASES: Case[] = SOURCES.flatMap(({ id, features, centre, windows }) => {
  const frame = enuFrameAt(centre);
  return windows.map(([size, window]) => {
    const tint = buildGroundTint(features, { frame, window, ...LOOK });
    const texels = tint.width * tint.height;
    console.info(
      `${id} ${size}: ${tint.width}x${tint.height} texels at ${tint.texelM.toFixed(2)} m, class bytes ${texels}, texture bytes ${texels * 4} (+mips ${Math.round((texels * 4) / 3)})`,
    );
    return { label: `${id} ${size}`, features, frame, window, tint };
  });
});

describe("buildGroundTint (worker)", () => {
  for (const c of CASES) {
    for (const parcels of [true, false]) {
      const label = `${c.label} parcels ${String(parcels)}`;
      test(label, async ({ bench }) => {
        await bench(label, () => {
          buildGroundTint(c.features, {
            frame: c.frame,
            window: c.window,
            parcels,
            ...LOOK,
          });
        }).run(BUDGET);
      });
    }
  }
});

describe("groundTintTexture (main thread)", () => {
  for (const c of CASES) {
    test(c.label, async ({ bench }) => {
      await bench(c.label, () => {
        groundTintTexture(c.tint).dispose();
      }).run(BUDGET);
    });
  }
});

describe("buildCity with and without the tint (fixture bbox)", () => {
  for (const c of CASES.filter((x) => x.label.endsWith("fixture bbox"))) {
    // Neither fixture holds farmland, so the parcels change this little.
    for (const groundTint of [false, true]) {
      const label = `${c.label} tint ${String(groundTint)}`;
      test(label, async ({ bench }) => {
        await bench(label, () => {
          buildCity(
            c.features,
            { frame: c.frame },
            { window: c.window, roads: true, groundTint },
          );
        }).run({ iterations: 5, warmupIterations: 1 });
      });
    }
  }
});
