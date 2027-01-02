/**
 * The noon look in the 3D view (`osm-h3`'s `noon-light.ts`): what it does to
 * the sun light, the ground, the houses and the woods, and how it leaves with
 * a low sun, with the distance, and with the switch for the bright look.
 *
 * It belongs to the map's own light (`light-settings.ts` `mapLook`), so a
 * colour scheme without that, and AR, never see it.
 *
 * @see noon-look.ts.md
 */
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import type { GroundPaintUniforms } from "gps-plus-slam-app-framework/visualization/ground-paint";
import { groundHollows, type HeightfieldData } from "osm-h3";
import {
  calmGreen,
  createNoonUniforms,
  GROUND_HOLLOW_ATTRIBUTE,
  NOON_LIGHT,
  noonGain,
  noonLightDirection,
  noonLightStrength,
  noonShareAt,
  patchNoonGreens,
  patchNoonGround,
  tintNoonLight,
} from "osm-h3/three";
import * as THREE from "three";

import { LEAVES_BY_STRENGTH } from "./ground-base.js";
import type { Vector3Like } from "./sun-position.js";

/** How much a slope turned to the sun gains by it, and one turned away loses. */
const SLOPE_LIGHT = 0.45;

/** `noon=bright` opens the page with the bright look. */
export function noonLookAtBoot(search: string): boolean {
  return new URLSearchParams(search).get("noon") !== "bright";
}

export interface NoonLookOptions {
  /** The ground's lit material, with its paint and without its tint yet. */
  readonly ground: THREE.Material;
  readonly paint: GroundPaintUniforms;
  readonly on: boolean;
}

export interface NoonLook {
  /** Shows the look or the bright one; the next sun step draws it. */
  setOn(on: boolean): void;
  /** Before a sun step: the sun's height and the map light's weight, 0 to 1. */
  setSun(elevationRad: number, mapLight: number): void;
  /** On lights just set: a warmer, stronger sun and a cool shade. */
  tint(sun: THREE.Color, shade: THREE.Color): void;
  /** The unit vector toward the light, for the sun in this direction. */
  direction(sun: Vector3Like): Vector3Like;
  /** The brightening of the light surfaces. */
  gain(gain: number): number;
  /**
   * How far the land's own picture has taken over from the painted ground, 0
   * to 1 (`world-ground.ts` `landMix`): the look leaves with the paint, as
   * the globe beside it does not have it.
   */
  setFar(share: number): void;
  /** The ground's plain colour as the look shows it, linear, in place. */
  grade(colour: THREE.Vector3): void;
  /** Calms the greens of what is new under `root`; before the haze's patch. */
  patch(root: THREE.Object3D): void;
  /** The ground's shape has changed; undefined for flat ground. */
  setGround(
    geometry: THREE.BufferGeometry,
    field: HeightfieldData | undefined,
  ): void;
}

export function createNoonLook(options: NoonLookOptions): NoonLook {
  const { paint } = options;
  const uniforms = createNoonUniforms();
  const plainSlope = paint.uPaintSun.value;
  let on = options.on;
  let mapLight = 0;
  let sunShare = 0;
  let strength = 1;
  let far = 0;
  let ground: Parameters<NoonLook["setGround"]> | undefined;

  chainShaderPatch(
    options.ground,
    (shader) => patchNoonGround(shader, uniforms),
    "noon-ground",
  );

  const share = () => (on ? sunShare * mapLight : 0);
  const show = () => {
    const near = share() * (1 - far);
    uniforms.uNoonCalm.value = near * NOON_LIGHT.calm;
    uniforms.uNoonHollow.value = near;
    // The link's own weight stays when it asks for more.
    paint.uPaintSun.value = Math.max(plainSlope, SLOPE_LIGHT * near);
    if (near > 0) shapeGround();
  };
  /** The hollows are worked out at the first light that shows them. */
  const shapeGround = () => {
    if (ground === undefined) return;
    const [geometry, field] = ground;
    ground = undefined;
    const posts = geometry.getAttribute("position").count;
    if (field?.hasData !== true || field.side ** 2 !== posts) {
      geometry.deleteAttribute(GROUND_HOLLOW_ATTRIBUTE);
      return;
    }
    geometry.setAttribute(
      GROUND_HOLLOW_ATTRIBUTE,
      new THREE.BufferAttribute(groundHollows(field), 1, true),
    );
  };

  const seen = new WeakSet<THREE.Material>();
  const calm = (material: THREE.Material) => {
    if (seen.has(material)) return;
    seen.add(material);
    // What shows a score keeps the hue that says it.
    if (material.userData[LEAVES_BY_STRENGTH] === true) return;
    if (!isLit(material)) return;
    chainShaderPatch(
      material,
      (shader) => patchNoonGreens(shader, uniforms),
      "noon-greens",
    );
  };

  return {
    setOn(next) {
      on = next;
      show();
    },
    setSun(elevationRad, weight) {
      sunShare = noonShareAt(elevationRad);
      mapLight = weight;
      strength = noonLightStrength(elevationRad, weight);
      show();
    },
    tint(sun, shade) {
      tintNoonLight(sun, shade, share());
      if (on) sun.multiplyScalar(strength);
    },
    direction: (sun) => noonLightDirection(sun, on ? mapLight : 0),
    gain: (gain) => noonGain(gain, share()),
    setFar(next) {
      if (next === far) return;
      far = next;
      show();
    },
    grade(colour) {
      calmGreen(colour, uniforms.uNoonCalm.value);
    },
    patch(root) {
      root.traverse((object) => {
        const { material } = object as THREE.Mesh;
        if (material === undefined) return;
        if (Array.isArray(material)) material.forEach(calm);
        else calm(material);
      });
    },
    setGround(...next) {
      ground = next;
      show();
    },
  };
}

/** Materials with three.js's own light code; the rest have no such chunks. */
function isLit(material: THREE.Material): boolean {
  return (
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshLambertMaterial ||
    material instanceof THREE.MeshPhongMaterial
  );
}
