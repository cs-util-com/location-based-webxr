/**
 * The soft light of the marched clouds: the light scattered many times inside
 * a cloud, shaded by the clouds that stand toward the sun.
 *
 * WHY: the column's own light (`cloud-slab.ts`) is a flat top's, so it falls
 * with the sun's height, and each column is lit through itself alone. At a low
 * sun that drew a dull grey field without a sunny and a shaded side. Here
 *
 * - the light fades slowly with the depth of cloud in its way,
 *   1 / (1 + rate x depth), since light scattered many times gets far, plus a
 *   small forward lobe that goes fast;
 * - the depth counts the neighbours: a few columns on the way to the sun, read
 *   once where a view ray enters a cloud, not at every step;
 * - hollows between the billows are darker than their crowns, by one more
 *   read of the smoothed field.
 *
 * Two drawers use it on the same clouds and are mixed over a band of heights
 * (the slab, and a spherical shell of the globe), so the formulas, constants
 * and reads are here once. A drawer brings its own column: `atmSoftColumn` in
 * GLSL, a function in the TypeScript twins. It takes the lit point's cover for
 * all of them: the columns lie within a few km, where a cloud map hardly
 * changes, and reading it again made up half of the light's cost.
 *
 * @see cloud-soft-light.ts.md
 */

import { glslFloat } from '../../utils/glsl-float.js';
import { smoothstep } from '../../utils/smoothstep.js';
import { CLOUD_COLUMN } from './cloud-column.js';

/** The soft light's constants, chosen by eye at a low and a high sun. */
export const CLOUD_SOFT_LIGHT = {
  /** Columns read toward the sun, per entry into a cloud. */
  sunReads: 3,
  /** Entries into a cloud a ray lights anew; later ones keep the last. */
  entries: 2,
  /** The farthest column toward the sun (km): a sun at the horizon. */
  maxReachKm: 12,
  /** How fast the forward lobe goes with the depth in the way. */
  directRate: 0.25,
  /** How slowly the even light does: 1 / (1 + rate x depth). */
  slowRate: 0.12,
  /** The even light's share of a white surface facing the sun. */
  even: 0.8,
  /** The forward lobe's share, its asymmetry and the cap on its phase. */
  lobe: 0.15,
  lobeG: 0.6,
  lobeCap: 4,
  /** What a hollow takes from the sun's light, and from the sky's. */
  hollow: 0.45,
  skyHollow: 0.5,
  /** The hollow of a column as high as the cloud around it. */
  hollowRest: 0.35,
  /** The height difference (m) over which a hollow counts whole. */
  hollowM: 160,
  /** The footprint (km) that smooths the cloud around a column. */
  hollowFootprintKm: 6,
  /** The sky's light on an underside, of the same on a top. */
  skyUnder: 0.7,
  /** The least height of the sun (sine) for the way through a column. */
  ownMuFloor: 0.2,
  /** The sun's height (sine) over which its light comes in. */
  sunFrom: -0.02,
  sunTo: 0.06,
  /** The fill's colour (`cloudSoftFill`), a soft blue of luminance 1. */
  fillTint: [0.92, 0.99, 1.33],
} as const;

const L = CLOUD_SOFT_LIGHT;

function requireDepth(depth: number): void {
  if (!(depth >= 0)) {
    throw new RangeError(`the depth must be >= 0, got ${depth}`);
  }
}

/** Henyey and Greenstein's phase function, 1 for even scattering. */
const phase = (cosToSun: number, g: number): number =>
  (1 - g * g) / Math.max(1 + g * g - 2 * g * cosToSun, 1e-3) ** 1.5;

/**
 * The sun's light leaving a cloud toward the eye, as a share of the light of
 * a white surface facing the sun: a forward lobe that goes fast with the
 * `depth` in the way and an even part that goes slowly, less in a `hollow` (0
 * a crown, 1 a deep hollow). `cosToSun` is the cosine between the view ray and
 * the sun. GLSL twin: `atmSoftScatter`.
 *
 * @throws RangeError for a depth, a cosine or a hollow out of range.
 */
export function cloudSoftScatter(
  depth: number,
  cosToSun: number,
  hollow: number
): number {
  requireDepth(depth);
  if (!(cosToSun >= -1 && cosToSun <= 1)) {
    throw new RangeError(`the cosine must be in -1..1, got ${cosToSun}`);
  }
  if (!(hollow >= 0 && hollow <= 1)) {
    throw new RangeError(`the hollow must be in 0..1, got ${hollow}`);
  }
  const lobe =
    Math.min(phase(cosToSun, L.lobeG), L.lobeCap) *
    Math.exp(-L.directRate * depth);
  const even = L.even / (1 + L.slowRate * depth);
  return (L.lobe * lobe + even) * (1 - L.hollow * hollow);
}

/**
 * How much of the sun's light the clouds get at a sun of height `sunY` (its
 * sine): whole from a few degrees up, none below the horizon. GLSL twin:
 * `atmSoftSunShare`.
 */
export function cloudSoftSunShare(sunY: number): number {
  return smoothstep(L.sunFrom, L.sunTo, sunY);
}

/**
 * One column on the way to the sun, `alongM` metres from the lit point: its
 * top before the clamp (`rawM`) and the sun's ray's height there, both over
 * the deck's base.
 */
export type CloudSoftColumn = (
  alongM: number,
  footprintKm: number
) => { readonly rawM: number; readonly sunHeightM: number };

/**
 * The cloud between a point and the sun, as an optical depth: `sunReads`
 * columns at growing distances, each counted where it stands higher than the
 * sun's ray, as far as the ray stays in the deck. `thickness` scales the deck
 * and thins its density by as much. GLSL twin: `atmSoftSunDepth`.
 */
export function cloudSoftSunDepth(
  column: CloudSoftColumn,
  at: {
    /** The lit point's height over the deck's base (m). */
    readonly heightM: number;
    readonly sunY: number;
    readonly thickness?: number;
    /** The view's footprint at the point (km; the reads' at least). */
    readonly footprintKm?: number;
  }
): number {
  const { heightM, sunY, thickness = 1, footprintKm = 0 } = at;
  const deckM = (CLOUD_COLUMN.topM - CLOUD_COLUMN.baseM) * thickness;
  const reachKm = Math.min(
    Math.max((deckM - heightM) * 0.001, 0.05) / Math.max(sunY, 0.02),
    L.maxReachKm
  );
  let depth = 0;
  let from = 0;
  for (let i = 0; i < L.sunReads; i++) {
    const share = (i + 1) / L.sunReads;
    const to = reachKm * share * share;
    const { rawM, sunHeightM } = column(
      500 * (from + to),
      Math.max(footprintKm, 0.4 * (to - from))
    );
    const inside = Math.min(
      Math.max(
        (Math.min(rawM, deckM) - sunHeightM) /
          (CLOUD_COLUMN.baseSoftM * thickness),
        0
      ),
      1
    );
    depth +=
      (CLOUD_COLUMN.extinctionPerM / thickness) * inside * (to - from) * 1000;
    from = to;
  }
  return depth;
}

/**
 * How deep a column of top `rawM` stands under the smoothed top of the cloud
 * around it, `aroundM`: 0 a crown, 1 a deep hollow. GLSL twin: the end of
 * `atmSoftHollow`.
 */
export function cloudSoftHollow(rawM: number, aroundM: number): number {
  return Math.min(Math.max(L.hollowRest + (aroundM - rawM) / L.hollowM, 0), 1);
}

const luminance = (c: readonly [number, number, number]): number =>
  0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/**
 * The sky's light raised to a luminance of at least `least`, in a soft blue. A
 * scene that lights its ground at dusk by more than the real sky gives (so it
 * can be seen) hands the clouds the same here, or they are dark holes over it.
 * GLSL twin: `atmSoftFill`.
 *
 * @throws RangeError for a `least` that is not >= 0.
 */
export function cloudSoftFill(
  sky: readonly [number, number, number],
  least: number
): [number, number, number] {
  if (!(least >= 0)) {
    throw new RangeError(`the fill must be >= 0, got ${least}`);
  }
  const more = Math.max(0, least - luminance(sky));
  const [r, g, b] = L.fillTint;
  return [sky[0] + more * r, sky[1] + more * g, sky[2] + more * b];
}

/** A column's light: of its sunlit top and of its underside, [r, g, b]. */
interface CloudSoftLit {
  readonly over: readonly [number, number, number];
  readonly under: readonly [number, number, number];
}

/**
 * The light of a sunlit top and of an underside, for the sun's radiance
 * there (`sun`, its share taken) and the zenith's ambient (`sky`): the top
 * behind the depth toward the sun (`side`), the underside also behind its own
 * `column` (its optical depth straight down). GLSL twin: `atmSoftLit`.
 */
export function cloudSoftLit(input: {
  readonly sun: readonly [number, number, number];
  readonly sky: readonly [number, number, number];
  readonly side: number;
  readonly column: number;
  readonly sunY: number;
  readonly cosToSun: number;
  readonly hollow: number;
}): CloudSoftLit {
  const { sun, sky, side, column, sunY, cosToSun, hollow } = input;
  const own = column / Math.max(sunY, L.ownMuFloor);
  const top = cloudSoftScatter(side, cosToSun, hollow) / Math.PI;
  const foot = cloudSoftScatter(side + own, cosToSun, hollow) / Math.PI;
  const ambient = 1 - L.skyHollow * hollow;
  const mix = (k: number, skyShare: number): [number, number, number] => [
    sun[0] * k + sky[0] * skyShare,
    sun[1] * k + sky[1] * skyShare,
    sun[2] * k + sky[2] * skyShare,
  ];
  return { over: mix(top, ambient), under: mix(foot, L.skyUnder * ambient) };
}

/**
 * The chunk. Its drawer defines `atmSoftColumn` after it: the column `alongKm`
 * from the point `p` (the drawer's own frame) along the unit vector `dir`, at
 * the cover's `threshold` of the lit point: its top before the clamp and the
 * ray's height there (m over the deck's base).
 * No uniform and no texture of its own.
 */
export const CLOUD_SOFT_LIGHT_GLSL = /* glsl */ `
#ifndef ATM_CLOUD_SOFT_LIGHT_GLSL
#define ATM_CLOUD_SOFT_LIGHT_GLSL
void atmSoftColumn(vec3 p, vec3 dir, float alongKm, float footprintKm, float threshold, out float raw, out float height);
const int ATM_SOFT_ENTRIES = ${L.entries};

float atmSoftPhase(float cosToSun, float g) {
  return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cosToSun, 1e-3), 1.5);
}

// Twin of cloudSoftScatter.
float atmSoftScatter(float depth, float cosToSun, float hollow) {
  float lobe = min(atmSoftPhase(cosToSun, ${glslFloat(L.lobeG)}), ${glslFloat(L.lobeCap)}) * exp(-${glslFloat(L.directRate)} * depth);
  float even = ${glslFloat(L.even)} / (1.0 + ${glslFloat(L.slowRate)} * depth);
  return (${glslFloat(L.lobe)} * lobe + even) * (1.0 - ${glslFloat(L.hollow)} * hollow);
}

// Twin of cloudSoftSunShare.
float atmSoftSunShare(float sunY) {
  return smoothstep(${glslFloat(L.sunFrom)}, ${glslFloat(L.sunTo)}, sunY);
}

// Twin of cloudSoftFill.
vec3 atmSoftFill(vec3 sky, float least) {
  return sky + max(0.0, least - dot(sky, vec3(0.2126, 0.7152, 0.0722))) * vec3(${L.fillTint.map(glslFloat).join(', ')});
}

// Twin of cloudSoftSunDepth: from p, h metres up in the deck.
float atmSoftSunDepth(vec3 p, vec3 sun, float h, float sunY, float deckM, float thickness, float footprintKm, float threshold) {
  float reach = min(max((deckM - h) * 0.001, 0.05) / max(sunY, 0.02), ${glslFloat(L.maxReachKm)});
  float depth = 0.0;
  float from = 0.0;
  for (int i = 0; i < ${L.sunReads}; i++) {
    float share = float(i + 1) / ${glslFloat(L.sunReads)};
    float to = reach * share * share;
    float raw;
    float height;
    atmSoftColumn(p, sun, 0.5 * (from + to), max(footprintKm, 0.4 * (to - from)), threshold, raw, height);
    float inside = clamp((min(raw, deckM) - height) / (${glslFloat(CLOUD_COLUMN.baseSoftM)} * thickness), 0.0, 1.0);
    depth += ${glslFloat(CLOUD_COLUMN.extinctionPerM)} / thickness * inside * (to - from) * 1000.0;
    from = to;
  }
  return depth;
}

// Twin of cloudSoftHollow, its smoothed column one read with the fine octaves
// faded out. cellScale and riseScale: the drawer's field's cells and the
// column's rise per unit of noise, over the slab's.
float atmSoftHollow(vec3 p, vec3 dir, float rawHere, float cellScale, float riseScale, float threshold) {
  float raw;
  float height;
  atmSoftColumn(p, dir, 0.0, ${glslFloat(L.hollowFootprintKm)} * cellScale, threshold, raw, height);
  return clamp(${glslFloat(L.hollowRest)} + (raw - rawHere) / (${glslFloat(L.hollowM)} * riseScale), 0.0, 1.0);
}

// The light of a sunlit top and of an underside: sun the sun's radiance
// there (its share taken), sky the zenith's ambient, side the depth toward
// the sun, column the column's own, straight down to its foot. Twin of
// cloudSoftLit.
void atmSoftLit(vec3 sun, vec3 sky, float side, float column, float sunY, float cosToSun, float hollow, out vec3 over, out vec3 under) {
  float own = column / max(sunY, ${glslFloat(L.ownMuFloor)});
  vec3 softSky = sky * (1.0 - ${glslFloat(L.skyHollow)} * hollow);
  over = sun * atmSoftScatter(side, cosToSun, hollow) / 3.141592653589793 + softSky;
  under = sun * atmSoftScatter(side + own, cosToSun, hollow) / 3.141592653589793 + ${glslFloat(L.skyUnder)} * softSky;
}
#endif
`;
