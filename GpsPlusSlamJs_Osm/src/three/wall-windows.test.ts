import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { MeshChunk } from "../mesh/chunk-meshes.js";
import { WALL_FRONT_BYTES } from "../mesh/wall-fronts.js";
import { buildingObjects } from "./city-objects.js";
import {
  applyWallWindows,
  createWallWindows,
  setWindowLight,
  WINDOW_LOOKS,
  windowLightAt,
} from "./wall-windows.js";

/** The standard shader of the installed three.js, as the hook receives it. */
function shader(): THREE.WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  return {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
}

function chunk(fronts?: Uint8Array): MeshChunk {
  return {
    mesh: {
      positions: new Float32Array(9),
      normals: new Float32Array(9),
      indices: Uint32Array.from([0, 1, 2]),
    },
    colors: new Float32Array(9).fill(0.5),
    bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    ...(fronts === undefined ? {} : { wallFronts: fronts }),
  } as unknown as MeshChunk;
}

const renderer = undefined as unknown as THREE.WebGLRenderer;
const bytes = (): Uint8Array =>
  Uint8Array.from({ length: 3 * WALL_FRONT_BYTES }, (_, i) => i);

describe("windows on building objects", () => {
  // WHY: off is the default, and off must cost nothing: no attribute, no
  // longer shader, no second program.
  it("leaves the smooth wall alone without the option or without fronts", () => {
    const windows = createWallWindows("glass");
    for (const [object] of [
      buildingObjects([chunk(bytes())]),
      buildingObjects([chunk()], { windows }),
    ]) {
      expect(object?.geometry.getAttribute("aFrontAt")).toBeUndefined();
      const s = shader();
      (object?.material as THREE.Material).onBeforeCompile(s, renderer);
      expect(s.fragmentShader).not.toContain("frontGlass");
    }
  });

  // WHY: the packing is written by one file and read by another. A shifted
  // attribute draws noise and throws nothing.
  it("reads the packed bytes where they were written", () => {
    const [object] = buildingObjects([chunk(bytes())], {
      windows: createWallWindows("glass"),
    });
    const at = object?.geometry.getAttribute("aFrontAt");
    const grid = object?.geometry.getAttribute("aFrontGrid");
    const size = object?.geometry.getAttribute("aFrontSize");
    const second = WALL_FRONT_BYTES;
    expect(at?.getX(1)).toBe(second + 256 * (second + 1));
    expect(grid?.getX(1)).toBe(second + 4);
    expect(grid?.getW(1)).toBe(second + 7);
    expect(size?.getX(1)).toBeCloseTo((second + 8) / 255, 6);
    expect(size?.getW(1)).toBeCloseTo((second + 11) / 255, 6);
  });

  // WHY: chunks of one look share one program, and two looks must not, or the
  // second is drawn with the first one's shader.
  it("patches every look once and keys them apart", () => {
    const keys = WINDOW_LOOKS.map((look) => {
      const windows = createWallWindows(look);
      const [a, b] = buildingObjects([chunk(bytes()), chunk(bytes())], {
        windows,
      }).map((o) => o.material as THREE.Material);
      const s = shader();
      a?.onBeforeCompile(s, renderer);
      expect(s.fragmentShader.split("float frontGlass =")).toHaveLength(2);
      expect(s.uniforms["windowLit"]).toBe(windows.lit);
      expect(a?.customProgramCacheKey()).toBe(b?.customProgramCacheKey());
      return a?.customProgramCacheKey();
    });
    expect(new Set(keys).size).toBe(WINDOW_LOOKS.length);
  });

  // WHY: bytes of another mesh would be read past their end by the driver.
  it("refuses fronts of another length and a senseless fade", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3),
    );
    expect(() => {
      applyWallWindows(
        geometry,
        new THREE.MeshStandardMaterial(),
        new Uint8Array(5),
        createWallWindows("glass"),
      );
    }).toThrow(RangeError);
    for (const fade of [0, -1, NaN, Infinity]) {
      expect(() => createWallWindows("glass", fade)).toThrow(RangeError);
    }
  });
});

describe("windowLightAt", () => {
  // WHY: lit windows by day are wrong at first sight, and a town where all of
  // them are on at three in the morning too.
  it("is dark by day, full in the evening and nearly dark late", () => {
    expect(windowLightAt(30, 14)).toEqual({
      home: 0,
      work: 0,
      shop: 0,
      level: 0,
    });
    const evening = windowLightAt(-10, 20);
    const late = windowLightAt(-30, 2);
    expect(evening.home).toBeGreaterThan(evening.work);
    expect(evening.home).toBeGreaterThan(late.home * 3);
    expect(late.home).toBeGreaterThan(0);
  });

  // WHY: a jump at sunset would switch a whole city on in one frame.
  it("comes up with the dusk, without a jump", () => {
    let before = 0;
    for (let e = 10; e >= -12; e -= 0.25) {
      const { home } = windowLightAt(e, 20);
      expect(home).toBeGreaterThanOrEqual(before);
      expect(home - before).toBeLessThan(0.03);
      before = home;
    }
  });

  // WHY: one write lights every chunk; nothing is rebuilt when the sun moves.
  it("reaches the walls through one shared uniform", () => {
    const windows = createWallWindows("engraved");
    setWindowLight(windows, { home: 0.4, work: 0.2, shop: 0.8, level: 0.5 });
    expect(windows.lit.value.toArray()).toEqual([0.4, 0.2, 0.8, 0.5]);
  });
});
