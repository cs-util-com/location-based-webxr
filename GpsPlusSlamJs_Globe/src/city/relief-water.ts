/**
 * A city's exact water on the globe's relief: the shared water
 * (`open-water-view.ts`), and the relief cut open where it lies.
 *
 * WHY A CUT. The water lies level, the relief shows the raw heights: these hold
 * bridges and banks as ridges, which stand out of a river like islands, by a
 * metre or more in one place of ten. Lifting the water does not help, and
 * levelling the relief would change the ground a creator places things on. So
 * the ground keeps its heights, and is only not DRAWN where water covers it.
 *
 * HOW. The surface is drawn from straight above into a mask, and the relief's
 * material leaves out what the mask covers. One texture holds two pictures: the
 * water round the camera, fine enough for a bank seen from close by, and all of
 * the city's, for what is farther. They are drawn again when the camera has gone
 * some way or the water is another.
 *
 * WHERE IT ENDS. The water is the river as far as the city is drawn, from any
 * height: farther than the street map reaches the relief is dark and shows no
 * river at all. It ends at the city's own edge ({@link cityWaterRim}).
 *
 * @see relief-water.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";
import type {
  OpenWaterBox,
  OpenWaterRim,
} from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import * as THREE from "three";

import type { GlobeQualityName } from "../globe-quality.js";
import {
  boxOf,
  OpenWaterView,
  type CityWater,
  type OpenWaterLook,
} from "./open-water-view.js";

/**
 * How a city's water ends, metres inside the nearest side of the box it was
 * built for, by the camera's height over the city's origin. Up to `leanM` it is
 * water; at `fadeM` it has the street map's colour, and there the relief is
 * whole again: what stands out of the water is hardly seen on its own colour,
 * and a hole would show under water that fades.
 *
 * NARROW NEAR THE GROUND, for the map data may end 300 m from the camera and a
 * wide rim greys the river there; WIDE FROM HIGH UP, where a narrow one is a
 * straight line across a lake.
 */
export function cityWaterRim(heightM: number): CityWaterRim {
  const high = THREE.MathUtils.clamp((heightM - 1000) / 1500, 0, 1);
  return { leanM: 200 + 400 * high, fadeM: 60 + 240 * high };
}

type CityWaterRim = Pick<OpenWaterRim, "leanM" | "fadeM">;

/**
 * How far behind itself the relief lies in depth where the water fades, metres
 * along the view: there it is whole again, and its ridges would hide the fading
 * water at once, in a straight line. 30 m are a ridge of 10 m seen at 20 degrees.
 * Close to the camera it is at most `BEHIND_SHARE` of the way to the ground, or a
 * river shows through the bank in front of it.
 */
const BEHIND_M = 30;
const BEHIND_SHARE = 0.1;

/**
 * How far from the camera the surface is drawn, metres. Beyond the height at
 * which the city itself fades out: nearer it would end across the river.
 */
const SURFACE_NEAR = Object.freeze({ fromM: 20_000, toM: 35_000 });

/**
 * How far behind itself the relief lies in depth where the surface fades with its
 * distance, as a share of that distance: there it is whole again, as at the rim. A
 * share, for the relief's tiles are the coarser the farther they are. A hundredth
 * shows a river from 1 to 5 km up at 22 to 25 km and from straight above; two to
 * five hundredths add a few pixels at its banks and could show it through a hill.
 */
const FAR_BEHIND_SHARE = 0.01;

/** Over how many metres before the hole closes the relief goes back. */
const CLOSING_M = 1000;

/**
 * How far the camera goes before the mask is drawn round it again, metres; from
 * high up a share of its height, for there it passes 100 m at nearly every frame
 * and the finer picture is not seen.
 */
const MASK_STEP_M = 100;
const MASK_STEP_OF_HEIGHT = 0.1;

/**
 * Half the side of the mask round the camera, metres. With the step it is fine
 * for at least 800 m: a point of the city's mask is smaller there than a pixel or
 * two.
 */
const MASK_HALF_M = 900;

/** The mask's camera stands this high over the city's zero, metres. */
const MASK_EYE_M = 10_000;

/** The surface lies this far over the levelled ground, as in OsmDemo. */
const LIFT_M = 0.02;

/** What the globe's quality tiers mean for the water. */
const QUALITY: Readonly<
  Record<GlobeQualityName, { look: OpenWaterLook; maskPx: number }>
> = Object.freeze({
  low: { look: "still", maskPx: 1024 },
  medium: { look: "moving", maskPx: 1024 },
  high: { look: "moving", maskPx: 2048 },
});

/** The water on a tier; still too for who asked for less motion. */
export function cityWaterQuality(
  name: GlobeQualityName,
  reducedMotion: boolean,
): { readonly look: OpenWaterLook; readonly maskPx: number } {
  const { look, maskPx } = QUALITY[name];
  return { look: reducedMotion ? "still" : look, maskPx };
}

/** A tile set whose loaded models are patched (3d-tiles-renderer's). */
interface CutTiles {
  addEventListener(
    type: "load-model",
    listener: (event: { scene: THREE.Object3D }) => void,
  ): void;
}

/** The part of a `WebGLRenderer` the mask is drawn with. */
type MaskRenderer = Pick<
  THREE.WebGLRenderer,
  | "getRenderTarget"
  | "setRenderTarget"
  | "getClearColor"
  | "getClearAlpha"
  | "setClearColor"
  | "clear"
  | "render"
  | "autoClear"
>;

export interface ReliefWaterCut {
  /**
   * Every model `tiles` loads from now on can be cut. Before the haze's patch,
   * which has to be the last.
   */
  patch(tiles: CutTiles): void;
  /**
   * Cuts the relief where `water` lies, whose frame is that of `root`, as far as
   * its rim; finest near `camera`. Once per frame, before the relief is drawn.
   */
  open(
    water: {
      readonly geometry: THREE.BufferGeometry;
      readonly box: OpenWaterBox;
      readonly rim: CityWaterRim;
    },
    root: THREE.Object3D,
    camera: THREE.Camera,
  ): void;
  /**
   * Whether `open` makes a hole (the default). Without one the relief is whole
   * and lies behind the water in depth everywhere: for water that fades in all
   * of its places.
   */
  setHole(on: boolean): void;
  /** The relief is whole again, and where it was in depth. */
  close(): void;
  /** Whether the relief has a hole. */
  readonly isOpen: boolean;
  dispose(): void;
}

const VERTEX_PARS = /* glsl */ `
uniform mat4 uWaterCutFrom;
uniform vec3 uWaterCutBox;
// Where the water's lean and its fade begin, metres inside the city's box.
uniform highp vec2 uWaterCutRim;
uniform highp vec4 uWaterCutCity;
// From how far off the relief is whole, metres from the camera; 0 is everywhere.
uniform highp float uWaterCutWholeM;
varying vec2 vWaterCutAt;`;

const VERTEX = /* glsl */ `
vWaterCutAt = (uWaterCutFrom * (modelMatrix * vec4(transformed, 1.0))).xz;
if (uWaterCutBox.z > 0.0) {
  vec2 cutIn = min(vWaterCutAt - uWaterCutCity.xy, uWaterCutCity.zw - vWaterCutAt);
  float cutInsideM = min(cutIn.x, cutIn.y);
  // All along the fade, and easing out on both sides of it.
  float cutBehind = ${glslFloat(BEHIND_M)} * smoothstep(-uWaterCutRim.y, 0.0, cutInsideM)
    * (1.0 - smoothstep(0.5 * (uWaterCutRim.x + uWaterCutRim.y), uWaterCutRim.x, cutInsideM));
  float cutAwayM = length(mvPosition.xyz);
  cutBehind = min(cutBehind, ${glslFloat(BEHIND_SHARE)} * cutAwayM);
  // And where there is no hole under fading water, all of it before the hole closes.
  cutBehind = max(cutBehind, ${glslFloat(FAR_BEHIND_SHARE)} * cutAwayM * smoothstep(0.0, uWaterCutRim.y, cutInsideM)
    * smoothstep(uWaterCutWholeM - ${glslFloat(CLOSING_M)}, uWaterCutWholeM, cutAwayM));
  if (cutBehind > 0.0) {
    // Only the depth: on the screen the ground stays where it is.
    vec4 cutFar = projectionMatrix * vec4(mvPosition.xyz * (1.0 + cutBehind / cutAwayM), 1.0);
    gl_Position.z = cutFar.z / cutFar.w * gl_Position.w;
  }
}`;

// ONLY WHERE THE TILE HAS ITS PICTURE (`USE_MAP`): until it has come the globe's
// first look stands in for it with two textures, and the mask would be the
// seventeenth on a phone that reads sixteen, whose driver then draws no such tile.
// So the tile is not cut until its picture is there.
const FRAGMENT_PARS = /* glsl */ `
#ifdef USE_MAP
uniform sampler2D uWaterCutMask;
// The near mask's middle and half its side; no side: nothing is cut.
uniform vec3 uWaterCutBox;
// The city's box: its low corner, then its high one.
uniform highp vec4 uWaterCutCity;
uniform highp vec2 uWaterCutRim;
uniform highp float uWaterCutWholeM;
varying vec2 vWaterCutAt;
#endif`;

const FRAGMENT = /* glsl */ `
#ifdef USE_MAP
if (uWaterCutBox.z > 0.0) {
  vec2 cutIn = min(vWaterCutAt - uWaterCutCity.xy, uWaterCutCity.zw - vWaterCutAt);
  // Under water that fades, at the rim or far away, the hole would show.
  if (min(cutIn.x, cutIn.y) > uWaterCutRim.y && length(vViewPosition) < uWaterCutWholeM) {
    // Red is the water round the camera, green all of the city's.
    vec2 cutAt = (vWaterCutAt - uWaterCutBox.xy) / uWaterCutBox.z;
    bool cutNear = max(abs(cutAt.x), abs(cutAt.y)) < 1.0;
    if (!cutNear) cutAt = 2.0 * (vWaterCutAt - uWaterCutCity.xy) / (uWaterCutCity.zw - uWaterCutCity.xy) - 1.0;
    vec2 cutMask = textureLod(uWaterCutMask, vec2(0.5, -0.5) * cutAt + 0.5, 0.0).rg;
    // Only where all four texels are water: a bank keeps its ground.
    float cutWater = cutNear ? cutMask.r : cutMask.g;
    if (cutWater > 0.99) discard;
  }
}
#endif`;

/** The cut, with a mask of `maskPx` by `maskPx` points. */
export function createReliefWaterCut({
  renderer,
  maskPx,
}: {
  readonly renderer: MaskRenderer;
  readonly maskPx: number;
}): ReliefWaterCut {
  const target = new THREE.WebGLRenderTarget(maskPx, maskPx, {
    format: THREE.RGFormat,
    depthBuffer: false,
  });
  const uniforms = {
    uWaterCutMask: { value: target.texture },
    uWaterCutFrom: { value: new THREE.Matrix4() },
    uWaterCutBox: { value: new THREE.Vector3() },
    uWaterCutCity: { value: new THREE.Vector4() },
    uWaterCutRim: { value: new THREE.Vector2() },
    uWaterCutWholeM: { value: SURFACE_NEAR.fromM as number },
  };
  /** Looks straight down on the box the next picture is of. */
  const eye = new THREE.OrthographicCamera();
  eye.up.set(0, 0, -1);
  eye.near = 1;
  eye.far = 2 * MASK_EYE_M;
  const material = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    depthTest: false,
    toneMapped: false,
    // Each picture adds its own channel to the other's.
    blending: THREE.AdditiveBlending,
  });
  const stencil = new THREE.Mesh(new THREE.BufferGeometry(), material);
  stencil.frustumCulled = false;
  const scene = new THREE.Scene().add(stencil);
  const at = new THREE.Vector3();
  const colour = new THREE.Color();
  /** The water the mask shows; undefined before the first. */
  let drawn: THREE.BufferGeometry | undefined;

  const drawBox = (
    { minX, minZ, maxX, maxZ }: OpenWaterBox,
    channel: number,
  ) => {
    const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    eye.right = maxX - x;
    eye.left = -eye.right;
    eye.top = maxZ - z;
    eye.bottom = -eye.top;
    eye.updateProjectionMatrix();
    eye.position.set(x, MASK_EYE_M, z);
    eye.lookAt(x, 0, z);
    material.color.setHex(channel);
    renderer.render(scene, eye);
  };

  const drawMask = (geometry: THREE.BufferGeometry, city: OpenWaterBox) => {
    drawn = geometry;
    stencil.geometry = geometry;
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    const { autoClear } = renderer;
    renderer.getClearColor(colour);
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    try {
      renderer.clear(true, false, false);
      const [minX, maxX] = [at.x - MASK_HALF_M, at.x + MASK_HALF_M];
      const [minZ, maxZ] = [at.z - MASK_HALF_M, at.z + MASK_HALF_M];
      drawBox({ minX, minZ, maxX, maxZ }, 0xff0000);
      drawBox(city, 0x00ff00);
    } finally {
      renderer.setClearColor(colour, alpha);
      renderer.setRenderTarget(before);
      renderer.autoClear = autoClear;
    }
  };

  const box = uniforms.uWaterCutBox.value;
  return {
    patch(tiles) {
      tiles.addEventListener("load-model", ({ scene: model }) => {
        model.traverse((o) => {
          const { material: worn } = o as Partial<THREE.Mesh>;
          if (worn === undefined || Array.isArray(worn)) return;
          chainShaderPatch(
            worn,
            (shader) => {
              Object.assign(shader.uniforms, uniforms);
              for (const [stage, anchor, code] of [
                ["vertexShader", "#include <common>", VERTEX_PARS],
                ["vertexShader", "#include <project_vertex>", VERTEX],
                ["fragmentShader", "#include <common>", FRAGMENT_PARS],
                [
                  "fragmentShader",
                  "#include <clipping_planes_fragment>",
                  FRAGMENT,
                ],
              ] as const) {
                shader[stage] = insertAfterAnchor(
                  shader[stage],
                  anchor,
                  code,
                  `the relief's cut: the ${stage}`,
                );
              }
            },
            "water-cut",
          );
        });
      });
    },
    open({ geometry, box: city, rim }, root, camera) {
      // Forced: a parent that moved and was updated before does not say so.
      root.updateWorldMatrix(true, false, true);
      uniforms.uWaterCutFrom.value.copy(root.matrixWorld).invert();
      camera.getWorldPosition(at).applyMatrix4(uniforms.uWaterCutFrom.value);
      const gone = Math.max(Math.abs(at.x - box.x), Math.abs(at.z - box.y));
      const step = Math.max(MASK_STEP_M, MASK_STEP_OF_HEIGHT * at.y);
      if (geometry !== drawn || gone > step) {
        drawMask(geometry, city);
        const { minX, minZ, maxX, maxZ } = city;
        uniforms.uWaterCutCity.value.set(minX, minZ, maxX, maxZ);
        box.x = at.x;
        box.y = at.z;
      }
      uniforms.uWaterCutRim.value.set(rim.leanM, rim.fadeM);
      box.z = MASK_HALF_M;
    },
    setHole(on) {
      uniforms.uWaterCutWholeM.value = on ? SURFACE_NEAR.fromM : 0;
    },
    close() {
      box.z = 0;
    },
    get isOpen() {
      return box.z > 0 && uniforms.uWaterCutWholeM.value > 0;
    },
    dispose() {
      box.z = 0;
      // Not its geometry: that is the water's.
      material.dispose();
      target.dispose();
    },
  };
}

/** A city's water, as the globe's city drives it (`globe-city.ts`). */
export interface CityWaterLayer {
  /** Draws another water; undefined draws none. */
  show(built: CityWater | undefined): void;
  /** The city's share drawn now, 0 to 1: the water fades in with it. */
  setShare(share: number): void;
  /** Once per frame, before it is drawn; `atMs` on the frames' clock. */
  step(camera: THREE.Camera, atMs: number): void;
  dispose(): void;
}

export interface ReliefWaterOptions {
  /** The city's root, in whose frame the water is built. */
  readonly root: THREE.Object3D;
  /** The view's cut; it outlives the city and is not freed here. */
  readonly cut: Pick<ReliefWaterCut, "open" | "setHole" | "close">;
  readonly look: OpenWaterLook;
  /** The street map's water on the relief, and where that map fades out. */
  readonly map: OpenWaterRim["map"];
  /** Puts the page's air on what is drawn: the water mirrors its sky. */
  readonly haze?: (object: THREE.Object3D) => void;
}

/** The frame never moves: the city's root carries it. */
const PLACED = Object.freeze({
  placement: { frameOrigin: { lat: 0, lng: 0 } },
  shift: { x: 0, y: 0, up: 0 },
});

/** The water of one city, on a relief that `cut` opens for it. */
export function createReliefWater({
  root,
  cut,
  look,
  map,
  haze,
}: ReliefWaterOptions): CityWaterLayer {
  const view = new OpenWaterView(root, look, {
    liftM: LIFT_M,
    surface: { near: SURFACE_NEAR, rim: { ...cityWaterRim(0), map } },
  });
  view.object.name = "city-water";
  haze?.(view.object);
  /** Each material with its own opacity. */
  const materials: { material: THREE.Material; opacity: number }[] = [];
  view.object.traverse((o) => {
    const { material } = o as Partial<THREE.Mesh>;
    if (material === undefined || Array.isArray(material)) return;
    materials.push({ material, opacity: material.opacity });
  });
  let share = 0;
  let box: OpenWaterBox | undefined;
  const eye = new THREE.Vector3();
  return {
    show(built) {
      box = built && boxOf(built);
      // The page draws no models of fountains: every basin has its own jet.
      view.show(built, PLACED, false);
      if (built === undefined) cut.close();
    },
    setShare(next) {
      share = next;
      for (const { material, opacity } of materials) {
        material.opacity = opacity * share;
      }
      // Under water that is still fading in, or fades out, the hole would show.
      cut.setHole(share === 1);
      if (share === 0) cut.close();
    },
    step(camera, atMs) {
      view.follow(camera, share > 0);
      view.advance(atMs);
      const { y } = root.worldToLocal(camera.getWorldPosition(eye));
      const rim = cityWaterRim(y);
      view.setRimReach(rim);
      if (share > 0 && view.isShown && box !== undefined) {
        cut.open({ geometry: view.geometry, box, rim }, root, camera);
      } else cut.close();
    },
    dispose() {
      cut.close();
      view.dispose();
    },
  };
}
