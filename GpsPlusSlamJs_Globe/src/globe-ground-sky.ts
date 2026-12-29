/**
 * The globe's ground sky: the framework's physical sky, seen from the
 * camera's height, taking over the sky's pixels below the hand-over edge.
 * Moved out of the globe lab as a pure refactor.
 *
 * - The sky is a staged `SkyAtmosphere` in its OWN scene (it bakes no
 *   environment: nothing there would read one), rebuilt one stage a frame
 *   (`stepRebuild`), its observer quantised in log steps and its sun in 0.25
 *   degree steps (`globe-sky-hand-over.ts`), so a descent costs about one
 *   rebuild per step and no frame carries a whole rebuild.
 * - It is drawn into its own half-float target and composited over the
 *   space sky with the cross-fade's weight, before the Earth: the Earth
 *   covers the ground's pixels, so the ground sky replaces only the sky's.
 *   The composite does the tone mapping and the output colour space (three
 *   applies neither when drawing into a target), so the result is the sky
 *   drawn straight to the canvas, faded. The space sky's stars and its sun
 *   disc fade under it as the ground sky's own disc fades in: the two discs
 *   are never both at full.
 * - The exposure: ONE eased value, the sun's scale in the scene, from the
 *   space view's (the lab's fixed sun intensity, 5) to the ground sky's
 *   automatic one, by the weight (`easedExposure`). It is the globe's sun
 *   intensity, and the ground sky's own scale (its sun intensity is the
 *   framework's 1, so its scale is its exposure, set through the
 *   compensation). The framework's automatic exposure is calibrated as pi
 *   at its reference light for a sun intensity of 1 (OsmDemo's
 *   convention), so the two ends are the same quantity: 5 and about 4.2 at
 *   60 km over the Alps at noon. The first build gave the sky the lab's 5
 *   AND multiplied the globe's 5 by the automatic 4.2, counting the scale
 *   twice: the frame brightened by 2 EV across the cross-fade (2026-10-05).
 * - The sun on the ground (`sunOnGround`): the exposure climbs as the light
 *   falls (some 30x at sunset), and the sun that lights the ground has come
 *   through the air, so the globe's light carries the air's dimming and
 *   colour on top of it, measured for the ground whatever the camera's
 *   height, eased in by the weight. Without it a low sun burns the ground
 *   out to white from 40 km down.
 * - It starts working a width ABOVE the edge, so its tables are built
 *   before its weight leaves 0.
 *
 * Only in the target's local frame (x east, y up): before a target the world
 * is ECEF and "up" means nothing to a flat sky, so the weight is 0.
 *
 * @see globe-ground-sky.ts.md
 */
import * as THREE from "three";

import { AUTO_EXPOSURE } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-exposure";
import {
  sunLight,
  type SunLight,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";
import {
  SkyAtmosphere,
  SkyAtmosphereUnsupportedError,
} from "gps-plus-slam-app-framework/visualization/atmosphere/sky-atmosphere";

import {
  GLOBE_SKY_HAND_OVER,
  easedExposure,
  groundSkyWeight,
  quantisedObserverKm,
  sunStepped,
} from "./globe-sky-hand-over.js";
import {
  fitTarget,
  fullScreenPass,
  halfFloatTarget,
} from "./globe-full-screen.js";

const COMPOSITE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D tSky;
uniform float uWeight;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4( texture2D( tSky, vUv ).rgb, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = uWeight;
}`;

/** The stages of the framework sky's staged rebuild the state counts. */
type CountedStage = "luts" | "waiting" | "read" | "bake";

/** What `update` is told each frame (`globe-air.ts` builds it). */
interface GroundSkyFrame {
  /** The observer's height over the ellipsoid's image (km). */
  altitudeKm: number;
  /** The sun's unit direction in the world. */
  sunWorld: THREE.Vector3;
  /** Whether the world is the target's local frame. */
  framed: boolean;
  /** The hand-over's edge and width (km) and observer step (percent). */
  edgeKm: number;
  widthKm: number;
  stepPct: number;
  /** The space view's sun intensity, the exposure above the edge. */
  spaceExposure: number;
  /** The ground look: its own camera and the ground's own sun. */
  groundLook: boolean;
  /**
   * How much of the calmer camera (`exposureAdaptation`) the framework's
   * takes without the ground look, 0 (none, as when left out) to 1.
   */
  calmShare?: number;
}

/** What the debug panel and the smokes read. */
interface GroundSkyState {
  supported: boolean;
  weight: number;
  exposure: number;
  automaticExposure: number;
  observerKm: number | null;
  rebuildPending: boolean;
  lastStage: string;
  rebuilds: Record<CountedStage, number>;
}

/** The sun at the ground, relative to the exposure. */
interface OnGroundSun {
  scale: number;
  colour: readonly [number, number, number];
}

/** The sun's scale under the horizon: finite for the eased logarithm. */
const SUN_SCALE_FLOOR = 1e-4;

export interface GlobeGroundSky {
  /** False where the framework sky cannot run (no float targets). */
  readonly supported: boolean;
  /** The framework sky (null where unsupported), for the state and tests. */
  readonly atmosphere: SkyAtmosphere | null;
  /** The framework sky's scene (the cloud volume draws its slab from it). */
  readonly scene: THREE.Scene;
  /**
   * Advances the sky for this frame and returns `{ weight, exposure }`:
   * the ground sky's share of the sky and the eased scale of the sun in
   * the scene, the globe's sun intensity (`spaceExposure`, the space
   * view's, above the edge).
   */
  update(frame: GroundSkyFrame): { weight: number; exposure: number };
  /**
   * This frame's sun at the ground, relative to the exposure: `scale` (1
   * with the sun at the framework's reference height) and its `colour`,
   * both eased in by the weight, so white and 1 above the edge and without
   * a sky. It times the exposure for the globe's light; the sky and the
   * veil carry the air themselves.
   */
  sunOnGround(): OnGroundSun;
  /**
   * Draws the ground sky over the current frame with its weight (nothing
   * at 0). Call after the space sky, before the Earth.
   */
  render(camera: THREE.Camera): void;
  state(): GroundSkyState;
  dispose(): void;
}

/** The framework sky in its own scene, or null where it cannot run. */
function createSky(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  trueHorizon: boolean,
): SkyAtmosphere | null {
  try {
    return new SkyAtmosphere({
      scene,
      renderer,
      rebuild: "staged",
      observerAltitudeKm: GLOBE_SKY_HAND_OVER.observerCeilingKm,
      trueHorizon,
      // This scene holds only shader materials that read no environment.
      environment: false,
    });
  } catch (e) {
    if (!(e instanceof SkyAtmosphereUnsupportedError)) throw e;
    return null;
  }
}

/**
 * The ground sky for `renderer`, in the framework's units (a sun intensity
 * of 1, so its scene scale is its exposure). `supported` is false where the
 * framework sky cannot run (no float targets): the lab keeps the space sky
 * all the way down. Any other error of the framework sky is thrown.
 * `trueHorizon` (off by default) shows the sky just over the true horizon
 * below it, not the one just over level (`SkyAtmosphereOptions`).
 */
export function createGlobeGroundSky(
  renderer: THREE.WebGLRenderer,
  options: { readonly trueHorizon?: boolean } = {},
): GlobeGroundSky {
  const scene = new THREE.Scene();
  const atmosphere = createSky(scene, renderer, options.trueHorizon === true);
  const target = halfFloatTarget();
  const uniforms = {
    tSky: { value: target.texture },
    uWeight: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: COMPOSITE_VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  const composite = fullScreenPass(material);
  const size = new THREE.Vector2();
  let lastSun: [number, number, number] | null = null;
  let compensationEv = 0;
  let weight = 0;
  let exposure = Number.NaN;
  let automatic = 1;
  let lastStage: string = "idle";
  const rebuilds: Record<CountedStage, number> = {
    luts: 0,
    waiting: 0,
    read: 0,
    bake: 0,
  };
  let groundSun: SunLight | null = null;
  /** Moves the sky's observer and sun by their steps, one rebuild stage. */
  const advance = (
    sky: SkyAtmosphere,
    altitudeKm: number,
    stepPct: number,
    sunWorld: THREE.Vector3,
  ) => {
    const km = quantisedObserverKm(Math.max(0, altitudeKm), stepPct);
    if (km !== sky.observerAltitudeKm) {
      sky.setObserverAltitudeKm(km);
    }
    const sun: [number, number, number] = [sunWorld.x, sunWorld.y, sunWorld.z];
    if (sunStepped(lastSun, sun)) {
      sky.setSun(sunWorld);
      lastSun = sun;
    }
    const stage = sky.stepRebuild();
    lastStage = stage;
    if (stage !== "idle") rebuilds[stage] += 1;
  };
  /**
   * The ground look: the camera's adaptation and, each frame (the
   * sky's sun moves in steps that jump this light at a low sun), the sun
   * that reached the ground. Off, a white sun and
   * the framework's camera, calmed by `calmShare`.
   */
  const lookOn = (
    sky: SkyAtmosphere,
    groundLook: boolean,
    calmShare: number,
    sunWorld: THREE.Vector3,
  ) => {
    const calm = GLOBE_SKY_HAND_OVER.exposureAdaptation;
    const adaptation = groundLook
      ? calm
      : AUTO_EXPOSURE.adaptation +
        (calm - AUTO_EXPOSURE.adaptation) * calmShare;
    if (sky.autoExposureAdaptation !== adaptation) {
      sky.setAutoExposureAdaptation(adaptation);
    }
    groundSun = groundLook
      ? sunLight(sunWorld.y / sunWorld.length(), {
          visibilityKm: sky.visibilityKm,
          observerAltitudeKm: 0,
        })
      : null;
  };
  return {
    get supported() {
      return atmosphere !== null;
    },
    get atmosphere() {
      return atmosphere;
    },
    get scene() {
      return scene;
    },
    update({
      altitudeKm,
      sunWorld,
      framed,
      edgeKm,
      widthKm,
      stepPct,
      spaceExposure,
      groundLook,
      calmShare = 0,
    }) {
      const working =
        atmosphere !== null && framed && altitudeKm < edgeKm + widthKm;
      weight = working ? groundSkyWeight(altitudeKm, { edgeKm, widthKm }) : 0;
      if (working) {
        lookOn(atmosphere, groundLook, calmShare, sunWorld);
        advance(atmosphere, altitudeKm, stepPct, sunWorld);
      }
      // The automatic exposure alone (without this page's compensation),
      // then ONE eased value for the sky and the globe's sun.
      automatic = atmosphere ? atmosphere.exposure / 2 ** compensationEv : 1;
      exposure =
        weight > 0
          ? easedExposure(spaceExposure, automatic, weight)
          : spaceExposure;
      if (atmosphere) {
        const ev = Math.log2(exposure / automatic);
        if (ev !== compensationEv) {
          compensationEv = ev;
          atmosphere.setExposureCompensation(ev);
        }
      }
      return { weight, exposure };
    },
    sunOnGround() {
      if (groundSun === null || weight <= 0) {
        return { scale: 1, colour: [1, 1, 1] };
      }
      const [r, g, b] = groundSun.colour;
      const ease = (c: number) => 1 + (c - 1) * weight;
      return {
        scale: Math.max(groundSun.intensity, SUN_SCALE_FLOOR) ** weight,
        colour: [ease(r), ease(g), ease(b)],
      };
    },
    render(camera) {
      if (atmosphere === null || weight <= 0) return;
      renderer.getDrawingBufferSize(size);
      fitTarget(target, size.x, size.y);
      const previous = renderer.getRenderTarget();
      // The cloud volume's slab, when there is one, draws after the Earth
      // (globe-cloud-volume-pass.ts), never with the sky behind it.
      const slab = scene.getObjectByName("atmosphere-cloud-slab");
      const slabShown = slab?.visible ?? false;
      if (slab) slab.visible = false;
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(previous);
      if (slab) slab.visible = slabShown;
      uniforms.uWeight.value = weight;
      composite.render(renderer);
    },
    state() {
      return {
        supported: atmosphere !== null,
        weight,
        exposure,
        automaticExposure: automatic,
        observerKm: atmosphere?.observerAltitudeKm ?? null,
        rebuildPending: atmosphere?.rebuildPending ?? false,
        lastStage,
        rebuilds: { ...rebuilds },
      };
    },
    dispose() {
      atmosphere?.dispose();
      target.dispose();
      material.dispose();
      composite.dispose();
    },
  };
}
