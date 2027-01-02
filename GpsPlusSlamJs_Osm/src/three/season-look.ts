/**
 * The year on everything that is drawn: leaves turn and trees flower by the
 * date, snow lies above its line on roofs, meadows and crowns, the meadows
 * pale above the trees and cold mornings are white until the sun comes. One
 * patch per material and a handful of shared uniforms: no draw call, no
 * triangle, no texture, and a day further is one uniform write.
 *
 * @see season-look.ts.md
 */
import * as THREE from "three";

import type { LeafSeason, SeasonState } from "../season/season-rules.js";
import {
  SEASON_FAR_TREE,
  SEASON_FAR_TREE_HEAD,
  SEASON_FAR_TREE_SNOW,
  SEASON_FROST_GLSL,
  SEASON_LEAF_ATTRIBUTE,
  SEASON_PERIOD_M,
  SEASON_SINGLE_TREE,
  SEASON_SURFACE_GLSL,
  SEASON_TREE_VERTEX_HEAD,
  SEASON_WOODS_TREE,
  seasonFragmentHead,
  type SeasonSurface,
} from "./season-glsl.js";
import { insertAfterAnchor } from "./shader-anchor.js";

/**
 * Chains a patch onto what a material already has: the app framework's
 * `chainShaderPatch`, handed in because this package does not depend on it.
 */
export type SeasonPatcher = (
  material: THREE.Material,
  patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
  key: string,
) => unknown;

/** What a day looks like; see `seasonAt`, `frostAt` and `townSnowFrom`. */
export interface SeasonDay {
  readonly state: SeasonState;
  /** How much snow lies below the snow line, 0 to 1: only by a report. */
  readonly townSnow: number;
  /** How white the morning is, 0 to 1, and how far the sun has melted it. */
  readonly frost: number;
  readonly melted: number;
}

export interface SeasonLook {
  /** The day to show; undefined shows none, as at first. */
  setDay(day: SeasonDay | undefined): void;
  /** Where the scene stands: its origin, and the height of its y = 0, m. */
  setPlace(place: {
    readonly lat: number;
    readonly lng: number;
    readonly datumM: number;
  }): void;
  /** The camera in the scene's space, before each frame. */
  setEye(eye: THREE.Vector3Like): void;
  /** Patches the city ground's material, once, before its land-use tint. */
  applyToGround(material: THREE.Material): void;
  /** Patches the new lit materials under `root`, a city or its woods. */
  applyTo(root: THREE.Object3D): void;
  /** A tile set's `load-model` listener, for the land around the city. */
  readonly onTile: (event: unknown) => void;
  /** The globe's space to the scene's. */
  matchGlobe(nearFromWorld: THREE.Matrix4): void;
  /** Off in AR, where the street is the real one. */
  setEnabled(on: boolean): void;
}

const METRES_PER_DEGREE = 111_320;

/**
 * Metres east and north of a place in the noise's plane. The width of a degree
 * is that of the nearest whole latitude, so that two visits that start a walk
 * apart find the same patch of snow at the same spot.
 */
export function seasonNoiseOffset(
  lat: number,
  lng: number,
): readonly [number, number] {
  const around = Math.cos((Math.round(lat) * Math.PI) / 180);
  const wrap = (m: number): number =>
    ((m % SEASON_PERIOD_M) + SEASON_PERIOD_M) % SEASON_PERIOD_M;
  return [
    wrap(lng * METRES_PER_DEGREE * around),
    wrap(lat * METRES_PER_DEGREE),
  ];
}

/** The surface of a drawn object, or undefined for one the year leaves alone. */
function surfaceOf(object: THREE.Object3D): SeasonSurface | undefined {
  const { cityLayer, treePart, sharedResources } = object.userData;
  if (cityLayer === "buildings") return "house";
  if (cityLayer === "roads") return "road";
  if (treePart === "trunk") return undefined;
  const { geometry } = object as Partial<THREE.Mesh>;
  if (geometry?.getAttribute("forestTree") !== undefined) return "crown";
  if (treePart === "crown") return "crown";
  // The trees without trunks say which kind they are, and nothing else does.
  if (
    sharedResources === true &&
    object.userData["treeVariant"] !== undefined
  ) {
    return "crown";
  }
  return "other";
}

/** Whether three's light falls on a material and it covers what is behind. */
function isLit(
  material: THREE.Material,
): material is THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  return (
    (material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshLambertMaterial) &&
    !material.transparent
  );
}

/** The far woods' own shader (`forest-renderer.ts`). */
function isFarWoods(material: THREE.Material): boolean {
  return (
    material instanceof THREE.ShaderMaterial &&
    material.uniforms["forestSlots"] !== undefined
  );
}

/** Says for every vertex of a crown whether it is a leaf tree's. */
function markLeafy(object: THREE.Object3D): void {
  const variant: unknown = object.userData["treeVariant"];
  const { geometry } = object as Partial<THREE.Mesh>;
  if (
    geometry === undefined ||
    geometry.getAttribute("forestTree") !== undefined ||
    geometry.getAttribute(SEASON_LEAF_ATTRIBUTE) !== undefined
  ) {
    return;
  }
  const leafy = variant === "broadleaved" || variant === "unknown" ? 1 : 0;
  const { count } = geometry.getAttribute("position");
  geometry.setAttribute(
    SEASON_LEAF_ATTRIBUTE,
    new THREE.BufferAttribute(new Uint8Array(count).fill(leafy), 1),
  );
}

const leafVector = (into: THREE.Vector4, leaves: LeafSeason): void => {
  into.set(leaves.autumn, leaves.winter, leaves.blossom, leaves.fresh);
};

/** The year's look, showing none until a day and a place are set. */
export function createSeasonLook(patchWith: SeasonPatcher): SeasonLook {
  const uniforms = {
    seasonFoot: { value: new THREE.Vector4(0, 0, 0, 0) },
    seasonTop: { value: new THREE.Vector4(0, 0, 0, 0) },
    seasonLeaves: { value: new THREE.Vector4(0, 0, 0, 0) },
    seasonHeights: { value: new THREE.Vector4(0, 1e5, 1e5, 0) },
    seasonSnow: { value: new THREE.Vector4(0, 0, 0, 0) },
    seasonPlace: { value: new THREE.Vector4(0, 0, 0, 1) },
    seasonEye: { value: new THREE.Vector3() },
    seasonFromGlobe: { value: new THREE.Matrix3() },
  };
  const patched = new WeakSet<THREE.Material>();
  let day: SeasonDay | undefined;
  let enabled = true;

  const show = (): void => {
    const shown = enabled ? day : undefined;
    const on = shown === undefined ? 0 : 1;
    uniforms.seasonLeaves.value.x = on;
    uniforms.seasonSnow.value.set(
      on,
      shown?.townSnow ?? 0,
      shown?.frost ?? 0,
      shown?.melted ?? 0,
    );
    if (shown === undefined) return;
    const { foot, top, footM, topM, snowLineM, treeLineM } = shown.state;
    leafVector(uniforms.seasonFoot.value, foot);
    leafVector(uniforms.seasonTop.value, top);
    uniforms.seasonLeaves.value.set(
      on,
      foot.turning,
      foot.red,
      1 / Math.max(1, topM - footM),
    );
    uniforms.seasonHeights.value.set(footM, snowLineM, treeLineM, 0);
  };

  const put = (
    text: string,
    anchor: string,
    code: string,
    where: string,
  ): string => insertAfterAnchor(text, anchor, `\n${code}`, where);

  const patchFarWoods = (material: THREE.Material): void => {
    const where = "season: the far woods' shader";
    patchWith(
      material,
      (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = put(
          put(
            shader.vertexShader,
            "varying vec3 vForestF;",
            SEASON_TREE_VERTEX_HEAD,
            where,
          ),
          "vForestTone = forestToneOf(t);",
          SEASON_FAR_TREE,
          where,
        );
        shader.fragmentShader = put(
          put(
            shader.fragmentShader,
            "varying vec3 vForestF;",
            SEASON_FAR_TREE_HEAD,
            where,
          ),
          "vec3 tone = vForestTone;",
          SEASON_FAR_TREE_SNOW,
          where,
        );
      },
      "season-far-woods",
    );
  };

  const patchLit = (
    material: THREE.Material,
    surface: SeasonSurface,
    woods: boolean,
  ): void => {
    const where = `season (${surface})`;
    patchWith(
      material,
      (shader) => {
        Object.assign(shader.uniforms, uniforms);
        if (surface === "crown") {
          shader.vertexShader = put(
            put(
              shader.vertexShader,
              "#include <common>",
              woods
                ? SEASON_TREE_VERTEX_HEAD
                : `attribute float ${SEASON_LEAF_ATTRIBUTE};${SEASON_TREE_VERTEX_HEAD}`,
              where,
            ),
            // The colours are done here, and so is the woods' decoded tree.
            "#include <begin_vertex>",
            woods ? SEASON_WOODS_TREE : SEASON_SINGLE_TREE,
            where,
          );
        }
        shader.fragmentShader = put(
          put(
            put(
              shader.fragmentShader,
              "#include <common>",
              seasonFragmentHead(surface),
              where,
            ),
            "#include <emissivemap_fragment>",
            SEASON_SURFACE_GLSL,
            where,
          ),
          "#include <aomap_fragment>",
          SEASON_FROST_GLSL,
          where,
        );
      },
      `season-${surface}${woods ? "-woods" : ""}`,
    );
  };

  const applyAs = (object: THREE.Object3D, surface: SeasonSurface): void => {
    const { material, geometry } = object as Partial<THREE.Mesh>;
    for (const m of material === undefined ? [] : [material].flat()) {
      const far = isFarWoods(m);
      if (!far && !isLit(m)) continue;
      if (surface === "crown" && !far) markLeafy(object);
      if (patched.has(m)) continue;
      patched.add(m);
      if (far) patchFarWoods(m);
      else {
        const woods = geometry?.getAttribute("forestTree") !== undefined;
        patchLit(m, surface, woods);
      }
    }
  };

  return {
    setDay(next) {
      day = next;
      show();
    },
    setPlace({ lat, lng, datumM }) {
      const [east, north] = seasonNoiseOffset(lat, lng);
      uniforms.seasonPlace.value.set(datumM, east, north, lat < 0 ? -1 : 1);
    },
    setEye({ x, y, z }) {
      uniforms.seasonEye.value.set(x, y, z);
    },
    applyToGround(material) {
      if (patched.has(material)) return;
      patched.add(material);
      patchLit(material, "ground", false);
    },
    applyTo(root) {
      root.traverse((object) => {
        const surface = surfaceOf(object);
        if (surface !== undefined) applyAs(object, surface);
      });
    },
    onTile(event) {
      const { scene } = event as { scene?: THREE.Object3D };
      scene?.traverse((object) => {
        applyAs(object, "tile");
      });
    },
    matchGlobe(nearFromWorld) {
      uniforms.seasonFromGlobe.value.setFromMatrix4(nearFromWorld);
    },
    setEnabled(on) {
      enabled = on;
      show();
    },
  };
}
