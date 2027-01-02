/**
 * The land-use tint on a three.js ground material: a texture over the build
 * window and a fragment patch that multiplies the ground's diffuse colour by
 * the painted class colour, fading to the neutral ground over the last
 * `fadeM` metres of the window (a port of O2's `tintGround`).
 *
 * @see ground-tint.ts.md
 */

import * as THREE from "three";

import { MAX_CITY_LOOKS } from "../mesh/colour-scheme.js";
import {
  GROUND_CLASS_NAMES,
  GROUND_SHORE_BASE,
  type GroundTint,
} from "../mesh/ground-tint.js";
import {
  NATURAL_GROUND_VERTEX,
  NATURAL_GROUND_VERTEX_DECLARE,
  NATURAL_GROUND_VERTEX_PLACE,
  naturalGroundGlsl,
} from "./natural-ground/blend.js";
import {
  farGroundTexture,
  type NaturalGround,
} from "./natural-ground/natural-ground.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/** O2's fade to the plain ground at the window's edge, metres. */
export const GROUND_TINT_FADE_M = 40;

/**
 * Over how many metres from the window's edge the far water's mirror comes in.
 * A low sun's sky is far brighter than the paint, so the short fade above would
 * draw a hard line on the open sea.
 */
export const GROUND_FAR_WATER_FADE_M = 1500;

/** What `applyGroundTint` returns: the switch and the cleanup. */
export interface AppliedGroundTint {
  /** Turns the tint on or off without recompiling (a uniform). */
  setEnabled(on: boolean): void;
  /**
   * The mix of a tint built with looks: one weight per look, each finite and
   * >= 0 (they are not normalised: the caller passes weights summing to 1).
   * RangeError for a wrong count or value, and on a tint without looks.
   */
  setLookWeights(weights: readonly number[]): void;
  /**
   * The neutral the tint fades to at the window edge, and the one it is off
   * at, sRGB 0xRRGGBB. RangeError for anything else.
   */
  setNeutral(rgb: number): void;
  /**
   * Shows the shore of a tint built with one as land up to `fromM` from the
   * camera and as water from `toM` on; undefined, as at first, as water
   * everywhere. For a page that draws the exact water over it. Nothing on a
   * tint without a shore. RangeError unless 0 <= fromM < toM.
   */
  setShore(range: GroundShoreRange | undefined): void;
  /** Frees the textures and gives the material back its own shader and colour. */
  dispose(): void;
}

/** Distances from the camera, metres (`AppliedGroundTint.setShore`). */
export interface GroundShoreRange {
  readonly fromM: number;
  readonly toM: number;
}

/** Options of `applyGroundTint`. */
export interface ApplyGroundTintOptions {
  readonly fadeM?: number;
  readonly enabled?: boolean;
  /** Max anisotropy for the texture; the renderer's cap is a good value. */
  readonly anisotropy?: number;
  /**
   * Draws the classes as meadow, field, wood, rock and so on, in colours of
   * their own, in place of one colour each (`natural-ground/`). The tint is
   * drawn without its looks then. The caller holds and frees it.
   */
  readonly natural?: NaturalGround;
}

/** The raster's value of water: its place in the class names, after 0. */
const WATER_CLASS = GROUND_CLASS_NAMES.indexOf("water") + 1;

/**
 * The tint's texture: each texel the sRGB colour of its class, row 0 the
 * south edge (three's `flipY` is off for data textures, so row 0 is v = 0).
 * The alpha is 255 on land and 0 on water, as in the globe's imagery, for a
 * patch that keeps the water while the other classes fade.
 */
export function groundTintTexture(
  tint: GroundTint,
  anisotropy = 1,
): THREE.DataTexture {
  const { width, height, classes, palette } = tint;
  if (classes.length !== width * height) {
    throw new RangeError("ground tint classes do not match its size");
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < classes.length; i++) {
    const value = classes[i] ?? 0;
    // A SHORE TEXEL has the land's colour under the water's alpha.
    const isShore = value >= GROUND_SHORE_BASE;
    const cls = isShore ? value - GROUND_SHORE_BASE : value;
    const rgb = palette[cls] ?? palette[0] ?? 0;
    rgba[i * 4] = (rgb >> 16) & 0xff;
    rgba[i * 4 + 1] = (rgb >> 8) & 0xff;
    rgba[i * 4 + 2] = rgb & 0xff;
    rgba[i * 4 + 3] = isShore || cls === WATER_CLASS ? 0 : 255;
  }
  const texture = new THREE.DataTexture(rgba, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The class raster of a tint built with looks: one byte per texel, the class
 * index into a palette row. Sampled nearest and never mipmapped, since
 * filtering would blend class INDICES, not colours.
 */
export function groundClassTexture(tint: GroundTint): THREE.DataTexture {
  const { width, height, classes } = tint;
  if (classes.length !== width * height) {
    throw new RangeError("ground tint classes do not match its size");
  }
  const texture = new THREE.DataTexture(
    classes,
    width,
    height,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  nearestData(texture);
  // A row of an odd width is not 4-byte aligned.
  texture.unpackAlignment = 1;
  return texture;
}

/**
 * The MIXED palette of a tint built with looks: one linear RGBA float texel
 * per palette entry, a single row, holding look 0's palette until
 * `setLookWeights` writes a mix into it. Mixed on the CPU (a palette is a
 * few dozen entries) so the shader fetches one texel per class sample, which
 * is what lets it filter four of them by hand. RangeError without look
 * palettes, with more than `MAX_CITY_LOOKS`, or with rows of different
 * lengths.
 */
export function groundPaletteTexture(tint: GroundTint): THREE.DataTexture {
  const palettes = linearPalettes(checkedLookPalettes(tint));
  const width = (palettes[0]?.length ?? 0) / 4;
  const texture = new THREE.DataTexture(
    new Float32Array(width * 4),
    width,
    1,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  nearestData(texture);
  mixGroundPalette(texture, palettes, [1]);
  return texture;
}

/** Each look's palette as linear RGBA floats (alpha 1). */
function linearPalettes(
  palettes: readonly (readonly number[])[],
): Float32Array[] {
  const colour = new THREE.Color();
  return palettes.map((row) => {
    const out = new Float32Array(row.length * 4);
    row.forEach((rgb, i) => {
      colour.setHex(rgb, THREE.SRGBColorSpace);
      out.set([colour.r, colour.g, colour.b, 1], i * 4);
    });
    return out;
  });
}

/**
 * Writes `sum(weights[k] * palettes[k])` into the palette texture's data
 * (a missing weight is 0) and marks it for upload.
 */
function mixGroundPalette(
  texture: THREE.DataTexture,
  palettes: readonly Float32Array[],
  weights: readonly number[],
): void {
  const out = texture.image.data as Float32Array;
  out.fill(0);
  palettes.forEach((row, k) => {
    const w = weights[k] ?? 0;
    if (w === 0) return;
    for (let i = 0; i < out.length; i++)
      out[i] = (out[i] ?? 0) + w * (row[i] ?? 0);
  });
  texture.needsUpdate = true;
}

/** `tint.lookPalettes` when 1..MAX_CITY_LOOKS rows of one length. */
function checkedLookPalettes(tint: GroundTint): readonly (readonly number[])[] {
  const palettes = tint.lookPalettes;
  if (palettes === undefined || palettes.length === 0) {
    throw new RangeError("the ground tint has no look palettes");
  }
  if (palettes.length > MAX_CITY_LOOKS) {
    throw new RangeError(
      `the ground tint has ${palettes.length} look palettes, at most ${MAX_CITY_LOOKS}`,
    );
  }
  const width = palettes[0]?.length ?? 0;
  if (width === 0 || palettes.some((row) => row.length !== width)) {
    throw new RangeError(
      "the look palettes of the ground tint differ in length",
    );
  }
  return palettes;
}

/**
 * The textures `applyGroundTint` draws from: the RGBA tint without looks,
 * the class and palette textures with them.
 */
function tintTextures(
  tint: GroundTint,
  looks: number,
  { anisotropy, natural }: ApplyGroundTintOptions,
): {
  readonly tint?: THREE.DataTexture;
  readonly classes?: THREE.DataTexture;
  readonly palette?: THREE.DataTexture;
} {
  if (natural !== undefined) {
    return { tint: farGroundTexture(tint, tint.palette, anisotropy) };
  }
  return looks === 0
    ? { tint: groundTintTexture(tint, anisotropy) }
    : {
        classes: groundClassTexture(tint),
        palette: groundPaletteTexture(tint),
      };
}

function nearestData(texture: THREE.DataTexture): void {
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
}

/**
 * The looks mode's declarations: the two textures and the colour of one
 * class texel (clamped to the raster, as the fixed texture's clamp-to-edge
 * wrap; an index past the palette reads as the neutral 0) through the mixed,
 * linear palette.
 */
const looksDeclarations = (hasShore: boolean): string[] => [
  "uniform sampler2D groundClasses;",
  "uniform sampler2D groundPalette;",
  "int groundClassAt(ivec2 texel) {",
  "  ivec2 cells = textureSize(groundClasses, 0);",
  "  return int(texelFetch(groundClasses, clamp(texel, ivec2(0), cells - 1), 0).r * 255.0 + 0.5);",
  "}",
  "vec3 groundClassColour(ivec2 texel) {",
  "  int c = groundClassAt(texel);",
  ...(hasShore
    ? [
        `  if (c >= ${String(GROUND_SHORE_BASE)}) {`,
        `    vec3 land = texelFetch(groundPalette, ivec2(c - ${String(GROUND_SHORE_BASE)}, 0), 0).rgb;`,
        `    vec3 water = texelFetch(groundPalette, ivec2(${String(WATER_CLASS)}, 0), 0).rgb;`,
        "    return mix(water, land, groundShoreNear());",
        "  }",
      ]
    : []),
  "  if (c >= textureSize(groundPalette, 0).x) c = 0;",
  "  return texelFetch(groundPalette, ivec2(c, 0), 0).rgb;",
  "}",
  hasShore
    ? `float groundClassLand(ivec2 texel) { int c = groundClassAt(texel); return c == ${String(WATER_CLASS)} || c >= ${String(GROUND_SHORE_BASE)} ? 0.0 : 1.0; }`
    : `float groundClassLand(ivec2 texel) { return groundClassAt(texel) == ${String(WATER_CLASS)} ? 0.0 : 1.0; }`,
];

/** Whether the shore is land here: 1 near the camera, 0 where it is water. */
const SHORE_DECLARATIONS = [
  "uniform vec2 groundShore;",
  "float groundShoreNear() {",
  "  if (groundShore.x >= groundShore.y) return 0.0;",
  "  return 1.0 - smoothstep(groundShore.x, groundShore.y, length(vViewPosition));",
  "}",
];

/** No distance at which the shore is land. */
const NO_SHORE = [1, 0] as const;

/**
 * The looks mode's paint: BILINEAR BY HAND over the four class texels
 * around the sample, each mapped to its colour first, so a class edge blends
 * colours (as the fixed texture's linear filter does) and never indices.
 * Magnification matches the fixed tint; there are no mips, so far ground
 * aliases where the fixed tint averages (a renderer's anisotropy cannot apply
 * to a hand-filtered sample).
 */
const LOOKS_PAINT = [
  "vec2 groundAt = groundUv * vec2(textureSize(groundClasses, 0)) - 0.5;",
  "ivec2 groundCell = ivec2(floor(groundAt));",
  "vec2 groundFrac = groundAt - floor(groundAt);",
  "vec3 groundPaint = mix(",
  "  mix(groundClassColour(groundCell), groundClassColour(groundCell + ivec2(1, 0)), groundFrac.x),",
  "  mix(groundClassColour(groundCell + ivec2(0, 1)), groundClassColour(groundCell + ivec2(1, 1)), groundFrac.x),",
  "  groundFrac.y);",
  "float groundLand = mix(",
  "  mix(groundClassLand(groundCell), groundClassLand(groundCell + ivec2(1, 0)), groundFrac.x),",
  "  mix(groundClassLand(groundCell + ivec2(0, 1)), groundClassLand(groundCell + ivec2(1, 1)), groundFrac.x),",
  "  groundFrac.y);",
];

/**
 * `weights` when it holds one finite weight >= 0 per look; RangeError
 * otherwise, and for a tint without looks (`looks` 0).
 */
function checkedLookWeights(weights: unknown, looks: number): number[] {
  if (looks === 0) {
    throw new RangeError("the ground tint was built without looks");
  }
  if (!Array.isArray(weights) || weights.length !== looks) {
    throw new RangeError(`setLookWeights needs ${looks} weights`);
  }
  return weights.map((w: unknown) => {
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) {
      throw new RangeError(
        `look weights must be finite and >= 0, got ${String(w)}`,
      );
    }
    return w;
  });
}

/** The tint uniforms of one material (see `tintUniformsOf`). */
interface TintUniforms {
  readonly groundTint: { value: THREE.Texture | null };
  readonly groundClasses: { value: THREE.Texture | null };
  readonly groundPalette: { value: THREE.Texture | null };
  readonly groundOrigin: { value: THREE.Vector2 };
  readonly groundSize: { value: THREE.Vector2 };
  readonly groundNeutral: { value: THREE.Vector3 };
  readonly groundFade: { value: number };
  readonly groundOn: { value: number };
  readonly groundShore: { value: THREE.Vector2 };
  readonly groundTintWater: { value: THREE.Vector3 };
  /** The application whose values these are; an older handle is inert. */
  owner: object | undefined;
}

/**
 * ONE SET OF UNIFORM OBJECTS PER MATERIAL, reused by every application.
 * three.js runs `onBeforeCompile` only when the material has no program for
 * its cache key yet, and then keeps binding the uniforms of THAT compile. A
 * rebuild disposes one tint and applies the next under the same key, so the
 * program compiled for the first tint is reused; fresh uniform objects per
 * application would leave it sampling the first, freed texture.
 */
const tintUniformsOf = new WeakMap<THREE.Material, TintUniforms>();

function uniformsFor(material: THREE.Material): TintUniforms {
  let uniforms = tintUniformsOf.get(material);
  if (uniforms === undefined) {
    uniforms = {
      groundTint: { value: null },
      groundClasses: { value: null },
      groundPalette: { value: null },
      groundOrigin: { value: new THREE.Vector2() },
      groundSize: { value: new THREE.Vector2() },
      groundNeutral: { value: new THREE.Vector3() },
      groundFade: { value: GROUND_TINT_FADE_M },
      groundOn: { value: 1 },
      groundShore: { value: new THREE.Vector2() },
      groundTintWater: { value: new THREE.Vector3() },
      owner: undefined,
    };
    tintUniformsOf.set(material, uniforms);
  }
  return uniforms;
}

/** Points a material's tint uniforms at one tint's textures and window. */
function pointUniformsAt(
  uniforms: TintUniforms,
  tint: GroundTint,
  textures: ReturnType<typeof tintTextures>,
  fadeM: number,
): void {
  const neutral = new THREE.Color(tint.palette[0] ?? 0);
  uniforms.groundTint.value = textures.tint ?? null;
  uniforms.groundClasses.value = textures.classes ?? null;
  uniforms.groundPalette.value = textures.palette ?? null;
  uniforms.groundOrigin.value.set(tint.originX, tint.originY);
  uniforms.groundSize.value.set(
    tint.width * tint.texelM,
    tint.height * tint.texelM,
  );
  uniforms.groundNeutral.value.set(neutral.r, neutral.g, neutral.b);
  uniforms.groundFade.value = Math.max(0.01, fadeM);
  uniforms.groundShore.value.set(...NO_SHORE);
  const water = new THREE.Color(tint.palette[WATER_CLASS] ?? 0);
  uniforms.groundTintWater.value.set(water.r, water.g, water.b);
}

/** What a natural ground adds to the patch. */
interface NaturalJoin {
  readonly vertex: readonly (readonly [anchor: string, code: string])[];
  readonly declare: readonly string[];
  readonly paint: readonly string[];
  /** The weight of the paint over the neutral ground. */
  readonly weight: string;
  readonly key: string;
}

const NO_JOIN: NaturalJoin = {
  vertex: [],
  declare: [],
  paint: [],
  weight: "groundInside",
  key: "",
};

const naturalJoin = (hasShore: boolean): NaturalJoin => ({
  vertex: [
    ["#include <common>", NATURAL_GROUND_VERTEX_DECLARE],
    ["#include <defaultnormal_vertex>", NATURAL_GROUND_VERTEX],
    ["#include <begin_vertex>", NATURAL_GROUND_VERTEX_PLACE],
  ],
  declare: ["#define GROUND_NATURAL", naturalGroundGlsl(hasShore)],
  paint: ["groundNatural(groundPaint, groundLand, groundUv, groundEnu);"],
  // It goes on past the raster, as land without land use.
  weight: "groundOn",
  key: "-natural",
});

/** The tint in the colours of the natural ground, which has no looks. */
function naturalTint(tint: GroundTint, natural: NaturalGround): GroundTint {
  const { lookPalettes: _looks, ...rest } = tint;
  return { ...rest, palette: natural.palette(tint) };
}

/**
 * Patches `material` (a lit three material whose world xz plane is east and
 * minus north, the render convention) to draw `tint`. Sets the material's
 * colour to white: the neutral ground comes from the tint's palette, so the
 * ground has one colour owner. Chains an existing `onBeforeCompile`.
 *
 * A tint built with looks (`lookPalettes`) is drawn from the class raster
 * and a palette row `setLookWeights` mixes (look 0 alone until then), so the
 * land use cross-fades by rewriting a few dozen texels, never the raster.
 *
 * A later patch can weigh the paint anew after `<color_fragment>`: the
 * define `GROUND_TINT` says it is there, `groundPaint` holds its linear
 * colour and `groundLand` is 1 on land and 0 on water. With a shore that is set
 * the define `GROUND_FAR_WATER` says that `groundFarWater` is there: 1 on the
 * water beyond the shore's range, 0 near the camera, on land and at the
 * window's edge ({@link GROUND_FAR_WATER_FADE_M}).
 */
export function applyGroundTint(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  built: GroundTint,
  options: ApplyGroundTintOptions = {},
): AppliedGroundTint {
  const { natural } = options;
  const tint = natural === undefined ? built : naturalTint(built, natural);
  const fadeM = options.fadeM ?? GROUND_TINT_FADE_M;
  if (!(fadeM >= 0) || !Number.isFinite(fadeM)) {
    throw new RangeError(`fadeM must be a finite number >= 0, got ${fadeM}`);
  }
  const looks = tint.lookPalettes === undefined ? 0 : tint.lookPalettes.length;
  const textures = tintTextures(tint, looks, options);
  natural?.show(tint, tint.palette);
  const palettes = linearPalettes(tint.lookPalettes ?? []);
  const previousColour = material.color.clone();
  const uniforms = uniformsFor(material);
  const hasShore = tint.hasShore === true;
  const join = natural === undefined ? NO_JOIN : naturalJoin(hasShore);
  const handle = {};
  uniforms.owner = handle;
  pointUniformsAt(uniforms, tint, textures, fadeM);
  const live = (): boolean => uniforms.owner === handle;
  // THE ORIGINALS ARE KEPT, called with the material as `this`, so dispose
  // restores exactly them: a bound copy would leave one more wrapper behind
  // on every rebuild.
  // eslint-disable-next-line @typescript-eslint/unbound-method -- kept unbound on purpose and always called with `.call(material, ...)`.
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      groundTint: uniforms.groundTint,
      groundClasses: uniforms.groundClasses,
      groundPalette: uniforms.groundPalette,
      groundOrigin: uniforms.groundOrigin,
      groundSize: uniforms.groundSize,
      groundNeutral: uniforms.groundNeutral,
      groundFade: uniforms.groundFade,
      groundOn: uniforms.groundOn,
      ...(hasShore
        ? {
            groundShore: uniforms.groundShore,
            groundTintWater: uniforms.groundTintWater,
          }
        : {}),
      ...natural?.uniforms,
    });
    const inVertex = "ground tint: the vertex shader";
    const inFragment = "ground tint: the fragment shader";
    for (const [anchor, code] of join.vertex) {
      shader.vertexShader = insertAfterAnchor(
        shader.vertexShader,
        anchor,
        code,
        inVertex,
      );
    }
    shader.vertexShader = insertAfterAnchor(
      insertAfterAnchor(
        shader.vertexShader,
        "#include <common>",
        "\nvarying vec2 vGroundXZ;",
        inVertex,
      ),
      "#include <begin_vertex>",
      "\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;",
      inVertex,
    );
    shader.fragmentShader = insertAfterAnchor(
      insertAfterAnchor(
        shader.fragmentShader,
        "#include <common>",
        [
          "",
          "#define GROUND_TINT",
          "varying vec2 vGroundXZ;",
          ...(hasShore ? SHORE_DECLARATIONS : []),
          ...(looks === 0
            ? [
                "uniform sampler2D groundTint;",
                ...(hasShore ? ["uniform vec3 groundTintWater;"] : []),
              ]
            : looksDeclarations(hasShore)),
          "uniform vec2 groundOrigin;",
          "uniform vec2 groundSize;",
          "uniform vec3 groundNeutral;",
          "uniform float groundFade;",
          "uniform float groundOn;",
          ...join.declare,
        ].join("\n"),
        inFragment,
      ),
      "#include <map_fragment>",
      [
        "",
        "vec2 groundEnu = vec2(vGroundXZ.x, -vGroundXZ.y);",
        "vec2 groundUv = (groundEnu - groundOrigin) / groundSize;",
        ...(looks === 0
          ? [
              "vec4 groundSample = texture2D(groundTint, groundUv);",
              hasShore
                ? "vec3 groundPaint = mix(groundSample.rgb, groundTintWater, (1.0 - groundSample.a) * (1.0 - groundShoreNear()));"
                : "vec3 groundPaint = groundSample.rgb;",
              "float groundLand = groundSample.a;",
            ]
          : LOOKS_PAINT),
        ...join.paint,
        "vec2 groundEdge = min(groundEnu - groundOrigin, groundOrigin + groundSize - groundEnu);",
        "float groundInside = smoothstep(0.0, groundFade, min(groundEdge.x, groundEdge.y)) * groundOn;",
        ...(hasShore
          ? [
              "#define GROUND_FAR_WATER",
              `float groundFarWater = groundShore.x < groundShore.y ? (1.0 - groundLand) * (1.0 - groundShoreNear()) * smoothstep(0.0, ${GROUND_FAR_WATER_FADE_M.toFixed(1)}, min(groundEdge.x, groundEdge.y)) * groundOn : 0.0;`,
            ]
          : []),
        `diffuseColor.rgb *= mix(groundNeutral, groundPaint, ${join.weight});`,
      ].join("\n"),
      inFragment,
    );
  };
  // eslint-disable-next-line @typescript-eslint/unbound-method -- as `previous` above.
  const previousKey = material.customProgramCacheKey;
  material.customProgramCacheKey = () =>
    `${previousKey.call(material)}|${looks === 0 ? "ground-tint" : "ground-tint-looks"}${hasShore ? "-shore" : ""}${join.key}`;
  // Off (groundOn 0) the patch multiplies by the neutral everywhere, which
  // is exactly the plain ground, so the material stays white in both states.
  const setEnabled = (on: boolean): void => {
    if (live()) uniforms.groundOn.value = on ? 1 : 0;
  };
  setEnabled(options.enabled !== false);
  const setLookWeights = (weights: readonly number[]): void => {
    const checked = checkedLookWeights(weights, looks);
    if (live() && textures.palette !== undefined) {
      mixGroundPalette(textures.palette, palettes, checked);
    }
  };
  const setNeutral = (rgb: number): void => {
    if (!Number.isInteger(rgb) || rgb < 0 || rgb > 0xffffff) {
      throw new RangeError(`the neutral must be an sRGB 0xRRGGBB, got ${rgb}`);
    }
    if (live()) {
      const c = new THREE.Color(rgb);
      uniforms.groundNeutral.value.set(c.r, c.g, c.b);
    }
  };
  material.color.set(0xffffff);
  material.needsUpdate = true;
  return {
    setEnabled,
    setLookWeights,
    setNeutral,
    setShore(range) {
      if (
        range !== undefined &&
        !(range.fromM >= 0 && range.toM > range.fromM)
      ) {
        throw new RangeError("the shore needs 0 <= fromM < toM");
      }
      if (!live()) return;
      const [from, to] =
        range === undefined ? NO_SHORE : [range.fromM, range.toM];
      uniforms.groundShore.value.set(from, to);
    },
    dispose() {
      textures.tint?.dispose();
      textures.classes?.dispose();
      textures.palette?.dispose();
      if (!live()) return;
      natural?.clear();
      uniforms.owner = undefined;
      uniforms.groundTint.value = null;
      uniforms.groundClasses.value = null;
      uniforms.groundPalette.value = null;
      material.onBeforeCompile = previous;
      material.customProgramCacheKey = previousKey;
      material.color.copy(previousColour);
      material.needsUpdate = true;
    },
  };
}
