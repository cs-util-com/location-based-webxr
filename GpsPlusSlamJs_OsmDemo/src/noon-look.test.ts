import {
  createGroundPaintUniforms,
  installGroundPaint,
} from "gps-plus-slam-app-framework/visualization/ground-paint";
import { GROUND_HOLLOW_ATTRIBUTE, NOON_LIGHT } from "osm-h3/three";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { LEAVES_BY_STRENGTH } from "./ground-base.js";
import { createNoonLook, noonLookAtBoot } from "./noon-look.js";

const DEG = Math.PI / 180;
const NOON = 60 * DEG;
const SUN = { x: Math.cos(NOON), y: Math.sin(NOON), z: 0 };

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Runs a material's hook on three's own shader, as the renderer would. */
function compiled(material: THREE.Material): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

function setup(on = true) {
  const ground = new THREE.MeshStandardMaterial();
  const paint = createGroundPaintUniforms();
  installGroundPaint(ground, paint);
  const look = createNoonLook({ ground, paint, on });
  const { uniforms } = compiled(ground);
  const values = () => ({
    calm: uniforms["uNoonCalm"]!.value as number,
    hollow: uniforms["uNoonHollow"]!.value as number,
    slope: paint.uPaintSun.value,
  });
  return { look, paint, values };
}

const OFF = { calm: 0, hollow: 0, slope: 0 };

/** A bowl of 21 x 21 posts, 12 m apart. */
function bowl() {
  const side = 21;
  const heights = new Float32Array(side * side);
  heights.forEach((_, i) => {
    const x = (i % side) - 10;
    const y = Math.floor(i / side) - 10;
    heights[i] = (x * x + y * y) / 4;
  });
  return {
    heights,
    side,
    extentM: 120,
    hasData: true,
    datum: 0,
    spacingM: 12,
  } as never;
}

describe("the noon look", () => {
  // Why this matters: the bright look must stay one click or link away, drawn
  // exactly as before, since pages use it.
  it("is on unless the link or the switch asks for the bright look", () => {
    expect(noonLookAtBoot("")).toBe(true);
    expect(noonLookAtBoot("?noon=soft")).toBe(true);
    expect(noonLookAtBoot("?noon=bright")).toBe(false);
    const { look, values } = setup(false);
    look.setSun(NOON, 1);
    expect(values()).toEqual(OFF);
    expect(look.gain(1.8)).toBe(1.8);
    expect(look.direction(SUN)).toMatchObject(SUN);
    look.setOn(true);
    expect(values().calm).toBeCloseTo(NOON_LIGHT.calm, 9);
    expect(look.direction(SUN).y).toBeLessThan(SUN.y);
    look.setOn(false);
    expect(values()).toEqual(OFF);
  });

  // Why this matters: evening, night, the other colour schemes and AR are
  // good as they are; each comes here as a low sun or as map light 0.
  it("does nothing at a low sun or without the map's own light", () => {
    const { look, values } = setup();
    for (const [height, mapLight] of [
      [10 * DEG, 1],
      [-20 * DEG, 1],
      [NOON, 0],
    ] as const) {
      look.setSun(NOON, 1);
      look.setSun(height, mapLight);
      expect(values()).toEqual(OFF);
      const sun = new THREE.Color(0.9, 0.8, 0.7);
      const shade = new THREE.Color(0.5, 0.6, 0.7);
      const before = [sun.toArray(), shade.toArray()];
      look.tint(sun, shade);
      expect([sun.toArray(), shade.toArray()]).toEqual(before);
      expect(look.gain(1.5)).toBe(1.5);
    }
  });

  // Why this matters: the globe around the city has no hollows and no calmed
  // picture. Kept to the edge, the city would be a square of another green.
  it("leaves the ground with the distance, and the plain colour with it", () => {
    const { look, values } = setup();
    look.setSun(NOON, 1);
    const near = new THREE.Vector3(0.2, 0.5, 0.1);
    look.grade(near);
    expect(near.y).toBeLessThan(0.5);
    look.setFar(0.5);
    expect(values().calm).toBeCloseTo(NOON_LIGHT.calm / 2, 9);
    look.setFar(1);
    expect(values()).toEqual(OFF);
    const far = new THREE.Vector3(0.2, 0.5, 0.1);
    look.grade(far);
    expect(far.y).toBeCloseTo(0.5, 9);
  });

  // Why this matters: `paintsun` in a link is a person tuning the paint; the
  // look may add to it and may not take it away.
  it("keeps the link's own slope light", () => {
    const ground = new THREE.MeshStandardMaterial();
    const paint = createGroundPaintUniforms();
    installGroundPaint(ground, paint);
    paint.uPaintSun.value = 0.2;
    const look = createNoonLook({ ground, paint, on: true });
    look.setSun(NOON, 1);
    expect(paint.uPaintSun.value).toBeGreaterThan(0.2);
    look.setSun(0, 1);
    expect(paint.uPaintSun.value).toBe(0.2);
  });

  // Why this matters: the hollows cost tens of milliseconds on the main
  // thread. A page opened in the evening must not pay them, and flat ground
  // must not keep the last place's hills.
  it("works the hollows out at the first light that shows them, once", () => {
    const { look } = setup();
    const geometry = new THREE.PlaneGeometry(240, 240, 20, 20);
    const hollows = () => geometry.getAttribute(GROUND_HOLLOW_ATTRIBUTE);
    look.setGround(geometry, bowl());
    expect(hollows()).toBeUndefined();
    look.setSun(NOON, 1);
    const made = hollows();
    expect(made.count).toBe(21 * 21);
    expect(made.getX(10 * 21 + 10)).toBeGreaterThan(0);
    look.setSun(NOON - 0.01, 1);
    expect(hollows()).toBe(made);
    look.setGround(geometry, undefined);
    expect(hollows()).toBeUndefined();
  });

  // Why this matters: patched twice a shader does not compile; the scored
  // areas say a value by their hue; an unlit material has not these chunks.
  it("calms what is lit in the city, once, and no score", () => {
    const { look } = setup();
    const house = new THREE.MeshStandardMaterial();
    const score = new THREE.MeshStandardMaterial();
    score.userData[LEAVES_BY_STRENGTH] = true;
    const unlit = new THREE.MeshBasicMaterial();
    const city = new THREE.Group();
    const shape = new THREE.BufferGeometry();
    city.add(
      new THREE.Mesh(shape, house),
      new THREE.Mesh(shape, [house, score]),
      new THREE.Mesh(shape, unlit),
    );
    const plain = unlit.onBeforeCompile;
    const plainScore = score.onBeforeCompile;
    look.patch(city);
    look.patch(city);
    const code = compiled(house).fragmentShader;
    expect(code.split("= noonCalmGreen(")).toHaveLength(2);
    expect(unlit.onBeforeCompile).toBe(plain);
    expect(score.onBeforeCompile).toBe(plainScore);
  });
});
