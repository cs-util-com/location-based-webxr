import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_CITY_COLOUR_SCHEME } from "../mesh/colour-scheme.js";
import { enuFrameAt } from "../mesh/enu.js";
import {
  buildGroundTint,
  GROUND_CLASS_NAMES,
  GROUND_SHORE_BASE,
  GROUND_TINT_PALETTE_LENGTH,
  type GroundTint,
} from "../mesh/ground-tint.js";
import type { OsmFeature } from "../model/osm-feature.js";
import {
  applyGroundTint,
  GROUND_FAR_WATER_FADE_M,
  GROUND_TINT_FADE_M,
  groundClassTexture,
  groundPaletteTexture,
  groundTintTexture,
} from "./ground-tint.js";

/** A 2 x 2 tint: south row ground and class 1, north row class 2 twice. */
function tint(over: Partial<GroundTint> = {}): GroundTint {
  return {
    width: 2,
    height: 2,
    texelM: 2,
    originX: -2,
    originY: -2,
    classes: Uint8Array.from([0, 1, 2, 2]),
    palette: [0x6b7280, 0xff0000, 0x00ff00],
    shares: {},
    skipped: 0,
    ...over,
  };
}

/**
 * The standard shader of the installed three.js, as the renderer hands it to
 * the hook. A made-up shader would keep the anchors that three.js renames.
 */
function shader(): THREE.WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  return {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
}

describe("groundTintTexture", () => {
  // WHY: the spike chose an RGBA8 texture with mipmaps over an R8 class
  // index (the index cannot be filtered, so its edges alias); the bytes are
  // sRGB and row 0 is the south edge, as the rasteriser writes it.
  it("expands classes to sRGB bytes, south row first, mipmapped", () => {
    const texture = groundTintTexture(tint());
    const data = texture.image.data as Uint8Array;
    expect([...data.subarray(0, 8)]).toEqual([
      0x6b, 0x72, 0x80, 255, 0xff, 0, 0, 255,
    ]);
    expect([...data.subarray(8, 12)]).toEqual([0, 0xff, 0, 255]);
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
  });

  // WHY: a class byte the palette lacks would sample black; it reads as the
  // neutral ground instead, and a size mismatch is refused outright.
  it("paints an unknown class as ground and refuses a size mismatch", () => {
    const data = groundTintTexture(
      tint({ classes: Uint8Array.from([9, 9, 9, 9]) }),
    ).image.data as Uint8Array;
    expect([...data.subarray(0, 3)]).toEqual([0x6b, 0x72, 0x80]);
    expect(() => groundTintTexture(tint({ width: 3 }))).toThrow(RangeError);
  });
});

describe("the water's mark", () => {
  const water = GROUND_CLASS_NAMES.indexOf("water") + 1;

  // WHY: a page that fades the painted classes into a satellite picture
  // keeps its rivers and lakes, so the shader must know water from land.
  it("marks water in the texture's alpha, 0 as in the globe's imagery", () => {
    const palette = Array.from({ length: water + 1 }, () => 0x123456);
    const data = groundTintTexture(
      tint({ classes: Uint8Array.from([water, 1, 0, water]), palette }),
    ).image.data as Uint8Array;
    expect([3, 7, 11, 15].map((i) => data[i])).toEqual([0, 255, 255, 0]);
  });

  // WHY: a tint with looks draws from the class raster, so it needs the same
  // mark by the class's number, or a light mix would lose the water.
  it("gives a later patch the paint and the land in both modes", () => {
    const byClass = `groundClassAt(texel) == ${String(water)} ? 0.0 : 1.0`;
    for (const [over, marked] of [
      [{}, false],
      [{ lookPalettes: [[0x6b7280, 0xff0000, 0xff00]] }, true],
    ] as const) {
      const material = new THREE.MeshStandardMaterial();
      applyGroundTint(material, tint(over));
      const s = shader();
      material.onBeforeCompile(s, {} as THREE.WebGLRenderer);
      expect(s.fragmentShader).toContain("#define GROUND_TINT\n");
      expect(s.fragmentShader).toContain("vec3 groundPaint = ");
      expect(s.fragmentShader).toContain("float groundLand = ");
      expect(s.fragmentShader.includes(byClass)).toBe(marked);
    }
  });
});

describe("applyGroundTint", () => {
  // WHY: the patch is O2's: world xz to ENU (north is minus z), the tint
  // multiplies the diffuse colour, fading to the neutral ground at the
  // window's edge, so the material's own colour must be white while it is on.
  it("patches the shader, keeps a prior hook, and whitens the material", () => {
    const material = new THREE.MeshStandardMaterial({ color: 0x6b7280 });
    let priorRan = false;
    material.onBeforeCompile = () => {
      priorRan = true;
    };
    applyGroundTint(material, tint());
    expect(material.color.getHex()).toBe(0xffffff);
    const s = shader();
    material.onBeforeCompile(s, {} as THREE.WebGLRenderer);
    expect(priorRan).toBe(true);
    expect(s.vertexShader).toContain("vGroundXZ = (modelMatrix");
    expect(s.fragmentShader).toContain("vec2(vGroundXZ.x, -vGroundXZ.y)");
    expect(s.fragmentShader).toContain(
      "diffuseColor.rgb *= mix(groundNeutral, groundPaint, groundInside)",
    );
    expect(s.uniforms["groundFade"]?.value).toBe(GROUND_TINT_FADE_M);
    expect(s.uniforms["groundSize"]?.value).toEqual(new THREE.Vector2(4, 4));
    expect(material.customProgramCacheKey()).toContain("ground-tint");
  });

  // WHY: a three.js update that renames a chunk would leave the ground without
  // its paint, or with half a patch, and nothing would say so.
  it.each([
    ["vertexShader", "#include <common>"],
    ["vertexShader", "#include <begin_vertex>"],
    ["fragmentShader", "#include <common>"],
    ["fragmentShader", "#include <map_fragment>"],
  ] as const)("fails loudly when the %s has no %s", (stage, anchor) => {
    const material = new THREE.MeshStandardMaterial();
    applyGroundTint(material, tint());
    const s = shader();
    expect(s[stage]).toContain(anchor);
    s[stage] = s[stage].replaceAll(anchor, "");
    expect(() =>
      material.onBeforeCompile(s, {} as THREE.WebGLRenderer),
    ).toThrow(`has no "${anchor}" to patch after`);
  });

  // WHY: the layer switch toggles a uniform (no recompile). Off, the patch
  // multiplies by the neutral everywhere, which IS the plain ground, so the
  // material stays white (a neutral colour there would square it, darker).
  it("switches off to the neutral ground and frees the texture", () => {
    const material = new THREE.MeshStandardMaterial({ color: 0x334455 });
    const applied = applyGroundTint(material, tint(), { enabled: false });
    const s = shader();
    material.onBeforeCompile(s, {} as THREE.WebGLRenderer);
    expect(s.uniforms["groundOn"]?.value).toBe(0);
    expect(material.color.getHex()).toBe(0xffffff);
    applied.setEnabled(true);
    expect(s.uniforms["groundOn"]?.value).toBe(1);
    expect(material.color.getHex()).toBe(0xffffff);
    applied.dispose();
    expect(material.color.getHex()).toBe(0x334455);
    const plain = shader();
    material.onBeforeCompile(plain, {} as THREE.WebGLRenderer);
    expect(plain.fragmentShader).not.toContain("groundTint");
    expect(material.customProgramCacheKey()).not.toContain("ground-tint");
  });

  // WHY: a rebuild applies and disposes a tint on the same material every
  // full pass. Restoring a BOUND copy of the hooks left a new wrapper in their
  // place each time, so the chain behind `onBeforeCompile` and the cache key
  // grew by one function per rebuild. Dispose must put back the originals.
  it("restores the material's own hooks, not copies, after any number of rebuilds", () => {
    const material = new THREE.MeshStandardMaterial({ color: 0x6b7280 });
    const hook = material.onBeforeCompile;
    const key = material.customProgramCacheKey;
    for (let i = 0; i < 3; i++) applyGroundTint(material, tint()).dispose();
    expect(material.onBeforeCompile).toBe(hook);
    expect(material.customProgramCacheKey).toBe(key);
  });

  // WHY: three.js runs `onBeforeCompile` only when a material has no
  // program for its cache key yet, and then keeps the uniforms of THAT
  // compile. A rebuild drops one tint and applies the next under the same key,
  // so the program compiled for the first tint is reused: before this was
  // fixed it sampled the first tint, freed (a null texture), and the ground
  // went dark after every rebuild (caught by the scheme-switch
  // e2e). The uniforms bound at the first compile must carry the
  // current tint.
  it("feeds a later tint to the program compiled for an earlier one", () => {
    const material = new THREE.MeshStandardMaterial();
    const first = applyGroundTint(material, tint());
    const compiled = shader();
    material.onBeforeCompile(compiled, {} as THREE.WebGLRenderer);
    first.dispose();
    const next = tint({ originX: 10, palette: [0x112233, 0xff0000, 0x00ff00] });
    const second = applyGroundTint(material, next, { enabled: false });
    const u = compiled.uniforms;
    expect(u["groundTint"]?.value).toBeInstanceOf(THREE.DataTexture);
    expect(u["groundOrigin"]?.value).toEqual(new THREE.Vector2(10, -2));
    const neutral = new THREE.Color(0x112233);
    expect(u["groundNeutral"]?.value).toEqual(
      new THREE.Vector3(neutral.r, neutral.g, neutral.b),
    );
    expect(u["groundOn"]?.value).toBe(0);
    // A stale handle no longer reaches the live tint.
    first.setEnabled(true);
    first.dispose();
    expect(u["groundOn"]?.value).toBe(0);
    expect(u["groundTint"]?.value).toBeInstanceOf(THREE.DataTexture);
    second.setEnabled(true);
    expect(u["groundOn"]?.value).toBe(1);
  });

  it.each([-1, Number.NaN])("refuses fade %s", (fadeM) => {
    expect(() =>
      applyGroundTint(new THREE.MeshStandardMaterial(), tint(), { fadeM }),
    ).toThrow(RangeError);
  });
});

describe("applyGroundTint with looks: class raster and mixed palette", () => {
  // WHY THESE TESTS MATTER. A tint built with looks is drawn from ONE class
  // texture (R8, sampled nearest: filtering would blend class indices) and
  // ONE palette row the CPU mixes from the looks' palettes in linear light,
  // so the land use cross-fades by rewriting a few dozen texels. The shader
  // filters four class texels by hand, each through that row, so a class
  // edge blends colours as the fixed texture's linear filter does (a nearest
  // class fetch drew 2 m blocks up close). At a weight of 1 the row must be
  // exactly look k's palette, decoded as the fixed texture's sRGB format
  // decodes it; the frame half of the equality is the browser check
  // (`looks-programs.spec.js` in the OSM demo).
  const looked = (): GroundTint =>
    tint({
      lookPalettes: [
        [0x6b7280, 0xff0000, 0x00ff00],
        [0x112233, 0x445566, 0x778899],
      ],
    });

  /** The linear RGBA of an sRGB hex, as three decodes it. */
  const linear = (rgb: number): number[] => {
    const c = new THREE.Color().setHex(rgb, THREE.SRGBColorSpace);
    return [c.r, c.g, c.b, 1];
  };

  /** The applied tint's palette row, read through the compiled uniforms. */
  const paletteOf = (
    material: THREE.MeshStandardMaterial,
  ): THREE.DataTexture => {
    const s = shader();
    material.onBeforeCompile(s, {} as THREE.WebGLRenderer);
    return s.uniforms["groundPalette"]?.value as THREE.DataTexture;
  };

  const row = (texture: THREE.DataTexture): number[] => [
    ...(texture.image.data as Float32Array),
  ];

  it("holds each look's palette, linear, at that look's weight of 1", () => {
    const t = looked();
    const material = new THREE.MeshStandardMaterial();
    const applied = applyGroundTint(material, t);
    const palette = paletteOf(material);
    expect(palette.image.width).toBe(3);
    expect(palette.image.height).toBe(1);
    t.lookPalettes!.forEach((lookPalette, k) => {
      applied.setLookWeights(k === 0 ? [1, 0] : [0, 1]);
      const expected = lookPalette.flatMap(linear);
      row(palette).forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6));
    });
  });

  it("mixes the looks' palettes in linear light by the weights", () => {
    const t = looked();
    const material = new THREE.MeshStandardMaterial();
    const applied = applyGroundTint(material, t);
    const palette = paletteOf(material);
    const version = palette.version;
    applied.setLookWeights([0.25, 0.75]);
    expect(palette.version).toBeGreaterThan(version);
    const [a, b] = t.lookPalettes!;
    row(palette).forEach((v, i) => {
      const e = 0.25 * a!.flatMap(linear)[i]! + 0.75 * b!.flatMap(linear)[i]!;
      expect(v).toBeCloseTo(e, 6);
    });
  });

  // WHY: what stands on the ground (a tuft of grass) takes its colour from here.
  // Another colour than the one drawn shows as a speck on every lawn.
  it("tells the colour a class is painted in now, in both modes", () => {
    const t = looked();
    const applied = applyGroundTint(new THREE.MeshStandardMaterial(), t);
    applied.setLookWeights([0.25, 0.75]);
    const colour = new THREE.Color();
    const [a, b] = t.lookPalettes!;
    applied.paletteColour(1, colour);
    colour.toArray().forEach((v, i) => {
      expect(v).toBeCloseTo(
        0.25 * linear(a![1]!)[i]! + 0.75 * linear(b![1]!)[i]!,
        6,
      );
    });
    const { lookPalettes: _, ...plain } = t;
    const fixed = applyGroundTint(new THREE.MeshStandardMaterial(), plain);
    fixed.paletteColour(1, colour);
    expect(colour.getHex()).toBe(plain.palette[1]);
    fixed.paletteColour(200, colour);
    expect(colour.getHex()).toBe(plain.palette[0]);
  });

  it("samples the classes nearest, unfiltered, one byte a texel", () => {
    const classes = groundClassTexture(looked());
    expect(classes.format).toBe(THREE.RedFormat);
    expect(classes.type).toBe(THREE.UnsignedByteType);
    expect(classes.minFilter).toBe(THREE.NearestFilter);
    expect(classes.magFilter).toBe(THREE.NearestFilter);
    expect(classes.generateMipmaps).toBe(false);
    // Rows of an odd width are not 4-byte aligned.
    expect(classes.unpackAlignment).toBe(1);
    const palette = groundPaletteTexture(looked());
    expect(palette.type).toBe(THREE.FloatType);
    expect(palette.format).toBe(THREE.RGBAFormat);
    // Linear floats: a colour space would decode them a second time.
    expect(palette.colorSpace).toBe(THREE.NoColorSpace);
    expect(palette.minFilter).toBe(THREE.NearestFilter);
    expect(palette.generateMipmaps).toBe(false);
    expect(row(palette)).toEqual([
      ...new Float32Array(looked().lookPalettes![0]!.flatMap(linear)),
    ]);
  });

  it("refuses a tint without looks, or with too many", () => {
    expect(() => groundPaletteTexture(tint())).toThrow(RangeError);
    const five = Array.from({ length: 5 }, () => [0, 0, 0]);
    expect(() => groundPaletteTexture(tint({ lookPalettes: five }))).toThrow(
      RangeError,
    );
  });

  it("patches a hand-filtered looks shader and sets the neutral", () => {
    const material = new THREE.MeshStandardMaterial();
    const applied = applyGroundTint(material, looked());
    const s = shader();
    material.onBeforeCompile(s, {} as THREE.WebGLRenderer);
    expect(s.fragmentShader).toContain("uniform sampler2D groundPalette;");
    expect(s.fragmentShader).toContain("vec3 groundClassColour(ivec2 texel)");
    // Four class texels around the sample, each through the palette.
    for (const offset of [
      "",
      " + ivec2(1, 0)",
      " + ivec2(0, 1)",
      " + ivec2(1, 1)",
    ]) {
      expect(s.fragmentShader).toContain(
        `groundClassColour(groundCell${offset})`,
      );
    }
    expect(s.fragmentShader).not.toContain("groundWeights");
    expect(material.customProgramCacheKey()).toContain("ground-tint-looks");
    const u = s.uniforms;
    expect(u["groundClasses"]?.value).toBeInstanceOf(THREE.DataTexture);
    applied.setNeutral(0x112233);
    const neutral = new THREE.Color(0x112233);
    expect(u["groundNeutral"]?.value).toEqual(
      new THREE.Vector3(neutral.r, neutral.g, neutral.b),
    );
    applied.dispose();
    expect(u["groundClasses"]?.value).toBeNull();
    expect(u["groundPalette"]?.value).toBeNull();
  });

  it("refuses bad weights, and weights on a tint without looks", () => {
    const applied = applyGroundTint(new THREE.MeshStandardMaterial(), looked());
    expect(() => applied.setLookWeights([1])).toThrow(RangeError);
    expect(() => applied.setLookWeights([1, Number.NaN])).toThrow(RangeError);
    expect(() => applied.setLookWeights([1, -0.5])).toThrow(RangeError);
    expect(() => applied.setNeutral(-1)).toThrow(RangeError);
    const fixed = applyGroundTint(new THREE.MeshStandardMaterial(), tint());
    expect(() => fixed.setLookWeights([1])).toThrow(RangeError);
    // The fixed tint's neutral is settable too.
    expect(() => fixed.setNeutral(0x445566)).not.toThrow();
  });
});

describe("a tint with a shore", () => {
  const water = GROUND_CLASS_NAMES.indexOf("water") + 1;
  const palette = Array.from({ length: GROUND_TINT_PALETTE_LENGTH }, (_, i) =>
    i === water ? 0x0000ff : 0x00ff00 + i,
  );
  const shored = (over: Partial<GroundTint> = {}): GroundTint =>
    tint({
      classes: Uint8Array.from([1, GROUND_SHORE_BASE + 2, water, water]),
      palette,
      hasShore: true,
      ...over,
    });
  const applied = (of: GroundTint) => {
    const material = new THREE.MeshStandardMaterial();
    const handle = applyGroundTint(material, of);
    const program = shader();
    material.onBeforeCompile(program, {} as THREE.WebGLRenderer);
    return { material, handle, program };
  };

  // WHY: the texel has to be land near the camera and water far away. The
  // colour says the one, the alpha the other, and the shader chooses.
  it("holds the land's colour and the water's mark in one texel", () => {
    const data = groundTintTexture(shored()).image.data as Uint8Array;
    expect([...data.subarray(4, 8)]).toEqual([0, 0xff, 2, 0]);
    expect([...data.subarray(8, 12)]).toEqual([0, 0, 0xff, 0]);
  });

  // WHY: with the marks ignored, the shore would be land from far away too and
  // every canal would lose two texels of its width.
  it("chooses by the distance in both modes", () => {
    for (const of of [shored(), shored({ lookPalettes: [palette] })]) {
      const { program } = applied(of);
      expect(program.fragmentShader).toContain("groundShoreNear()");
      expect(program.uniforms).toHaveProperty("groundShore");
    }
    const looks = applied(shored({ lookPalettes: [palette] })).program;
    expect(looks.fragmentShader).toContain(`c >= ${GROUND_SHORE_BASE}`);
  });

  // WHY: the paint is the only water until the surface is there, so it must
  // be whole until then, and again when the surface goes.
  it("is all water until a surface covers it", () => {
    const { handle, program } = applied(shored());
    const { value } = program.uniforms["groundShore"] as {
      value: THREE.Vector2;
    };
    expect(value.x).toBeGreaterThanOrEqual(value.y);
    handle.setShore({ fromM: 300, toM: 500 });
    expect([value.x, value.y]).toEqual([300, 500]);
    handle.setShore(undefined);
    expect(value.x).toBeGreaterThanOrEqual(value.y);
    expect(() => handle.setShore({ fromM: 5, toM: 5 })).toThrow(RangeError);
  });

  // WHY: a patch that lets far water mirror the sky must leave the shore alone
  // where it is drawn as land, and all of it where the paint is the only water.
  it("says where its water lies beyond the surface over it", () => {
    for (const of of [shored(), shored({ lookPalettes: [palette] })]) {
      const { fragmentShader } = applied(of).program;
      const at = fragmentShader.indexOf("float groundFarWater = ");
      expect(fragmentShader).toContain("#define GROUND_FAR_WATER");
      expect(at).toBeGreaterThan(fragmentShader.indexOf("float groundInside"));
      expect(fragmentShader.slice(at)).toMatch(
        /^float groundFarWater = groundShore\.x < groundShore\.y \? .*\(1\.0 - groundShoreNear\(\)\).* : 0\.0;/,
      );
    }
    // The sky's mirror is far brighter than the paint: over the paint's own
    // short fade it would end in a hard line on the open sea.
    expect(GROUND_FAR_WATER_FADE_M).toBeGreaterThan(20 * GROUND_TINT_FADE_M);
    expect(applied(shored()).program.fragmentShader).toContain(
      `* smoothstep(0.0, ${GROUND_FAR_WATER_FADE_M.toFixed(1)}, min(groundEdge.x, groundEdge.y)) * groundOn`,
    );
    expect(applied(tint()).program.fragmentShader).not.toContain(
      "GROUND_FAR_WATER",
    );
  });

  // WHY: the ground without marks must keep the very program it had.
  it("leaves the shader of a tint without a shore alone", () => {
    const { material, program } = applied(tint());
    expect(program.fragmentShader).not.toContain("groundShore");
    expect(material.customProgramCacheKey()).not.toContain("shore");
    expect(applied(shored()).material.customProgramCacheKey()).toContain(
      "shore",
    );
  });
});

describe("a tint with field parcels", () => {
  // Why this test matters: the parcel tones and boundaries are palette
  // entries past the classes; the renderer reads the palette's own length,
  // so the fixed texture must show each parcel byte in its tone colour and
  // the looks' palette row must be as wide as the palette (42 entries), or
  // the fields would draw as neutral ground.
  const centre = { lat: 47, lng: 8 };
  const d = 1 / 111_320;
  const field = {
    type: "way",
    id: 1,
    tags: { landuse: "farmland" },
    geometry: [
      [-80, -60],
      [80, -60],
      [80, 60],
      [-80, 60],
      [-80, -60],
    ].map(([x = 0, y = 0]) => ({
      lat: centre.lat + y * d,
      lng: centre.lng + (x * d) / Math.cos((47 * Math.PI) / 180),
    })),
  } as unknown as OsmFeature;
  const s = DEFAULT_CITY_COLOUR_SCHEME;
  const look = {
    ground: s.ground,
    landUse: s.landUse,
    fieldTones: s.fieldTones,
    meadowTones: s.meadowTones,
    fieldBoundary: s.fieldBoundary,
  };
  const built = buildGroundTint([field], {
    ...look,
    frame: enuFrameAt(centre),
    window: {
      south: centre.lat - 100 * d,
      north: centre.lat + 100 * d,
      west: centre.lng - (100 * d) / Math.cos((47 * Math.PI) / 180),
      east: centre.lng + (100 * d) / Math.cos((47 * Math.PI) / 180),
    },
    looks: [look],
  });

  it("expands parcel bytes to their tones and sizes the palette row", () => {
    const data = groundTintTexture(built).image.data as Uint8Array;
    let parcels = 0;
    built.classes.forEach((v, i) => {
      if (v <= 25) return;
      parcels++;
      const rgb = built.palette[v] ?? -1;
      expect([...data.subarray(i * 4, i * 4 + 3)]).toEqual([
        (rgb >> 16) & 0xff,
        (rgb >> 8) & 0xff,
        rgb & 0xff,
      ]);
    });
    expect(parcels).toBeGreaterThan(1000);
    const palette = groundPaletteTexture(built);
    expect(palette.image.width).toBe(GROUND_TINT_PALETTE_LENGTH);
    expect(GROUND_TINT_PALETTE_LENGTH).toBe(44);
  });
});
