import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_CITY_COLOUR_SCHEME } from "../mesh/colour-scheme.js";
import {
  packForestTrees,
  type ForestTreeFields,
} from "../mesh/forest-tile-pack.js";
import type { ForestTile } from "../mesh/forest-tiles.js";
import { FOREST_BROADLEAF_CROWN, FOREST_NEEDLE_CROWN } from "./crown-hull.js";
import {
  FOREST_BROAD_CROWN,
  FOREST_BROAD_LIFT,
  FOREST_NEEDLE_LIFT_M,
  FOREST_TONE_SLOTS,
  FOREST_TREE_GLSL,
  forestCrownGeometry,
  forestExtentSphere,
  forestHandOffM,
  forestPlacementUniform,
  forestStandInQuad,
  forestTileExtent,
  forestTreeInFrame,
  forestTreeRing,
  mixForestTones,
} from "./forest-geometry.js";

/**
 * WHY THESE TESTS MATTER. Both forest rings read the same packed record
 * through this module; a decode, a crown size or a hand-off that differs
 * between them shows as a tree drawn twice, a gap, or a crown that jumps at
 * the hand-off. The GLSL cannot run here, so its CPU mirror is pinned and
 * the GLSL is checked to carry the same constants.
 */

const tree = (over: Partial<ForestTreeFields> = {}): ForestTreeFields => ({
  x: 0,
  y: 0,
  groundM: 100,
  heightM: 12,
  widthM: 6,
  leaf: "broad",
  source: "wood",
  colourSeed: 0,
  yawRad: 0,
  rank: 0,
  dither: 0,
  slot: 0,
  ...over,
});

function tileOf(trees: ForestTreeFields[]): ForestTile {
  const { words } = packForestTrees(trees);
  const broadleafCount = trees.filter((t) => t.leaf === "broad").length;
  return {
    key: "16/34000/22000",
    centre: { lat: 50, lng: 8 },
    broadleafCount,
    needleCount: trees.length - broadleafCount,
    words,
    counts: { wood: trees.length, orchard: 0, row: 0, clamped: 0 },
  };
}

const triangles = (g: THREE.BufferGeometry) =>
  g.getAttribute("position").count / 3;

describe("forest crowns", () => {
  // WHY: the triangle counts are the near ring's cost per tree, the figure
  // its budget was set from.
  it("draws 64 triangles per broadleaf crown and 14 per conifer", () => {
    expect(triangles(forestCrownGeometry(false))).toBe(64);
    expect(triangles(forestCrownGeometry(true))).toBe(14);
    expect(
      FOREST_BROADLEAF_CROWN.sides * FOREST_BROADLEAF_CROWN.rings.length * 2,
    ).toBe(64);
    expect(
      FOREST_NEEDLE_CROWN.sides * FOREST_NEEDLE_CROWN.rings.length * 2,
    ).toBe(14);
  });

  // WHY: the shaders scale a unit crown by the tree's width and crown
  // height; a crown outside the unit box would grow past its bounding sphere
  // and be culled while on screen.
  it("fits the unit box, foot at 0 and top at 1", () => {
    for (const needle of [false, true]) {
      const g = forestCrownGeometry(needle);
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(box.min.y).toBeCloseTo(0, 6);
      expect(box.max.y).toBeCloseTo(1, 6);
      expect(
        Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z),
      ).toBeLessThanOrEqual(0.5);
    }
  });

  // WHY: the "detail" set's rings cost what their shapes hold; a mid fir
  // drawn as the close one (or the other way round) would silently change
  // the cost the phone measurement is about.
  it("draws the detail set's shapes: mid 60 and 42, close 100 and 72 triangles", () => {
    expect(forestCrownGeometry(false, "plain")).toBe(
      forestCrownGeometry(false),
    );
    expect(triangles(forestCrownGeometry(false, "mid"))).toBe(60);
    expect(triangles(forestCrownGeometry(true, "mid"))).toBe(42);
    expect(triangles(forestCrownGeometry(false, "close"))).toBe(100);
    expect(triangles(forestCrownGeometry(true, "close"))).toBe(72);
    for (const shape of ["mid", "close"] as const) {
      for (const needle of [false, true]) {
        const g = forestCrownGeometry(needle, shape);
        expect(g).toBe(forestCrownGeometry(needle, shape));
        expect(g.userData["sharedResources"]).toBe(true);
      }
    }
  });

  // WHY: every near tile borrows these; a second copy per call would upload
  // the crown again for every tile.
  it("is made once and flagged shared", () => {
    expect(forestCrownGeometry(false)).toBe(forestCrownGeometry(false));
    expect(forestCrownGeometry(true).userData["sharedResources"]).toBe(true);
    expect(forestStandInQuad()).toBe(forestStandInQuad());
    expect(forestStandInQuad().count).toBe(6);
  });
});

describe("forestTreeInFrame", () => {
  // WHY: the frame position is what both rings measure the hand-off from;
  // the mirror must equal the record's own lat/lng in the frame.
  it("places a tree by its tile's placement", () => {
    const tile = tileOf([tree({ x: 12.34, y: -56.78, groundM: 250.5 })]);
    const u = forestPlacementUniform({
      offsetX: 1000,
      offsetY: -2000,
      xScale: 1.001,
    });
    const p = forestTreeInFrame(tile.words, 0, u);
    expect(p.x).toBeCloseTo(12.34 * 1.001 + 1000, 2);
    expect(p.y).toBeCloseTo(250.5, 3);
    expect(p.z).toBeCloseTo(56.78 + 2000, 2);
  });
});

describe("the ring decision", () => {
  const words = tileOf([tree({ dither: 255, rank: 100 })]).words;
  const u = forestPlacementUniform({ offsetX: 0, offsetY: 0, xScale: 1 });
  const ring = { nearM: 400, farM: 2500, farRankLimit: 256 };
  const eyeAt = (d: number) => new THREE.Vector3(d, 100, 0);

  // WHY: the dither spreads the hand-off over 0.8-1.2 nearM so it shows as
  // no line; each tree's own distance is fixed by its dither byte.
  it("hands off between 0.8 and 1.2 nearM by the dither byte", () => {
    expect(forestHandOffM(400, 0)).toBe(320);
    expect(forestHandOffM(400, 255)).toBeCloseTo(480, 9);
  });

  // WHY: the two rings split a tree's distance range between them, so no
  // distance draws it twice and none (within the far edge) drops it.
  it("gives each distance to exactly one ring", () => {
    expect(forestTreeRing(words, 0, u, eyeAt(479), ring, true)).toBe("near");
    expect(forestTreeRing(words, 0, u, eyeAt(481), ring, true)).toBe("far");
    expect(forestTreeRing(words, 0, u, eyeAt(2499), ring, true)).toBe("far");
    expect(forestTreeRing(words, 0, u, eyeAt(2501), ring, true)).toBe("none");
  });

  // WHY: a tree outside the near prefix (thinned by the share) is not drawn
  // near, and the far rank cap thins the stand-ins alone.
  it("draws nothing outside the near prefix or above the rank cap", () => {
    expect(forestTreeRing(words, 0, u, eyeAt(10), ring, false)).toBe("none");
    expect(
      forestTreeRing(
        words,
        0,
        u,
        eyeAt(1000),
        { ...ring, farRankLimit: 100 },
        true,
      ),
    ).toBe("none");
    expect(
      forestTreeRing(
        words,
        0,
        u,
        eyeAt(1000),
        { ...ring, farRankLimit: 101 },
        true,
      ),
    ).toBe("far");
  });
});

describe("forestTileExtent", () => {
  // WHY: the near objects are culled by this sphere; a crown outside it
  // vanishes at the screen edge.
  it("holds every crown, foot to top, in the tile's coordinates", () => {
    const trees = [
      tree({ x: -80, y: 30, groundM: 90, heightM: 20, widthM: 10 }),
      tree({
        x: 70,
        y: -60,
        groundM: 140,
        heightM: 25,
        widthM: 4,
        leaf: "needle",
      }),
    ];
    const tile = tileOf(trees);
    const sphere = forestExtentSphere(forestTileExtent(tile)!);
    for (const t of trees) {
      const top =
        t.leaf === "needle"
          ? FOREST_NEEDLE_LIFT_M + t.heightM
          : (FOREST_BROAD_LIFT + FOREST_BROAD_CROWN) * t.heightM;
      for (const dy of [0, top]) {
        for (const dx of [-t.widthM / 2, t.widthM / 2]) {
          expect(
            sphere.containsPoint(
              new THREE.Vector3(t.x + dx, t.groundM + dy, -t.y),
            ),
          ).toBe(true);
        }
      }
    }
    expect(forestTileExtent(tileOf([]))).toBeUndefined();
  });
});

describe("mixForestTones", () => {
  const out = new Float32Array(2 * FOREST_TONE_SLOTS * 3);
  const look = (broad: number[], needle: number[]) => ({
    forestBroadleafTones: broad,
    forestNeedleTones: needle,
  });

  // WHY: a half-way mix of two looks must be half the light of each, as
  // every other look mix is; mixing sRGB bytes would darken the middle.
  it("mixes in linear light", () => {
    mixForestTones(
      [look([0x000000], [0]), look([0xffffff], [0])],
      [0.5, 0.5],
      out,
    );
    expect(out[0]).toBeCloseTo(0.5, 6);
    const mid = new THREE.Color().setHex(0x808080, THREE.SRGBColorSpace);
    mixForestTones([look([0x808080], [0])], [1], out);
    expect(out[0]).toBeCloseTo(mid.r, 6);
  });

  // WHY: a tree picks slot `seed mod 16`; every slot must hold one of the
  // look's tones, repeating the list, so no slot is black.
  it("fills every slot with tone j mod n, broadleaf then conifer", () => {
    const s = DEFAULT_CITY_COLOUR_SCHEME;
    mixForestTones([s], [1], out);
    const c = new THREE.Color();
    for (let j = 0; j < FOREST_TONE_SLOTS; j++) {
      c.setHex(s.forestBroadleafTones[j % 6]!, THREE.SRGBColorSpace);
      expect(out[j * 3 + 1]).toBeCloseTo(c.g, 6);
      c.setHex(s.forestNeedleTones[j % 4]!, THREE.SRGBColorSpace);
      expect(out[(FOREST_TONE_SLOTS + j) * 3 + 1]).toBeCloseTo(c.g, 6);
    }
  });

  // WHY: a weight list that does not match the looks would mix the wrong
  // tones silently.
  it("refuses a weight list that does not fit", () => {
    const s = DEFAULT_CITY_COLOUR_SCHEME;
    expect(() => mixForestTones([s], [1, 0], out)).toThrow(RangeError);
    expect(() => mixForestTones([s], [-1], out)).toThrow(RangeError);
    expect(() => mixForestTones([], [], out)).toThrow(RangeError);
  });

  // WHY: an empty tone list would paint its slots black and a list past
  // the slot count would drop its tail, both silently; the look enters the
  // renderer here, so it is checked here.
  it("refuses a tone list it cannot fill the slots from", () => {
    const tones17 = Array.from({ length: FOREST_TONE_SLOTS + 1 }, () => 1);
    expect(() => mixForestTones([look([], [1])], [1], out)).toThrow(
      /forestBroadleafTones/,
    );
    expect(() => mixForestTones([look([1], [])], [1], out)).toThrow(RangeError);
    expect(() => mixForestTones([look(tones17, [1])], [1], out)).toThrow(
      RangeError,
    );
    expect(() => mixForestTones([look([1], tones17)], [1], out)).toThrow(
      /forestNeedleTones/,
    );
  });
});

describe("FOREST_TREE_GLSL", () => {
  // WHY: the GLSL and its CPU mirror must use the same crown sizes and the
  // same palette size; these are the numbers it is built from.
  it("carries the crown constants and the palette size", () => {
    expect(FOREST_TREE_GLSL).toContain(
      `${FOREST_BROAD_LIFT.toFixed(2)} * t.height`,
    );
    expect(FOREST_TREE_GLSL).toContain(
      `${FOREST_BROAD_CROWN.toFixed(2)} * t.height`,
    );
    expect(FOREST_TREE_GLSL).toContain(
      `t.needle ? ${FOREST_NEEDLE_LIFT_M.toFixed(2)}`,
    );
    expect(FOREST_TREE_GLSL).toContain(`forestTones[${2 * FOREST_TONE_SLOTS}]`);
    expect(FOREST_TREE_GLSL).toContain("attribute uvec4 forestTree;");
    expect(FOREST_TREE_GLSL).toContain("0.8 + 0.4 * t.dither / 255.0");
  });

  // WHY: no WebGL runs here, so nothing executes this GLSL against its CPU
  // mirror. Its decode and ring tests are pinned word for word: any edit
  // fails here, and whoever makes it must bring the mirror
  // (`forestTreeInFrame`, `forestTreeRing`, `decodeTree`) along.
  it.each([
    [
      "forestSigned16",
      `int forestSigned16(uint v) {
  int i = int(v & 65535u);
  return i >= 32768 ? i - 65536 : i;
}`,
    ],
    [
      "forestDecode",
      `ForestTree forestDecode(uvec4 w, vec4 tile) {
  ForestTree t;
  float fx = float(forestSigned16(w.x)) / 100.0;
  float fy = float(forestSigned16(w.x >> 16u)) / 100.0;
  float ground = uintBitsToFloat(w.y);
  t.local = vec3(fx, ground, -fy);
  t.base = vec3(fx * tile.w + tile.x, ground + tile.y, -fy + tile.z);
  t.height = float(w.z & 255u) / 10.0;
  t.width = float((w.z >> 8u) & 255u) / 20.0;
  t.needle = ((w.z >> 16u) & 1u) == 1u;
  t.seed = (w.z >> 24u) & 255u;
  t.yaw = float(w.w & 255u) * (6.283185307179586 / 256.0);
  t.rank = float((w.w >> 8u) & 255u);
  t.dither = float((w.w >> 16u) & 255u);
  return t;
}`,
    ],
    [
      "forestHandOff",
      `float forestHandOff(ForestTree t) {
  return forestRing.x * (0.8 + 0.4 * t.dither / 255.0);
}`,
    ],
    [
      "forestNearDraws",
      `bool forestNearDraws(ForestTree t) {
  return distance(t.base, forestEye) <= forestHandOff(t);
}`,
    ],
    [
      "forestFarDraws",
      `bool forestFarDraws(ForestTree t) {
  float d = distance(t.base, forestEye);
  return d > forestHandOff(t) && d <= forestRing.y && t.rank < forestRing.z;
}`,
    ],
  ])("pins the GLSL text of %s", (_name, text) => {
    expect(FOREST_TREE_GLSL).toContain(text);
  });
});
