/**
 * The cached two-map sun shadow over a city, the three.js controller: the
 * sun light carries a NEAR map that follows the orbit target and is fitted
 * to the camera distance; a second light of zero intensity, added after the
 * sun under the same parent, carries a FAR map over the whole loaded city.
 * Both maps render only when the update rule says so (a sun step, a caster
 * change, a re-centre or a zoom step), never per frame. The shader side is
 * `two-map-shadow.ts` (install it once per page); the fit is
 * `shadow-fit.ts`; the rules are `two-map-shadow-rig.ts`.
 *
 * The `low` tier has one map: the sun itself carries the far bounds and no
 * second light exists, so the rewrite stays inert.
 *
 * Preconditions: no other shadow-casting directional light comes before the
 * sun in the scene (three numbers casting lights in traversal order, and the
 * rewrite takes shadow 0 as the near map); in the `off` tier the controller
 * never writes the sun's cast flag, so a caller that set it (a compile
 * check) keeps owning it.
 *
 * @see two-map-sun-shadow.ts.md
 */

import * as THREE from 'three';

import {
  SHADOW_FIT,
  nearFadeFar,
  nearShadowHalfWidth,
  shadowCasterDistance,
  shadowStrengthAt,
  snapShadowCentre,
  wholeSquareFar,
  type CityBox,
} from './shadow-fit.js';
import {
  createSunShadow,
  type SunShadow,
  type SunShadowFit,
} from './sun-shadow.js';
import {
  SUN_SHADOW,
  type ShadowUpdateState,
  type Vec3,
} from './sun-shadow-rig.js';
import {
  SHADOW_TIERS,
  planMapRenders,
  type MapRenderPlan,
  type ShadowTier,
  type ShadowTierSpec,
} from './two-map-shadow-rig.js';

/** The controller's knobs (defaults from `SHADOW_FIT` and `SUN_SHADOW`). */
export interface TwoMapShadowOptions {
  /** Near half width = k x camera distance, before the steps. */
  readonly k?: number;
  readonly halfWidthSteps?: readonly number[];
  readonly floorDeg?: number;
  readonly fullDeg?: number;
  /** Beyond the last caster, metres; must be > 0 (the pose needs D > R). */
  readonly marginM?: number;
  /** The near map's depth fade starts this fraction of R past its centre. */
  readonly fadeFraction?: number;
  /** A map re-renders when the sun moved more than this. */
  readonly sunUpdateDeg?: number;
  /** The near map re-centres past this fraction of R. */
  readonly innerFraction?: number;
  /** Render near and far in alternate frames instead of one. */
  readonly split?: boolean;
  /** The tier table (default `SHADOW_TIERS`). */
  readonly tiers?: Readonly<Record<Exclude<ShadowTier, 'off'>, ShadowTierSpec>>;
}

/** What the app knows this frame. */
export interface TwoMapShadowInput {
  /** Unit direction toward the sun; may be at or below the horizon. */
  readonly sunDir: Vec3;
  /** The orbit target, on the ground. */
  readonly target: Vec3;
  /** The camera's distance from the target, metres. */
  readonly cameraDistanceM: number;
  /** The loaded city's box and tallest caster. */
  readonly city: CityBox;
  /** Changes whenever the caster set changed (`casterGeneration`). */
  readonly casterGeneration: string;
}

export interface TwoMapSunShadow {
  /**
   * Follow the sun, the view and the casters. Sets the shadow strength,
   * places the sun light along the current sun, and requests the map
   * renders the rule asks for. `again` asks the caller for one more frame
   * (a far render deferred by `split`).
   */
  update(input: TwoMapShadowInput): MapRenderPlan;
  /**
   * Free both maps' GPU memory and draw no shadow (intensity 0). Released
   * means hands-off: `update` only remembers its input and touches neither
   * the light nor a map until `restore`.
   */
  release(): void;
  /**
   * After `release`: re-aims the light along the newest sun, sets its
   * strength and requests both maps once (an `update` with the last input).
   */
  restore(): void;
  /** Switch the tier; `off` stops casting and removes the far light. */
  setTier(tier: ShadowTier): void;
  /** How many map renders `update` has requested, both maps together. */
  readonly renders: number;
  /** The far light, or undefined with fewer than two maps (tests, probes). */
  readonly farLight: THREE.DirectionalLight | undefined;
  /**
   * Stop casting, remove the far light and give the sun back its cast flag
   * and shadow intensity as found, but aimed along the newest sun.
   */
  dispose(): void;
}

const DEG = Math.PI / 180;
const UNIT_TOLERANCE = 1e-6;
/** 1 cm: a city box that moved less than this is the same box. */
const CITY_KEY_STEP_M = 0.01;

interface Maps {
  readonly near: SunShadow;
  readonly far?: SunShadow;
  readonly farLight?: THREE.DirectionalLight;
  readonly spec: ShadowTierSpec;
}

function elevationDeg(sunDir: Vec3): number {
  return Math.asin(Math.max(-1, Math.min(1, sunDir[1]))) / DEG;
}

const copyVec = (v: Vec3): Vec3 => [v[0], v[1], v[2]];

function assertInput(input: TwoMapShadowInput): void {
  const finite = [...input.sunDir, ...input.target].every(Number.isFinite);
  if (!finite || !(input.cameraDistanceM > 0)) {
    throw new RangeError(
      'the sun direction and target must be finite and the camera distance positive'
    );
  }
  // A short vector would read as a low sun and silently draw no shadow.
  const length = Math.hypot(...input.sunDir);
  if (Math.abs(length - 1) > UNIT_TOLERANCE) {
    throw new RangeError(
      `the sun direction must be a unit vector, got length ${length}`
    );
  }
}

function assertMargin(marginM: number): void {
  // D = max(R, ...) + margin must exceed R, or the pose throws for a sun
  // near the zenith.
  if (!(Number.isFinite(marginM) && marginM > 0)) {
    throw new RangeError(`the margin must be finite and > 0, got ${marginM}`);
  }
}

/**
 * The city box as part of a whole-city map's caster key: its centre (the
 * height too), half extent and tallest caster on a 1 cm grid, so a
 * re-anchor of any size or a lower ground re-renders the map while a
 * centre recomputed with float noise does not.
 */
function cityKey(city: CityBox): string {
  const { centre: c, halfExtentM, maxHeightM } = city;
  return [c[0], c[1], c[2], halfExtentM, maxHeightM]
    .map((v) => Math.round(v / CITY_KEY_STEP_M))
    .join(',');
}

/**
 * Makes `sun` the city's shadow-casting sun in `tier`. `sun` must already be
 * a child of `parent`: the far light is added after it, so three makes the
 * sun shadow 0 (three orders casting lights by traversal).
 *
 * @throws RangeError when `sun` is not a child of `parent`, or for a margin
 *   that is not > 0.
 */
export function createTwoMapSunShadow(config: {
  readonly sun: THREE.DirectionalLight;
  readonly parent: THREE.Object3D;
  readonly tier: ShadowTier;
  readonly options?: TwoMapShadowOptions;
}): TwoMapSunShadow {
  const { sun, parent } = config;
  if (sun.parent !== parent) {
    throw new RangeError('the sun light must be a child of the given parent');
  }
  const o = config.options ?? {};
  const tiers = o.tiers ?? SHADOW_TIERS;
  const ramp = {
    floorDeg: o.floorDeg ?? SHADOW_FIT.floorDeg,
    fullDeg: o.fullDeg ?? SHADOW_FIT.fullDeg,
  };
  const marginM = o.marginM ?? SHADOW_FIT.marginM;
  assertMargin(marginM);
  const thresholds = {
    sunDeg: o.sunUpdateDeg ?? SUN_SHADOW.sunUpdateDeg,
    innerFraction: o.innerFraction ?? SUN_SHADOW.innerFraction,
  };
  const previousIntensity = sun.shadow.intensity;
  let maps: Maps | undefined;
  let released = false;
  let finished = false;
  let lastCentre: Vec3 | undefined;
  let lastDistance = 0;
  /** The newest input, to leave the light along its sun and to restore. */
  let lastInput: TwoMapShadowInput | undefined;
  let farDeferred = false;
  let rendersBefore = 0;

  const makeMaps = (tier: ShadowTier): Maps | undefined => {
    if (tier === 'off') return undefined;
    const spec = tiers[tier];
    const near = createSunShadow({
      light: sun,
      mapSize: spec.nearSize,
      thresholds,
      lightFollowsSun: true,
    });
    if (spec.maps === 1 || spec.farSize === undefined) return { near, spec };
    const farLight = new THREE.DirectionalLight(0xffffff, 0);
    farLight.name = 'two-map far shadow';
    parent.add(farLight, farLight.target);
    // A move of the city box re-renders this map through its caster key
    // (`cityState`), whatever the re-centre fraction.
    const far = createSunShadow({
      light: farLight,
      mapSize: spec.farSize,
      thresholds,
    });
    return { near, far, farLight, spec };
  };

  /**
   * The light along `sunDir` from the last near render's centre (or
   * `target` before any), at the last distance. 1000 m before any render:
   * any distance aims the light the same; it only has to clear the scene.
   */
  const placeAlongSun = (sunDir: Vec3, target: Vec3): void => {
    const centre = lastCentre ?? target;
    const d = lastDistance > 0 ? lastDistance : 1000;
    sun.position.set(
      centre[0] + sunDir[0] * d,
      centre[1] + sunDir[1] * d,
      centre[2] + sunDir[2] * d
    );
    sun.target.position.set(centre[0], centre[1], centre[2]);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
  };

  /**
   * Drops the maps. Disposing the near map restores the sun as it was found
   * at creation, the sun of THEN: put it back along the newest sun.
   */
  const dropMaps = (): void => {
    if (!maps) return;
    rendersBefore += maps.near.renders + (maps.far?.renders ?? 0);
    maps.near.dispose();
    maps.far?.dispose();
    if (maps.farLight) parent.remove(maps.farLight, maps.farLight.target);
    maps = undefined;
    farDeferred = false;
    if (lastInput) placeAlongSun(lastInput.sunDir, lastInput.target);
  };

  const releaseMaps = (): void => {
    if (!maps) return;
    maps.near.release();
    maps.far?.release();
    sun.shadow.intensity = 0;
  };

  /** The near state: R from the camera distance, centre on the texel grid. */
  const nearState = (input: TwoMapShadowInput, m: Maps): ShadowUpdateState => {
    const R = nearShadowHalfWidth(input.cameraDistanceM, {
      ...(o.k === undefined ? {} : { k: o.k }),
      ...(o.halfWidthSteps === undefined ? {} : { steps: o.halfWidthSteps }),
    });
    return {
      sunDir: input.sunDir,
      centre: snapShadowCentre(input.target, input.sunDir, R, m.spec.nearSize),
      halfWidthM: R,
      casterGeneration: input.casterGeneration,
      casterOffsetM: 0,
    };
  };

  /**
   * The whole-city state: the city's square, centred on its ground, keyed
   * on the city box too (any move of it re-renders, `cityKey`).
   */
  const cityState = (input: TwoMapShadowInput): ShadowUpdateState => ({
    sunDir: input.sunDir,
    centre: input.city.centre,
    halfWidthM: input.city.halfExtentM,
    casterGeneration: `${input.casterGeneration}#${cityKey(input.city)}`,
    casterOffsetM: 0,
  });

  const fitFor = (
    state: ShadowUpdateState,
    input: TwoMapShadowInput,
    fade: boolean
  ): SunShadowFit => {
    const distanceM = shadowCasterDistance({
      centre: state.centre,
      sunDir: state.sunDir,
      halfWidthM: state.halfWidthM,
      city: input.city,
      floorDeg: ramp.floorDeg,
      marginM,
    });
    const farM = fade
      ? nearFadeFar(distanceM, state.halfWidthM, o.fadeFraction)
      : wholeSquareFar(distanceM, state.halfWidthM);
    return { distanceM, farM };
  };

  const remember = (state: ShadowUpdateState, fit: SunShadowFit): void => {
    lastCentre = state.centre;
    lastDistance = fit.distanceM ?? lastDistance;
  };

  const updateMaps = (input: TwoMapShadowInput, m: Maps): MapRenderPlan => {
    const two = m.far !== undefined;
    const sunState = two ? nearState(input, m) : cityState(input);
    const farState = cityState(input);
    const plan = planMapRenders({
      near: m.near.wouldUpdate(sunState),
      far: m.far?.wouldUpdate(farState) ?? false,
      split: o.split ?? false,
      farDeferred,
    });
    farDeferred = plan.again && !plan.far;
    if (plan.near) {
      const sunFit = fitFor(sunState, input, two);
      m.near.update(sunState, sunFit);
      remember(sunState, sunFit);
    } else if (!m.near.follow(input.sunDir)) {
      // A deferred map must not render here: `update` would decide again,
      // and with an empty fit (D = R + 30 m, a hole under a low sun).
      placeAlongSun(input.sunDir, input.target);
    }
    if (plan.far) m.far?.update(farState, fitFor(farState, input, false));
    return plan;
  };

  /**
   * A casting light without a map makes WebGL refuse every draw of a lit
   * material (a shadow sampler with no depth texture), so a page opened at
   * night was black. Until the first real render each light gets three's
   * default map: a few metres around it, no city in it. Not a render of the
   * rule, so it is not counted and the first shadow still renders.
   */
  const requestMissingMaps = (): void => {
    for (const light of [sun, maps?.farLight]) {
      if (light?.shadow.map === null) light.shadow.needsUpdate = true;
    }
  };

  const none: MapRenderPlan = { near: false, far: false, again: false };

  maps = makeMaps(config.tier);

  const update = (input: TwoMapShadowInput): MapRenderPlan => {
    assertInput(input);
    if (finished) return none;
    lastInput = {
      ...input,
      sunDir: copyVec(input.sunDir),
      target: copyVec(input.target),
    };
    // Released: hands-off until `restore`.
    if (released) return none;
    // Off or below the floor: no map, the light still shades from the
    // current sun.
    if (!maps) {
      placeAlongSun(input.sunDir, input.target);
      return none;
    }
    const strength = shadowStrengthAt(elevationDeg(input.sunDir), ramp);
    sun.shadow.intensity = strength;
    if (strength === 0) {
      placeAlongSun(input.sunDir, input.target);
      requestMissingMaps();
      return none;
    }
    return updateMaps(input, maps);
  };

  return {
    update,
    release() {
      if (finished) return;
      released = true;
      releaseMaps();
    },
    restore() {
      if (finished || !released) return;
      released = false;
      if (lastInput) update(lastInput);
    },
    setTier(tier) {
      if (finished) return;
      dropMaps();
      maps = makeMaps(tier);
      if (released) releaseMaps();
    },
    get renders() {
      return (
        rendersBefore +
        (maps ? maps.near.renders + (maps.far?.renders ?? 0) : 0)
      );
    },
    get farLight() {
      return maps?.farLight;
    },
    dispose() {
      if (finished) return;
      finished = true;
      sun.shadow.intensity = previousIntensity;
      dropMaps();
    },
  };
}
