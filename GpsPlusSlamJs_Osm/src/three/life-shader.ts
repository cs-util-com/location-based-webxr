/**
 * The two materials of what moves in the city: one lit material for every
 * model, which shapes, moves and tints each copy, and one for the soft shadow
 * on the ground below it.
 *
 * @see life-shader.ts.md
 */

import * as THREE from "three";

import { insertAfterAnchor } from "./shader-anchor.js";

export interface LifeUniforms {
  /** 0 by day, 1 at night: then lamps and windows glow. */
  readonly uLifeNight: { value: number };
  /** The unit vector to the sun. */
  readonly uLifeSun: { value: THREE.Vector3 };
}

/**
 * `lifeMoved` is a point of the model as the copy's clock moves it, in the
 * model's own frame. A flapping wing's hand follows its arm: the elbow lies
 * halfway out. A pecking head goes down for a moment, twice in a while, and
 * up for a look around. (Notes stand out here because a build keeps whatever
 * is inside a shader's text.)
 */
const VERTEX_HEAD = /* glsl */ `
attribute vec3 lifeShape1;
attribute vec3 lifeShape2;
attribute vec3 lifeShape3;
attribute vec3 lifeRgb;
attribute vec2 lifeLook;
attribute vec3 lifeMove;
attribute vec4 iPlace;
attribute vec4 iPose;
attribute vec4 iFirst;
attribute vec4 iSecond;
attribute vec4 iThird;
attribute vec4 iFourth;
varying vec3 vLifeRgb;
varying vec3 vLifeGlow;

vec3 lifeShape(float s) {
  if (s < 1.0) return mix(position, lifeShape1, s);
  return s < 2.0 ? mix(lifeShape1, lifeShape2, s - 1.0) : mix(lifeShape2, lifeShape3, s - 2.0);
}

vec2 lifeTurned(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

vec3 lifeMoved(vec3 p, float phase, float beat) {
  float kind = lifeMove.x;
  if (kind < 0.5) return p;
  if (kind < 1.5) {
    p.yz = lifeTurned(vec2(p.y - lifeMove.z, p.z), lifeMove.y * sin(phase) * beat) + vec2(lifeMove.z, 0.0);
  } else if (kind < 2.5) {
    float out1 = max(lifeMove.y, 1e-3);
    float d = abs(p.x);
    float inner = d * min(1.0, 0.5 / out1);
    float outer = d - inner;
    float arm = (0.10 + 0.60 * sin(phase)) * beat;
    float hand = (0.05 + 0.80 * sin(phase - 0.9)) * beat;
    p.y += sin(arm) * inner + sin(hand) * outer;
    p.x = sign(p.x) * (cos(arm) * inner + cos(hand) * outer);
  } else if (kind < 3.5) {
    float down = smoothstep(0.35, 0.85, sin(phase)) * smoothstep(-0.2, 0.3, sin(phase * 0.23));
    p.yz = lifeTurned(p.yz - lifeMove.yz, -1.25 * down * beat) + lifeMove.yz;
  } else {
    p.yz = lifeTurned(p.yz - lifeMove.yz, -phase) + lifeMove.yz;
  }
  return p;
}

vec3 lifePosition() {
  vec3 p = lifeMoved(lifeShape(iThird.a * 3.0), iPose.z, iSecond.a) * iPose.w;
  p.xy = lifeTurned(p.xy, iPose.y);
  p.yz = lifeTurned(p.yz, iPose.x);
  p.xz = lifeTurned(p.xz, iPlace.w);
  return iPlace.xyz + p;
}
`;

/** The copy's colours are sRGB bytes; the light is worked out in linear ones. */
const VERTEX_BODY = /* glsl */ `
transformed = lifePosition();
float lifeWho = lifeLook.x;
vec3 lifeTint = lifeWho < 0.5 ? vec3(1.0) : lifeWho < 1.5 ? iFirst.rgb : lifeWho < 2.5 ? iSecond.rgb : lifeWho < 3.5 ? iThird.rgb : iFourth.rgb;
vLifeRgb = lifeRgb * pow(lifeTint, vec3(2.2));
vLifeGlow = vec3(lifeLook.y, iFourth.a, iFirst.a);
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vLifeRgb;
varying vec3 vLifeGlow;
uniform float uLifeNight;
float lifeSieve() {
  vec2 p = floor(mod(gl_FragCoord.xy, 4.0));
  vec2 a = mod(p, 2.0), b = floor(p / 2.0);
  return (4.0 * mod(2.0 * a.x + 3.0 * a.y, 4.0) + mod(2.0 * b.x + 3.0 * b.y, 4.0) + 0.5) / 16.0;
}
`;

const FRAGMENT_COLOUR = /* glsl */ `
if (vLifeGlow.z <= lifeSieve()) discard;
diffuseColor.rgb *= vLifeRgb;
`;

const FRAGMENT_GLOW = /* glsl */ `
float lifeGlow = vLifeGlow.x;
vec3 lifeLight = lifeGlow < 0.5 ? vec3(0.0)
  : lifeGlow < 1.5 ? vec3(1.0, 0.93, 0.76) * 5.0
  : lifeGlow < 2.5 ? vec3(0.95, 0.06, 0.04) * 2.4
  : vec3(1.0, 0.78, 0.45) * 1.1;
totalEmissiveRadiance += lifeLight * uLifeNight * vLifeGlow.y;
`;

/** Every model of the city's life, in one program. */
export function lifeMaterial(
  uniforms: LifeUniforms,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.8,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const patched = (
      source: string,
      patches: readonly (readonly [anchor: string, code: string])[],
    ): string =>
      patches.reduce(
        (text, [anchor, code]) =>
          insertAfterAnchor(text, anchor, `\n${code}`, "the life material"),
        source,
      );
    shader.vertexShader = patched(shader.vertexShader, [
      ["#include <common>", VERTEX_HEAD],
      // The light is worked out per face. The shadow's look-up needs a normal.
      ["#include <beginnormal_vertex>", "objectNormal = vec3(0.0, 1.0, 0.0);"],
      ["#include <begin_vertex>", VERTEX_BODY],
    ]);
    shader.fragmentShader = patched(shader.fragmentShader, [
      ["#include <common>", FRAGMENT_HEAD],
      ["#include <color_fragment>", FRAGMENT_COLOUR],
      ["#include <emissivemap_fragment>", FRAGMENT_GLOW],
    ]);
  };
  material.customProgramCacheKey = () => "city-life";
  return material;
}

/**
 * The shadow a box throws on the ground: its own footprint, drawn along the
 * way from the sun. Worked out per pixel, so one square serves every thing.
 * The way is turned into the frame of the thing, which looks along -z; it is
 * dark right under the thing whatever the sun does, and `thrown` is how much of
 * the way from the sun lies over the pixel.
 */
export function lifeShadowMaterial(
  uniforms: LifeUniforms,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace;
      attribute vec4 iSize;
      attribute float iSlope;
      uniform vec3 uLifeSun;
      varying vec2 vAt;
      varying vec2 vHalf;
      varying vec2 vDraw;
      varying float vSeen;
      void main() {
        float up = max(uLifeSun.y, 0.17);
        vec2 away = -uLifeSun.xz / up * iSize.z * step(0.0, uLifeSun.y);
        float c = cos(iPlace.w), s = sin(iPlace.w);
        vDraw = vec2(c * away.x + s * away.y, -s * away.x + c * away.y);
        vHalf = iSize.xy;
        vec2 rim = vec2(0.5 * min(min(vHalf.x, vHalf.y), 0.6) + 0.02);
        vec2 low = -vHalf - rim + min(vDraw, 0.0);
        vec2 high = vHalf + rim + max(vDraw, 0.0);
        vAt = mix(low, high, position.xy);
        vSeen = iSize.w;
        vec3 at = iPlace.xyz + vec3(c * vAt.x - s * vAt.y, 0.02 - vAt.y * iSlope, s * vAt.x + c * vAt.y);
        vec4 mvPosition = modelViewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vAt;
      varying vec2 vHalf;
      varying vec2 vDraw;
      varying float vSeen;
      uniform vec3 uLifeSun;
      void main() {
        #include <logdepthbuf_fragment>
        float rim = 0.5 * min(min(vHalf.x, vHalf.y), 0.6) + 0.02;
        vec2 q = smoothstep(-rim, rim, vHalf - abs(vAt));
        float under = q.x * q.y;
        float thrown = 0.0;
        if (uLifeSun.y > 0.0) {
          vec2 d = vDraw + vec2(1e-5);
          vec2 a = (vAt - vHalf) / d, b = (vAt + vHalf) / d;
          vec2 near = min(a, b), far = max(a, b);
          float from = max(max(near.x, near.y), 0.0), to = min(min(far.x, far.y), 1.0);
          thrown = smoothstep(0.0, rim, (to - from) * length(d)) * smoothstep(0.0, 0.12, uLifeSun.y);
        }
        gl_FragColor = vec4(0.03, 0.04, 0.07, max(under * 0.5, thrown * 0.42) * vSeen);
      }`,
  });
}
