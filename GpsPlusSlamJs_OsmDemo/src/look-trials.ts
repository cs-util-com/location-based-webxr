/**
 * Two looks to judge by picture, each behind a link key and off without it:
 *
 * - `watermirror=1`: houses and bridges mirrored in river and lake. The town is
 *   drawn once from straight above into a small picture (colour and height).
 *   Each pixel of water follows its mirrored ray over that picture.
 * - `roofedge=1`: a thin dark line and a soft shadow under the eaves, from how
 *   far below its wall's top a pixel lies.
 *
 * A prototype: nothing is patched, drawn or allocated without a key.
 */
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import * as THREE from "three";

/** Metres from the middle of the picture to its edge, and texels across. */
const HALF_M = 512;
const TEXELS = 1024;
/** The view moves this far before the picture is drawn again. */
const MOVE_M = 160;
/** A wall leans out by this at its foot, so that it is seen from above. */
const LEAN_M = 1.5;

export interface LookTrialFrame {
  readonly renderer: THREE.WebGLRenderer;
  readonly target: THREE.Vector3;
  /** Houses, bridges and roads hang here. */
  readonly city: THREE.Object3D;
  readonly water: THREE.Material | undefined;
}

export function lookTrialsAtBoot(search: string): LookTrials | undefined {
  const params = new URLSearchParams(search);
  const mirror = Number(params.get("watermirror") ?? 0) > 0;
  const edge = Number(params.get("roofedge") ?? 0) > 0;
  return mirror || edge ? new LookTrials(mirror, edge) : undefined;
}

const put = (text: string, anchor: string, code: string): string => {
  if (!text.includes(anchor)) throw new Error(`look trial: no "${anchor}"`);
  return text.replace(anchor, () => code);
};

const PLAN_VERTEX = /* glsl */ `
varying vec3 vTone;
varying vec3 vFace;
varying float vHigh;
#ifdef BY_LOOKS
attribute vec3 lookColour0;
#if BY_LOOKS > 1
attribute vec3 lookColour1;
#endif
#if BY_LOOKS > 2
attribute vec3 lookColour2;
#endif
#if BY_LOOKS > 3
attribute vec3 lookColour3;
#endif
uniform vec4 trimWeights;
vec3 plain(vec3 c) { return pow(c, vec3(2.2)); }
#else
attribute vec3 color;
#endif
#ifdef LEANS
attribute float aHeight01;
#endif
void main() {
  #ifdef BY_LOOKS
  vTone = trimWeights.x * plain(lookColour0);
  #if BY_LOOKS > 1
  vTone += trimWeights.y * plain(lookColour1);
  #endif
  #if BY_LOOKS > 2
  vTone += trimWeights.z * plain(lookColour2);
  #endif
  #if BY_LOOKS > 3
  vTone += trimWeights.w * plain(lookColour3);
  #endif
  #else
  vTone = color;
  #endif
  vFace = normal;
  vec4 at = modelMatrix * vec4(position, 1.0);
  vHigh = at.y;
  #ifdef LEANS
  if (abs(normal.y) < 0.3) at.xz += normal.xz * (1.0 - aHeight01) * ${LEAN_M.toFixed(1)};
  #endif
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

/** The left half holds colour and height, the right half the way it faces. */
const PLAN_FRAGMENT = /* glsl */ `
uniform float faces;
varying vec3 vTone;
varying vec3 vFace;
varying float vHigh;
void main() { gl_FragColor = vec4(faces > 0.5 ? normalize(vFace) : vTone, vHigh); }`;

const MIRROR_PARS = /* glsl */ `
uniform sampler2D ltPlan;
uniform vec4 ltSquare;
vec4 ltPlanAt(vec2 at, float half_) {
  vec2 uv = (at - ltSquare.xy) / (2.0 * ltSquare.z) + 0.5;
  uv.y = 1.0 - uv.y;
  if (min(uv.x, uv.y) < 0.002 || max(uv.x, uv.y) > 0.998) return vec4(0.0, 0.0, 0.0, -9999.0);
  vec4 there = textureLod(ltPlan, vec2((uv.x + half_) * 0.5, uv.y), 0.0);
  // Nothing stands here: the picture was cleared to zero.
  if (dot(abs(there.rgb), vec3(1.0)) == 0.0) there.a = -9999.0;
  return there;
}
vec3 ltLight(vec2 spot, vec3 way, float below, vec3 toSun, vec3 sun, vec3 around) {
  vec3 face = ltPlanAt(spot, 1.0).xyz;
  vec3 tone = ltPlanAt(spot, 0.0).rgb;
  if (below > 0.5 && face.y > 0.3) {
    // Well below the top it is the wall that is seen, and the picture holds the
    // roof here: the wall's foot leans out a little nearer to the eye.
    vec2 back = normalize(way.xz);
    face = vec3(-back.x, 0.0, -back.y);
    tone = vec3(0.52, 0.48, 0.43);
    for (int k = 1; k < 5; k++) {
      vec2 at = spot - back * 0.45 * float(k);
      vec4 wall = ltPlanAt(at, 1.0);
      if (wall.a > -9000.0 && abs(wall.y) < 0.3) { face = wall.xyz; tone = ltPlanAt(at, 0.0).rgb; break; }
    }
  }
  face = normalize(face + vec3(0.0, 0.001, 0.0));
  // Walls get the ground's light too, which the water's own sum leaves out.
  return tone * (sun * max(0.0, dot(face, toSun)) + around * (1.7 - 0.2 * face.y));
}
// What stands in the way of a ray over the water: its light, and how surely.
vec4 ltMirrored(vec3 from, vec3 way, vec3 toSun, vec3 sun, vec3 around) {
  float before = 0.0;
  float far = 1.0;
  float step_ = 1.2;
  // A ray that just clears a roof is half a hit: the waves blur the edge.
  float close = 0.0;
  vec2 closeAt = from.xz;
  for (int i = 0; i < 44; i++) {
    vec3 at = from + way * far;
    float over = ltPlanAt(at.xz, 0.0).a - at.y;
    if (over > 0.0) {
      float near = before;
      for (int k = 0; k < 4; k++) {
        float mid = 0.5 * (near + far);
        vec3 m = from + way * mid;
        if (ltPlanAt(m.xz, 0.0).a > m.y) far = mid; else near = mid;
      }
      float sure = max(close, 0.5 + 0.5 * smoothstep(0.0, 0.05 * far, over));
      vec3 hit = from + way * far;
      return vec4(ltLight(hit.xz, way, ltPlanAt(hit.xz, 0.0).a - hit.y, toSun, sun, around), sure * (1.0 - smoothstep(320.0, 460.0, far)));
    }
    float nearly = 0.5 * (1.0 - smoothstep(0.0, 0.05 * far, -over));
    if (nearly > close) { close = nearly; closeAt = at.xz; }
    before = far;
    far += step_;
    step_ = min(step_ * 1.09, 14.0);
  }
  return close > 0.0 ? vec4(ltLight(closeAt, way, 0.0, toSun, sun, around), close) : vec4(0.0);
}`;

const MIRROR = /* glsl */ `
  vec4 ltHouse = vec4(0.0);
  if (ltSquare.w > 0.5 && mirror > 0.02) {
    // The water's own mirrored ray: one that would dip below is folded up.
    vec3 ltWay = vec3(2.0 * facing * N.x - V.x, max(abs(2.0 * facing * N.y - V.y), 0.004), 2.0 * facing * N.z - V.z);
    ltHouse = ltMirrored(cameraPosition - V * waterAway, normalize(ltWay), toSun, sun, around);
    sky = mix(sky, ltHouse.rgb, ltHouse.a);
  }
  waterColour = mix(body, sky, mirror);`;

const EDGE = /* glsl */ `
if (vLtDrop >= 0.0) {
  float ltPixel = fwidth(vLtDrop);
  float ltNear = 1.0 - smoothstep(0.25, 0.9, ltPixel);
  float ltLine = 1.0 - smoothstep(0.16, 0.16 + max(0.05, ltPixel), vLtDrop);
  float ltShade = exp(-max(0.0, vLtDrop - 0.16) / 0.45);
  diffuseColor.rgb *= 1.0 - ltNear * max(0.62 * ltLine, 0.42 * ltShade);
}`;

export class LookTrials {
  private readonly patched = new WeakSet<THREE.Material>();
  private readonly plan = { value: null as THREE.Texture | null };
  private readonly square = { value: new THREE.Vector4(0, 0, HALF_M, 0) };
  private picture: THREE.WebGLRenderTarget | undefined;
  private drawn = "";
  /** The shared mix of the colour looks, read from a compiled house. */
  private weights: { value: THREE.Vector4 } | undefined;
  /** How often the picture from above was drawn, and the last time's ms. */
  readonly cost = { times: 0, ms: 0 };

  constructor(
    private readonly mirror: boolean,
    private readonly edge: boolean,
  ) {}

  /** Before each frame. */
  follow(frame: LookTrialFrame): void {
    const solids: THREE.Mesh[] = [];
    frame.city.traverse((o) => {
      const layer: unknown = o.userData["cityLayer"];
      if (!(o instanceof THREE.Mesh)) return;
      if (layer !== "buildings" && layer !== "roads") return;
      solids.push(o as THREE.Mesh);
      if (layer === "buildings") this.patchHouse(o as THREE.Mesh);
    });
    if (!this.mirror || frame.water === undefined) return;
    this.patchWater(frame.water);
    this.look(frame, solids);
  }

  private patchHouse(mesh: THREE.Mesh): void {
    const material = mesh.material as THREE.Material;
    if (this.edge && !mesh.geometry.getAttribute("ltDrop")) {
      mesh.geometry.setAttribute("ltDrop", dropBelowTop(mesh.geometry));
    }
    if (this.patched.has(material)) return;
    this.patched.add(material);
    const { edge } = this;
    chainShaderPatch(
      material,
      (shader) => {
        const mix = shader.uniforms["trimWeights"];
        if (mix !== undefined) this.weights = mix as { value: THREE.Vector4 };
        if (!edge) return;
        const pars = "#include <common>";
        shader.vertexShader = put(
          put(
            shader.vertexShader,
            pars,
            `${pars}\nattribute float ltDrop;\nvarying float vLtDrop;`,
          ),
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvLtDrop = ltDrop;",
        );
        shader.fragmentShader = put(
          put(shader.fragmentShader, pars, `${pars}\nvarying float vLtDrop;`),
          "#include <roughnessmap_fragment>",
          `${EDGE}\n#include <roughnessmap_fragment>`,
        );
      },
      `look-trial-${edge ? "edge" : "plain"}`,
    );
  }

  private patchWater(water: THREE.Material): void {
    if (this.patched.has(water)) return;
    this.patched.add(water);
    chainShaderPatch(
      water,
      (shader) => {
        shader.uniforms["ltPlan"] = this.plan;
        shader.uniforms["ltSquare"] = this.square;
        let f = shader.fragmentShader;
        f = put(
          f,
          "#include <clipping_planes_pars_fragment>",
          `#include <clipping_planes_pars_fragment>\n${MIRROR_PARS}`,
        );
        f = put(f, "waterColour = mix(body, sky, mirror);", MIRROR);
        f = put(
          f,
          "waterColour += sun * min(",
          "waterColour += (1.0 - ltHouse.a) * sun * min(",
        );
        shader.fragmentShader = f;
      },
      "look-trial-mirror",
    );
  }

  /** Draws the town from above when it or the view has changed. */
  private look(frame: LookTrialFrame, solids: readonly THREE.Mesh[]): void {
    const x = Math.round(frame.target.x / MOVE_M) * MOVE_M;
    const z = Math.round(frame.target.z / MOVE_M) * MOVE_M;
    const mix = this.weights?.value.toArray().map((w) => w.toFixed(2));
    const ids = solids.map((s) => s.geometry.id);
    const key = [x, z, mix, ...ids].join();
    if (key === this.drawn || solids.length === 0) return;
    this.drawn = key;
    const from = performance.now();
    this.picture ??= new THREE.WebGLRenderTarget(2 * TEXELS, TEXELS, {
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    const camera = new THREE.OrthographicCamera(
      -HALF_M,
      HALF_M,
      HALF_M,
      -HALF_M,
      0,
      12_000,
    );
    camera.position.set(x, 10_000, z);
    camera.up.set(0, 0, -1);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld(true);
    const scene = new THREE.Scene();
    const faces = { value: 0 };
    const materials: THREE.Material[] = [];
    for (const solid of solids) {
      const { geometry } = solid;
      let looks = 0;
      while (geometry.getAttribute(`lookColour${looks}`)) looks++;
      if (looks === 0 && !geometry.getAttribute("color")) continue;
      const material = new THREE.ShaderMaterial({
        uniforms: {
          faces,
          trimWeights: this.weights ?? {
            value: new THREE.Vector4(1, 0, 0, 0),
          },
        },
        defines: {
          ...(looks > 0 ? { BY_LOOKS: looks } : {}),
          ...(geometry.getAttribute("aHeight01") ? { LEANS: 1 } : {}),
        },
        vertexShader: PLAN_VERTEX,
        fragmentShader: PLAN_FRAGMENT,
        side: THREE.DoubleSide,
        blending: THREE.NoBlending,
      });
      materials.push(material);
      const twin = new THREE.Mesh(geometry, material);
      twin.matrixAutoUpdate = false;
      solid.updateWorldMatrix(true, false);
      twin.matrix.copy(solid.matrixWorld);
      scene.add(twin);
    }
    const { renderer } = frame;
    const kept = {
      target: renderer.getRenderTarget(),
      autoClear: renderer.autoClear,
      colour: renderer.getClearColor(new THREE.Color()),
      alpha: renderer.getClearAlpha(),
      shadows: renderer.shadowMap.autoUpdate,
      due: renderer.shadowMap.needsUpdate,
    };
    const { picture } = this;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    try {
      renderer.setRenderTarget(picture);
      renderer.setClearColor(0, 0);
      picture.viewport.set(0, 0, 2 * TEXELS, TEXELS);
      renderer.setRenderTarget(picture);
      renderer.clear();
      for (const side of [0, 1]) {
        faces.value = side;
        picture.viewport.set(side * TEXELS, 0, TEXELS, TEXELS);
        picture.scissor.copy(picture.viewport);
        picture.scissorTest = true;
        renderer.setRenderTarget(picture);
        renderer.render(scene, camera);
      }
      picture.scissorTest = false;
    } finally {
      renderer.setRenderTarget(kept.target);
      renderer.setClearColor(kept.colour, kept.alpha);
      renderer.autoClear = kept.autoClear;
      renderer.shadowMap.autoUpdate = kept.shadows;
      renderer.shadowMap.needsUpdate = kept.due;
      for (const material of materials) material.dispose();
    }
    this.cost.ms = performance.now() - from;
    this.cost.times += 1;
    this.plan.value = picture.texture;
    this.square.value.set(x, z, HALF_M, 1);
  }

  dispose(): void {
    this.picture?.dispose();
  }
}

/**
 * How far each corner of a wall lies below the wall's top, metres; far below
 * zero on everything that is no wall, and on the peaks of gables, whose top is
 * a point and no edge.
 */
function dropBelowTop(geometry: THREE.BufferGeometry): THREE.BufferAttribute {
  const at = geometry.getAttribute("position");
  const face = geometry.getAttribute("normal");
  const index = geometry.getIndex();
  const drop = new Float32Array(at.count).fill(-1000);
  if (index === null) return new THREE.BufferAttribute(drop, 1);
  for (let t = 0; t + 2 < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (Math.abs(face.getY(corners[0]!)) > 0.1) continue;
    const top = Math.max(...corners.map((c) => at.getY(c)));
    for (const c of corners) drop[c] = Math.max(drop[c]!, top - at.getY(c));
  }
  return new THREE.BufferAttribute(drop, 1);
}
