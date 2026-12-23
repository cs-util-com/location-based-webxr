import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GROUND_BASE_GLSL } from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import { applyGroundTint } from "osm-h3/three";
import { enuFrameAt, type GroundTint } from "osm-h3";

import {
  createCutPlacer,
  createGroundBase,
  feedGlobeGround,
} from "./ground-base.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Runs a material's hook on three's own shader, as the renderer would. */
function compiled(material: THREE.Material, lib: "standard" | "basic"): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib[lib];
  const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

const NEUTRAL = 0x8fa870;

function setup(shown: "lit" | "ramp" = "lit") {
  const lit = new THREE.MeshStandardMaterial({ color: NEUTRAL });
  const ramp = new THREE.MeshBasicMaterial({ vertexColors: true });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    shown === "lit" ? lit : ramp,
  );
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(0, 1, 1);
  scene.add(ground, sun, sun.target, new THREE.AmbientLight(0xffffff, 0.5));
  scene.updateMatrixWorld(true);
  const base = createGroundBase({
    lit,
    ramp,
    ground,
    scene,
    neutral: () => NEUTRAL,
  });
  return { lit, ramp, ground, scene, base };
}

const valueOf = (shader: Shader, name: string) =>
  shader.uniforms[name]?.value as number;

/** `groundBaseColour` in numbers, one channel. */
function baseColour(
  near: number,
  satellite: number,
  land: number,
  landMix: number,
  seaMix: number,
  gain: number,
): number {
  const weight = seaMix + (landMix - seaMix) * land;
  return near + (satellite * gain - near) * weight;
}

const TINT = {
  width: 2,
  height: 1,
  texelM: 2,
  originX: -2,
  originY: -1,
  classes: new Uint8Array([1, 0]),
  palette: [NEUTRAL, 0x6f9a5c],
  shares: new Map(),
  skipped: 0,
} as unknown as GroundTint;

describe("the ground at street level", () => {
  // Why this matters: the far view's colours must not reach the near one. The
  // patch sits behind one switch, so the ground there is the city's own.
  it("is the city's own with land use on, off, missing, and with the height ramp", () => {
    for (const [shown, tint] of [
      ["lit", "on"],
      ["lit", "off"],
      ["lit", "none"],
      ["ramp", "none"],
    ] as const) {
      const { lit, ramp, base } = setup(shown);
      if (tint !== "none") {
        applyGroundTint(lit, TINT, { enabled: tint === "on" });
      }
      const shader =
        shown === "lit" ? compiled(lit, "standard") : compiled(ramp, "basic");
      for (const m of [2, 800, 1500, undefined]) {
        base.follow(5000);
        expect(valueOf(shader, "baseOn")).toBe(1);
        base.follow(m);
        expect(valueOf(shader, "baseOn")).toBe(0);
      }
      const code = shader.fragmentShader;
      const at = code.indexOf("if ( baseOn > 0.0 ) {");
      expect(at).toBeGreaterThan(code.indexOf("#include <color_fragment>"));
      // Nothing of the patch writes the colour outside its switch.
      expect(code.slice(0, at)).not.toMatch(/diffuseColor\.rgb\s*=.*[bB]ase/);
      // The tint's own soft edge stays the 40 m it has.
      expect(shader.uniforms["groundFade"]?.value).toBe(
        tint === "none" ? undefined : 40,
      );
    }
  });
});

describe("the patch on three's own shader", () => {
  // Why this matters: the code after the anchors must come out as written; a
  // piece put in elsewhere would not compile or would tint the wrong value.
  it.each(["standard", "basic"] as const)(
    "puts its code after all four chunks of the %s shader",
    (lib) => {
      const { lit, ramp } = setup();
      const shader = compiled(lib === "standard" ? lit : ramp, lib);
      const { vertexShader, fragmentShader } = shader;
      expect(vertexShader).toContain(
        "#include <common>\nvarying vec2 vGroundBaseXZ;",
      );
      expect(vertexShader).toContain(
        "#include <begin_vertex>\nvGroundBaseXZ = ",
      );
      expect(fragmentShader).toContain(
        "#include <common>\nvarying vec2 vGroundBaseXZ;",
      );
      // Up to the next chunk, the code after the colour is the patch's.
      const [, rest = ""] = fragmentShader.split("#include <color_fragment>");
      expect(rest.split("#include")[0]).toContain("if ( baseOn > 0.0 ) {");
    },
  );

  // Why this matters: a three.js update that renames a chunk would otherwise
  // leave the ground in the city's own colours beside the globe, with no
  // error. Each of the three materials the patch goes on must say which
  // chunk is gone.
  it.each(
    (["lit", "ramp", "bare"] as const).flatMap((on) =>
      (
        [
          ["vertexShader", "#include <common>"],
          ["vertexShader", "#include <begin_vertex>"],
          ["fragmentShader", "#include <common>"],
          ["fragmentShader", "#include <color_fragment>"],
        ] as const
      ).map(([side, anchor]) => [on, side, anchor] as const),
    ),
  )("fails naming the chunk: %s, %s without %s", (on, side, anchor) => {
    const { lit, ramp, base } = setup();
    const wall = new THREE.MeshBasicMaterial();
    base.paintBare(wall);
    const material = { lit, ramp, bare: wall }[on];
    const { vertexShader, fragmentShader } =
      THREE.ShaderLib[on === "lit" ? "standard" : "basic"];
    const shader = { uniforms: {}, vertexShader, fragmentShader } as Shader;
    expect(shader[side]).toContain(anchor);
    shader[side] = shader[side].replaceAll(anchor, "");
    expect(() =>
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer),
    ).toThrow(`has no "${anchor}" to patch after`);
  });
});

describe("the wall at the ground's edge", () => {
  // Why this matters: the wall has the bare base at every distance. After a
  // jump from far out to the street it would stand there in the satellite
  // picture's colour, beside a ground in the city's own.
  it("is back to the neutral when the camera jumps to street level", () => {
    const { base } = setup();
    const wall = new THREE.MeshBasicMaterial();
    base.paintBare(wall);
    const shader = compiled(wall, "basic");
    for (const m of [1200, undefined]) {
      base.follow(10_000);
      expect(valueOf(shader, "baseLandMix")).toBeGreaterThan(0.5);
      expect(valueOf(shader, "baseSeaMix")).toBe(1);
      base.follow(m);
      expect(valueOf(shader, "baseLandMix")).toBe(0);
      expect(valueOf(shader, "baseSeaMix")).toBe(0);
    }
  });
});

describe("the ground beside the globe", () => {
  // Why this matters: the tint is applied after this patch and taken off with
  // every rebuild; in the wrong order the paint is not there yet, or the
  // whole patch is gone after the first rebuild.
  it("reads the land use's paint behind it, and stays when the tint goes", () => {
    const { lit } = setup();
    const tint = applyGroundTint(lit, TINT);
    const code = compiled(lit, "standard").fragmentShader;
    expect(code.indexOf("#define GROUND_TINT")).toBeLessThan(
      code.indexOf("vec3 groundBaseHere"),
    );
    expect(code.indexOf("vec3 groundPaint")).toBeLessThan(
      code.indexOf("base = mix( base, groundPaint"),
    );
    expect(lit.customProgramCacheKey()).toContain("ground-base-lit");
    tint.dispose();
    expect(compiled(lit, "standard").fragmentShader).toContain(
      "groundBaseHere()",
    );
  });

  // Why this matters: the water is the map's landmark further out than the
  // fields, but painted water that stays to the globe's distance ends in the
  // straight line of the map's edge.
  it("fades the land's paint first, then the water's", () => {
    const { lit, base } = setup();
    applyGroundTint(lit, TINT);
    const shader = compiled(lit, "standard");
    base.follow(10_000);
    expect(valueOf(shader, "basePaintSea")).toBeCloseTo(1, 9);
    base.follow(15_000);
    expect(valueOf(shader, "basePaint")).toBeCloseTo(0, 9);
    expect(valueOf(shader, "basePaintSea")).toBeGreaterThan(0.5);
    base.follow(30_000);
    expect(valueOf(shader, "basePaintSea")).toBeCloseTo(0, 9);
    expect(shader.fragmentShader).toContain(
      "mix( basePaintSea, basePaint, groundLand )",
    );
  });

  // Why this matters: city and globe are two programs with uniforms of their
  // own. Both hold the one formula (the globe's side is pinned in its own
  // package) and must be fed the same numbers, or the square shows again.
  it("has the globe's base colour at 2, 5, 15 and 30 km", () => {
    const { lit, base } = setup();
    const city = compiled(lit, "standard");
    const globe = {
      uGroundOn: { value: 0 },
      uGroundNear: { value: new THREE.Vector3() },
      uGroundMix: { value: 0 },
      uGroundGain: { value: 0 },
    };
    expect(city.fragmentShader.split(GROUND_BASE_GLSL).length).toBe(2);
    const satellite = 0.04;
    const shown: number[] = [];
    for (const m of [2000, 5000, 15_000, 30_000]) {
      base.follow(m);
      feedGlobeGround(globe, base.near, m);
      expect(globe.uGroundOn.value).toBe(1);
      const near = (city.uniforms["baseNear"]!.value as THREE.Vector3).y;
      const ofCity = baseColour(
        near,
        satellite,
        1,
        valueOf(city, "baseLandMix"),
        valueOf(city, "baseSeaMix"),
        valueOf(city, "baseGain"),
      );
      const ofGlobe = baseColour(
        globe.uGroundNear.value.y,
        satellite,
        1,
        globe.uGroundMix.value,
        1,
        globe.uGroundGain.value,
      );
      expect(ofCity).toBeCloseTo(ofGlobe, 12);
      expect(globe.uGroundGain.value).toBe(valueOf(city, "baseGain"));
      shown.push(ofCity);
    }
    const near = base.near.y;
    expect(shown[0]).toBeCloseTo(near, 12);
    expect(shown[1]).toBeLessThan(near);
    expect(shown[1]).toBeGreaterThan(satellite * 2.2);
    expect(shown[2]).toBeCloseTo(satellite * 2.2, 9);
    expect(shown[3]).toBeCloseTo(satellite * 2.2, 9);
    feedGlobeGround(globe, base.near, undefined);
    expect(globe.uGroundOn.value).toBe(0);
  });

  // Why this matters: without a picture (a tile that did not load) the ground
  // must stay the city's green, not turn black.
  it("keeps the neutral where the satellite picture is missing", () => {
    const { lit, base } = setup();
    const shader = compiled(lit, "standard");
    const alpha = () => {
      const { data } = (shader.uniforms["baseCut"]!.value as THREE.DataTexture)
        .image;
      return THREE.DataUtils.fromHalfFloat((data as Uint16Array)[3]!);
    };
    expect(alpha()).toBe(-1);
    expect(shader.fragmentShader).toContain("mix( baseNear, groundBaseColour(");
    // A filtered sample between land (1) and missing (-1) reads as water (0),
    // a dark seam beside a tile that did not come: the texels are read one by
    // one, and the missing ones left out.
    expect(shader.fragmentShader).not.toContain("texture2D( baseCut");
    expect(shader.fragmentShader).toContain("step( 0.0, cut.a )");
    const texture = new THREE.DataTexture(new Uint16Array(4), 1, 1);
    base.setCut({ texture, east: -9, north: -8, widthM: 20, heightM: 30 });
    expect(shader.uniforms["baseCut"]!.value).toBe(texture);
    expect(
      (shader.uniforms["baseCutPlace"]!.value as THREE.Vector4).toArray(),
    ).toEqual([-9, -8, 20, 30]);
    base.setCut(undefined);
    expect(alpha()).toBe(-1);
  });

  // Why this matters: when the user goes far away the page counts metres from
  // a new origin. Until the new picture has loaded, the held one must keep its
  // place on the Earth instead of sliding along with the origin.
  it("keeps the held picture at its place when the origin moves", () => {
    const { lit, base } = setup();
    const shader = compiled(lit, "standard");
    const place = () =>
      (shader.uniforms["baseCutPlace"]!.value as THREE.Vector4).toArray();
    const box = { south: 47, west: 8, north: 47.1, east: 8.1 };
    const texture = new THREE.DataTexture(new Uint16Array(4), 1, 1);
    const placer = createCutPlacer(base, enuFrameAt({ lat: 47, lng: 8 }));
    placer.moveTo(enuFrameAt({ lat: 47, lng: 8 }));
    expect(shader.uniforms["baseCut"]!.value).not.toBe(texture);
    placer.show({ texture, box, missing: 0 });
    expect(place().slice(0, 2)).toEqual([
      expect.closeTo(0, 3),
      expect.closeTo(0, 3),
    ]);
    const [, , width, height] = place();
    placer.moveTo(enuFrameAt({ lat: 47.1, lng: 8 }));
    expect(shader.uniforms["baseCut"]!.value).toBe(texture);
    expect(place()[1]).toBeCloseTo(-height, 0);
    expect(place()[3]).toBeCloseTo(height, 0);
    expect(Math.abs(place()[2] - width) / width).toBeLessThan(0.01);
    placer.show(undefined);
    expect(shader.uniforms["baseCut"]!.value).not.toBe(texture);
  });

  // Why this matters: the ramp's material takes no light, so the base colour
  // beside the lit globe needs the light of flat ground.
  it("lights the base colour under the height ramp as flat ground", () => {
    const { ramp, base } = setup("ramp");
    const shader = compiled(ramp, "basic");
    base.follow(30_000);
    const light = shader.uniforms["baseFlatLight"]!.value as THREE.Vector3;
    expect(light.x).toBeCloseTo((2 * Math.SQRT1_2 + 0.5) / Math.PI, 6);
  });

  // Why this matters: this runs in every frame, and a city's scene holds
  // thousands of objects. The lights change with the sky, so they are read
  // each time, but without a walk through the buildings.
  it("reads the lights of now without walking the whole scene", () => {
    const { ramp, scene, base } = setup("ramp");
    const shader = compiled(ramp, "basic");
    const deep = new THREE.Object3D();
    let visits = 0;
    Object.defineProperty(deep, "visible", {
      get: () => {
        visits++;
        return true;
      },
    });
    scene.add(new THREE.Group().add(deep));
    const light = () =>
      (shader.uniforms["baseFlatLight"]!.value as THREE.Vector3).x * Math.PI;
    base.follow(5000);
    const before = light();
    const later = new THREE.AmbientLight(0xffffff, 1);
    scene.add(later);
    base.follow(5000);
    expect(light() - before).toBeCloseTo(1, 6);
    later.visible = false;
    base.follow(5000);
    expect(light()).toBeCloseTo(before, 6);
    expect(visits).toBe(0);
  });
});
