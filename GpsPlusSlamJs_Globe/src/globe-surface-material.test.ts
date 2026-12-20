/**
 * Why this test matters: the night lights, the water glint and the clouds
 * are one string patch on three's physical shader. Two failures would be
 * silent in a browser: a three upgrade that renames a chunk (the term just
 * disappears), and a shared texture stored ON a tile material (the tile
 * renderer disposes every texture it finds on a material when that tile
 * unloads, so the first unload would blank the night lights on every
 * tile). So the patch is checked on copies of three's REAL shader source,
 * each anchor exactly once, a missing one refused by name, and the tile
 * material is checked to carry no texture but its own map. The cloud drift
 * moves only the clouds: its offset must reach the cloud sample and
 * nothing else, and the clock-to-offset mapping must stay exact at today's
 * epoch milliseconds.
 */

import fc from "fast-check";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GLOBE_CLOUD_FILTER_GLSL } from "./globe-cloud-filter.js";
import {
  GLOBE_CLOUD_DRIFT_DEG_PER_S,
  GLOBE_CLOUD_GLSL,
  GLOBE_SURFACE_CACHE_KEY,
  GLOBE_SURFACE_TUNING,
  NIGHT_LIGHTS_FADE_KM,
  applyGlobeSurface,
  cloudLonOffsetRad,
  createGlobeSurfaceUniforms,
  patchGlobeSurfaceShader,
  GLOBE_FADE_GLSL,
  globeFadeKeeps,
  nightLightsShare,
} from "./globe-surface-material.js";
import { GROUND_BASE_GLSL } from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import { SKY_FILL, SKY_LEVEL_GLSL } from "./sky-level.js";

/** A fresh copy of the shader three compiles for MeshStandardMaterial. */
function standardShader(): THREE.WebGLProgramParametersWithUniforms {
  const lib = THREE.ShaderLib.standard;
  return {
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(lib.uniforms),
  } as THREE.WebGLProgramParametersWithUniforms;
}

const textures = () => ({
  night: new THREE.Texture(),
  clouds: new THREE.Texture(),
});

const count = (text: string, needle: string): number =>
  text.split(needle).length - 1;

describe("nightLightsShare", () => {
  // Why this test matters: the night map's texel is many kilometres wide, so
  // from low down one texel fills the view with a grey wash under the clouds.
  it("keeps the map's lights from high up and fades them near the ground", () => {
    expect(nightLightsShare(400)).toBe(1);
    expect(nightLightsShare(NIGHT_LIGHTS_FADE_KM.high)).toBe(1);
    expect(nightLightsShare(NIGHT_LIGHTS_FADE_KM.low)).toBe(0);
    expect(nightLightsShare(0.3)).toBe(0);
    // One night texel spans many km: at 30 km it was a grey disc.
    expect(nightLightsShare(30)).toBeLessThan(0.5);
    const middle = nightLightsShare(
      (NIGHT_LIGHTS_FADE_KM.low + NIGHT_LIGHTS_FADE_KM.high) / 2,
    );
    expect(middle).toBeCloseTo(0.5, 5);
  });

  // Why this test matters: a bad height must not turn the night side's
  // lights off or put a NaN into a uniform.
  it("keeps them whole on a height it cannot read", () => {
    expect(nightLightsShare(Number.NaN)).toBe(1);
  });

  // Why this test matters: a share that rises and falls on the way down
  // would pulse the city's glow during a flight.
  it("never grows on the way down", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 500, noNaN: true }),
        fc.double({ min: 0, max: 500, noNaN: true }),
        (a, b) => {
          const share = nightLightsShare(Math.max(a, b));
          expect(share).toBeGreaterThanOrEqual(
            nightLightsShare(Math.min(a, b)),
          );
          expect(share).toBeLessThanOrEqual(1);
        },
      ),
    );
  });
});

describe("createGlobeSurfaceUniforms", () => {
  it("holds the two maps, a unit sun and the tuning defaults", () => {
    const t = textures();
    const u = createGlobeSurfaceUniforms(t);
    expect(u.uNight.value).toBe(t.night);
    expect(u.uClouds.value).toBe(t.clouds);
    // The water is the tiles' alpha now, not a map (DEC-GL4-6).
    expect("uWater" in u).toBe(false);
    // The clouds through the B-spline by default.
    expect(u.uCloudCubic.value).toBe(1);
    expect(u.uSunEcef.value.length()).toBeCloseTo(1, 12);
    expect(u.uNightGain.value).toBe(GLOBE_SURFACE_TUNING.nightGain);
    // The tuned night lights.
    expect(GLOBE_SURFACE_TUNING.nightGain).toBe(0.7);
    expect(u.uWaterRoughness.value).toBe(GLOBE_SURFACE_TUNING.waterRoughness);
    expect(u.uCloudOpacity.value).toBe(GLOBE_SURFACE_TUNING.cloudOpacity);
    expect(u.uCloudLonOffset.value).toBe(0);
    // The reference image's looks: off by default.
    expect(u.uGrade.value).toBe(0);
    expect(u.uCloudRelief.value).toBe(0);
    expect(u.uTwilight.value).toBe(0);
    // The band's cross-fade: the relief's share of the pixels, 0 (the
    // globe alone) until the page sets it.
    expect(u.uCarrierShare.value).toBe(0);
  });
});

describe("patchGlobeSurfaceShader", () => {
  it("adds each term exactly once, after its anchor, on three's real shader", () => {
    const shader = standardShader();
    const uniforms = createGlobeSurfaceUniforms(textures());
    patchGlobeSurfaceShader(shader, uniforms);
    const vs = shader.vertexShader;
    const fs = shader.fragmentShader;
    expect(count(vs, "varying vec3 vGeoNormal;")).toBe(1);
    expect(count(vs, "vGeoNormal = objectNormal;")).toBe(1);
    expect(count(fs, "varying vec3 vGeoNormal;")).toBe(1);
    for (const name of [
      "uSunEcef",
      "uNight",
      "uClouds",
      "uNightGain",
      "uWaterRoughness",
      "uCloudOpacity",
      "uCloudLonOffset",
      "uCloudCubic",
      "uGrade",
      "uCloudRelief",
      "uCloudSunShade",
      "uCloudSunKm",
      "uCloudHaze",
      "uSeaBlue",
      "uTwilight",
      "uSunWorld",
      "uCloudFlat",
      "uDayWest",
      "uDayEast",
      "uDayReady",
    ]) {
      expect(shader.uniforms[name]).toBe(
        uniforms[name as keyof typeof uniforms],
      );
    }
    // Each term sits after its chunk, and the chunks keep their order.
    const at = (s: string) => fs.indexOf(s);
    expect(at("#include <alphamap_fragment>")).toBeLessThan(
      at("globeCloud * uCloudOpacity"),
    );
    expect(at("#include <roughnessmap_fragment>")).toBeLessThan(
      at("uWaterRoughness, globeWater"),
    );
    // A tile without its imagery yet shows the first look (DEC-FR2-6), the
    // pyramid's level 0 by longitude, once it is ready; its water too.
    expect(fs).toContain("#ifndef USE_MAP");
    expect(fs).toContain("uDayReady");
    expect(at("#ifndef USE_MAP")).toBeGreaterThan(at("float globeU ="));
    expect(at("#ifndef USE_MAP")).toBeLessThan(
      at("globeCloud * uCloudOpacity"),
    );
    // The glint's cloud mask fades with the flat layer (DEC-FR2-5).
    expect(fs).toContain("globeWater * ( 1.0 - globeCloud * uCloudFlat )");
    expect(at("#include <emissivemap_fragment>")).toBeLessThan(
      at("totalEmissiveRadiance += globeNight"),
    );
    expect(at("totalEmissiveRadiance += globeNight")).toBeLessThan(
      at("#include <lights_fragment_begin>"),
    );
    // The overlay's colour is in diffuseColor before the clouds cover it.
    expect(at("#include <map_fragment>")).toBeLessThan(
      at("globeCloud * uCloudOpacity"),
    );
  });

  it("samples with the smaller of two longitude gradients (no seam at 180°)", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    expect(fs).toContain("fract( globeU + 0.5 )");
    // The night map and the first look's two halves directly, the
    // clouds and the clouds again for the shadow on the ground through
    // the B-spline's taps, and the sun tint's read, every one with the seam fix's gradients.
    expect(count(fs, "textureGrad(")).toBe(
      4 + count(GLOBE_CLOUD_FILTER_GLSL, "textureGrad("),
    );
    expect(count(fs, ", globeDx, globeDy )")).toBe(4); // and the far clouds' sun tint
    expect(fs).not.toMatch(/texture\( u(Night|Clouds)/);
  });

  it("moves only the clouds by the drift offset, with the seam fix's gradients", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    expect(count(fs, "uniform float uCloudLonOffset;")).toBe(1);
    // The cloud sample is shifted west by the offset (radians to turns),
    // with the SAME gradients as the other maps: the shift is continuous,
    // so the repeat-wrapped cloud map has no seam of its own.
    // Read through the B-spline (a bilinear read drew the texel grid at
    // 3,000 km).
    expect(fs).toContain(
      "globeCloudCubic( uClouds, globeUv - vec2( uCloudLonOffset * 0.15915494309189535, 0.0 ), globeDx, globeDy )",
    );
    // The declaration, the clouds' sample, and the shadow's sample of the
    // same drifting clouds; the sun tint's reads take the same offset (else
    // the shaded sides would stay behind while the clouds drift).
    expect(count(fs, "uCloudLonOffset")).toBe(4);
    expect(fs).toContain(
      "globeCloudSunTint( globeCloud, globeN, uSunEcef, uCloudLonOffset * 0.15915494309189535, globeDx, globeDy )",
    );
    // The clouds one sees and their shadow through the B-spline; only the
    // sun tint's comparison reads the map directly (one fetch, not four).
    expect(count(fs, "globeCloudCubic( uClouds,")).toBe(2);
    expect(count(fs, "textureGrad( uClouds,")).toBe(1);
    expect(count(fs, "float globeCloudCubic(")).toBe(1);
    expect(fs).toContain("textureGrad( uNight, globeUv, globeDx, globeDy )");
  });

  // Why: the 2048 px global mask (about 20 km a pixel) put the water's
  // low roughness, and with it the sun's glint, onto the land beside
  // every coast: a bright line. The imagery tiles now carry the mask in
  // their alpha, at the imagery's resolution; the patch reads it from the
  // tile's colour BEFORE anything else uses the alpha, and sets it back
  // to opaque, so no tile turns translucent over water.
  it("reads the water from the tile's alpha, then makes the tile opaque again", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    expect(fs).toContain("float globeWater = 1.0 - diffuseColor.a;");
    // No global mask sampler is left (uWaterRoughness stays).
    expect(fs).not.toMatch(/\buWater\b/);
    const at = (s: string) => fs.indexOf(s);
    expect(at("#include <map_fragment>")).toBeLessThan(
      at("float globeWater = 1.0 - diffuseColor.a;"),
    );
    expect(at("float globeWater = 1.0 - diffuseColor.a;")).toBeLessThan(
      at("diffuseColor.a = 1.0;"),
    );
    expect(at("diffuseColor.a = 1.0;")).toBeLessThan(
      at("uWaterRoughness, globeWater"),
    );
  });

  // Why: the reference image's blue grade, its shaded clouds and its soft
  // blue-grey night with warm lights are each one uniform, 0 by default, so
  // each is compared against its own OFF. A term multiplied by its
  // switch everywhere it acts is what makes OFF exactly the look before:
  // checked on the source, and in the browser against pixels
  // (globe-look.smoke.spec.mjs).
  it("scales each look term by its own switch", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    for (const name of ["uGrade", "uCloudRelief", "uTwilight"]) {
      expect(count(fs, `uniform float ${name};`)).toBe(1);
    }
    expect(fs).toContain("uGrade * 0.7");
    // The sun on screen comes from the WORLD-space sun (the view matrix
    // maps world directions), not from the ECEF one.
    expect(fs).toContain("viewMatrix * vec4( uSunWorld, 0.0 )");
    expect(fs).not.toContain("viewMatrix * vec4( uSunEcef, 0.0 )");
    expect(fs).toContain("mix( vec3( 1.0 ), globeCloudShade, uCloudRelief )");
    expect(fs).toContain("mix( vec3( 1.0 ), GLOBE_WARM_LIGHTS, uTwilight )");
    expect(fs).toContain("uTwilight * diffuseColor.rgb");
    // The clouds are still whitened by the opacity, now towards their shade.
    expect(fs).toContain("globeCloud * uCloudOpacity");
  });

  // Why: the relief takes the sky's fill at a low sun (the share of the
  // light that is not direct, times the sky level). The globe's own tiles
  // take it only as far as the relief has the pixels (the band's share),
  // so the approved globe look above the band is unchanged and globe and
  // relief agree where they meet. The relief's tiles (GLOBE_FADE_SIDE 1)
  // take it in full. The light is the sun's radiance by role
  // (uSunRadiance, kept by the surface), not the first directional light.
  it("fills from the shared sky level by the relief's share, in the sun's units, after the lights", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    expect(uniforms.uSkyFloor.value).toBe(SKY_FILL.floor);
    expect(uniforms.uSkyShare.value).toBe(GLOBE_SURFACE_TUNING.skyShare);
    // 1 - the relief's direct share (the terrain lab's 0.8, DEC-GL5-5).
    expect(GLOBE_SURFACE_TUNING.skyShare).toBeCloseTo(0.2, 12);
    expect(uniforms.uSunRadiance.value.toArray()).toEqual([0, 0, 0]);
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, uniforms);
    const fs = shader.fragmentShader;
    expect(shader.uniforms.uSkyFloor).toBe(uniforms.uSkyFloor);
    expect(shader.uniforms.uSkyShare).toBe(uniforms.uSkyShare);
    expect(shader.uniforms.uSunRadiance).toBe(uniforms.uSunRadiance);
    expect(count(fs, SKY_LEVEL_GLSL)).toBe(1);
    expect(fs).not.toContain("directionalLights[ 0 ]");
    expect(fs).toContain(
      [
        "#if GLOBE_FADE_SIDE == 0",
        "float globeSkyShare = uSkyShare * uCarrierShare;",
        "#else",
        "float globeSkyShare = uSkyShare;",
        "#endif",
      ].join(String.fromCharCode(10)),
    );
    expect(fs).toContain(
      "reflectedLight.directDiffuse *= 1.0 - globeSkyShare;",
    );
    expect(fs).toContain(
      "reflectedLight.indirectDiffuse += globeSkyShare * skyLevelOf( globeNdl, uSkyFloor * groundFloor ) * uSunRadiance * BRDF_Lambert( material.diffuseContribution );",
    );
    const at = (x: string) => fs.indexOf(x);
    expect(at("#include <lights_fragment_end>")).toBeLessThan(
      at("float globeSkyShare"),
    );
    // The geodetic sun height is declared before it is read.
    expect(at("float globeNdl =")).toBeLessThan(at("skyLevelOf( globeNdl"));
  });

  // Why: without a relief the band's discard and the fill are not
  // compiled into the globe's shader at all: every viewer of the plain
  // globe draws exactly the program from before the relief. A page with a
  // relief asks for the band (GLOBE_BAND), and its program has its own
  // key.
  it("compiles the band's discard and fill only for a page with a relief", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    const plain = standardShader();
    patchGlobeSurfaceShader(plain, uniforms);
    expect(plain.fragmentShader).not.toContain("#define GLOBE_BAND");
    // The sky fill's guard, and the discard's (which a page whose globe
    // fills the relief's gaps also leaves out).
    const guard = "#if defined( GLOBE_BAND ) || GLOBE_FADE_SIDE == 1";
    const fadeGuard =
      "#if ( defined( GLOBE_BAND ) && !defined( GLOBE_FILL ) ) || GLOBE_FADE_SIDE == 1";
    expect(count(plain.fragmentShader, guard)).toBe(1);
    expect(count(plain.fragmentShader, fadeGuard)).toBe(1);
    const at = (x: string) => plain.fragmentShader.indexOf(x);
    expect(at(fadeGuard)).toBeLessThan(at("discard;"));
    const band = standardShader();
    patchGlobeSurfaceShader(band, uniforms, { band: true });
    expect(band.fragmentShader.startsWith("#define GLOBE_BAND")).toBe(true);
    const m = new THREE.MeshStandardMaterial();
    applyGlobeSurface(m, uniforms);
    expect(m.customProgramCacheKey()).toBe(GLOBE_SURFACE_CACHE_KEY);
    const mb = new THREE.MeshStandardMaterial();
    applyGlobeSurface(mb, uniforms, { band: true });
    expect(mb.customProgramCacheKey()).toBe(`${GLOBE_SURFACE_CACHE_KEY}-band`);
    const compiled = standardShader();
    mb.onBeforeCompile(compiled, {} as THREE.WebGLRenderer);
    expect(compiled.fragmentShader.startsWith("#define GLOBE_BAND")).toBe(true);
  });

  // Why: in the altitude band the globe's own tiles and the relief's
  // tiles both draw, and each pixel must go to exactly one of them: a
  // dither threshold against the relief's share, the globe keeping the
  // pixels at or above it and the relief (its tiles define
  // GLOBE_FADE_SIDE 1) the ones below. No blending, so no sorting and no
  // double-lit pixels; the discard comes first, before any work.
  it("discards by a screen dither against the relief's share, first, on the globe's side by default", () => {
    const shader = standardShader();
    const uniforms = createGlobeSurfaceUniforms(textures());
    patchGlobeSurfaceShader(shader, uniforms);
    const fs = shader.fragmentShader;
    expect(shader.uniforms.uCarrierShare).toBe(uniforms.uCarrierShare);
    expect(count(fs, GLOBE_FADE_GLSL)).toBe(1);
    expect(fs).toContain(
      ["#ifndef GLOBE_FADE_SIDE", "#define GLOBE_FADE_SIDE 0", "#endif"].join(
        String.fromCharCode(10),
      ),
    );
    const at = (x: string) => fs.indexOf(x);
    expect(at("#include <clipping_planes_fragment>")).toBeLessThan(
      at("if ( !globeFadeKeeps("),
    );
    expect(at("if ( !globeFadeKeeps(")).toBeLessThan(
      at("#include <map_fragment>"),
    );
  });

  // Why (the stencil fill): where the globe fills the relief's gaps it never
  // discards, and a discard in a shader turns off the GPU's early depth and
  // stencil tests, so the globe's whole shader would run for every pixel the
  // stencil then rejects (measured x1.68 a frame at the hold). With `fill`
  // the globe's program has no discard (and its own key); the relief's side
  // and the band's sky fill are unchanged.
  it("compiles no discard into the globe's side when it fills the relief's gaps", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    const filled = standardShader();
    patchGlobeSurfaceShader(filled, uniforms, { band: true, fill: true });
    const fs = filled.fragmentShader;
    expect(fs).toContain("#define GLOBE_FILL");
    expect(fs).toContain("#define GLOBE_BAND");
    expect(fs).toContain(
      "#if ( defined( GLOBE_BAND ) && !defined( GLOBE_FILL ) ) || GLOBE_FADE_SIDE == 1",
    );
    const material = new THREE.MeshStandardMaterial();
    applyGlobeSurface(material, uniforms, { band: true, fill: true });
    expect(material.customProgramCacheKey()).toBe(
      `${GLOBE_SURFACE_CACHE_KEY}-band-fill`,
    );
    applyGlobeSurface(material, uniforms, { band: true });
    expect(material.customProgramCacheKey()).toBe(
      `${GLOBE_SURFACE_CACHE_KEY}-band`,
    );
  });

  it("refuses a shader missing an anchor, or holding one twice, naming it", () => {
    for (const anchor of [
      "#include <common>",
      "#include <alphamap_fragment>",
      "#include <roughnessmap_fragment>",
      "#include <emissivemap_fragment>",
      "#include <lights_fragment_end>",
      "#include <clipping_planes_fragment>",
    ]) {
      const missing = standardShader();
      missing.fragmentShader = missing.fragmentShader.replace(anchor, "");
      expect(() =>
        patchGlobeSurfaceShader(
          missing,
          createGlobeSurfaceUniforms(textures()),
        ),
      ).toThrow(anchor);
      const twice = standardShader();
      twice.fragmentShader = twice.fragmentShader.replace(
        anchor,
        `${anchor}\n${anchor}`,
      );
      expect(() =>
        patchGlobeSurfaceShader(twice, createGlobeSurfaceUniforms(textures())),
      ).toThrow(anchor);
    }
    const noNormal = standardShader();
    noNormal.vertexShader = noNormal.vertexShader.replace(
      "#include <beginnormal_vertex>",
      "",
    );
    expect(() =>
      patchGlobeSurfaceShader(noNormal, createGlobeSurfaceUniforms(textures())),
    ).toThrow("#include <beginnormal_vertex>");
  });
});

describe("the sea in the surface's program", () => {
  const SEA = { waveOctaves: 7, shortestWaveM: 16 };

  // Why: the wave count is compiled, so a tier is its own program; and a
  // page without the sea (no atmosphere to reflect) keeps the old one.
  it("is compiled only when asked for, with its tier's wave count", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    const plain = standardShader();
    patchGlobeSurfaceShader(plain, uniforms);
    expect(plain.fragmentShader).not.toContain("globeSeaShade");
    const withSea = standardShader();
    patchGlobeSurfaceShader(withSea, uniforms, { sea: SEA });
    expect(withSea.fragmentShader).toContain("#define GLOBE_SEA\n");
    expect(withSea.fragmentShader).toContain("#define GLOBE_SEA_OCTAVES 7");
    const m = new THREE.MeshStandardMaterial();
    applyGlobeSurface(m, uniforms, { band: true, sea: SEA });
    expect(m.customProgramCacheKey()).toBe(
      `${GLOBE_SURFACE_CACHE_KEY}-band-sea7`,
    );
  });

  // Why: the sea replaces the lit water, so it must come after all of the
  // surface's lighting and before three writes and tone maps the colour.
  it("shades over the lit surface, before the colour is written", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()), {
      sea: SEA,
    });
    const at = (x: string) => shader.fragmentShader.indexOf(x);
    expect(at("float globeSeaWater")).toBeGreaterThan(at("globeShellShadow ="));
    expect(at("float globeSeaWater")).toBeLessThan(
      at("#include <opaque_fragment>"),
    );
  });

  // Why: one uniforms object feeds every tile and the relief's copies.
  it("shares the sea's uniforms with the surface's", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    expect(uniforms.uSeaOn.value).toBe(0);
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, uniforms, { sea: SEA });
    expect(shader.uniforms.uSeaOn).toBe(uniforms.uSeaOn);
  });
});

describe("cloudLonOffsetRad", () => {
  const TURN = 2 * Math.PI;
  const wrapped = (a: number) => ((a % TURN) + TURN) % TURN;

  it("is the drift rate times the scene's seconds, wrapped into [0, 2π)", () => {
    expect(cloudLonOffsetRad(0, 1)).toBe(0);
    expect(cloudLonOffsetRad(90_000, 1)).toBeCloseTo(Math.PI / 2, 12);
    expect(cloudLonOffsetRad(-90_000, 1)).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(cloudLonOffsetRad(Date.parse("2026-03-20T12:00:00Z"), 0)).toBe(0);
    expect(GLOBE_CLOUD_DRIFT_DEG_PER_S).toBeGreaterThan(0);
    // The speed: 0.75 x the 0.5 degree a second before, which read a
    // little too fast; then a quarter of that (it looked hectic); then
    // back, as the far rate only, the drift falling with the altitude
    // below 20,000 km (one rate was too slow far out and too fast close
    // to the clouds).
    expect(GLOBE_CLOUD_DRIFT_DEG_PER_S).toBe(0.375);
  });

  it("moves by exactly rate x elapsed between two instants, at today's epoch", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1.5e12, max: 2.5e12 }),
        fc.integer({ min: 0, max: 3_600_000 }),
        fc.double({ min: 0, max: 10, noNaN: true }),
        (t, elapsed, rate) => {
          const a = cloudLonOffsetRad(t, rate);
          const b = cloudLonOffsetRad(t + elapsed, rate);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(a).toBeLessThan(TURN);
          const expected = wrapped(((rate * elapsed) / 1000) * (Math.PI / 180));
          const miss = Math.abs(wrapped(b - a) - expected);
          // Equal modulo a turn, to 1e-6 rad (about 6 m on the ground).
          expect(Math.min(miss, TURN - miss)).toBeLessThan(1e-6);
        },
      ),
    );
  });

  it("refuses a non-finite instant or rate", () => {
    expect(() => cloudLonOffsetRad(Number.NaN, 1)).toThrow(RangeError);
    expect(() => cloudLonOffsetRad(0, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
  });
});

describe("applyGlobeSurface", () => {
  it("shares one program and keeps every shared texture off the material", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    const map = new THREE.Texture();
    const a = new THREE.MeshStandardMaterial({ map });
    const b = new THREE.MeshStandardMaterial();
    applyGlobeSurface(a, uniforms);
    applyGlobeSurface(b, uniforms);
    expect(a.customProgramCacheKey()).toBe(GLOBE_SURFACE_CACHE_KEY);
    expect(b.customProgramCacheKey()).toBe(GLOBE_SURFACE_CACHE_KEY);
    const texturesOn = (m: THREE.Material) =>
      Object.entries(m).filter(([, v]) => v instanceof THREE.Texture);
    expect(texturesOn(a).map(([k]) => k)).toEqual(["map"]);
    expect(texturesOn(b)).toEqual([]);
    // The hook patches whatever shader three hands it.
    const shader = standardShader();
    a.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uNight).toBe(uniforms.uNight);
  });
});

describe("globeFadeKeeps, the shader's dither split", () => {
  // Why: the two carriers must tile the screen between them at every
  // share: for any dither value exactly one side keeps the pixel, the
  // globe everything at share 0 and the relief everything at share 1.
  it("gives every pixel to exactly one side, at any share", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (d, share) => {
          const globe = globeFadeKeeps(d, share, 0);
          const relief = globeFadeKeeps(d, share, 1);
          expect(globe !== relief).toBe(true);
        },
      ),
    );
    for (const d of [0, 0.3, 0.999]) {
      expect(globeFadeKeeps(d, 0, 0)).toBe(true);
      expect(globeFadeKeeps(d, 1, 1)).toBe(true);
    }
  });
});

// Why: the relief turned into a black-and-white relief under a passing
// cloud, and the clouds glued to the ground at a flat view: the clouds
// were painted into the ground's diffuse colour. A page that draws the
// clouds as their own shell above the ground turns the painting off
// (uCloudInSurface 0); the ground then keeps its colour and takes a soft
// shadow, the cloud read where the sun's ray through the ground point
// crosses the shell (uCloudShadow, uCloudShellM). Every other page keeps
// the clouds in the surface, as before (uCloudInSurface 1, no shadow).
describe("the clouds in the surface or on their own shell", () => {
  it("defaults to the clouds in the surface and no shadow", () => {
    const u = createGlobeSurfaceUniforms(textures());
    expect(u.uCloudInSurface.value).toBe(1);
    expect(u.uCloudShadow.value).toBe(0);
    expect(u.uCloudShellM.value).toBe(0);
  });

  it("paints the clouds and dims the night lights only by the in-surface share", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    expect(fs).toContain("globeCloud * uCloudOpacity * uCloudInSurface");
    expect(fs).toContain("( 1.0 - 0.8 * globeCloud * uCloudInSurface )");
    // The cloud sample and its shade are the shared block, once.
    expect(count(fs, GLOBE_CLOUD_GLSL)).toBe(1);
  });

  it("shades the ground by the cloud on the shell toward the sun, after the paint, by day only", () => {
    const shader = standardShader();
    const uniforms = createGlobeSurfaceUniforms(textures());
    patchGlobeSurfaceShader(shader, uniforms);
    const fs = shader.fragmentShader;
    for (const name of ["uCloudShadow", "uCloudShellM", "uCloudInSurface"]) {
      expect(shader.uniforms[name]).toBe(
        uniforms[name as keyof typeof uniforms],
      );
    }
    const at = (x: string) => fs.indexOf(x);
    expect(at("globeShellShadow")).toBeGreaterThan(
      at("globeCloud * uCloudOpacity * uCloudInSurface"),
    );
    expect(fs).toContain(
      "diffuseColor.rgb *= 1.0 - uCloudShadow * globeShellShadow;",
    );
    // By day only: the ray toward the sun leaves the ground upward.
    expect(fs).toContain("globeSunUp > 0.0");
  });

  it("keeps the program key in step with the shader", () => {
    // v12: the clouds through the B-spline; v13: the sea; v14: the far
    // clouds' look; v15: the ground around a city.
    expect(GLOBE_SURFACE_CACHE_KEY).toBe("gps-plus-slam-globe-surface-v15");
  });
});

describe("the ground around a city", () => {
  // Why this test matters: every globe carries this code, and only a page
  // that draws a city into the globe wants it. Off must be the globe's own
  // picture, and on it has to come before the clouds and the sea's tint, as
  // it stands for the imagery.
  it("is off by default, behind one switch, right after the imagery", () => {
    const uniforms = createGlobeSurfaceUniforms(textures());
    expect(uniforms.uGroundOn.value).toBe(0);
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, uniforms);
    const fs = shader.fragmentShader;
    expect(count(fs, "if ( uGroundOn > 0.0 ) {")).toBe(1);
    // The one formula the city's side computes with too.
    expect(count(fs, GROUND_BASE_GLSL)).toBe(1);
    expect(fs).toContain(
      "groundBaseColour( uGroundNear, diffuseColor.rgb, 1.0 - globeWater, uGroundMix, 1.0, uGroundGain ) / uGroundGain",
    );
    const at = fs.indexOf("if ( uGroundOn > 0.0 ) {");
    expect(at).toBeGreaterThan(fs.indexOf("globeWater = mix("));
    expect(at).toBeLessThan(fs.indexOf("GLOBE_SEA_BLUE * ("));
    for (const name of [
      "uGroundOn",
      "uGroundNear",
      "uGroundAt",
      "uGroundMix",
      "uGroundGain",
      "uGroundReturn",
    ]) {
      expect(shader.uniforms[name]).toBe(
        uniforms[name as keyof typeof uniforms],
      );
    }
  });

  // Why this test matters: a matte ground still has a faint sheen. Beside a
  // dark wood it is a third of the light, and the globe's stronger sun would
  // show more of it than the city's: the square stood out, most with a low sun.
  it("has the city's share of the sheen on land, only around the city", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    // Whole without a city, whatever the gain.
    expect(fs.indexOf("float groundSheen = 1.0;")).toBeLessThan(
      fs.indexOf("if ( uGroundOn > 0.0 ) {"),
    );
    expect(
      count(
        fs,
        "groundSheen = mix( mix( 1.0 / uGroundGain, 1.0, globeWater ), 1.0, groundAway );",
      ),
    ).toBe(1);
    const at = fs.indexOf("reflectedLight.directSpecular *= groundSheen;");
    expect(at).toBeGreaterThan(fs.indexOf("#include <lights_fragment_end>"));
    expect(at).toBeLessThan(fs.indexOf("#include <opaque_fragment>"));
  });

  // Why this test matters: the globe's sky light keeps a floor when the sun is
  // low, the city's light has none. With the floor, the land beside the square
  // was a fifth brighter than the city at a sun of 15 degrees.
  it("lowers the sky light's floor around the city, and nowhere else", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(shader, createGlobeSurfaceUniforms(textures()));
    const fs = shader.fragmentShader;
    expect(fs.indexOf("float groundFloor = 1.0;")).toBeGreaterThan(-1);
    expect(fs.indexOf("float groundFloor = 1.0;")).toBeLessThan(
      fs.indexOf("if ( uGroundOn > 0.0 ) {"),
    );
    expect(count(fs, "groundFloor = mix( 0.7, 1.0, groundAway );")).toBe(1);
  });
});
