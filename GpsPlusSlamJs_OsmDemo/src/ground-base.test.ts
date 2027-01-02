import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GROUND_BASE_GLSL } from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import { applyGroundTint } from "osm-h3/three";
import { enuFrameAt, type GroundTint } from "osm-h3";

import {
  createCutPlacer,
  createGroundBase,
  feedGlobeGround,
  LEAVES_BY_STRENGTH,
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
const WATER = 0x4f8088;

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
    water: () => WATER,
  });
  return { lit, ramp, ground, scene, base };
}

const valueOf = (shader: Shader, name: string) =>
  shader.uniforms[name]?.value as number;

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
        "#include <begin_vertex>\nvec4 groundBaseAt = ",
      );
      expect(fragmentShader).toContain(
        "#include <common>\nvarying vec2 vGroundBaseXZ;",
      );
      // Up to the next chunk, the code after the colour is the patch's.
      const [, rest = ""] = fragmentShader.split("#include <color_fragment>");
      expect(rest.split("#include")[0]).toContain("if ( baseOn > 0.0 ) {");
    },
  );

  // Why this matters: beyond the waves the painted water is dark under a low
  // bright sky, a strip before the horizon. It mirrors the sky there, where the
  // tint says so, and only the city's own ground does.
  it("lets the haze mirror the sky in the far painted water", () => {
    const { lit, ramp } = setup();
    expect(lit.userData["atmosphereHazeSky"]).toBe(true);
    expect(ramp.userData["atmosphereHazeSky"]).toBeUndefined();
    const { fragmentShader } = compiled(lit, "standard");
    expect(fragmentShader).toContain(
      "#ifdef GROUND_FAR_WATER\n#define ATM_HAZE_WATER groundFarWater",
    );
  });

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

describe("the wall and the water", () => {
  // Why this matters: the wall hangs 120 m down. By its own height it was
  // land under a river's edge, and water where it passed the sea's height.
  it("colours the whole wall by its upper edge, and only the wall", () => {
    const { lit, base } = setup();
    const wall = new THREE.MeshBasicMaterial();
    base.paintBare(wall);
    const { vertexShader } = compiled(wall, "basic");
    expect(vertexShader).toContain("attribute float groundTop;");
    expect(
      vertexShader.indexOf("vec4( position.xy, groundTop, 1.0 )"),
    ).toBeGreaterThan(vertexShader.indexOf("vGroundBaseY = groundBaseAt.y;"));
    expect(compiled(lit, "standard").vertexShader).not.toContain("groundTop");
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
      code.indexOf(
        "vec3 base = mix( groundBaseHere( known * ( 1.0 - groundLand ) )",
      ),
    );
    expect(lit.customProgramCacheKey()).toContain("ground-base-lit");
    tint.dispose();
    expect(compiled(lit, "standard").fragmentShader).toContain(
      "groundBaseHere( 0.0 )",
    );
  });

  // Why this matters: painted land and water that stay to the globe's distance
  // end in the straight line of the map's edge.
  it("fades the whole painted map into the base", () => {
    const { lit, base } = setup();
    applyGroundTint(lit, TINT);
    const shader = compiled(lit, "standard");
    base.follow(10_000);
    expect(valueOf(shader, "basePaint")).toBeCloseTo(1, 9);
    base.follow(30_000);
    expect(valueOf(shader, "basePaint")).toBeCloseTo(0, 9);
    expect(shader.fragmentShader).toContain("inside * basePaint )");
  });

  // Why this matters: the satellite picture is too coarse for a river. Under
  // the land's wide edge New York lost both of its own from 3 km up, and with
  // the map's colours again at 30 km.
  it("keeps the painted water nearly to the edge, at every distance", () => {
    const { lit } = setup();
    applyGroundTint(lit, TINT, { enabled: true });
    const code = compiled(lit, "standard").fragmentShader;
    expect(code).toContain(
      "float known = smoothstep( 0.0, max( groundFade, min( baseEdgeM, 600.0 ) ), fromEdge ) * groundOn;",
    );
    // Its weight does not leave with the paint's.
    expect(code).toContain(
      "mix( groundBaseHere( known * ( 1.0 - groundLand ) ), groundPaint, inside * basePaint )",
    );
  });

  // Why this matters: city and globe are two programs with uniforms of their
  // own. Both hold the one formula (the globe's side is pinned in its own
  // package) and must be fed the same numbers, or the square shows again.
  it("feeds the globe the city's own numbers at every distance", () => {
    const { lit, base } = setup();
    const city = compiled(lit, "standard");
    const globe = {
      uGroundOn: { value: 0 },
      uGroundNear: { value: new THREE.Vector3() },
      uGroundSea: { value: new THREE.Vector3() },
      uGroundMix: { value: 0 },
      uGroundPicture: { value: 0 },
      uGroundGain: { value: new THREE.Vector3() },
    };
    expect(city.fragmentShader.split(GROUND_BASE_GLSL).length).toBe(2);
    for (const m of [2000, 5000, 15_000, 30_000, 200_000]) {
      base.follow(m);
      base.matchGlobe(new THREE.Vector3(m, 2, 1));
      feedGlobeGround(globe, base, m);
      expect(globe.uGroundOn.value).toBe(1);
      expect(globe.uGroundNear.value).toEqual(city.uniforms["baseNear"]!.value);
      expect(globe.uGroundSea.value).toEqual(city.uniforms["baseSea"]!.value);
      expect(globe.uGroundSea.value.z).toBeCloseTo(new THREE.Color(WATER).b, 9);
      expect(globe.uGroundMix.value).toBe(valueOf(city, "baseLandMix"));
      expect(globe.uGroundPicture.value).toBe(valueOf(city, "basePicture"));
      expect(globe.uGroundGain.value).toEqual(city.uniforms["baseGain"]!.value);
    }
    expect(globe.uGroundPicture.value).toBeGreaterThan(0.1);
    feedGlobeGround(globe, base, undefined);
    expect(globe.uGroundOn.value).toBe(0);
  });

  // Why this matters: at a low sun the city's light is dim and warm and the
  // globe's is not. One fixed factor between them left the city on a brown
  // square. The gain has to be the two lights' ratio of now, the sky's share
  // included, and stay finite in a night without any light.
  it("takes the gain from the two sides' light of now", () => {
    const { lit, scene } = setup();
    const sky = new THREE.Color(0, 0, 0);
    const base = createGroundBase({
      lit,
      ramp: new THREE.MeshBasicMaterial(),
      ground: new THREE.Mesh(),
      scene,
      neutral: () => NEUTRAL,
      water: () => WATER,
      skyLight: () => sky,
    });
    const own = 2 * Math.SQRT1_2 + 0.5;
    const globe = new THREE.Vector3(3, 3, 3).divideScalar(Math.PI);
    base.matchGlobe(globe);
    expect(base.gain.x).toBeCloseTo(3 / own, 5);
    sky.setRGB(0, 0, 1);
    base.matchGlobe(globe);
    expect(base.gain.x).toBeCloseTo(3 / own, 5);
    expect(base.gain.z).toBeCloseTo(3 / (own + 1), 5);
    for (const light of scene.children) light.visible = false;
    sky.setRGB(0, 0, 0);
    base.matchGlobe(globe);
    expect(base.gain.toArray()).toEqual([10_000, 10_000, 10_000]);
    base.matchGlobe(new THREE.Vector3());
    expect(base.gain.toArray()).toEqual([0.5, 0.5, 0.5]);
  });

  // Why this matters: with the sun at the horizon the globe's light is 40 to
  // 90 times the city's. The gain was cut at 20, so the globe drew its side
  // up to four times brighter and the city lay on it as a dark square. What
  // both sides show, own light x lift x base and globe light x base / gain,
  // must be one colour at every distance: dim beside the city, as its dusk
  // is, and the globe's light from far out.
  it("shows one colour on both sides however far their lights part", () => {
    const { lit, base } = setup();
    const city = compiled(lit, "standard");
    const own = (2 * Math.SQRT1_2 + 0.5) / Math.PI;
    for (const ratio of [0.7, 1, 6, 20, 90, 900]) {
      for (const m of [1600, 2000, 3500, 8000, 25_000]) {
        base.follow(m);
        base.matchGlobe(
          new THREE.Vector3(1, 0.5, 2).multiplyScalar(own * ratio),
        );
        const lift = city.uniforms["baseLift"]!.value as THREE.Vector3;
        [1, 0.5, 2].forEach((k, i) => {
          const gain = base.gain.getComponent(i);
          const up = lift.getComponent(i);
          // Under it the least gain holds, as before.
          const seen = Math.max(ratio * k, 0.5);
          expect((up * gain) / seen).toBeCloseTo(1, 4);
          const cityOwn = seen <= 20 || m <= 2000;
          expect(up === 1, `${ratio * k} at ${m} m`).toBe(cityOwn);
          expect(gain).toBeLessThanOrEqual(m >= 8000 ? 20.001 : seen);
        });
      }
    }
    // Every material of the city's side takes it, or the houses stay dark.
    expect(city.fragmentShader).toContain(
      "diffuseColor.rgb = base * baseLift;",
    );
    base.follow(1000);
    expect((city.uniforms["baseLift"]!.value as THREE.Vector3).x).toBe(1);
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
    // The shader's own text runs on a missing picture in the test beside this
    // one (ground-base-glsl.test.ts).
    expect(shader.fragmentShader).toContain("basePicture, baseGain ), known )");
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

  // Why this matters: the ground's y counts from the height under the user. By
  // it alone Munich's streets would be at the sea's height.
  it("hands the shader the ground's own height, and a low country's mark", () => {
    const { lit, base } = setup();
    const shader = compiled(lit, "standard");
    const at = () =>
      (shader.uniforms["baseHeights"]!.value as THREE.Vector3).toArray();
    // Before any heights are there a flat ground lies at 0 m, as the sea does:
    // it is water only near the picture's.
    expect(at()).toEqual([0, 1, 0]);
    base.setHeights({
      heights: [519, 520, 521],
      datum: 520,
      extentM: 5568,
      centre: { lat: 47, lng: 8 },
    });
    expect(at()).toEqual([520, 0, 1]);
    base.setHeights({
      heights: [-4, 0, 1],
      datum: -1,
      extentM: 2400,
      centre: { lat: 47, lng: 8 },
    });
    expect(at()).toEqual([-1, 1, 0]);
    // A town that lies under its sea by its place alone.
    base.setHeights({
      heights: [-1, 0, 1],
      datum: 0,
      extentM: 2400,
      centre: { lat: 29.965, lng: -90.075 },
    });
    expect(at()).toEqual([0, 2, 0]);
    expect(shader.vertexShader).toContain("vGroundBaseY = groundBaseAt.y;");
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

  // Why this matters: the page's first picture shows the land by it. Another
  // light than the ground's own is a jump when the globe comes.
  // Why this matters: the city's own materials are graded after this patch and
  // the globe's are not. Graded twice or not at all, one side of the edge
  // would be another green.
  it("hands the noon look's plain colour to what is not graded later", () => {
    const lit = new THREE.MeshStandardMaterial({ color: NEUTRAL });
    const ramp = new THREE.MeshBasicMaterial({ vertexColors: true });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(), lit);
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
    let far = -1;
    const base = createGroundBase({
      lit,
      ramp,
      ground,
      scene,
      neutral: () => NEUTRAL,
      water: () => WATER,
      noon: {
        setFar: (share) => (far = share),
        grade: (colour) => colour.multiplyScalar(0.5),
      },
    });
    base.follow(2000);
    expect(far).toBe(0);
    base.follow(9000);
    expect(far).toBe(1);
    const own = compiled(lit, "standard").uniforms["baseNear"]!.value;
    const other = compiled(ramp, "basic").uniforms["baseNear"]!.value;
    expect(other).toBe(base.near);
    expect(base.near.x).toBeCloseTo((own as THREE.Vector3).x / 2, 9);
    expect(base.litNeutral(new THREE.Vector3()).x).toBeCloseTo(base.near.x, 6);
  });

  it("gives the neutral in the light of level ground", () => {
    const { base } = setup();
    const { r } = new THREE.Color(NEUTRAL);
    expect(base.litNeutral(new THREE.Vector3()).x).toBeCloseTo(
      (r * (2 * Math.SQRT1_2 + 0.5)) / Math.PI,
      6,
    );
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

describe("the houses on that ground", () => {
  const houses = (...materials: THREE.Material[]) => {
    const city = new THREE.Group();
    for (const m of materials) {
      city.add(new THREE.Mesh(new THREE.BufferGeometry(), m));
    }
    return city;
  };

  // Why this matters: houses that keep their own colours to the distance
  // where they are left out stand on the land as a cut-out patch, show
  // through the clouds and vanish at one blow.
  it("go over into the ground's base with the painted map, and at its edge", () => {
    const { lit, base } = setup();
    const wall = new THREE.MeshStandardMaterial();
    base.paintCity(houses(wall));
    const ground = compiled(lit, "standard");
    const shader = compiled(wall, "standard");
    expect(shader.fragmentShader).toContain(
      "mix( groundBaseHere( 0.0 ), diffuse",
    );
    // One switch and one weight with the ground: they cannot drift apart.
    for (const name of ["baseOn", "basePaint", "baseEdgeM", "baseCut"]) {
      expect(shader.uniforms[name]).toBe(ground.uniforms[name]);
    }
    base.follow(1000);
    expect(valueOf(shader, "baseOn")).toBe(0);
  });

  // Why this matters: an area is drawn in its hue at full strength, so mixing
  // its colour into the ground's left a pale dot at 25 km where the houses
  // are gone. It leaves by its strength, by the houses' own share.
  it("let an area's strength fall with the houses", () => {
    const { base } = setup();
    const area = new THREE.MeshBasicMaterial({ transparent: true });
    area.userData[LEAVES_BY_STRENGTH] = true;
    const wall = new THREE.MeshStandardMaterial();
    base.paintCity(houses(area, wall));
    const shader = compiled(area, "basic");
    const code = shader.fragmentShader
      .split("#include <color_fragment>")[1]!
      .split("#include")[0]!;
    expect(code).toContain("diffuseColor.a *= own;");
    expect(code).not.toContain("diffuseColor.rgb");
    const house = compiled(wall, "standard");
    const share = /float own = [^;]*;/;
    expect(share.exec(code)![0]).toBe(share.exec(house.fragmentShader)![0]);
    expect(shader.uniforms["basePaint"]).toBe(house.uniforms["basePaint"]);
    // Two programs: under one key three.js would hand one the other's.
    expect(area.customProgramCacheKey()).not.toBe(wall.customProgramCacheKey());
  });

  // Why this matters: trees and furniture are instances. Without their own
  // matrix every one of them would take the ground's colour at one point.
  it("reads the ground under each instance", () => {
    const { base } = setup();
    const tree = new THREE.MeshLambertMaterial();
    base.paintCity(houses(tree));
    const { vertexShader } = compiled(tree, "standard");
    const at = vertexShader.indexOf("groundBaseAt = instanceMatrix *");
    expect(at).toBeGreaterThan(vertexShader.indexOf("#ifdef USE_INSTANCING"));
    expect(
      vertexShader.indexOf("vGroundBaseXZ = groundBaseAt"),
    ).toBeGreaterThan(at);
  });

  // Why this matters: it runs before every frame. A material patched twice
  // declares its names twice and does not compile.
  it("are patched once, and only what the haze takes too", () => {
    const { base } = setup();
    const wall = new THREE.MeshStandardMaterial();
    const plain = new THREE.MeshBasicMaterial({ fog: false });
    const own = new THREE.ShaderMaterial({ fog: true });
    const hooks = [plain, own].map((m) => m.onBeforeCompile);
    const city = houses(wall, plain, own);
    base.paintCity(city);
    const hook = wall.onBeforeCompile;
    base.paintCity(city);
    expect(wall.onBeforeCompile).toBe(hook);
    expect([plain, own].map((m) => m.onBeforeCompile)).toEqual(hooks);
  });
});
