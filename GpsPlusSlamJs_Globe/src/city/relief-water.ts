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
 * HOW. The surface is drawn once from straight above into a mask round the
 * camera, and the relief's material leaves out what the mask covers. The mask is
 * drawn again when the camera has gone some way or the water is another.
 *
 * @see relief-water.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import * as THREE from "three";

import type { GlobeQualityName } from "../globe-quality.js";
import {
  OpenWaterView,
  WATER_NEAR,
  type CityWater,
  type OpenWaterLook,
} from "./open-water-view.js";

/**
 * From where to where the relief comes back, metres from the camera. It is
 * whole again where the water begins to fade, or a hole would show.
 */
export const RELIEF_CUT = Object.freeze({
  fromM: 650,
  toM: WATER_NEAR.surface.fromM,
});

/** How far the camera goes before the mask is drawn round it again, metres. */
const MASK_STEP_M = 100;

/** Half the mask's side: all that is cut, wherever in a step the camera is. */
const MASK_HALF_M = RELIEF_CUT.toM + MASK_STEP_M;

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
   * Cuts the relief where `geometry` (in the frame of `root`) lies near
   * `camera`; once per frame, before the relief is drawn.
   */
  open(
    geometry: THREE.BufferGeometry,
    root: THREE.Object3D,
    camera: THREE.Camera,
  ): void;
  /** The relief is whole again. */
  close(): void;
  readonly isOpen: boolean;
  dispose(): void;
}

const VERTEX_PARS = /* glsl */ `
uniform mat4 uWaterCutFrom;
varying vec2 vWaterCutAt;`;

const VERTEX = /* glsl */ `
vWaterCutAt = (uWaterCutFrom * (modelMatrix * vec4(transformed, 1.0))).xz;`;

// ONLY WHERE THE TILE HAS ITS PICTURE (`USE_MAP`): until it has come the globe's
// first look stands in for it with two textures, and the mask would be the
// seventeenth on a phone that reads sixteen. That tile is then not drawn at all.
const FRAGMENT_PARS = /* glsl */ `
#ifdef USE_MAP
uniform sampler2D uWaterCutMask;
// The mask's middle and half its side; no side: nothing is cut.
uniform vec3 uWaterCutBox;
uniform vec2 uWaterCutRange;
varying vec2 vWaterCutAt;
#endif`;

const FRAGMENT = /* glsl */ `
#ifdef USE_MAP
if (uWaterCutBox.z > 0.0) {
  float cutAway = length(vViewPosition);
  vec2 cutAt = (vWaterCutAt - uWaterCutBox.xy) / uWaterCutBox.z;
  if (cutAway < uWaterCutRange.y && max(abs(cutAt.x), abs(cutAt.y)) < 1.0) {
    // Only where all four texels are water: a bank keeps its ground.
    float cutWater = textureLod(uWaterCutMask, vec2(0.5, -0.5) * cutAt + 0.5, 0.0).r;
    // Grain by grain towards the end, so that it is no line.
    float cutGrain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    if (cutWater > 0.99 && cutGrain >= smoothstep(uWaterCutRange.x, uWaterCutRange.y, cutAway)) discard;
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
    format: THREE.RedFormat,
    depthBuffer: false,
  });
  const uniforms = {
    uWaterCutMask: { value: target.texture },
    uWaterCutFrom: { value: new THREE.Matrix4() },
    uWaterCutBox: { value: new THREE.Vector3() },
    uWaterCutRange: {
      value: new THREE.Vector2(RELIEF_CUT.fromM, RELIEF_CUT.toM),
    },
  };
  const eye = new THREE.OrthographicCamera(
    -MASK_HALF_M,
    MASK_HALF_M,
    MASK_HALF_M,
    -MASK_HALF_M,
    1,
    2 * MASK_EYE_M,
  );
  eye.up.set(0, 0, -1);
  const material = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    depthTest: false,
    toneMapped: false,
  });
  const stencil = new THREE.Mesh(new THREE.BufferGeometry(), material);
  stencil.frustumCulled = false;
  const scene = new THREE.Scene().add(stencil);
  const at = new THREE.Vector3();
  const colour = new THREE.Color();
  /** The water the mask shows; undefined before the first. */
  let drawn: THREE.BufferGeometry | undefined;

  const drawMask = (geometry: THREE.BufferGeometry) => {
    drawn = geometry;
    stencil.geometry = geometry;
    eye.position.set(at.x, MASK_EYE_M, at.z);
    eye.lookAt(at.x, 0, at.z);
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    const { autoClear } = renderer;
    renderer.getClearColor(colour);
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    try {
      renderer.clear(true, false, false);
      renderer.render(scene, eye);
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
    open(geometry, root, camera) {
      // Forced: a parent that moved and was updated before does not say so.
      root.updateWorldMatrix(true, false, true);
      uniforms.uWaterCutFrom.value.copy(root.matrixWorld).invert();
      camera.getWorldPosition(at).applyMatrix4(uniforms.uWaterCutFrom.value);
      const gone = Math.max(Math.abs(at.x - box.x), Math.abs(at.z - box.y));
      if (geometry !== drawn || gone > MASK_STEP_M) {
        drawMask(geometry);
        box.x = at.x;
        box.y = at.z;
      }
      box.z = MASK_HALF_M;
    },
    close() {
      box.z = 0;
    },
    get isOpen() {
      return box.z > 0;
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
  readonly cut: Pick<ReliefWaterCut, "open" | "close">;
  readonly look: OpenWaterLook;
  /** The water of the ground below, sRGB: far off the surface leans to it. */
  readonly paint?: number;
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
  paint,
  haze,
}: ReliefWaterOptions): CityWaterLayer {
  const view = new OpenWaterView(root, look, { liftM: LIFT_M });
  view.object.name = "city-water";
  if (paint !== undefined) view.setPaint(paint);
  haze?.(view.object);
  /** Each material with its own opacity. */
  const materials: { material: THREE.Material; opacity: number }[] = [];
  view.object.traverse((o) => {
    const { material } = o as Partial<THREE.Mesh>;
    if (material === undefined || Array.isArray(material)) return;
    materials.push({ material, opacity: material.opacity });
  });
  let share = 0;
  return {
    show(built) {
      // The page draws no models of fountains: every basin has its own jet.
      view.show(built, PLACED, false);
      if (built === undefined) cut.close();
    },
    setShare(next) {
      share = next;
      for (const { material, opacity } of materials) {
        material.opacity = opacity * share;
      }
      if (share < 1) cut.close();
    },
    step(camera, atMs) {
      view.follow(camera, share > 0);
      view.advance(atMs);
      // Under water that is still fading in the hole would show.
      if (share === 1 && view.isShown) cut.open(view.geometry, root, camera);
      else cut.close();
    },
    dispose() {
      cut.close();
      view.dispose();
    },
  };
}
