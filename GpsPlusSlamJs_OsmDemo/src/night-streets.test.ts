import * as THREE from "three";
import { STREET_LIGHT_STRIDE } from "osm-h3";
import { ROAD_GLOW_ATTRIBUTE } from "osm-h3/three";
import { describe, expect, it, vi } from "vitest";

import type { PlacedCity } from "./held-city.js";
import {
  createNightStreets,
  streetLightAtBoot,
  streetLightShare,
} from "./night-streets.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;

const part = (lights: number[] | undefined, shift = { x: 0, y: 0, up: 0 }) => ({
  part: {
    ...(lights === undefined ? {} : { streetLights: new Float32Array(lights) }),
  },
  shift,
  held: true,
});
const city = (...parts: ReturnType<typeof part>[]) =>
  ({ parts }) as unknown as PlacedCity;

/** A road as the library makes it with a glow, and one without. */
const road = (glows: boolean) => {
  const geometry = new THREE.BufferGeometry();
  if (glows) {
    geometry.setAttribute(
      ROAD_GLOW_ATTRIBUTE,
      new THREE.BufferAttribute(new Uint8Array(3), 1, true),
    );
  }
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
};

describe("streetLightAtBoot", () => {
  // WHY THIS TEST MATTERS. A trial: without the key neither the worker builds
  // the lights nor the page a draw call for them.
  it("is nothing without a strength above 0", () => {
    for (const search of ["", "?streetlight=0", "?streetlight=off"]) {
      expect(streetLightAtBoot(search), search).toBeUndefined();
    }
    expect(streetLightAtBoot("?streetlight=1")).toBe(1);
    expect(streetLightAtBoot("?streetlight=50")).toBe(4);
  });
});

describe("streetLightShare", () => {
  // WHY: lamps go on at dusk. By day a lit road would be a colour error.
  it("is 0 by day and 1 from civil twilight on", () => {
    const at = (deg: number) =>
      streetLightShare(Math.sin((deg * Math.PI) / 180));
    expect(at(30)).toBe(0);
    expect(at(0)).toBe(0);
    expect(at(-3)).toBeGreaterThan(0);
    expect(at(-3)).toBeLessThan(1);
    expect(at(-6)).toBe(1);
    expect(at(-50)).toBe(1);
  });
});

describe("createNightStreets", () => {
  // WHY THIS TEST MATTERS. All cells' lights are one object, so the whole city
  // costs one draw call, and a part that was built in an older frame stands
  // where its houses stand.
  it("draws every part's lights as one object, moved with their parts", () => {
    const made = createNightStreets(1);
    made.setSunHeight(-1);
    const root = new THREE.Group();
    made.setCity(
      city(
        part([1, 6, 2, 1, 0]),
        part(undefined),
        part([1, 6, 2, 0.5, 0, 3, 6, 44, 0.4, 0], { x: 100, y: 20, up: 3 }),
      ),
      root,
    );
    const { geometry } = made.lights;
    const at = geometry.getAttribute("position");
    expect(geometry.drawRange.count).toBe(3);
    expect([at.getX(1), at.getY(1), at.getZ(1)]).toEqual([101, 9, -18]);
    expect(geometry.getAttribute("strength").getX(1)).toBeCloseTo(0.5);
    expect(STREET_LIGHT_STRIDE).toBe(5);
    expect(made.lights.visible).toBe(true);
    made.setCity(city(), root);
    expect(made.lights.visible).toBe(false);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. Cells arrive one by one. The first invents lamps
  // along a road, a later one brings the mapped ones: drawn together, two
  // lights stand half a metre apart until the page is loaded again.
  it("lets a later cell's mapped lamps replace invented ones, in any order", () => {
    const invented = part([0, 6, 0, 0.4, 0, 35, 6, 0, 0.4, 0]);
    const mapped = part([0.5, 5, 0, 0.8, 1]);
    const drawn = (...parts: ReturnType<typeof part>[]) => {
      const made = createNightStreets(1);
      for (let i = 1; i <= parts.length; i++) {
        made.setCity(city(...parts.slice(0, i)), new THREE.Group());
      }
      const { geometry } = made.lights;
      made.dispose();
      return [...geometry.getAttribute("position").array];
    };
    expect(drawn(invented, mapped)).toEqual([0.5, 5, 0, 35, 6, 0]);
    expect(drawn(mapped, invented)).toEqual(drawn(invented, mapped));
  });

  // WHY: the city moves on with every cell and every walk. Lamps that are not
  // freed stay on the GPU for as long as the page is open.
  it("frees the old lights when the city changes, and only then", () => {
    const made = createNightStreets(1);
    const root = new THREE.Group();
    const first = city(part([1, 6, 2, 1, 0]));
    made.setCity(first, root);
    const freed = vi.spyOn(made.lights.geometry, "dispose");
    made.setCity(first, root);
    expect(freed).not.toHaveBeenCalled();
    made.setCity(city(part([90, 6, 2, 1, 0])), root);
    expect(freed).toHaveBeenCalledTimes(1);
    const last = vi.spyOn(made.lights.geometry, "dispose");
    const material = vi.spyOn(made.lights.material, "dispose");
    made.dispose();
    expect(last).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
  });

  // WHY: by day the lights must cost nothing, not one empty draw call.
  it("hides the lights by day", () => {
    const made = createNightStreets(1);
    made.setCity(city(part([1, 6, 2, 1, 0])), new THREE.Group());
    made.setSunHeight(0.5);
    expect(made.lights.visible).toBe(false);
    made.setSunHeight(-0.5);
    expect(made.lights.visible).toBe(true);
    made.dispose();
  });

  // WHY THIS TEST MATTERS. A light's size in pixels follows from the height of
  // the picture it is drawn into. Worked out for one fixed height, the lamps of
  // a phone with 2,400 pixels are a third as wide as they should be, and its
  // smallest ones, counted in device pixels, too fine to be seen.
  it("sizes the lights by the picture they are drawn into, in CSS pixels", () => {
    const made = createNightStreets(1);
    const { lights } = made;
    const { uniforms, vertexShader } = lights.material;
    const drawnInto = (heightPx: number, ratio: number) => {
      lights.material.uniformsNeedUpdate = false;
      const renderer = {
        getCurrentViewport: (into: THREE.Vector4) =>
          into.set(0, 0, 500, heightPx),
        getPixelRatio: () => ratio,
      };
      lights.onBeforeRender(
        renderer as unknown as THREE.WebGLRenderer,
        new THREE.Scene(),
        new THREE.PerspectiveCamera(),
        lights.geometry,
        lights.material,
        {} as THREE.Group,
      );
      return [
        uniforms["halfHeightPx"]!.value as number,
        uniforms["pixelRatio"]!.value as number,
        lights.material.uniformsNeedUpdate,
      ];
    };
    expect(drawnInto(800, 1)).toEqual([400, 1, true]);
    expect(drawnInto(2400, 3)).toEqual([1200, 3, true]);
    expect(vertexShader).toContain("* halfHeightPx /");
    expect(vertexShader).toMatch(
      /clamp\( wide, [\d.]+ \* pixelRatio, [\d.]+ \* pixelRatio \)/,
    );
    made.dispose();
  });

  // WHY THIS TEST MATTERS. AR draws the same roads over the camera's picture:
  // lamps that glow there at night stand in a real street that has its own.
  it("goes dark while the view is paused, whatever the sun does", () => {
    const made = createNightStreets(1);
    const root = new THREE.Group();
    const lit = road(true);
    root.add(lit);
    made.setCity(city(part([1, 6, 2, 1, 0])), root);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
    lit.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const glow = shader.uniforms["streetGlow"]!;
    made.setSunHeight(-0.5);
    const night = glow.value as number;
    expect(night).toBeGreaterThan(0);
    made.setEnabled(false);
    expect([glow.value, made.lights.visible]).toEqual([0, false]);
    made.setSunHeight(-0.6);
    made.setCity(city(part([1, 6, 2, 1, 0]), part([5, 6, 2, 1, 1])), root);
    expect([glow.value, made.lights.visible]).toEqual([0, false]);
    made.setEnabled(true);
    expect([glow.value, made.lights.visible]).toEqual([night, true]);
    made.dispose();
  });

  // WHY: a road built without the glow has no attribute to read; patched, it
  // would glow by whatever the driver gives for a missing one.
  it("patches the roads that carry a glow, once", () => {
    const made = createNightStreets(2);
    const root = new THREE.Group();
    const lit = road(true);
    const plain = road(false);
    root.add(lit, plain);
    made.setCity(city(part([1, 6, 2, 1, 0])), root);
    const key = lit.material.customProgramCacheKey();
    expect(key).toContain("night-streets");
    expect(plain.material.customProgramCacheKey()).not.toContain(
      "night-streets",
    );
    made.setCity(city(part([1, 6, 2, 1, 0])), root);
    expect(lit.material.customProgramCacheKey()).toBe(key);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
    lit.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain("totalEmissiveRadiance +=");
    made.setSunHeight(0.5);
    expect(shader.uniforms["streetGlow"]!.value).toBe(0);
    made.setSunHeight(-0.5);
    expect(shader.uniforms["streetGlow"]!.value).toBeGreaterThan(0);
    made.dispose();
  });
});
