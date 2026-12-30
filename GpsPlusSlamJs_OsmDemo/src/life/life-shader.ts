/**
 * The two materials of what moves in the city: one lit material for every
 * model, which turns, bends and tints it per instance, and one for the soft
 * shadow on the ground.
 *
 * @see life-shader.ts.md
 */

import * as THREE from "three";

export interface LifeUniforms {
  readonly uLifeTime: { value: number };
  /** 0 by day, 1 at night: then lamps and windows glow. */
  readonly uLifeNight: { value: number };
  /** The unit vector to the sun. */
  readonly uLifeSun: { value: THREE.Vector3 };
  /** The cells of every flag (`flagTexture`). */
  readonly uLifeFlags: { value: THREE.Texture };
}

/** Puts `code` behind `anchor`; an anchor three.js renamed is an error. */
function after(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`no "${anchor}" to patch`);
  return source.replace(anchor, () => `${anchor}\n${code}`);
}

const VERTEX_HEAD = /* glsl */ `
uniform sampler2D uLifeFlags;
attribute vec3 lifeRgb;
attribute vec2 lifeLook;
attribute vec4 lifeMove;
attribute vec4 iPlace;
attribute vec4 iShape;
attribute vec4 iFirst;
attribute vec4 iSecond;
varying vec3 vLifeRgb;
varying vec2 vLifeGlow;
varying vec4 vLifeHide;
varying vec3 vLifeSecond;
vec3 lifeSkin(float s) {
  return s < 0.45 ? vec3(0.88, 0.70, 0.57) : s < 0.7 ? vec3(0.76, 0.55, 0.41) : s < 0.86 ? vec3(0.55, 0.37, 0.26) : vec3(0.35, 0.23, 0.17);
}
vec3 lifeHair(float s) {
  float t = fract(s * 7.3);
  return t < 0.4 ? vec3(0.17, 0.13, 0.11) : t < 0.7 ? vec3(0.36, 0.25, 0.17) : t < 0.85 ? vec3(0.62, 0.49, 0.31) : vec3(0.62, 0.61, 0.6);
}
vec3 lifePosition(vec3 p) {
  float phase = iShape.z;
  float beat = step(0.498, iSecond.a);
  float kind = lifeMove.x;
  if (kind > 0.5 && kind < 1.5) {
    float a = lifeMove.y * sin(phase) * beat;
    float y = p.y - lifeMove.z;
    p.z += -sin(a) * y;
    p.y = lifeMove.z + cos(a) * y;
  } else if (kind > 1.5 && kind < 2.5) {
    float d = abs(p.x);
    float inner = min(d, 0.28);
    float outer = max(d - 0.28, 0.0);
    float a = mix(0.13, 0.12 + 0.62 * sin(phase), beat);
    float b = mix(-0.02, 0.05 + 0.75 * sin(phase - 0.9), beat);
    p.y += sin(a) * inner + sin(b) * outer;
    p.x = sign(p.x) * (cos(a) * inner + cos(b) * outer);
  } else if (kind > 2.5 && kind < 3.5) {
    float c = cos(phase), s = sin(phase);
    vec2 q = vec2(p.x, p.y - lifeMove.z);
    p.x = c * q.x - s * q.y;
    p.y = lifeMove.z + s * q.x + c * q.y;
  } else if (kind > 3.5 && kind < 4.5) {
    float u = p.z / lifeMove.y;
    p.x += (sin(u * 6.5 - phase) * 0.032 + sin(u * 3.1 - phase * 0.6 + p.y * 9.0) * 0.024) * u;
    p.z *= 0.95;
    p.y -= u * u * 0.03 + 0.012 * sin(u * 4.0 - phase * 0.8) * u;
  } else if (kind > 4.5) {
    // Hens' heads go up and down: a peck now and then; a cow lifts hers seldom.
    float a = lifeMove.y > 1.5
      ? -0.75 * smoothstep(0.86, 0.97, sin(phase * 0.5)) + 0.05 * sin(phase * 3.0)
      : 1.05 * smoothstep(0.1, 0.7, sin(phase)) * beat;
    vec2 q = vec2(p.y - lifeMove.z, p.z - lifeMove.w);
    float c = cos(a), s = sin(a);
    p.y = lifeMove.z + c * q.x + s * q.y;
    p.z = lifeMove.w - s * q.x + c * q.y;
  }
  p *= iShape.y;
  float cr = cos(iShape.w), sr = sin(iShape.w);
  p.xy = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y);
  float cp = cos(iShape.x), sp = sin(iShape.x);
  p.yz = vec2(cp * p.y - sp * p.z, sp * p.y + cp * p.z);
  float c = cos(iPlace.w), s = sin(iPlace.w);
  return iPlace.xyz + vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}
`;

/** Every model of the city's life, in one program. */
export function lifeMaterial(
  uniforms: LifeUniforms,
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.72,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let vertex = after(shader.vertexShader, "#include <common>", VERTEX_HEAD);
    // The faces are lit by their own slope; the shadow's look-up needs one.
    vertex = after(
      vertex,
      "#include <beginnormal_vertex>",
      "objectNormal = vec3(0.0, 1.0, 0.0);",
    );
    vertex = after(
      vertex,
      "#include <begin_vertex>",
      /* glsl */ `
      transformed = lifePosition(position);
      float who = fract(iSecond.a * 1.99);
      vLifeHide = vec4(position * 2.6 + floor(who * 40.0) * 3.7, step(5.5, lifeLook.x));
      vLifeSecond = iSecond.rgb;
      vLifeRgb = lifeLook.x > 5.5 ? iFirst.rgb : lifeLook.x < 0.5 ? lifeRgb
        : lifeLook.x < 1.5 ? lifeRgb * iFirst.rgb
        : lifeLook.x < 2.5 ? lifeRgb * iSecond.rgb
        : lifeLook.x < 3.5 ? lifeSkin(who)
        : lifeLook.x < 4.5 ? lifeHair(who)
        : texelFetch(uLifeFlags, ivec2(int(lifeRgb.r * 255.0 + 0.5), int(iFirst.r * 255.0 + 0.5)), 0).rgb;
      vLifeGlow = vec2(lifeLook.y, iFirst.a);`,
    );
    shader.vertexShader = vertex;
    let fragment = after(
      shader.fragmentShader,
      "#include <common>",
      /* glsl */ `
      varying vec3 vLifeRgb;
      varying vec2 vLifeGlow;
      varying vec4 vLifeHide;
      varying vec3 vLifeSecond;
      uniform float uLifeNight;
      float lifeSieve() {
        vec2 p = floor(mod(gl_FragCoord.xy, 4.0));
        vec2 a = mod(p, 2.0), b = floor(p / 2.0);
        return (4.0 * mod(2.0 * a.x + 3.0 * a.y, 4.0) + mod(2.0 * b.x + 3.0 * b.y, 4.0) + 0.5) / 16.0;
      }`,
    );
    fragment = after(
      fragment,
      "#include <color_fragment>",
      /* glsl */ `
      if (vLifeGlow.y <= lifeSieve()) discard;
      vec3 h = vLifeHide.xyz;
      // Patches with soft outlines, other ones on each animal.
      float patches = sin(h.x * 1.3 + 1.7 * sin(h.z)) + sin(h.z * 1.9 + h.y) + 0.6 * sin(h.y * 2.7 + h.z * 0.7);
      diffuseColor.rgb *= mix(vLifeRgb, vLifeSecond, vLifeHide.w * smoothstep(0.15, 0.3, patches));`,
    );
    fragment = after(
      fragment,
      "#include <emissivemap_fragment>",
      /* glsl */ `
      float lifeKind = vLifeGlow.x;
      vec3 lifeLight = lifeKind < 0.5 ? vec3(0.0)
        : lifeKind < 1.5 ? vec3(1.0, 0.93, 0.76) * 5.0
        : lifeKind < 2.5 ? vec3(0.95, 0.06, 0.04) * 2.4
        : vec3(1.0, 0.78, 0.45) * 1.1;
      totalEmissiveRadiance += lifeLight * uLifeNight;`,
    );
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => "city-life";
  return material;
}

/**
 * The shadow a box throws on level ground: its own footprint, drawn along the
 * way from the sun. Worked out per pixel, so one square serves every thing.
 */
export function shadowMaterial(uniforms: LifeUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace;
      attribute vec4 iSize;
      uniform vec3 uLifeSun;
      varying vec2 vAt;
      varying vec2 vHalf;
      varying vec2 vDraw;
      varying float vSeen;
      void main() {
        float up = max(uLifeSun.y, 0.17);
        vec2 away = -uLifeSun.xz / up * iSize.z * step(0.0, uLifeSun.y);
        float c = cos(iPlace.w), s = sin(iPlace.w);
        // Into the frame of the thing, which looks along -z.
        vDraw = vec2(c * away.x + s * away.y, -s * away.x + c * away.y);
        vHalf = iSize.xy;
        vec2 rim = vec2(0.35 + 0.12 * iSize.x);
        vec2 low = -vHalf - rim + min(vDraw, 0.0);
        vec2 high = vHalf + rim + max(vDraw, 0.0);
        vAt = mix(low, high, position.xy);
        vSeen = fract(iSize.w);
        float slope = floor(iSize.w) / 200.0;
        vec3 at = iPlace.xyz + vec3(c * vAt.x - s * vAt.y, 0.035 - vAt.y * slope, s * vAt.x + c * vAt.y);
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
      float inBox(vec2 p, vec2 soft) {
        vec2 q = smoothstep(-soft, soft, vHalf - abs(p));
        return q.x * q.y;
      }
      void main() {
        #include <logdepthbuf_fragment>
        // Dark right under it, whatever the sun does.
        float under = inBox(vAt, vec2(0.3));
        // Where along the way from the sun the thing is nearest to this pixel.
        float thrown = 0.0;
        if (uLifeSun.y > 0.0) {
          vec2 d = vDraw;
          vec2 a = (vAt - vHalf) / (abs(d) + 1e-4) * sign(d + 1e-6);
          vec2 b = (vAt + vHalf) / (abs(d) + 1e-4) * sign(d + 1e-6);
          vec2 near = min(a, b), far = max(a, b);
          float from = max(max(near.x, near.y), 0.0), to = min(min(far.x, far.y), 1.0);
          float way = length(d);
          thrown = smoothstep(-0.05, 0.12, (to - from) * way);
        }
        float dark = max(under * 0.5, thrown * 0.42 * smoothstep(0.0, 0.12, uLifeSun.y));
        gl_FragColor = vec4(0.03, 0.04, 0.07, dark * vSeen);
      }`,
  });
}

/** The pool of light a car's lamps throw on the street, at night only. */
export function beamMaterial(uniforms: LifeUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace;
      attribute vec4 iSize;
      varying vec2 vAt;
      varying float vSeen;
      void main() {
        vAt = vec2(position.x * 2.0 - 1.0, position.y);
        vSeen = fract(iSize.w);
        float slope = floor(iSize.w) / 200.0;
        vec2 p = vec2(vAt.x * 3.4, -1.9 - vAt.y * 15.0);
        float c = cos(iPlace.w), s = sin(iPlace.w);
        vec3 at = iPlace.xyz + vec3(c * p.x - s * p.y, 0.05 - p.y * slope, s * p.x + c * p.y);
        vec4 mvPosition = modelViewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vAt;
      varying float vSeen;
      uniform float uLifeNight;
      void main() {
        #include <logdepthbuf_fragment>
        float wide = 0.28 + 0.72 * vAt.y;
        float side = 1.0 - smoothstep(0.35, 1.0, abs(vAt.x) / wide);
        float along = smoothstep(0.0, 0.12, vAt.y) * pow(1.0 - vAt.y, 1.6);
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * side * along * 0.55 * uLifeNight * vSeen, 1.0);
      }`,
  });
}
