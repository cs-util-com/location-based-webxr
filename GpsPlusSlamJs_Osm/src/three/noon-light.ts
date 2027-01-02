/**
 * A calmer light for the high sun. A sun near the top of the sky lights every
 * slope and wall alike, so a low-poly landscape looks flat and its light
 * colours bright to the point of white. Here the light comes from lower than
 * the sun stands, hollows are darker and ridges lighter, loud greens are
 * calmer, and the light is a little warm against a cool shade.
 *
 * Pure sums and two shader patches: no texture, no light and no pass over the
 * picture. At share 0 all of it is the identity.
 *
 * @see noon-light.ts.md
 */
import * as THREE from "three";

import { insertAfterAnchor } from "./shader-anchor.js";

const { clamp, smoothstep } = THREE.MathUtils;
const DEG = Math.PI / 180;

/** The values all of it goes by; each one's reason is in the sidecar. */
export const NOON_LIGHT = Object.freeze({
  /** From this height of the sun on, degrees, the light stays behind it. */
  lowerFromDeg: 30,
  /** The light comes no more than this much higher, degrees. */
  lowerBandDeg: 12,
  /** From here to the zenith the light goes back to the sun's own height. */
  zenithFromDeg: 80,
  /**
   * The heights of the sun over which everything else comes in, degrees. Nine
   * in a summer morning has 46: fronts in the shade may not get darker then.
   */
  shareFromDeg: 35,
  shareFullDeg: 55,
  /** How much of a noon brightening is taken away. */
  lessGain: 0.4,
  /** How much darker a hollow is, and how much lighter a ridge. */
  hollow: 0.2,
  ridge: 0.1,
  /** How far a loud green goes to its calm one. */
  calm: 0.7,
  /** The factors on the sun's and the shade's colour, linear. */
  warm: Object.freeze([1.05, 1.005, 0.94] as const),
  cool: Object.freeze([0.95, 0.99, 1.07] as const),
});

/** The name of the attribute with the ground's hollows (`groundHollows`). */
export const GROUND_HOLLOW_ATTRIBUTE = "groundHollow";

interface Direction {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * How much of the noon look a sun at this height gets, 0 to 1.
 *
 * @throws RangeError for a height that is not finite.
 */
export function noonShareAt(elevationRad: number): number {
  if (!Number.isFinite(elevationRad)) {
    throw new RangeError(`sun elevation must be finite, got ${elevationRad}`);
  }
  const { shareFromDeg, shareFullDeg } = NOON_LIGHT;
  return smoothstep(elevationRad / DEG, shareFromDeg, shareFullDeg);
}

/** The height the light comes from with the sun at this one, both degrees. */
export function noonLightDeg(sunDeg: number): number {
  const { lowerFromDeg, lowerBandDeg, zenithFromDeg } = NOON_LIGHT;
  if (sunDeg <= lowerFromDeg) return sunDeg;
  const low =
    lowerFromDeg +
    lowerBandDeg * (1 - Math.exp((lowerFromDeg - sunDeg) / lowerBandDeg));
  // A sun that passes the zenith changes its side of the sky within minutes.
  // A light held low would swing round with it, and all the shadows too.
  const back = smoothstep(sunDeg, zenithFromDeg, 90);
  return low + (sunDeg - low) * back;
}

/**
 * The unit vector toward the light for a sun in the unit direction `sun`, y
 * up: the same side of the sky, lower by `weight` (0 to 1) of the way.
 */
export function noonLightDirection(
  sun: Direction,
  weight: number,
): THREE.Vector3 {
  const out = new THREE.Vector3(sun.x, sun.y, sun.z);
  const flat = Math.hypot(sun.x, sun.z);
  const sunDeg = Math.atan2(sun.y, flat) / DEG;
  const lower = (sunDeg - noonLightDeg(sunDeg)) * clamp(weight, 0, 1);
  if (!(lower > 0) || flat === 0) return out;
  const to = (sunDeg - lower) * DEG;
  const side = Math.cos(to) / flat;
  return out.set(sun.x * side, Math.sin(to), sun.z * side);
}

/**
 * How much stronger the lower light has to be (a factor, 1 for none): light
 * that falls flatter gives level ground less, and half of that comes back.
 * The whole of it would make the walls it meets too bright.
 */
export function noonLightStrength(
  elevationRad: number,
  weight: number,
): number {
  const sun = Math.sin(elevationRad);
  const light = Math.sin(noonLightDeg(elevationRad / DEG) * DEG);
  return light > 0 && sun > light
    ? 1 + (Math.sqrt(sun / light) - 1) * clamp(weight, 0, 1)
    : 1;
}

/** A noon brightening (a factor, 1 for none) with less of it at `share`. */
export function noonGain(gain: number, share: number): number {
  return 1 + (gain - 1) * (1 - NOON_LIGHT.lessGain * share);
}

/** Warms the sun's colour and cools the shade's, in place. */
export function tintNoonLight(
  sun: THREE.Color,
  shade: THREE.Color | undefined,
  share: number,
): void {
  tintBy(sun, NOON_LIGHT.warm, share);
  if (shade !== undefined) tintBy(shade, NOON_LIGHT.cool, share);
}

function tintBy(
  colour: THREE.Color,
  factor: readonly [number, number, number],
  share: number,
): void {
  const [r, g, b] = factor.map((f) => 1 + (f - 1) * share);
  colour.setRGB(
    colour.r * r!,
    colour.g * g!,
    colour.b * b!,
    THREE.ColorManagement.workingColorSpace,
  );
}

/** A loud green keeps this much of its chroma, and steps toward olive. */
const KEPT_CHROMA = 0.66;
const OLIVE = [1.04, 0.97, 0.95] as const;
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * The calmer green of a linear colour, in place; other hues stay. `amount` 0
 * to 1. It works on square roots, near what the eye sees, and a colour twice
 * as bright comes out twice as bright, so light and shade do not change it.
 */
export function calmGreen(colour: THREE.Vector3, amount: number): void {
  const { x: r, y: g, z: b } = colour;
  if (!(g > 0)) return;
  const loud = amount * clamp(4 * (1 - Math.sqrt(Math.max(0, r, b) / g)), 0, 1);
  const root = [r, g, b].map((c) => Math.sqrt(Math.max(0, c)));
  const grey = root.reduce((sum, c, i) => sum + c * LUMA[i]!, 0);
  const [x, y, z] = root.map((c, i) => {
    const calm = (grey + (c - grey) * KEPT_CHROMA) * OLIVE[i]!;
    return (c + (calm - c) * loud) ** 2;
  });
  colour.set(x!, y!, z!);
}

const vec3 = (v: readonly number[]) =>
  `vec3( ${v.map((n) => n.toFixed(4)).join(", ")} )`;

/** `calmGreen` in the shader. */
const CALM_GREEN_GLSL = `
uniform float uNoonCalm;
vec3 noonCalmGreen( vec3 c ) {
  float loud = uNoonCalm * clamp( 4.0 * ( 1.0 - sqrt( max( c.r, c.b ) / max( c.g, 1e-6 ) ) ), 0.0, 1.0 );
  vec3 root = sqrt( max( c, vec3( 0.0 ) ) );
  vec3 calm = mix( vec3( dot( root, ${vec3(LUMA)} ) ), root, ${KEPT_CHROMA.toFixed(4)} ) * ${vec3(OLIVE)};
  root = mix( root, calm, loud );
  return root * root;
}`;

/** What the patches read; one object for all materials. */
export interface NoonUniforms {
  /** How far loud greens are calmed, 0 to 1. */
  readonly uNoonCalm: { value: number };
  /** How much of the hollows' shade is drawn, 0 to 1. */
  readonly uNoonHollow: { value: number };
}

export function createNoonUniforms(): NoonUniforms {
  return { uNoonCalm: { value: 0 }, uNoonHollow: { value: 0 } };
}

/** The parts of a shader a patch changes. */
type Shader = Pick<
  THREE.WebGLProgramParametersWithUniforms,
  "uniforms" | "vertexShader" | "fragmentShader"
>;

/**
 * Calms the greens of a lit material, whatever painted them. An Error when
 * three.js has renamed a chunk it goes by.
 */
export function patchNoonGreens(shader: Shader, uniforms: NoonUniforms): void {
  shader.uniforms["uNoonCalm"] = uniforms.uNoonCalm;
  addFragment(
    shader,
    CALM_GREEN_GLSL,
    "\ndiffuseColor.rgb = noonCalmGreen( diffuseColor.rgb );",
  );
}

/**
 * The same for the ground, with the shade of its hollows. A geometry without
 * the attribute has none: WebGL reads 0 for it.
 */
export function patchNoonGround(shader: Shader, uniforms: NoonUniforms): void {
  shader.uniforms["uNoonHollow"] = uniforms.uNoonHollow;
  const where = "noon light: the vertex shader";
  shader.vertexShader = insertAfterAnchor(
    insertAfterAnchor(
      shader.vertexShader,
      "#include <common>",
      `\nattribute float ${GROUND_HOLLOW_ATTRIBUTE};\nvarying float vNoonHollow;`,
      where,
    ),
    "#include <begin_vertex>",
    `\nvNoonHollow = ${GROUND_HOLLOW_ATTRIBUTE};`,
    where,
  );
  const { hollow, ridge } = NOON_LIGHT;
  addFragment(
    shader,
    "\nuniform float uNoonHollow;\nvarying float vNoonHollow;",
    `\ndiffuseColor.rgb *= 1.0 - uNoonHollow * vNoonHollow * ( vNoonHollow > 0.0 ? ${hollow.toFixed(4)} : ${ridge.toFixed(4)} );`,
  );
  patchNoonGreens(shader, uniforms);
}

/** After every patch of the colour: those sit at `color_fragment`. */
function addFragment(shader: Shader, declare: string, code: string): void {
  const where = "noon light: the fragment shader";
  shader.fragmentShader = insertAfterAnchor(
    insertAfterAnchor(
      shader.fragmentShader,
      "#include <common>",
      declare,
      where,
    ),
    "#include <alphatest_fragment>",
    code,
    where,
  );
}
