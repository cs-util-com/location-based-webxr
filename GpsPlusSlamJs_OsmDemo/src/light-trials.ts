/**
 * Trials of light, surfaces, seasons and night (`?try=<name>[:<strength>],...`),
 * off without the key: nothing is patched, drawn or allocated then.
 *
 * TWO SMALL PICTURES OF THE TOWN FROM ABOVE carry most of it, drawn when the
 * city changes or the view has moved on, never per frame. The first holds per
 * metre of ground how much sky it sees, how high the houses around it are, the
 * ground's height and what stands on it. The second holds the light of the
 * street lamps. A surface then needs one or two reads where a screen effect
 * needs a pass over the whole picture.
 *
 * @see light-trials.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import * as THREE from "three";

import {
  FAR_TREE_GLSL,
  FLOOD_GLSL,
  LAMP_GLSL,
  LIGHT_AFTER_GLSL,
  SURFACE_GLSL,
  TRIAL_HEAD_GLSL,
} from "./light-trials-glsl.js";
import { CityPlan } from "./light-trials-plan.js";
import { NightSky, Rain } from "./light-trials-sky.js";
import { moonAt, seasonAt, snowLineM } from "./light-trials-year.js";

/** The trials a link can name, each with its usual strength. */
export const LIGHT_TRIALS = [
  "corners",
  "bounce",
  "worn",
  "glass",
  "season",
  "snow",
  "wet",
  "lamps",
  "flood",
  "leaves",
  "moon",
] as const;
export type LightTrial = (typeof LIGHT_TRIALS)[number];

/** `try=` as strengths; undefined for a link without the key. */
export function lightTrialsAtBoot(
  search: string,
): ReadonlyMap<LightTrial, number> | undefined {
  const asked = new URLSearchParams(search).get("try");
  return asked === null ? undefined : parseTrials(asked);
}

function parseTrials(asked: string): Map<LightTrial, number> {
  const chosen = new Map<LightTrial, number>();
  for (const part of asked.split(",")) {
    const [name, raw] = part.split(":");
    const known = LIGHT_TRIALS.find((trial) => trial === name);
    if (known === undefined) continue;
    const strength = raw === undefined ? 1 : Number(raw);
    if (strength > 0) chosen.set(known, Math.min(3, strength));
  }
  return chosen;
}

/** What a trial needs to know of the view, once a frame. */
export interface TrialFrame {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly target: THREE.Vector3;
  readonly ground: THREE.Mesh;
  /** Buildings, roads and trees hang here. */
  readonly city: THREE.Object3D;
  /** The street lights as points, with a `strength` each. */
  readonly lamps: THREE.Points | undefined;
  readonly sun: THREE.DirectionalLight;
  readonly sunElevationRad: number;
  /** The height over the sea of the scene's zero, metres. */
  readonly datumM: number;
}

/** Which rules of the shader a material takes. */
const KIND = {
  other: 0,
  wall: 1,
  road: 2,
  crown: 3,
  ground: 4,
  tile: 5,
  trunk: 6,
} as const;

function kindOf(object: THREE.Object3D, ground: THREE.Mesh): number {
  if (object === ground) return KIND.ground;
  const { cityLayer, treePart } = object.userData;
  if (cityLayer === "buildings") return KIND.wall;
  if (cityLayer === "roads") return KIND.road;
  if (treePart === "trunk") return KIND.trunk;
  if (treePart === "crown") return KIND.crown;
  const { geometry } = object as Partial<THREE.Mesh>;
  if (geometry?.getAttribute("forestTree") !== undefined) return KIND.crown;
  return KIND.other;
}

export class LightTrials {
  private readonly plan = new CityPlan();
  private readonly nightSky = new NightSky();
  private readonly rain = new Rain();
  private readonly patched = new WeakSet<THREE.Material>();
  private chosen: ReadonlyMap<LightTrial, number>;
  private readonly uniforms = {
    ltA: { value: new THREE.Vector4() },
    ltB: { value: new THREE.Vector4() },
    ltC: { value: new THREE.Vector4() },
    /** Autumn colour, bareness, blossom, dry grass. */
    ltYear: { value: new THREE.Vector4() },
    /** The snow line, the datum, the night's share, the sun's height (sine). */
    ltPlace: { value: new THREE.Vector4() },
    ltSun: { value: new THREE.Vector3(0, 1, 0) },
    ltSunLight: { value: new THREE.Vector3() },
    ltPlan: this.plan.plan,
    ltLamps: this.plan.lamps,
    ltSquare: this.plan.square,
    ltTileFrom: { value: new THREE.Matrix4() },
  };

  constructor(
    chosen: ReadonlyMap<LightTrial, number>,
    private readonly when: () => {
      readonly instantMs: number;
      readonly place: { readonly lat: number; readonly lng: number };
    },
  ) {
    this.chosen = chosen;
  }

  /** Changes the trials on a page that already draws them, to compare. */
  set(asked: string): void {
    this.chosen = parseTrials(asked);
  }

  /** Lamps that light the ground leave less for the roads' own glow. */
  get roadGlowShare(): number {
    return this.chosen.has("lamps") ? 0.3 : 1;
  }

  readonly onTile = (event: unknown): void => {
    const { scene } = event as { scene?: THREE.Object3D };
    scene?.traverse((o) => {
      this.patchAll(o, KIND.tile);
    });
  };

  /** The globe's world to the city's frame, for the land around it. */
  matchGlobe(nearFromWorld: THREE.Matrix4): void {
    this.uniforms.ltTileFrom.value.copy(nearFromWorld);
  }

  /** Before each frame: new materials, the two pictures, the uniforms. */
  follow(frame: TrialFrame): void {
    const of = (name: LightTrial) => this.chosen.get(name) ?? 0;
    const { instantMs, place } = this.when();
    const night = THREE.MathUtils.smoothstep(
      -frame.sunElevationRad * THREE.MathUtils.RAD2DEG,
      -1,
      6,
    );
    const u = this.uniforms;
    u.ltA.value.set(of("corners"), of("bounce"), of("worn"), of("glass"));
    u.ltB.value.set(of("season"), of("snow"), of("wet"), of("lamps") * night);
    u.ltC.value.set(of("flood") * night, of("leaves"), of("moon"), 0);
    const year = seasonAt(instantMs, place.lat);
    u.ltYear.value.set(year.autumn, year.bare, year.blossom, year.dry);
    u.ltPlace.value.set(
      snowLineM(instantMs, place.lat),
      frame.datumM,
      night,
      Math.sin(frame.sunElevationRad),
    );
    u.ltSun.value.copy(frame.sun.position).normalize();
    const { color, intensity } = frame.sun;
    u.ltSunLight.value.set(color.r, color.g, color.b).multiplyScalar(intensity);
    frame.city.parent?.traverse((o) => {
      this.patchAll(o, kindOf(o, frame.ground));
    });
    this.patchAll(frame.ground, KIND.ground);
    this.plan.follow(frame);
    this.nightSky.follow(
      frame,
      of("moon") * night,
      moonAt(instantMs, place.lat, place.lng),
      instantMs,
      place,
    );
    this.rain.follow(frame, of("wet"));
  }

  private patchAll(object: THREE.Object3D, kind: number): void {
    const { material, geometry } = object as Partial<THREE.Mesh>;
    // One material draws every kind of tree: the crown says which is no leaf.
    const { treeVariant } = object.userData;
    if (treeVariant !== undefined && !geometry?.getAttribute("needleShare")) {
      geometry?.setAttribute(
        "needleShare",
        new THREE.BufferAttribute(
          new Float32Array(geometry.getAttribute("position").count).fill(
            treeVariant === "needleleaved" ? 1 : 0,
          ),
          1,
        ),
      );
    }
    for (const m of material === undefined ? [] : [material].flat()) {
      if (this.patched.has(m)) continue;
      const far = m instanceof THREE.ShaderMaterial && m.lights;
      const lit =
        m instanceof THREE.MeshStandardMaterial ||
        m instanceof THREE.MeshLambertMaterial;
      if (!(lit && !m.transparent) && !far) continue;
      if (object.name.startsWith("lt-") || m.userData["water"] === true)
        continue;
      this.patched.add(m);
      const fronts = geometry?.getAttribute("aFrontAt") !== undefined;
      this.patch(m, kind, far, fronts);
    }
  }

  private patch(
    material: THREE.Material,
    kind: number,
    far: boolean,
    fronts: boolean,
  ): void {
    const where = `light trials (${kind})`;
    const defines = `
#define LT_KIND ${kind}${far ? "\n#define LT_FAR" : ""}${fronts ? "\n#define LT_FRONTS" : ""}`;
    chainShaderPatch(
      material,
      (shader) => {
        Object.assign(shader.uniforms, this.uniforms);
        const vertexHead = `${defines}
varying vec4 vLtTree;
${kind === KIND.crown && !far ? "attribute float needleShare;\n#define LT_NEEDLE" : ""}`;
        const vertexBody = `
vLtTree = vec4( 0.0, position.y, 0.0, 0.0 );
#ifdef USE_INSTANCING
vLtTree.x = fract( sin( dot( instanceMatrix[ 3 ].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
#endif
#ifdef LT_NEEDLE
vLtTree.z = needleShare;
#endif`;
        const put = (text: string, anchor: string, code: string) =>
          insertAfterAnchor(text, anchor, `\n${code}`, where);
        let v = put(shader.vertexShader, "#include <common>", vertexHead);
        if (far) {
          v = put(
            v,
            "vForestCone = t.needle ? 1.0 : 0.0;",
            "vLtTree = vec4( fract( sin( dot( t.base.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), position.y * 0.5 + 0.5, vForestCone, 0.0 );",
          );
        } else {
          v = put(v, "#include <begin_vertex>", vertexBody);
          if (v.includes("ForestTree forestT")) {
            v = put(v, "vec4 forestTile;", "#define LT_FOREST");
            v = put(
              v,
              "#include <project_vertex>",
              "vLtTree = vec4( fract( sin( dot( forestT.base.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), position.y, forestT.needle ? 1.0 : 0.0, 0.0 );",
            );
          }
        }
        shader.vertexShader = v;
        let f = put(
          shader.fragmentShader,
          "#include <common>",
          `${defines}
varying vec4 vLtTree;
${TRIAL_HEAD_GLSL}`,
        );
        if (far) {
          f = put(f, "varying vec3 vForestF;", FAR_TREE_GLSL);
          f = f.replace(
            "gl_FragColor = vec4( vForestTone * shade * RECIPROCAL_PI * irradiance, 1.0 );",
            `vec3 ltTone = vForestTone;
ltFarTree( ltTone, irradiance, n, p );
gl_FragColor = vec4( ltTone * shade * RECIPROCAL_PI * irradiance, 1.0 );`,
          );
        } else {
          const standard = material instanceof THREE.MeshStandardMaterial;
          f = put(
            f,
            "#include <emissivemap_fragment>",
            `${standard ? "#define LT_ROUGH roughnessFactor" : "float ltNoRough = 1.0;\n#define LT_ROUGH ltNoRough"}
${SURFACE_GLSL}${LAMP_GLSL}${FLOOD_GLSL}`,
          );
          f = put(f, "#include <aomap_fragment>", LIGHT_AFTER_GLSL);
        }
        shader.fragmentShader = f;
      },
      `light-trials-${kind}-${far}-${fronts}`,
    );
  }

  dispose(): void {
    this.plan.dispose();
    this.nightSky.dispose();
    this.rain.dispose();
  }
}
