/**
 * The cloud shell.
 *
 * Why this test matters: painted into the ground's colour, the clouds made
 * the relief a black-and-white relief under a passing cloud and stuck to the
 * ground at a flat view (owner, 2026-10-04). On their own shell they float
 * at a height above the ground, with the same look as the paint: the same
 * cloud sample and shade (the shared GLSL), the same drift, opacity and
 * twilight. These tests pin the shell's shape (the ellipsoid raised by the
 * height on every axis), its height's refusals, its blending (transparent,
 * no depth write, both faces, so it reads from above and below), and that
 * its shader reads the shared blocks rather than copies of them.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createGlobeCloudShell } from "./globe-cloud-shell.js";
import {
  GLOBE_CLOUD_GLSL,
  GLOBE_TWILIGHT_GLSL,
  createGlobeSurfaceUniforms,
} from "./globe-surface-material.js";

const A = 6_378_137;
const B = 6_356_752.314245;

function standardShader(): THREE.WebGLProgramParametersWithUniforms {
  const lib = THREE.ShaderLib.standard;
  return {
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(lib.uniforms),
  } as THREE.WebGLProgramParametersWithUniforms;
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

function shell() {
  const uniforms = createGlobeSurfaceUniforms({
    night: new THREE.Texture(),
    clouds: new THREE.Texture(),
  });
  return { uniforms, s: createGlobeCloudShell({ uniforms, radii: [A, A, B] }) };
}

describe("createGlobeCloudShell", () => {
  it("is the ellipsoid raised by the height on every axis, with the poles on z", () => {
    const { s, uniforms } = shell();
    s.setHeightM(9_000);
    expect(s.mesh.scale.toArray()).toEqual([A + 9_000, A + 9_000, B + 9_000]);
    expect(s.heightM()).toBe(9_000);
    // The ground's shadow reads the same height.
    expect(uniforms.uCloudShellM.value).toBe(9_000);
    const pos = s.mesh.geometry.getAttribute("position");
    let maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) maxZ = Math.max(maxZ, pos.getZ(i));
    expect(maxZ).toBeCloseTo(1, 6);
  });

  it("refuses a height that is not finite and >= 0", () => {
    const { s } = shell();
    for (const h of [-1, Number.NaN, Infinity]) {
      expect(() => s.setHeightM(h)).toThrow(RangeError);
    }
  });

  it("blends over the ground, from above and below, without writing depth", () => {
    const { s } = shell();
    const m = s.mesh.material;
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.side).toBe(THREE.DoubleSide);
    // v2 since the volume's hole, v3 since the clouds' B-spline, v4 since
    // the far clouds' look (the sun's tint and the haze cut), v5 since its
    // one look without the screen-space shading: a changed shader needs a
    // new key, or three may reuse the old
    // program.
    expect(m.customProgramCacheKey()).toBe(
      "gps-plus-slam-globe-cloud-shell-v5",
    );
  });

  it("draws the shared cloud sample and twilight, coloured by the shade, with the cloud as its alpha", () => {
    const { s, uniforms } = shell();
    const shader = standardShader();
    s.mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const fs = shader.fragmentShader;
    expect(count(fs, GLOBE_CLOUD_GLSL)).toBe(1);
    expect(count(fs, GLOBE_TWILIGHT_GLSL)).toBe(1);
    expect(fs).toContain(
      "diffuseColor = vec4( globeCloudSun, globeCloud * uCloudOpacity * uShellShare );",
    );
    expect(fs).not.toContain("uNight");
    // The B-spline's functions, declared once at the program's scope.
    expect(count(fs, "float globeCloudCubic(")).toBe(1);
    expect(fs.indexOf("float globeCloudCubic(")).toBeLessThan(
      fs.indexOf("void main()"),
    );
    // The shared uniform objects, so the drift and the look move together.
    for (const name of [
      "uClouds",
      "uCloudCubic",
      "uCloudLonOffset",
      "uCloudOpacity",
      "uCloudSunShade",
      "uCloudSunKm",
      "uCloudHaze",
      "uSunEcef",
      "uTwilight",
      "uGrade",
    ] as const) {
      expect(shader.uniforms[name]).toBe(uniforms[name]);
    }
    // Why: the shell takes over from the paint at a height; it starts at
    // the same one far-cloud look, or the clouds would change as the view
    // hands over.
    expect(shader.uniforms.uCloudSunShade.value).toBe(8);
    expect(shader.uniforms.uCloudSunKm.value.toArray()).toEqual([16, 45]);
    expect(shader.uniforms.uCloudHaze.value).toBe(0.12);
    expect(shader.uniforms.uSeaBlue.value).toBe(1);
    // The geodetic normal of the raised ellipsoid, from the unit sphere.
    expect(shader.vertexShader).toContain(
      "vGeoNormal = normalize( position / uShellRadii );",
    );
  });

  it("draws its share of the clouds, hidden at 0, refusing a share outside 0-1", () => {
    const { s } = shell();
    expect(s.mesh.visible).toBe(false);
    s.setShare(0.4);
    expect(s.share()).toBe(0.4);
    expect(s.mesh.visible).toBe(true);
    const shader = standardShader();
    s.mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms["uShellShare"]?.value).toBe(0.4);
    s.setShare(0);
    expect(s.mesh.visible).toBe(false);
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      expect(() => s.setShare(bad)).toThrow(RangeError);
    }
  });

  // WHY: where the volume draws the clouds near the camera, the shell must
  // not draw them too, and its hole must fade like the volume's disc (0.7 r
  // to r, horizontally), so the two meet without an edge. The horizontal
  // distance is the distance to the camera with the shell's height above it
  // taken out.
  it("leaves a faded hole around the camera, horizontally, for the volume", () => {
    const { s } = shell();
    s.setShare(1);
    const shader = standardShader();
    s.mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms["uShellHole"]?.value.toArray()).toEqual([0, 0, 0]);
    s.setHole({ radiusM: 20_000, aboveCameraM: 7_000 });
    expect(shader.uniforms["uShellHole"]?.value.toArray()).toEqual([
      14_000, 20_000, 7_000,
    ]);
    expect(s.hole()).toEqual({ radiusM: 20_000, aboveCameraM: 7_000 });
    expect(shader.fragmentShader).toContain("uShellHole");
    expect(shader.fragmentShader).toContain("length( vViewPosition )");
    s.setHole(null);
    expect(shader.uniforms["uShellHole"]?.value.toArray()).toEqual([0, 0, 0]);
    expect(s.hole()).toBeNull();
    for (const bad of [0, -1, Number.NaN]) {
      expect(() => s.setHole({ radiusM: bad, aboveCameraM: 0 })).toThrow(
        RangeError,
      );
    }
    expect(() =>
      s.setHole({ radiusM: 1_000, aboveCameraM: Number.NaN }),
    ).toThrow(RangeError);
  });

  it("frees its geometry and material", () => {
    const { s } = shell();
    let freed = 0;
    s.mesh.geometry.addEventListener("dispose", () => freed++);
    s.mesh.material.addEventListener("dispose", () => freed++);
    s.dispose();
    expect(freed).toBe(2);
  });
});
