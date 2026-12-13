/**
 * The painted ground on the lit ground material: the hook order and the
 * appearance switch.
 *
 * Why these tests matter: the lit ground carries three shader patches
 * (displacement, slope, paint), and the paint patch sets a program cache key.
 * A patch installed after it without a key would be compiled into a program
 * the key does not describe, so two materials could share a stale program;
 * one installed by replacement would silently drop the others (a flat GPU
 * ground, or no paint). And the painted appearance changes two compile-time
 * material settings (flat shading) as well as uniforms: if the material is not
 * marked for recompilation, the switch shows the old facets under the new
 * colour, and if `data-ground-program` is not rewritten, the e2e cannot tell
 * the switch happened.
 *
 * @see building-view.ts.md
 */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createGroundPaintUniforms } from "gps-plus-slam-app-framework/visualization/ground-paint";

import { BuildingView, installLitGroundPatches } from "./building-view.js";
import type { GroundAppearance } from "./ground-mode.js";
import { slopeColourUniforms } from "./ground-slope-shader.js";

function groundUniforms() {
  return {
    uHeightMap: { value: null as THREE.Texture | null },
    uExtentM: { value: 0 },
    uSpacingM: { value: 0 },
    uSide: { value: 0 },
    uDisplace: { value: 0 },
    uSlope: { value: 0 },
    ...slopeColourUniforms(),
    ...createGroundPaintUniforms(),
  };
}

function compile(
  material: THREE.Material,
): THREE.WebGLProgramParametersWithUniforms {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("installLitGroundPatches", () => {
  it("installs displacement, slope and paint, with the paint last and keyed", () => {
    const material = new THREE.MeshStandardMaterial();
    installLitGroundPatches(material, groundUniforms());
    const shader = compile(material);
    // All three patches reached the program: none replaced another.
    expect(shader.vertexShader).toContain("uniform sampler2D uHeightMap;");
    expect(shader.fragmentShader).toContain("uSlope");
    expect(shader.fragmentShader).toContain("uniform float uPaint;");
    expect(Object.keys(shader.uniforms)).toEqual(
      expect.arrayContaining([
        "uHeightMap",
        "uSlope",
        "uPaint",
        "uPaintOffset",
      ]),
    );
    // The paint's key is the material's key: nothing keyless came after it.
    expect(material.customProgramCacheKey()).toContain("ground-paint");
  });

  it("refuses a second install on the same material", () => {
    // The paint keeps one install per material; a second call (a constructor
    // run twice over a shared material) would stack two multiplies.
    const material = new THREE.MeshStandardMaterial();
    installLitGroundPatches(material, groundUniforms());
    expect(() => installLitGroundPatches(material, groundUniforms())).toThrow(
      /already installed/,
    );
  });
});

interface AppearanceView {
  groundAppearance: GroundAppearance;
  groundDebug: boolean;
  landUse: { setAppearance: (a: GroundAppearance) => void };
  applyGroundRamp: () => void;
  groundUniforms: ReturnType<typeof groundUniforms>;
  ground: { material: THREE.Material };
  groundMaterial: THREE.MeshStandardMaterial;
  groundRampMaterial: THREE.MeshBasicMaterial;
  container: { dataset: Record<string, string> };
  frames: number;
  requestFrame: () => void;
}

function view(): AppearanceView {
  const groundMaterial = new THREE.MeshStandardMaterial({
    flatShading: true,
    roughness: 0.42,
  });
  const v: AppearanceView = {
    groundAppearance: "plain",
    groundDebug: false,
    landUse: { setAppearance: () => undefined },
    applyGroundRamp: () => undefined,
    groundUniforms: groundUniforms(),
    ground: { material: groundMaterial },
    groundMaterial,
    groundRampMaterial: new THREE.MeshBasicMaterial(),
    container: { dataset: {} },
    frames: 0,
    requestFrame: () => {
      v.frames += 1;
    },
  };
  return v;
}

const set = (v: AppearanceView, appearance: GroundAppearance): void => {
  BuildingView.prototype.setGroundAppearance.call(
    v as unknown as BuildingView,
    appearance,
  );
};

describe("BuildingView.setGroundAppearance - painted", () => {
  it("draws the painted ground smooth and matte, with the paint on and the slope off", () => {
    const v = view();
    const version = v.groundMaterial.version;
    set(v, "painted");
    expect(v.groundUniforms.uPaint.value).toBe(1);
    expect(v.groundUniforms.uSlope.value).toBe(0);
    expect(v.groundMaterial.flatShading).toBe(false);
    expect(v.groundMaterial.roughness).toBe(1);
    expect(v.ground.material).toBe(v.groundMaterial);
    // One recompile for the flat-shading define, no more.
    expect(v.groundMaterial.version).toBe(version + 1);
    expect(v.frames).toBe(1);
    expect(v.container.dataset["groundProgram"]).toBe("painted flat=false");
  });

  it("restores the faceted, reflective analysis ground on the way back", () => {
    const v = view();
    set(v, "painted");
    const version = v.groundMaterial.version;
    set(v, "slope");
    expect(v.groundUniforms.uPaint.value).toBe(0);
    expect(v.groundUniforms.uSlope.value).toBe(1);
    expect(v.groundMaterial.flatShading).toBe(true);
    expect(v.groundMaterial.roughness).toBe(0.42);
    expect(v.groundMaterial.version).toBe(version + 1);
    expect(v.container.dataset["groundProgram"]).toBe("slope flat=true");
  });

  it("costs no recompile between the faceted appearances", () => {
    // plain, slope and ramp keep today's program: a uniform write or a
    // material swap, never a version bump on the lit material.
    const v = view();
    const version = v.groundMaterial.version;
    set(v, "slope");
    set(v, "ramp");
    set(v, "plain");
    expect(v.groundMaterial.version).toBe(version);
    expect(v.groundUniforms.uPaint.value).toBe(0);
    expect(v.container.dataset["groundProgram"]).toBe("plain flat=true");
  });
});
