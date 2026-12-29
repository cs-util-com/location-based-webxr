import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  createNightBase,
  NIGHT_TOE_GLSL,
  nightBaseAtBoot,
  nightBaseShare,
  nightBaseShareAt,
  nightCurveShare,
  tonedAtNight,
} from "./night-base.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;
const DEG = Math.PI / 180;

/** three's Neutral curve below its shoulder, at exposure 1. */
const neutral = (c: readonly number[]) => {
  const x = Math.min(...c);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  return c.map((v) => v - offset);
};
/** The spread of a colour's channels over its largest. */
const saturation = (c: readonly number[]) =>
  1 - Math.min(...c) / Math.max(...c);

const compiled = (material: THREE.Material) => {
  const shader = {
    uniforms: {},
    vertexShader: "",
    fragmentShader:
      "#include <common>\n#include <aomap_fragment>\n#include <tonemapping_fragment>",
  } as unknown as Shader;
  material.onBeforeCompile(shader, undefined as never);
  return shader;
};

describe("nightBaseAtBoot", () => {
  // WHY THIS TEST MATTERS. A trial: without the key no light is added and no
  // material is patched, so the page is the one everybody has.
  it("is nothing without a strength above 0", () => {
    for (const search of ["", "?nightbase=0", "?nightbase=off"]) {
      expect(nightBaseAtBoot(search), search).toBeUndefined();
    }
    expect(nightBaseAtBoot("?nightbase=0.5")).toBe(0.5);
    expect(nightBaseAtBoot("?nightbase=50")).toBe(4);
  });
});

describe("nightBaseShare", () => {
  // WHY: the day must not change, and the timelapse runs through dusk, where
  // a step would be seen as a lamp switched on.
  it("is 0 by day, 1 at night and has no step between", () => {
    expect(nightBaseShare(40 * DEG)).toBe(0);
    expect(nightBaseShare(0)).toBe(0);
    expect(nightBaseShare(-8 * DEG)).toBe(1);
    expect(nightBaseShare(-60 * DEG)).toBe(1);
    let before = 0;
    for (let deg = 0; deg >= -10; deg -= 0.1) {
      const now = nightBaseShare(deg * DEG);
      expect(now).toBeGreaterThanOrEqual(before);
      expect(now - before).toBeLessThan(0.03);
      before = now;
    }
  });
});

describe("nightCurveShare", () => {
  // WHY THIS TEST MATTERS. At sunset the light on the city already falls into
  // the part of the curve that turns it black. A correction that came as late as the light
  // left the town darker there than at midnight, so it grew brighter while
  // the night fell.
  it("comes with the sunset, before the light does, without a step", () => {
    expect(nightCurveShare(40 * DEG)).toBe(0);
    expect(nightCurveShare(1 * DEG)).toBe(0);
    expect(nightCurveShare(0)).toBeGreaterThan(0.15);
    expect(nightCurveShare(-3 * DEG)).toBe(1);
    let before = 0;
    for (let deg = 2; deg >= -5; deg -= 0.1) {
      const now = nightCurveShare(deg * DEG);
      expect(now).toBeGreaterThanOrEqual(before);
      expect(now - before).toBeLessThan(0.05);
      before = now;
    }
  });
});

describe("the tone curve at night", () => {
  // WHY THIS TEST MATTERS. This is the cause of the black, garish night: the
  // curve takes the smallest channel away from all three, so a dark brick
  // lost its green and blue and became pure red.
  it("keeps a dark colour's brightness and saturation", () => {
    for (const c of [
      [0.012, 0.007, 0.006],
      [0.002, 0.004, 0.009],
      [0.07, 0.05, 0.03],
      [0.3, 0.2, 0.1],
    ]) {
      expect(saturation(neutral(c))).toBeGreaterThan(saturation(c));
      neutral(tonedAtNight(c, 1)).forEach((v, i) => {
        expect(v).toBeCloseTo(c[i]!, 6);
      });
    }
  });

  // WHY: at share 0 the picture is the curve's own, to the last bit, and in
  // between it moves evenly, so dusk has no jump.
  it("changes nothing at share 0 and rises evenly with the share", () => {
    const c = [0.012, 0.007, 0.006];
    expect(tonedAtNight(c, 0)).toEqual(c);
    let before = neutral(c)[0]!;
    for (let share = 0.1; share <= 1; share += 0.1) {
      const now = neutral(tonedAtNight(c, share))[0]!;
      expect(now).toBeGreaterThan(before);
      expect(now - before).toBeLessThan(0.002);
      before = now;
    }
  });
});

describe("createNightBase", () => {
  // WHY: the light is there after sunset only, and AR borrows the city's
  // materials under its own light, so there the patch must rest.
  it("lights the night, not the day and not a paused view", () => {
    const base = createNightBase(2);
    const scene = new THREE.Scene();
    base.addTo(scene);
    const material = new THREE.MeshStandardMaterial();
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
    base.applyTo(scene);
    const share = compiled(material).uniforms["nightShare"]!;
    const light = () =>
      scene.children
        .filter((o) => o instanceof THREE.Light)
        .reduce((sum, l) => sum + l.intensity, 0);

    base.setSun(20 * DEG);
    expect([light(), share.value]).toEqual([0, 0]);
    base.setSun(-20 * DEG);
    const night = light();
    expect(night).toBeGreaterThan(0);
    expect(share.value).toBe(1);
    // The curve is there before the light is.
    base.setSun(-4 * DEG);
    expect(share.value).toBe(1);
    expect(light()).toBeLessThan(night);
    base.setEnabled(false);
    expect(share.value).toBe(0);
    base.setSun(-30 * DEG);
    expect(share.value).toBe(0);
    base.setEnabled(true);
    expect(share.value).toBe(1);

    const half = createNightBase(1);
    const other = new THREE.Scene();
    half.addTo(other);
    half.setSun(-20 * DEG);
    expect(
      (other.children as THREE.Light[]).reduce((s, l) => s + l.intensity, 0),
    ).toBeCloseTo(night / 2, 9);
    base.dispose();
    expect(scene.children.some((o) => o instanceof THREE.Light)).toBe(false);
  });

  // WHY THIS TEST MATTERS. The sky keeps its own light long after sunset: a glow
  // that came with the base light would veil the twilight. In deep night it is
  // all there is, dim and bluish, and it never steps.
  it("lets the sky glow once the twilight is over, never in a paused view", () => {
    const base = createNightBase(1);
    const glow = (deg: number) => {
      base.setSun(deg * DEG);
      return base.skyGlow(1).colour;
    };
    expect(glow(10)).toEqual([0, 0, 0]);
    expect(glow(-6)).toEqual([0, 0, 0]);
    let last = 0;
    for (let deg = -6; deg >= -20; deg -= 0.25) {
      const blue = glow(deg)[2];
      expect(blue).toBeGreaterThanOrEqual(last);
      expect(blue - last).toBeLessThan(0.003);
      last = blue;
    }
    const [red, green, blue] = glow(-20);
    expect(red).toBeGreaterThan(0);
    expect(green).toBeGreaterThan(red);
    expect(blue).toBeGreaterThan(green);
    expect(blue).toBeLessThan(0.05);
    // The same on screen at another exposure.
    expect(base.skyGlow(2).colour[2]).toBeCloseTo(blue / 2, 9);
    base.setEnabled(false);
    expect(base.skyGlow(1).colour).toEqual([0, 0, 0]);
  });

  // WHY: from high above, half the Earth may lie in the sun: a curve and a light
  // for the city's night would then lift the day's shadows too.
  it("is whole over the city and gone from far above", () => {
    expect(nightBaseShareAt(0)).toBe(1);
    expect(nightBaseShareAt(12_000)).toBe(1);
    expect(nightBaseShareAt(60_000)).toBe(0);
    const base = createNightBase(1);
    const tile = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    tile.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
    base.onTile({ scene: tile });
    base.onTile({});
    const share = compiled(material).uniforms["nightShare"]!;
    base.setSun(-20 * DEG);
    expect(share.value).toBe(1);
    base.setHeight(100_000);
    expect(share.value).toBe(0);
  });

  // WHY THIS TEST MATTERS. The heat grid is unlit and its colours are data:
  // they keep the curve they are read by. A lit material is patched once,
  // or it would be compiled anew every frame.
  it("patches lit materials once and leaves unlit ones alone", () => {
    const base = createNightBase(1);
    const root = new THREE.Group();
    const lit = [
      new THREE.MeshStandardMaterial(),
      new THREE.MeshLambertMaterial(),
    ];
    const unlit = new THREE.MeshBasicMaterial();
    const own = new THREE.ShaderMaterial();
    for (const m of [...lit, unlit, own]) {
      root.add(new THREE.Mesh(new THREE.BufferGeometry(), m));
    }
    base.applyTo(root);
    const versions = [...lit, unlit, own].map((m) => m.version);
    expect(versions).toEqual([1, 1, 0, 0]);
    base.applyTo(root);
    expect(lit.map((m) => m.version)).toEqual([1, 1]);
    const { fragmentShader } = compiled(lit[0]!);
    expect(fragmentShader).toContain(NIGHT_TOE_GLSL);
    expect(fragmentShader.indexOf("nightGrey")).toBeGreaterThan(
      fragmentShader.indexOf("#include <aomap_fragment>"),
    );
  });

  // WHY THIS TEST MATTERS. The far trees are drawn by a shader of their own that
  // takes the scene's lights and its haze. Without the correction the woods
  // stood violet and black in a grey town at dusk.
  it("gives the curve to a lit shader of its own that takes the haze", () => {
    const base = createNightBase(1);
    const trees = new THREE.ShaderMaterial({
      lights: true,
      fragmentShader: "#include <common>\nvoid main() {}",
    });
    trees.userData["atmosphereHaze"] = true;
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), trees));
    base.applyTo(root);
    base.setSun(-20 * DEG);
    const shader = {
      uniforms: trees.uniforms,
      vertexShader: trees.vertexShader,
      fragmentShader: trees.fragmentShader,
    } as Shader;
    trees.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain(NIGHT_TOE_GLSL);
    expect(shader.uniforms["nightShare"]!.value).toBe(1);
  });
});
