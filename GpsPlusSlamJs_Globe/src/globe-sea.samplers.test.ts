/**
 * The texture units of the programs that draw the sea.
 *
 * Why this file matters: a fragment program may read at most
 * MAX_TEXTURE_IMAGE_UNITS textures. WebGL 2 promises 16, many phones have
 * exactly that, and desktops have 32. One texture too many does not link on
 * the phone, the ground is not drawn there, and every desktop, the browser
 * tests' included, stays green. The sea, the haze, the clouds' shadow and the
 * relief each add their own maps to one program, in modules that do not know
 * of each other, so only the assembled program can be counted.
 */
import * as THREE from "three";
import * as plugins from "3d-tiles-renderer/plugins";
import { AtmosphereHaze } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import { CloudShadow } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-shadow";
import { createGroundFog } from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog";
import { describe, expect, it, vi } from "vitest";

import {
  createReliefWater,
  createReliefWaterCut,
} from "./city/relief-water.js";
import { CLOUD_VOLUME_COVERAGE_GLSL } from "./globe-cloud-volume.js";
import { createGlobeDetailUniforms } from "./globe-detail.js";
import { GLOBE_QUALITIES } from "./globe-quality.js";
import {
  applyGlobeSurface,
  createGlobeSurfaceUniforms,
} from "./globe-surface-material.js";
import { litTerrainMaterial } from "./globe-terrain.js";
import { litCopy } from "./globe-tile-meshes.js";
import { fragmentSamplers } from "./test-utils/fragment-samplers.js";
import { libraryTileMaterial } from "./test-utils/library-tile-material.js";

/** The texture units WebGL 2 promises a fragment program. */
const UNITS = 16;

/** The globe's surface with the sea, as `globe-surface.ts` makes it. */
function seaTemplate(): THREE.MeshStandardMaterial {
  const template = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  applyGlobeSurface(
    template,
    createGlobeSurfaceUniforms({
      night: new THREE.Texture(),
      clouds: new THREE.Texture(),
    }),
    { band: true, fill: true, sea: GLOBE_QUALITIES.high.sea },
  );
  return template;
}

/** What a page draws the ground with. */
interface Page {
  /** The tile has its imagery; without, the globe's first look stands in. */
  readonly imagery: boolean;
  /** The haze takes the air and the light along the view. */
  readonly alongView: boolean;
  /** Fog lies on the land around a city (`ground-fog.ts`). */
  readonly fog?: boolean;
}

function haze(material: THREE.Material, { alongView, fog }: Page): void {
  const groundLayer = fog === true ? createGroundFog("m4").globe : undefined;
  new AtmosphereHaze({ visibilityKm: 60, alongView, groundLayer }).apply(
    material,
  );
}

/** One of the globe's own tiles under the haze. */
function globeTile(page: Page): THREE.MeshStandardMaterial {
  const material = litCopy(seaTemplate());
  material.map = page.imagery ? new THREE.Texture() : null;
  haze(material, page);
  return material;
}

/**
 * A tile of the relief with all it can carry: the library's bump code and,
 * with `streetMap`, its overlay layer; the sea, the detail, the shadow of
 * the clouds' volume and, last, the haze.
 */
async function reliefTile(
  page: Page & { readonly streetMap: boolean; readonly cut?: boolean },
): Promise<THREE.MeshStandardMaterial> {
  const own = await libraryTileMaterial(vi);
  own.map = page.imagery ? new THREE.Texture() : null;
  if (page.streetMap) {
    const model = new THREE.Group();
    model.add(new THREE.Mesh(new THREE.BufferGeometry(), own));
    const overlays = new plugins.ImageOverlayPlugin({
      overlays: [],
      renderer: {} as THREE.WebGLRenderer,
    }) as unknown as { _wrapMaterials(scene: THREE.Object3D): void };
    overlays._wrapMaterials(model);
    own.defines!.LAYER_COUNT = 1;
  }
  const material = litTerrainMaterial(
    seaTemplate(),
    own,
    { west: 0.1, south: 0.7, east: 0.2, north: 0.8 },
    createGlobeDetailUniforms(),
  );
  const shadow = new CloudShadow();
  shadow.configureMap({
    coverage: { glsl: CLOUD_VOLUME_COVERAGE_GLSL, uniforms: {} },
    disc: true,
  });
  shadow.apply(material);
  if (page.cut === true) cutOpen(material);
  haze(material, page);
  return material;
}

/** The opening over a city's water, as the editor's page patches it in. */
function cutOpen(material: THREE.Material): void {
  const scene = new THREE.Mesh(new THREE.BufferGeometry(), material);
  createReliefWaterCut({
    renderer: {} as THREE.WebGLRenderer,
    maskPx: 1,
  }).patch({ addEventListener: (_, hear) => hear({ scene }) });
}

/** The city's own water as the editor's page draws it, before its haze. */
function cityWater(): THREE.MeshStandardMaterial {
  const root = new THREE.Group();
  createReliefWater({
    root,
    cut: {
      open: () => undefined,
      setHole: () => undefined,
      close: () => undefined,
    },
    look: "moving",
    map: { paint: new THREE.Color(), fromM: 480, toM: 2400 },
  });
  const mesh = root.getObjectByName("open-water") as THREE.Mesh;
  return mesh.material as THREE.MeshStandardMaterial;
}

/** What the scene adds: its environment, and the shadow map of the sun. */
const OF_THE_SCENE = 2;

const BOTH = [true, false] as const;

describe("the texture units of the programs with the sea", () => {
  // Why this test matters: the limit below says nothing if the counting
  // misses a texture. These are the ones the browser's driver lists as active
  // for the same program (`getActiveUniform`).
  it("counts the textures the driver counts on the relief", async () => {
    const material = await reliefTile({
      imagery: true,
      alongView: true,
      streetMap: false,
    });
    expect(fragmentSamplers(material).sort()).toEqual([
      "atmHazeMultiScatteringLut",
      "atmHazeSkyView",
      "atmHazeTransmittanceLut",
      "atmShadowCloudLattice",
      "atmShadowCloudTexture",
      "bumpMap",
      "dfgLUT",
      "map",
      "uClouds",
      "uDetail",
      "uNight",
      "uSeaSkyView",
      "uSeaTransmittance",
      "uVolumeClouds",
    ]);
  });

  // Why this test matters: a program with one texture more links on every
  // desktop and leaves the ground undrawn on a phone with 16 units. The next
  // map must take a unit from another, or share its texture, as the fog's do.
  it("fit the 16 units of a phone, without the scene's own textures", async () => {
    for (const imagery of BOTH) {
      for (const [alongView, fog] of [
        [true, true],
        [true, false],
        [false, true],
        [false, false],
      ] as const) {
        const page = { imagery, alongView, fog };
        const globe = fragmentSamplers(globeTile(page));
        expect(globe, globe.join(" ")).toContain("uSeaSkyView");
        expect(globe.length, globe.join(" ")).toBeLessThanOrEqual(UNITS);
        // No page has the street map and the fog in one view; on a tile whose
        // picture is not there yet, both together would be one too many.
        for (const streetMap of fog ? [false] : BOTH) {
          const relief = fragmentSamplers(
            await reliefTile({ ...page, streetMap }),
          );
          expect(relief.includes("layerMaps")).toBe(streetMap);
          expect(relief.includes("fogMaps")).toBe(fog);
          expect(relief.length, relief.join(" ")).toBeLessThanOrEqual(UNITS);
        }
      }
    }
  });

  // Why this test matters: the Tour Editor draws the street map and cuts the
  // relief open over a city's water in one view. The cut's mask is one more
  // texture than any other page has there, and one too many on a tile that
  // still waits for its picture: that one has to go uncut.
  it("fit the 16 units with the street map and a city's water", async () => {
    for (const imagery of BOTH) {
      for (const alongView of BOTH) {
        const relief = fragmentSamplers(
          await reliefTile({ imagery, alongView, streetMap: true, cut: true }),
        );
        expect(relief.includes("uWaterCutMask")).toBe(imagery);
        expect(relief.length, relief.join(" ")).toBeLessThanOrEqual(UNITS);
      }
    }
  });

  // Why this test matters: the water is a material of its own beside the relief,
  // with two textures of waves, and it takes the globe's air like the ground does.
  // On a phone with one texture too many a city's rivers are holes in the ground.
  it("fit the 16 units on a city's own water, with the scene's textures", () => {
    for (const alongView of BOTH) {
      for (const fog of BOTH) {
        const material = cityWater();
        const shadow = new CloudShadow();
        shadow.configureMap({
          coverage: { glsl: CLOUD_VOLUME_COVERAGE_GLSL, uniforms: {} },
          disc: true,
        });
        shadow.apply(material);
        haze(material, { imagery: false, alongView, fog });
        const water = fragmentSamplers(material);
        const all = water.join(" ");
        for (const name of ["uWaterSlopes", "uWaterPlaces", "uVolumeClouds"]) {
          expect(water, all).toContain(name);
        }
        expect(water.includes("fogMaps"), all).toBe(fog);
        expect(water.length + OF_THE_SCENE, all).toBeLessThanOrEqual(UNITS);
      }
    }
  });
});
