/** TRIAL. The two materials of the small geometry on fronts and roofs. */
import * as THREE from "three";

const after = (source: string, anchor: string, code: string): string => {
  if (!source.includes(anchor)) throw new Error(`no "${anchor}" to patch`);
  return source.replace(anchor, () => `${anchor}\n${code}`);
};

const SIEVE = `
float faceSieve() {
  vec2 p = floor(mod(gl_FragCoord.xy, 4.0));
  vec2 a = mod(p, 2.0), b = floor(p / 2.0);
  float fine = mod(2.0 * a.x + 3.0 * a.y, 4.0);
  float coarse = mod(2.0 * b.x + 3.0 * b.y, 4.0);
  return (4.0 * fine + coarse + 0.5) / 16.0;
}
float faceHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/* The share of a pixel at x, d wide, that bars w wide every 1 cover. */
float faceTrain(float x, float d, float w) {
  float a = x + 0.5 * d, b = x - 0.5 * d;
  return clamp((floor(a) * w + min(fract(a), w) - floor(b) * w - min(fract(b), w)) / max(d, 1e-5), 0.0, 1.0);
}
`;

const PAINT = `
float faceSeen = 1.0 - smoothstep(0.75, 1.0, length(vViewPosition) / (vFacePaint.a * 1020.0));
vec3 faceTone = pow(vFacePaint.rgb, vec3(2.2));
vec2 fuv = vFaceFx.xy;
vec2 fd = max(fwidth(fuv), vec2(1e-4));
int faceKind = int(vFaceFx.z + 0.5);
float faceShine = 0.0;
if (faceKind == 1) {
  float c = max(faceTrain(fuv.x / 0.13, fd.x / 0.13, 0.2), step(0.93, fuv.y));
  faceSeen *= max(c, step(fuv.y, 0.06));
} else if (faceKind == 2) {
  faceTone = mix(faceTone, vec3(0.86, 0.84, 0.78), faceTrain(fuv.x / 0.56, fd.x / 0.56, 0.5));
} else if (faceKind == 3) {
  faceShine = 1.0;
  faceTone *= 0.75 + 0.5 * fuv.y;
} else if (faceKind == 4) {
  vec2 q = fract(fuv / 1.7);
  vec2 e = fd / 1.7;
  float w = 0.06;
  float near = min(abs(q.x - q.y), abs(q.x + q.y - 1.0));
  float c = 1.0 - smoothstep(w, w + e.x + e.y, near);
  float rim = max(1.0 - smoothstep(0.09, 0.09 + e.x, min(fuv.x, vFaceWide - fuv.x) / 1.7), 1.0 - smoothstep(0.05, 0.05 + e.y, min(q.y, 1.0 - q.y)));
  faceSeen *= mix(max(c, rim), 0.42, clamp((e.x + e.y) * 1.2 - 0.25, 0.0, 1.0));
} else if (faceKind == 5) {
  vec2 q = vec2(fuv.x / 0.3, fuv.y);
  float letter = step(0.16, faceHash(vec2(floor(q.x), 3.0))) * step(0.2, fract(q.x)) * step(0.3, q.y) * step(q.y, 0.7);
  letter *= step(0.32, faceHash(floor(vec2(q.x * 4.0, q.y * 9.0))) + 0.15);
  float ink = dot(faceTone, vec3(0.33)) > 0.3 ? 0.03 : 0.8;
  faceTone = mix(faceTone, vec3(ink), letter * clamp(1.4 - fd.x * 9.0, 0.35, 1.0));
} else if (faceKind == 7) {
  faceTone *= 1.0 - 0.35 * faceTrain(fuv.y * 14.0, fd.y * 14.0, 0.35);
} else if (faceKind == 8) {
  float line = max(faceTrain(fuv.x / 1.05, fd.x / 1.05, 0.05), faceTrain(fuv.y * 2.0, fd.y * 2.0, 0.04));
  float cell = max(faceTrain(fuv.x / 0.175, fd.x / 0.175, 0.06), 0.0);
  faceTone = mix(vec3(0.012, 0.022, 0.06) + 0.02 * cell, vec3(0.45), line);
  faceShine = 0.8;
} else if (faceKind == 9) {
  float r = length(fuv);
  if (r > 1.0) discard;
  float ang = atan(fuv.x, fuv.y) / 6.2831853;
  float tick = step(0.74, r) * step(r, 0.9) * step(0.8, abs(fract(ang * 12.0) - 0.5) * 2.0);
  float h1 = step(abs(fuv.x * 0.5 - fuv.y * 0.866), 0.06) * step(0.0, fuv.x * 0.866 + fuv.y * 0.5) * step(r, 0.5);
  float h2 = step(abs(fuv.x * 0.866 + fuv.y * 0.5), 0.045) * step(0.0, -fuv.x * 0.5 + fuv.y * 0.866) * step(r, 0.75);
  float ring = step(0.93, r);
  faceTone = mix(vec3(0.82, 0.8, 0.72), vec3(0.03), max(max(tick, ring), max(h1, h2)));
} else if (faceKind == 10) {
  faceTone *= (0.86 + 0.22 * faceHash(vec2(floor(fuv.x / 0.22), 1.0))) * (1.0 - 0.4 * faceTrain(fuv.x / 0.22, fd.x / 0.22, 0.1));
} else if (faceKind == 11) {
  float n = faceHash(floor(vFaceAt.xz * 7.0 + vec2(floor(vFaceAt.y * 7.0) * 3.0, 0.0)));
  float m = faceHash(floor(vFaceAt.xz * 2.3 + vec2(floor(vFaceAt.y * 2.3) * 3.0, 0.0)) + 40.0);
  faceTone *= 0.3 + 0.5 * mix(0.5, n, clamp(1.3 - 0.03 * length(vViewPosition), 0.0, 1.0)) + 0.35 * m;
} else if (faceKind == 12) {
  faceShine = 0.9;
}
if (faceSeen <= faceSieve()) discard;
diffuseColor.rgb *= faceTone;
`;

export function facadeMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    userData: { neutralSurface: true },
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = after(
      after(
        shader.vertexShader,
        "#include <common>",
        "attribute vec4 facePaint;\nattribute vec3 faceFx;\nvarying vec4 vFacePaint;\nvarying vec3 vFaceFx;\nvarying vec3 vFaceAt;",
      ),
      "#include <begin_vertex>",
      "vFacePaint = facePaint;\nvFaceFx = faceFx;\nvFaceAt = position;",
    );
    let f = after(
      shader.fragmentShader,
      "#include <common>",
      `varying vec4 vFacePaint;\nvarying vec3 vFaceFx;\nvarying vec3 vFaceAt;\nconst float vFaceWide = 1.7;\n${SIEVE}`,
    );
    f = after(f, "#include <color_fragment>", PAINT);
    f = after(
      f,
      "#include <roughnessmap_fragment>",
      "roughnessFactor = mix(roughnessFactor, 0.12, faceShine);",
    );
    f = after(
      f,
      "#include <metalnessmap_fragment>",
      "metalnessFactor = faceKind == 12 ? 0.75 : metalnessFactor;",
    );
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => "facade-trial";
  return material;
}

export function shadeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: `
attribute vec2 shadeAt;
varying float vShade;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vShade = shadeAt.x * (1.0 - smoothstep(0.6, 1.0, length(mvPosition.xyz) / shadeAt.y));
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: `
varying float vShade;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(0.02, 0.02, 0.035, vShade);
}`,
  });
}
