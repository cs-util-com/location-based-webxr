/**
 * The texture units of the demo's own lit programs, with everything on.
 *
 * WHY THIS FILE MATTERS. Many phones let a fragment program read 16 textures
 * and no more. One too many does not link there and what it draws is missing,
 * while every desktop, with 32, shows it. The land-use tint, the ground's base,
 * the clouds' shadow, the haze and the fog each add their own to one material
 * and know nothing of each other, so only the whole can be counted. The globe's
 * programs are counted in its `globe-sea.samplers.test.ts`.
 */
import { AtmosphereHaze } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import { CloudShadow } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-shadow";
import { createGroundFog } from "gps-plus-slam-app-framework/visualization/atmosphere/ground-fog";
import { createGroundPaintUniforms } from "gps-plus-slam-app-framework/visualization/ground-paint";
import { fragmentSamplers } from "gps-plus-slam-globe/test-utils/fragment-samplers";
import type { GroundTint } from "osm-h3";
import { applyGroundTint, createNaturalGround } from "osm-h3/three";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { installLitGroundPatches } from "./building-view.js";
import { createGroundBase } from "./ground-base.js";
import { createNightBase } from "./night-base.js";
import { OpenWaterView } from "./open-water.js";

/** The texture units WebGL 2 promises a fragment program. */
const UNITS = 16;
/** What the scene adds to each: the sky it mirrors and the sun's two maps. */
const OF_THE_SCENE = 3;

const TINT = {
  width: 2,
  height: 1,
  texelM: 2,
  originX: -2,
  originY: -1,
  classes: new Uint8Array([1, 0]),
  palette: [0x8fa870, 0x6f9a5c],
  // Looks that blend with the hour read their colours from a texture too.
  lookPalettes: [
    [0x8fa870, 0x6f9a5c],
    [0x889966, 0x667755],
  ],
  hasShore: true,
  shares: new Map(),
  skipped: 0,
} as unknown as GroundTint;

/** What the page lays on every lit material, in its order. */
function finish(material: THREE.MeshStandardMaterial, fog: boolean): string[] {
  new CloudShadow().apply(material);
  const groundLayer = fog ? createGroundFog("m4").near : undefined;
  new AtmosphereHaze({ visibilityKm: 45, alongView: true, groundLayer }).apply(
    material,
  );
  return fragmentSamplers(material);
}

function ground(
  natural?: ReturnType<typeof createNaturalGround>,
): THREE.MeshStandardMaterial {
  const lit = new THREE.MeshStandardMaterial();
  installLitGroundPatches(lit, {
    ...createGroundPaintUniforms(),
    uSlope: { value: 1 },
  } as unknown as Parameters<typeof installLitGroundPatches>[1]);
  applyGroundTint(lit, TINT, {
    enabled: true,
    ...(natural === undefined ? {} : { natural }),
  });
  createGroundBase({
    lit,
    ramp: new THREE.MeshBasicMaterial(),
    ground: new THREE.Mesh(new THREE.PlaneGeometry(), lit),
    scene: new THREE.Scene(),
    neutral: () => 0x8fa870,
    water: () => 0x4f8088,
  });
  const root = new THREE.Mesh(new THREE.PlaneGeometry(), lit);
  createNightBase(1).applyTo(root);
  return lit;
}

function water(): THREE.MeshStandardMaterial {
  const { object } = new OpenWaterView(new THREE.Group(), "moving");
  const mesh = object.getObjectByName("open-water") as THREE.Mesh;
  return mesh.material as THREE.MeshStandardMaterial;
}

describe("the texture units of the demo's lit programs", () => {
  // WHY THIS TEST MATTERS. This is the count that failed without a sign on any
  // desktop. The list is written out, so a new texture is seen at its material
  // before the limit is reached.
  it("fit a phone's 16 with fog, shadows, water and night on", () => {
    const programs = {
      ground: finish(ground(), true),
      natural: finish(
        ground(createNaturalGround({ value: new THREE.Vector3() })),
        true,
      ),
      water: finish(water(), true),
      house: finish(new THREE.MeshStandardMaterial(), true),
    };
    const HAZE = [
      "atmHazeMultiScatteringLut",
      "atmHazeSkyView",
      "atmHazeTransmittanceLut",
      "atmShadowCloudLattice",
      "atmShadowCloudTexture",
      "dfgLUT",
      "fogMaps",
    ];
    expect(programs.house.sort()).toEqual(HAZE);
    expect(programs.water.sort()).toEqual(
      [...HAZE, "uWaterPlaces", "uWaterSlopes"].sort(),
    );
    expect(programs.ground.sort()).toEqual(
      [...HAZE, "baseCut", "groundClasses", "groundPalette"].sort(),
    );
    expect(programs.natural.sort()).toEqual(
      [...HAZE, "baseCut", "groundCells", "groundNoise", "groundTint"].sort(),
    );
    for (const [name, samplers] of Object.entries(programs)) {
      expect(samplers.length + OF_THE_SCENE, name).toBeLessThanOrEqual(UNITS);
    }
  });

  // WHY: the fog may cost one unit, whatever it looks up.
  it("pay one unit for the fog", () => {
    const without = finish(ground(), false);
    expect(without).not.toContain("fogMaps");
    expect(finish(ground(), true)).toHaveLength(without.length + 1);
  });
});
