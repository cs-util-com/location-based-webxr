/**
 * Trials of cheap picture effects (`?fx=grade,film:0.6,...`): a name, and
 * after a colon its strength, 1 without. Nothing of it runs without the key.
 *
 * Two kinds. The first changes the light or a material and costs no pass:
 * `longsun`, `contrast`, `gain`, `hill`, `crease`, `treecast`. The second
 * works on the finished picture, all of them in ONE pass over a copy of the
 * canvas, compiled with only the effects that are on: `ao`, `grade`, `film`,
 * `local`, `glow`, `farblur`, `tilt`, `grain`, `sharp`, `vignette`, `shafts`,
 * `smooth`.
 *
 * @see fx-trial.ts.md
 */
import * as THREE from "three";
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { gridOffsets, type HeightfieldData } from "osm-h3";

const LIGHT_FX = [
  "longsun",
  "contrast",
  "gain",
  "hill",
  "crease",
  "treecast",
] as const;
const PASS_FX = [
  "ao",
  "grade",
  "film",
  "local",
  "glow",
  "farblur",
  "tilt",
  "grain",
  "sharp",
  "vignette",
  "shafts",
  "smooth",
] as const;
type FxName = (typeof LIGHT_FX)[number] | (typeof PASS_FX)[number];

/** The effects a link names; undefined without the key. */
export function fxAtBoot(search: string): string | undefined {
  return new URLSearchParams(search).get("fx") ?? undefined;
}

function parseFx(text: string): Map<FxName, number> {
  const known: readonly string[] = [...LIGHT_FX, ...PASS_FX];
  const out = new Map<FxName, number>();
  for (const part of text.split(",")) {
    const [name = "", value] = part.split(":");
    const strength = value === undefined ? 1 : Number(value);
    if (known.includes(name) && Number.isFinite(strength))
      out.set(name as FxName, strength);
  }
  return out;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;

/*
 * The canvas holds output colours (tone mapped, sRGB encoded), and all of
 * this works on them as they are.
 */
const FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uPicture;
uniform sampler2D uDepth;
uniform float uHasDepth;
uniform mat4 uInverseProjection;
uniform vec2 uSize;
uniform vec3 uSunAt; // uv, and whether it is before the camera
uniform float uFocalPx;
varying vec2 vUv;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float luma(vec3 c) { return dot(c, LUMA); }
float grainAt(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 viewAt(vec2 uv) {
  float z = textureLod(uDepth, uv, 0.0).r;
  vec4 v = uInverseProjection * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}
// A mip level read as a tent of four, or its squares show.
vec3 soft(vec2 uv, float lod) {
  vec2 d = 0.5 * exp2(lod) / uSize;
  return 0.25 * (textureLod(uPicture, uv + d, lod).rgb + textureLod(uPicture, uv - d, lod).rgb
    + textureLod(uPicture, uv + vec2(d.x, -d.y), lod).rgb + textureLod(uPicture, uv + vec2(-d.x, d.y), lod).rgb);
}
void main() {
  vec2 px = 1.0 / uSize;
  vec3 c = texture2D(uPicture, vUv).rgb;
  float z = uHasDepth > 0.5 ? textureLod(uDepth, vUv, 0.0).r : 1.0;
  float land = z < 1.0 ? 1.0 : 0.0;
  vec3 at = land > 0.5 ? viewAt(vUv) : vec3(0.0, 0.0, -1e6);
  float far = -at.z;
#ifdef FX_SMOOTH
  {
    float n = luma(texture2D(uPicture, vUv + vec2(0.0, px.y)).rgb);
    float s = luma(texture2D(uPicture, vUv - vec2(0.0, px.y)).rgb);
    float e = luma(texture2D(uPicture, vUv + vec2(px.x, 0.0)).rgb);
    float w = luma(texture2D(uPicture, vUv - vec2(px.x, 0.0)).rgb);
    float m = luma(c);
    float range = max(m, max(max(n, s), max(e, w))) - min(m, min(min(n, s), min(e, w)));
    if (range > 0.06) {
      vec2 along = vec2(n - s, w - e);
      along /= max(max(abs(along.x), abs(along.y)), 1e-4);
      vec3 two = 0.5 * (texture2D(uPicture, vUv + 0.5 * along * px).rgb + texture2D(uPicture, vUv - 0.5 * along * px).rgb);
      c = mix(c, two, FX_SMOOTH);
    }
  }
#endif
#ifdef FX_SHARP
  {
    vec3 a = texture2D(uPicture, vUv + vec2(px.x, 0.0)).rgb;
    vec3 b = texture2D(uPicture, vUv - vec2(px.x, 0.0)).rgb;
    vec3 d = texture2D(uPicture, vUv + vec2(0.0, px.y)).rgb;
    vec3 e = texture2D(uPicture, vUv - vec2(0.0, px.y)).rgb;
    vec3 lo = min(c, min(min(a, b), min(d, e)));
    vec3 hi = max(c, max(max(a, b), max(d, e)));
    c = clamp(c + FX_SHARP * 0.6 * (c - 0.25 * (a + b + d + e)), lo - 0.04, hi + 0.04);
  }
#endif
#ifdef FX_FARBLUR
  {
    float t = land * smoothstep(3000.0, 12000.0, far) * FX_FARBLUR;
    if (t > 0.01) c = mix(c, soft(vUv, 1.4 * t), min(1.0, 2.0 * t));
  }
#endif
#ifdef FX_TILT
  {
    float t = smoothstep(0.06, 0.4, abs(vUv.y - 0.42)) * FX_TILT;
    if (t > 0.01) c = mix(c, soft(vUv, 3.2 * t), min(1.0, 2.0 * t));
  }
#endif
#ifdef FX_AO
  if (land > 0.5 && far < 4000.0) {
    vec3 dx = dFdx(at), dy = dFdy(at);
    vec3 r = viewAt(vUv + vec2(px.x, 0.0)) - at, l = at - viewAt(vUv - vec2(px.x, 0.0));
    vec3 u = viewAt(vUv + vec2(0.0, px.y)) - at, d = at - viewAt(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float reach = clamp(0.02 * far, 1.8, 16.0);
    float reachPx = min(reach * uFocalPx / far, 120.0);
    float turn = 6.2831853 * grainAt(gl_FragCoord.xy);
    float sum = 0.0;
    for (int i = 0; i < 12; i++) {
      float k = (float(i) + 0.5) / 12.0;
      float a = turn + float(i) * 2.3999632;
      vec3 v = viewAt(vUv + vec2(cos(a), sin(a)) * k * reachPx * px) - at;
      float vv = dot(v, v);
      float bias = 0.02 * reach + 0.0008 * far;
      sum += max(0.0, dot(v, n) - bias) / sqrt(vv + 1e-4) * max(0.0, 1.0 - vv / (reach * reach * 2.0));
    }
    float open = 1.0 - min(0.75, FX_AO * 1.7 * sum / 12.0) * (1.0 - smoothstep(2500.0, 4000.0, far));
    // Light surfaces stay clear and the shade is not black but a little blue.
    c *= mix(vec3(1.0), vec3(open, mix(open, 1.0, 0.04), mix(open, 1.0, 0.1)), 1.0);
  }
#endif
#ifdef FX_LOCAL
  {
    float around = luma(soft(vUv, 5.0)) * 0.5 + luma(soft(vUv, 6.5)) * 0.5;
    float lift = pow(max(luma(c), 0.02) / max(around, 0.02), 0.35 * FX_LOCAL);
    c *= clamp(lift, 0.86, 1.16);
  }
#endif
#ifdef FX_GLOW
  {
// What is bright is measured against the whole picture: a lamp at night, a
    // white cloud by day.
    float mean = luma(textureLod(uPicture, vec2(0.5), 9.0).rgb);
    float from = mix(0.2, 0.62, smoothstep(0.12, 0.4, mean));
    vec3 g = max(soft(vUv, 1.8) - from, 0.0) * mix(2.2, 1.0, smoothstep(0.12, 0.4, mean))
      + max(soft(vUv, 3.2) - from * 0.9, 0.0) * mix(2.6, 1.0, smoothstep(0.12, 0.4, mean))
      + max(soft(vUv, 5.0) - from * 0.84, 0.0);
    g *= 0.55 * FX_GLOW;
    c = 1.0 - (1.0 - c) * (1.0 - min(g, 0.5));
  }
#endif
#ifdef FX_SHAFTS
  if (uSunAt.z > 0.5) {
    vec2 step1 = (uSunAt.xy - vUv) / 20.0;
    float sum = 0.0;
    vec2 p = vUv + step1 * grainAt(gl_FragCoord.xy);
    for (int i = 0; i < 20; i++) {
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0)
        sum += smoothstep(0.62, 0.95, luma(textureLod(uPicture, p, 2.0).rgb)) * (1.0 - float(i) / 40.0);
      p += step1;
    }
    float near = 1.0 - smoothstep(0.0, 1.1, length((uSunAt.xy - vUv) * vec2(uSize.x / uSize.y, 1.0)));
    c = 1.0 - (1.0 - c) * (1.0 - FX_SHAFTS * 0.45 * near * sum / 15.0 * vec3(1.0, 0.86, 0.62));
  }
#endif
#ifdef FX_FILM
  {
    // Bent by the brightness, not per channel, or every colour gets louder.
    float y = max(luma(c), 1e-3);
    float s = y * y * (3.0 - 2.0 * y);
    s = mix(s, 1.0 - pow(1.0 - s, 1.18), 0.5);
    float k = mix(1.0, max(s / y, 0.84), 0.7 * FX_FILM);
    c = mix(vec3(y * k), c * k, 1.0 - 0.12 * FX_FILM);
  }
#endif
#ifdef FX_GRADE
  {
    float y = luma(c);
    float green = clamp(4.0 * (c.g - max(c.r, c.b)) / max(c.g, 0.05), 0.0, 1.0);
    // Leaves and grass: less loud and a step toward olive.
    vec3 olive = mix(vec3(y), c, 0.66) * vec3(1.03, 0.97, 1.0);
    c = mix(c, olive, green * FX_GRADE);
    // Shade a little blue, light a little warm.
    vec3 split = mix(vec3(0.95, 0.99, 1.07), vec3(1.03, 1.005, 0.965), smoothstep(0.12, 0.75, y));
    c = mix(c, c * split, FX_GRADE);
  }
#endif
#ifdef FX_VIGNETTE
  c *= 1.0 - 0.3 * FX_VIGNETTE * smoothstep(0.35, 1.0, length((vUv - 0.5) * vec2(1.0, 1.25)) * 1.35);
#endif
#ifdef FX_GRAIN
  {
    float a = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
    float b = fract(sin(dot(floor(gl_FragCoord.xy), vec2(39.3461, 11.135))) * 24634.6345);
    c += FX_GRAIN * 0.05 * (a + b - 1.0) * (1.0 - 0.6 * luma(c));
  }
#endif
  // Half a step of noise hides the bands an 8-bit picture gets when bent.
  c += (grainAt(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

interface FxParts {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  /** The camera the frame on the canvas was drawn with. */
  readonly camera: () => THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly ground: THREE.Mesh;
  readonly groundMaterial: THREE.Material;
  /** Aims the sun again, for `longsun` and `gain`. */
  readonly aimAgain: () => void;
  readonly castTrees: (on: boolean) => void;
  readonly requestFrame: () => void;
}

export interface FxTrial {
  /** The direction the sun light comes from: `longsun` holds it lower. */
  sunDirection(direction: { x: number; y: number; z: number }): {
    x: number;
    y: number;
    z: number;
  };
  surfaceGain(gain: number): number;
  setTerrain(field: HeightfieldData | undefined): void;
  /** Before the frame's lights are read; returns what puts them back. */
  light(): () => void;
  /** After the whole picture, on the canvas. */
  finish(): void;
}

/** The sun light is held under this height, degrees, at strength 1. */
const LONG_SUN_DEG = 42;

export function createFxTrial(text: string, parts: FxParts): FxTrial {
  const { renderer } = parts;
  let on = parseFx(text);
  const of = (name: FxName) => on.get(name) ?? 0;
  let field: HeightfieldData | undefined;
  let sunDir = { x: 0, y: 1, z: 0 };
  let shadedFor = "";

  const reliefOn = { value: 0 };
  chainShaderPatch(
    parts.groundMaterial,
    (shader) => {
      shader.uniforms["uFxRelief"] = reliefOn;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float fxRelief;\nvarying float vFxRelief;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvFxRelief = fxRelief;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uFxRelief;\nvarying float vFxRelief;",
        )
        .replace(
          "#include <opaque_fragment>",
          "if (uFxRelief > 0.5) outgoingLight *= vFxRelief;\n#include <opaque_fragment>",
        );
    },
    "fx-relief",
  );

  /** The light of a slope and the shade of a hollow, per ground vertex. */
  const shadeRelief = () => {
    const hill = of("hill");
    const crease = of("crease");
    reliefOn.value = hill > 0 || crease > 0 ? 1 : 0;
    if (field === undefined || !field.hasData || reliefOn.value === 0) return;
    const geometry = parts.ground.geometry as THREE.BufferGeometry;
    const { side, heights } = field;
    if (geometry.getAttribute("position").count !== side * side) return;
    const key = `${geometry.uuid} ${hill} ${crease} ${sunDir.x.toFixed(2)} ${sunDir.z.toFixed(2)}`;
    if (key === shadedFor) return;
    shadedFor = key;
    const started = performance.now();
    const lines = gridOffsets(field);
    const flat = Math.hypot(sunDir.x, sunDir.z) || 1;
    // A map maker's light: from the sun's side, 35 degrees up at any hour.
    const lift = Math.tan((35 * Math.PI) / 180);
    const [lx, ly] = [sunDir.x / flat, -sunDir.z / flat];
    const blurred = [3, 10].map((r) => boxBlur(heights, side, r));
    const out = new Float32Array(side * side);
    for (let j = 0; j < side; j++) {
      const ja = Math.max(0, j - 1);
      const jb = Math.min(side - 1, j + 1);
      for (let i = 0; i < side; i++) {
        const ia = Math.max(0, i - 1);
        const ib = Math.min(side - 1, i + 1);
        const k = j * side + i;
        const dx =
          (heights[j * side + ib]! - heights[j * side + ia]!) /
          (lines[ib]! - lines[ia]!);
        const dy =
          (heights[jb * side + i]! - heights[ja * side + i]!) /
          (lines[jb]! - lines[ja]!);
        const lit =
          (lift - dx * lx - dy * ly) / Math.sqrt(1 + dx * dx + dy * dy) / lift;
        const cell = lines[ib]! - lines[i]! || lines[i]! - lines[ia]!;
        const h = heights[k]!;
        const hollow =
          ((blurred[0]![k]! - h) / (3 * cell)) * 5 +
          ((blurred[1]![k]! - h) / (10 * cell)) * 3.2;
        const shade =
          (1 + hill * 0.75 * (Math.min(1.45, Math.max(0.3, lit)) - 1)) *
          (1 - crease * Math.min(0.4, Math.max(-0.2, hollow)));
        // The mesh's rows run from north to south.
        out[(side - 1 - j) * side + i] = Number.isFinite(shade) ? shade : 1;
      }
    }
    geometry.setAttribute("fxRelief", new THREE.BufferAttribute(out, 1));
    console.info(
      `fx relief: ${side * side} vertices in ${(performance.now() - started).toFixed(0)} ms`,
    );
  };

  const material = new THREE.ShaderMaterial({
    name: "fx-trial",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uPicture: { value: null },
      uDepth: { value: null },
      uHasDepth: { value: 0 },
      uInverseProjection: { value: new THREE.Matrix4() },
      uSize: { value: new THREE.Vector2() },
      uSunAt: { value: new THREE.Vector3() },
      uFocalPx: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new THREE.Vector2();
  let picture: THREE.FramebufferTexture | undefined;

  const compile = () => {
    const defines: Record<string, string> = {};
    for (const name of PASS_FX) {
      const strength = of(name);
      if (strength > 0)
        defines[`FX_${name.toUpperCase()}`] = strength.toFixed(3);
    }
    material.defines = defines;
    material.needsUpdate = true;
  };

  const apply = () => {
    compile();
    parts.castTrees(of("treecast") > 0);
    parts.aimAgain();
    shadeRelief();
    parts.requestFrame();
  };

  const sunAt = new THREE.Vector3();
  const trial: FxTrial = {
    sunDirection(direction) {
      sunDir = { ...direction };
      const share = of("longsun");
      const height = (Math.asin(direction.y) * 180) / Math.PI;
      const most = LONG_SUN_DEG + (1 - Math.min(1, share)) * 48;
      if (share <= 0 || height <= most) return direction;
      const up = Math.sin((most * Math.PI) / 180);
      const flat = Math.hypot(direction.x, direction.z) || 1;
      const out = Math.sqrt(1 - up * up) / flat;
      return { x: direction.x * out, y: up, z: direction.z * out };
    },
    surfaceGain: (gain) =>
      on.has("gain") ? 1 + (gain - 1) * (1 - of("gain")) : gain,
    setTerrain(next) {
      field = next;
      shadeRelief();
    },
    light() {
      shadeRelief();
      const k = of("contrast");
      if (k <= 0) return () => undefined;
      const fill = parts.scene.getObjectByName("map-look-fill") as
        THREE.HemisphereLight | undefined;
      const { sun } = parts;
      const was = [
        sun.intensity,
        fill?.intensity ?? 0,
        parts.scene.environmentIntensity,
      ] as const;
      // Only by day: at a low sun the sky is the light there is.
      const day = THREE.MathUtils.smoothstep(sunDir.y, 0.1, 0.45) * k;
      sun.intensity *= 1 + 0.3 * day;
      if (fill) fill.intensity *= 1 - 0.55 * day;
      parts.scene.environmentIntensity *= 1 - 0.45 * day;
      return () => {
        sun.intensity = was[0];
        if (fill) fill.intensity = was[1];
        parts.scene.environmentIntensity = was[2];
      };
    },
    finish() {
      copy();
      if (Object.keys(material.defines).length > 0) paint();
    },
  };
  let depthTarget: THREE.WebGLRenderTarget | undefined;
  let depthOk = false;
  /** The canvas's own depth: land, houses and trees, without drawing again. */
  const copyDepth = (gl: WebGL2RenderingContext) => {
    if (depthTarget?.width !== size.x || depthTarget.height !== size.y) {
      depthTarget?.depthTexture?.dispose();
      depthTarget?.dispose();
      depthTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
        depthTexture: new THREE.DepthTexture(
          size.x,
          size.y,
          THREE.UnsignedInt248Type,
        ),
        stencilBuffer: true,
      });
      depthTarget.depthTexture!.format = THREE.DepthStencilFormat;
      renderer.initRenderTarget(depthTarget);
    }
    const { __webglFramebuffer: to } = renderer.properties.get(depthTarget) as {
      __webglFramebuffer: WebGLFramebuffer;
    };
    while (gl.getError() !== gl.NO_ERROR);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    const { x, y } = size;
    gl.blitFramebuffer(0, 0, x, y, 0, 0, x, y, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    const error = gl.getError();
    if (error !== gl.NO_ERROR) console.error(`fx depth copy: ${error}`);
    depthOk = error === gl.NO_ERROR;
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  const copy = () => {
    renderer.getDrawingBufferSize(size);
    if (picture?.image.width !== size.x || picture.image.height !== size.y) {
      picture?.dispose();
      picture = new THREE.FramebufferTexture(size.x, size.y);
      picture.minFilter = THREE.LinearMipmapLinearFilter;
      picture.magFilter = THREE.LinearFilter;
      picture.generateMipmaps = true;
    }
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(null);
    renderer.copyFramebufferToTexture(picture);
    // three.js copies the picture only; its smaller copies are ours to ask for.
    const gl = renderer.getContext();
    renderer.state.bindTexture(
      gl.TEXTURE_2D,
      (renderer.properties.get(picture) as { __webglTexture: WebGLTexture })
        .__webglTexture,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    renderer.state.unbindTexture();
    copyDepth(renderer.getContext() as WebGL2RenderingContext);
    renderer.setRenderTarget(target);
  };
  const paint = () => {
    const { autoClear } = renderer;
    const target = renderer.getRenderTarget();
    renderer.setRenderTarget(null);
    const u = material.uniforms;
    const eye = parts.camera();
    u["uPicture"]!.value = picture;
    u["uHasDepth"]!.value = depthOk ? 1 : 0;
    u["uDepth"]!.value = depthTarget?.depthTexture ?? null;
    (u["uInverseProjection"]!.value as THREE.Matrix4).copy(
      eye.projectionMatrixInverse,
    );
    (u["uSize"]!.value as THREE.Vector2).copy(size);
    u["uFocalPx"]!.value =
      (0.5 * size.y) / Math.tan(THREE.MathUtils.degToRad(eye.fov / 2));
    sunAt
      .set(sunDir.x, sunDir.y, sunDir.z)
      .multiplyScalar(1e5)
      .add(eye.position)
      .applyMatrix4(eye.matrixWorldInverse);
    const before = sunAt.z < 0;
    sunAt.applyMatrix4(eye.projectionMatrix);
    (u["uSunAt"]!.value as THREE.Vector3).set(
      sunAt.x * 0.5 + 0.5,
      sunAt.y * 0.5 + 0.5,
      before && sunDir.y > -0.05 ? 1 : 0,
    );
    renderer.autoClear = false;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(target);
    }
  };
  compile();
  // For the picture tool: other effects without loading the page again.
  (window as unknown as Record<string, unknown>)["__fxSet"] = (
    next: string,
  ) => {
    on = parseFx(next);
    apply();
  };
  // The effects of the pass alone, on the frame that stands.
  (window as unknown as Record<string, unknown>)["__fxPass"] = (
    next: string,
  ) => {
    const pass = parseFx(next);
    for (const name of PASS_FX) on.delete(name);
    for (const [name, strength] of pass) on.set(name, strength);
    compile();
    paint();
  };
  queueMicrotask(apply);
  return trial;
}

/** The mean over a square of `2 r + 1` posts, edges clamped. */
function boxBlur(heights: Float32Array, side: number, r: number): Float32Array {
  const pass = (from: Float32Array, along: number, across: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < side; line++) {
      const at = (i: number) =>
        from[line * across + Math.min(side - 1, Math.max(0, i)) * along]!;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < side; i++) {
        to[line * across + i * along] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return to;
  };
  return pass(pass(heights, 1, side), side, 1);
}
