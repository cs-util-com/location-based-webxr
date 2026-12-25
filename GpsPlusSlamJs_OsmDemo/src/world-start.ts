/**
 * The page's first picture, while the globe still loads (`?world`): sky,
 * horizon and a round Earth in the colour of the land, from the camera's own
 * place and in the light of the hour. One small program and no download, so it
 * is there with the page's first frame, where the canvas was black.
 *
 * @see world-start.ts.md
 */
import {
  Color,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";

import { handedOver, WORLD_HAND_OVER } from "./world-hand-over.js";

export const WORLD_START = Object.freeze({
  /** The Earth's mean radius: the horizon stands where the globe's does. */
  earthRadiusM: 6_371_000,
  /** The way through the air after which two thirds of the land are haze. */
  hazeM: 60_000,
  /** The sky is a third as bright this much higher. */
  skyFallM: 20_000,
  /** Lower than this the camera would look out of the ground. */
  minHeightM: 2,
});

/** The colours of the hour, linear and in the scene's units. */
export interface StartColours {
  /** The land as lit, level ground shows it. */
  readonly land: Vector3;
  readonly horizon: Color;
  /** The light of the whole sky on level ground; undefined: not known. */
  readonly skyLight: Color | undefined;
}

export interface WorldStart {
  /**
   * Draws the picture on the canvas as `camera` sees it, whose target lies on
   * the ground at `target`, from `distanceM` away along its line of sight.
   */
  draw(
    camera: PerspectiveCamera,
    target: Vector3,
    distanceM: number,
    colours: StartColours,
  ): void;
  dispose(): void;
}

/** Where a camera stands over the round Earth, for the shader. */
export interface StartView {
  /** From the Earth's centre straight up through the camera. */
  readonly up: Vector3;
  readonly heightM: number;
}

/**
 * The camera's height and its up, `offset` metres from a point on the ground
 * whose up is y.
 */
export function startViewAt(offset: Vector3): StartView {
  const { earthRadiusM, minHeightM } = WORLD_START;
  const fromCentre = offset.clone();
  fromCentre.y += earthRadiusM;
  const far = fromCentre.length();
  return {
    up: fromCentre.divideScalar(far),
    heightM: Math.max(minHeightM, far - earthRadiusM),
  };
}

const VERTEX = /* glsl */ `
uniform vec2 uHalf;
uniform mat4 uTurn;
varying vec3 vRay;
void main() {
  vec2 at = position.xy * 2.0;
  vRay = mat3( uTurn ) * vec3( at * uHalf, -1.0 );
  gl_Position = vec4( at, 0.0, 1.0 );
}`;

/**
 * The way to the ground, metres, or -1 beside the Earth. In the form without
 * a difference of two near numbers: from a street the plain one loses the
 * height in a 32-bit float.
 */
export const START_WAY_GLSL = /* glsl */ `
float startWay( float down, float height, float radius ) {
  float far = radius + height;
  float half_ = down * far;
  float c = height * ( radius + far );
  float d = half_ * half_ - c;
  if ( down <= 0.0 || d < 0.0 ) return -1.0;
  return c / ( half_ + sqrt( d ) );
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uUp;
uniform float uHeight;
uniform vec3 uLand;
uniform vec3 uHorizon;
uniform vec3 uZenith;
varying vec3 vRay;
${START_WAY_GLSL}
void main() {
  vec3 ray = normalize( vRay );
  float rise = dot( ray, uUp );
  float way = startWay( - rise, uHeight, ${WORLD_START.earthRadiusM.toFixed(1)} );
  float air = exp( - uHeight / ${WORLD_START.skyFallM.toFixed(1)} );
  float edge = sqrt( uHeight * ( 2.0 * ${WORLD_START.earthRadiusM.toFixed(1)} + uHeight ) ) / ( ${WORLD_START.earthRadiusM.toFixed(1)} + uHeight );
  vec3 sky = mix( uHorizon, uZenith, sqrt( clamp( rise + edge, 0.0, 1.0 ) ) ) * air;
  // From high up the way leads through thin air first.
  float haze = 1.0 - exp( - way * mix( 0.2, 1.0, air ) / ${WORLD_START.hazeM.toFixed(1)} );
  gl_FragColor = vec4( way < 0.0 ? sky : mix( uLand, uHorizon, haze ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The part of a `WebGLRenderer` the picture uses (a fake in unit tests). */
type StartRenderer = Pick<WebGLRenderer, "render" | "setRenderTarget">;

export function createWorldStart(renderer: StartRenderer): WorldStart {
  const uniforms = {
    /** Half the view's width and height one metre ahead. */
    uHalf: { value: new Vector2(1, 1) },
    uTurn: { value: new Matrix4() },
    uUp: { value: new Vector3(0, 1, 0) },
    uHeight: { value: 1 },
    uLand: { value: new Vector3() },
    uHorizon: { value: new Color() },
    uZenith: { value: new Color() },
  };
  const material = new ShaderMaterial({
    name: "world-start",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new Mesh(new PlaneGeometry(1, 1), material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const offset = new Vector3();
  return {
    draw(camera, target, distanceM, { land, horizon, skyLight }) {
      offset.copy(camera.position).sub(target).setLength(distanceM);
      const { up, heightM } = startViewAt(offset);
      const fov = handedOver(
        distanceM,
        camera.fov,
        WORLD_HAND_OVER.globeFovDeg,
      );
      const half = Math.tan((fov * Math.PI) / 360) / camera.zoom;
      uniforms.uHalf.value.set(half * camera.aspect, half);
      uniforms.uTurn.value.makeRotationFromQuaternion(camera.quaternion);
      uniforms.uUp.value.copy(up);
      uniforms.uHeight.value = heightM;
      uniforms.uLand.value.copy(land);
      uniforms.uHorizon.value.copy(horizon);
      uniforms.uZenith.value.copy(horizon);
      if (skyLight !== undefined) {
        // The mean of the sky, which is near the colour overhead.
        uniforms.uZenith.value.copy(skyLight).multiplyScalar(1 / Math.PI);
      }
      renderer.setRenderTarget(null);
      renderer.render(scene, flat);
    },
    dispose() {
      material.dispose();
      quad.geometry.dispose();
    },
  };
}
