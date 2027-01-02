import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  calmGreen,
  createNoonUniforms,
  NOON_LIGHT,
  noonGain,
  noonLightDeg,
  noonLightDirection,
  noonLightStrength,
  noonShareAt,
  patchNoonGreens,
  patchNoonGround,
  tintNoonLight,
} from "./noon-light.js";

const DEG = Math.PI / 180;

const sunAt = (heightDeg: number, sideDeg = 20) =>
  new THREE.Vector3(
    Math.cos(heightDeg * DEG) * Math.sin(sideDeg * DEG),
    Math.sin(heightDeg * DEG),
    Math.cos(heightDeg * DEG) * Math.cos(sideDeg * DEG),
  );

describe("the noon light", () => {
  // Why this matters: morning, evening and winter noon are good as they are;
  // the look may not touch them at all.
  it("leaves a low sun as it is", () => {
    for (const deg of [-30, -5, 0, 10, 29.9]) {
      expect(noonShareAt(deg * DEG)).toBe(0);
      expect(noonLightDirection(sunAt(deg), 1)).toEqual(sunAt(deg));
    }
    expect(noonShareAt(35 * DEG)).toBe(0);
    expect(noonShareAt(46 * DEG)).toBeLessThan(0.6);
    expect(noonShareAt(NOON_LIGHT.shareFullDeg * DEG)).toBeCloseTo(1, 9);
  });

  // Why this matters: this is the point of it, a summer noon in Europe and
  // near the tropics gets the long shadows of the forenoon.
  it("lights a high sun's ground from about 40 degrees", () => {
    expect(noonLightDeg(55)).toBeCloseTo(40.5, 1);
    expect(noonLightDeg(66)).toBeCloseTo(41.4, 1);
    const light = noonLightDirection(sunAt(60), 1);
    expect(light.length()).toBeCloseTo(1, 9);
    expect(Math.asin(light.y) / DEG).toBeCloseTo(noonLightDeg(60), 6);
    expect(Math.atan2(light.x, light.z) / DEG).toBeCloseTo(20, 6);
  });

  // Why this matters: a colour style without the map's own light, and AR,
  // pass weight 0 and must keep the true sun.
  it("keeps the true direction at weight 0, and for a sun at the zenith", () => {
    expect(noonLightDirection(sunAt(60), 0)).toEqual(sunAt(60));
    const up = { x: 0, y: 1, z: 0 };
    expect(noonLightDirection(up, 1)).toEqual(new THREE.Vector3(0, 1, 0));
  });

  // Why this matters: without it every meadow is a quarter darker at a summer
  // noon than today, and yellow fields look like mud.
  it("gives level ground half of the light back that it loses", () => {
    const level = (deg: number) => Math.sin(noonLightDeg(deg) * DEG);
    const loss = level(60) / Math.sin(60 * DEG);
    const now = loss * noonLightStrength(60 * DEG, 1);
    expect(loss).toBeLessThan(0.8);
    expect(now).toBeCloseTo(Math.sqrt(loss), 9);
    for (const [deg, weight] of [
      [60, 0],
      [30, 1],
      [5, 1],
      [-10, 1],
      [90, 1],
    ] as const) {
      expect(noonLightStrength(deg * DEG, weight)).toBe(1);
    }
  });

  // Why this matters: a height that is not a number would turn the whole
  // city black without a word.
  it("refuses a height that is not finite", () => {
    expect(() => noonShareAt(Number.NaN)).toThrow(RangeError);
  });

  // Why this matters: at share 0 the gain and the light are today's.
  it("takes part of the noon brightening away, and nothing at share 0", () => {
    expect(noonGain(1.8, 0)).toBe(1.8);
    expect(noonGain(1.8, 1)).toBeCloseTo(1.48, 9);
    expect(noonGain(1, 1)).toBe(1);
  });

  // Why this matters: warm light beside cool shade is what the eye reads as
  // sun; the wrong way round it looks sickly.
  it("warms the sun and cools the shade, by the share", () => {
    const sun = new THREE.Color(1, 1, 1);
    const shade = new THREE.Color(1, 1, 1);
    tintNoonLight(sun, shade, 0);
    expect([sun.getHex(), shade.getHex()]).toEqual([0xffffff, 0xffffff]);
    tintNoonLight(sun, shade, 1);
    expect(sun.r).toBeGreaterThan(sun.b);
    expect(shade.b).toBeGreaterThan(shade.r);
    expect(() => tintNoonLight(sun, undefined, 1)).not.toThrow();
  });

  // Why this matters: only the loud greens were too much; roofs, sand, water
  // and grey stone keep the colours they were chosen with.
  it("calms a green and leaves every other hue", () => {
    const green = new THREE.Vector3(0.2, 0.5, 0.1);
    calmGreen(green, 1);
    expect(green.y - green.z).toBeLessThan(0.4);
    expect(green.y).toBeGreaterThan(green.x);
    for (const other of [
      [0.5, 0.2, 0.1],
      [0.5, 0.5, 0.1],
      [0.1, 0.3, 0.6],
      [0.4, 0.4, 0.4],
      [0, 0, 0],
    ] as const) {
      const colour = new THREE.Vector3(...other);
      calmGreen(colour, 1);
      colour.toArray().forEach((c, i) => expect(c).toBeCloseTo(other[i]!, 9));
    }
  });
});

describe("the noon patches", () => {
  const lit = () => ({
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  });

  // Why this matters: the ground's paint sits at `color_fragment`. In front of
  // it the patch would calm the white base colour and nothing on the screen.
  it("come after the colour and before the light, with shared uniforms", () => {
    const uniforms = createNoonUniforms();
    const shader = lit();
    patchNoonGround(shader, uniforms);
    const at = (text: string) => shader.fragmentShader.indexOf(text);
    const calm = at("diffuseColor.rgb = noonCalmGreen");
    expect(calm).toBeGreaterThan(at("#include <color_fragment>"));
    expect(calm).toBeLessThan(at("#include <lights_fragment_begin>"));
    expect(shader.vertexShader).toContain("vNoonHollow = groundHollow;");
    expect(shader.uniforms).toEqual(uniforms);
  });

  // Why this matters: a house has no hollows; the attribute there would take
  // one of its few vertex inputs.
  it("give a house the greens alone", () => {
    const shader = lit();
    patchNoonGreens(shader, createNoonUniforms());
    expect(shader.fragmentShader).toContain("noonCalmGreen( diffuseColor");
    expect(shader.vertexShader).toBe(THREE.ShaderLib.standard.vertexShader);
  });

  // Why this matters: a chunk three.js renames must fail at once, not draw
  // the old look.
  it("fail on a shader without the chunks", () => {
    const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" };
    expect(() => patchNoonGround(shader, createNoonUniforms())).toThrow(
      "noon light",
    );
  });
});
