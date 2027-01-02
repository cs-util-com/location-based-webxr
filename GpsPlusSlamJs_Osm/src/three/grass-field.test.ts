import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { heightfieldFrom } from "../elevation/heightfield.js";
import { GRASS_SLOTS, type GrassCover } from "../mesh/grass-cover.js";
import {
  GRASS_PERIOD_M,
  GRASS_REACH_M,
  GRASS_RINGS,
  GrassField,
  grassColours,
  grassHeights,
  ringSquares,
} from "./grass-field.js";

const slotOf = (kind: string): number =>
  GRASS_SLOTS.findIndex((slot) => slot.kind === kind) + 1;

/** 200 m of `kind` where `grows` says so, with 2.25 m of room everywhere. */
const coverOf = (
  kind: string,
  grows: (x: number, y: number) => boolean = () => true,
): GrassCover => {
  const side = 200;
  const data = new Uint8Array(side * side);
  for (let i = 0; i < data.length; i += 1) {
    if (grows((i % side) - 100, Math.floor(i / side) - 100)) {
      data[i] = slotOf(kind) | 0xf0;
    }
  }
  return { data, side, originX: -100, originY: -100 };
};

const eyeAt = (x: number, y: number, z: number): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, y, z);
  camera.updateMatrixWorld(true);
  return camera;
};

const fieldOn = (cover: GrassCover): GrassField => {
  const field = new GrassField(new THREE.Group());
  field.setCover(cover);
  return field;
};

/** Three's own program of the material, after the grass has written in it. */
function shaderOf(field: GrassField): THREE.WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = {
    vertexShader,
    fragmentShader,
    uniforms: {},
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  field.mesh.material.onBeforeCompile(shader, undefined as never);
  return shader;
}

describe("the rings of cards", () => {
  // Why this test matters: what a frame costs follows from the rings alone, and
  // a finer step squares it. Two triangles a card, in one draw.
  it("stay far below 60,000 triangles", () => {
    const field = fieldOn(coverOf("meadow"));
    field.follow(eyeAt(0, 2, 0), true);
    expect(field.drawn.triangles).toBeGreaterThan(20_000);
    expect(field.drawn.triangles).toBeLessThan(45_000);
    field.dispose();
  });

  // Why this test matters: an offset is taken modulo the period. Were that no
  // whole number of a ring's steps, its tufts would jump with the origin.
  it("repeat after a whole number of steps, in numbers a float holds", () => {
    for (const { stepM } of GRASS_RINGS) {
      expect(GRASS_PERIOD_M / stepM).toBe(Math.round(GRASS_PERIOD_M / stepM));
    }
  });

  // Why this test matters: a square is one signed byte each way; a ring too
  // wide for its step would wrap to the other side of the eye.
  it("fit a signed byte and lie nearest first", () => {
    for (const ring of GRASS_RINGS) {
      const squares = ringSquares(ring);
      const away = squares.map(([i, j]) => Math.hypot(i, j));
      expect(Math.max(...squares.flat().map(Math.abs))).toBeLessThan(128);
      expect(away).toEqual([...away].sort((a, b) => a - b));
    }
  });

  // Why this test matters: a gap between two rings is a bare circle round the
  // eye, and a card narrower than a step leaves stripes.
  it("overlap one another, and each card its neighbour", () => {
    GRASS_RINGS.forEach(({ stepM, widthM, reachM }, i) => {
      expect(widthM).toBeGreaterThan(stepM);
      const innerM = GRASS_RINGS[i - 1]?.reachM ?? 0;
      expect(reachM).toBeGreaterThan(innerM * 1.5);
    });
    expect(GRASS_RINGS.at(-1)?.reachM).toBe(GRASS_REACH_M);
  });
});

describe("grassColours", () => {
  const palette = Array.from({ length: 64 }, (_, i) => i * 0x010101);

  // Why this test matters: where grass has another colour than the ground it
  // stands on, the line where it ends is seen from far.
  it("are the ground's own, with the height of the kind", () => {
    const colours = grassColours({ palette });
    GRASS_SLOTS.forEach((slot, i) => {
      const ground = new THREE.Color().setHex(
        palette[slot.palette]!,
        THREE.SRGBColorSpace,
      );
      expect(colours[(i + 1) * 4]).toBeCloseTo(ground.r, 5);
      expect(colours[(i + 1) * 4 + 3]).toBeCloseTo(slot.heightM, 5);
    });
    // Slot 0 is no grass.
    expect([...colours.slice(0, 4)]).toEqual([0, 0, 0, 0]);
  });

  // Why this test matters: the ground changes its look over the day, and the
  // grass has to go with it.
  it("mix the looks by their weights", () => {
    const lookPalettes = [palette.map(() => 0xffffff), palette.map(() => 0)];
    const colours = grassColours({ palette, lookPalettes }, [0.25, 0.75]);
    expect(colours[4]).toBeCloseTo(0.25, 5);
  });
});

describe("grassHeights", () => {
  const field = heightfieldFrom({
    hasData: true,
    side: 3,
    extentM: 20,
    centreEnu: { x: 100, y: -50 },
    datum: 400,
    heights: Float64Array.from([400, 401, 402, 403, 404, 405, 406, 407, 408]),
  } as unknown as Parameters<typeof heightfieldFrom>[0]);

  // Why this test matters: a lawn is lower than a hill's slope over a metre, so
  // grass on any other ground than the drawn one floats or is buried.
  it("are the posts of the drawn ground, less its datum", () => {
    const heights = grassHeights(field)!;
    for (const [c, r] of [
      [0, 0],
      [2, 0],
      [1, 2],
    ] as const) {
      const x = heights.originX + c * heights.stepM;
      const y = heights.originY + r * heights.stepM;
      expect(heights.data[r * heights.side + c]).toBeCloseTo(
        field.heightAt({ x, y }),
        3,
      );
    }
  });

  it("are none where the ground is flat", () => {
    // Why this test matters: without heights the page draws a plane at 0.
    expect(grassHeights(undefined)).toBeUndefined();
  });
});

describe("GrassField", () => {
  // Why this test matters: three renames its chunks now and then, and a chunk
  // that is not found would leave the cards unplaced without an error.
  it("writes into three's program, and names what it reads", () => {
    const field = fieldOn(coverOf("meadow"));
    const { vertexShader, fragmentShader, uniforms } = shaderOf(field);
    expect(vertexShader).not.toContain("#include <begin_vertex>");
    for (const name of Object.keys(uniforms)) {
      expect(vertexShader + fragmentShader).toContain(name);
    }
    // No number of the code above may reach GLSL as an integer or undefined.
    expect(vertexShader + fragmentShader).not.toMatch(/undefined|NaN/);
    field.dispose();
  });

  // Why this test matters: three declares no normal in the program of a
  // geometry without one, and the grass then does not compile.
  it("has a normal", () => {
    expect(
      fieldOn(coverOf("lawn")).mesh.geometry.getAttribute("normal"),
    ).toBeDefined();
  });

  // Why this test matters: most of a city has no lawn in reach. There grass may
  // cost neither triangles nor frames.
  it("draws nothing where nothing grows within reach", () => {
    const field = fieldOn(coverOf("meadow", (x) => x < -90));
    field.follow(eyeAt(60, 2, 0), true);
    expect(field.mesh.visible).toBe(false);
    field.follow(eyeAt(-20, 2, 0), true);
    expect(field.mesh.visible).toBe(true);
    // Grass far off is drawn, but its wind is not seen.
    expect(field.moves).toBe(false);
    field.follow(eyeAt(-70, 2, 0), true);
    expect(field.moves).toBe(true);
    field.dispose();
  });

  // Why this test matters: a page that draws on demand must be able to rest
  // beside a lawn, which does not move in the wind.
  it("asks for no frame on a lawn", () => {
    const field = fieldOn(coverOf("lawn"));
    field.follow(eyeAt(0, 2, 0), true);
    expect(field.mesh.visible).toBe(true);
    expect(field.moves).toBe(false);
    field.dispose();
  });

  // Why this test matters: from above, cards are seen as rows; and over the
  // camera's picture or a bare ground there is nothing to grow on.
  it("is gone from above, and without painted ground", () => {
    const field = fieldOn(coverOf("meadow"));
    field.follow(eyeAt(0, 60, 0), true);
    expect(field.mesh.visible).toBe(false);
    field.follow(eyeAt(0, 2, 0), false);
    expect(field.mesh.visible).toBe(false);
    field.dispose();
  });

  // Why this test matters: a walk crosses into another map cell, whose reply
  // brings a new map of the grass for the same place of the eye.
  it("looks again round the eye when it gets another cover", () => {
    const field = fieldOn(coverOf("meadow", () => false));
    field.follow(eyeAt(0, 2, 0), true);
    expect(field.mesh.visible).toBe(false);
    field.setCover(coverOf("meadow"));
    field.follow(eyeAt(0, 2, 0), true);
    expect(field.mesh.visible).toBe(true);
    field.setCover(undefined);
    field.follow(eyeAt(0, 2, 0), true);
    expect(field.mesh.visible).toBe(false);
    field.dispose();
  });

  // Why this test matters: half a megabyte of texture is left on the GPU with every
  // city the page loads, unless the old one is freed.
  it("frees a cover that is replaced, and keeps one that only moves", () => {
    const field = fieldOn(coverOf("lawn"));
    const texture = field.uniforms.grassCover.value!;
    let freed = 0;
    texture.addEventListener("dispose", () => (freed += 1));
    const cover = coverOf("lawn");
    field.setCover(cover);
    expect(freed).toBe(1);
    const second = field.uniforms.grassCover.value;
    field.setCover(cover, { x: 5, y: 7 });
    expect(field.uniforms.grassCover.value).toBe(second);
    expect(field.uniforms.grassCoverAt.value.toArray()).toEqual([
      -95, -93, 200,
    ]);
    field.dispose();
  });
});
