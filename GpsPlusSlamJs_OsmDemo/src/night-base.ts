/**
 * A night that is not black, a trial behind `nightbase=<strength>` and off
 * without it: after sunset a small, cool, nearly grey light from the sky glow
 * and the moon, and a tone curve that keeps dark colours as they are.
 *
 * WHY THE CURVE. Khronos Neutral takes a part of the smallest channel away
 * from all three (`x - 6.25 x^2` below 0.08). A colour lit as weakly as at
 * night loses nearly all of its smallest channel: brick turns pure red, a road
 * pure blue, and all of it about black. More light alone would have to be five
 * times as strong to get past that, which is dusk and no night. So at night
 * the lit materials add back what the curve will take.
 *
 * @see night-base.ts.md
 */
import {
  chainShaderPatch,
  insertAfterAnchor,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import * as THREE from "three";

import { smoothstep } from "./easing.js";

const MAX_STRENGTH = 4;
/** The light comes between these heights of the sun, degrees. */
const DUSK = Object.freeze({ fromDeg: 0, toDeg: -8 });
/**
 * The curve's correction comes sooner: at sunset the light on the ground already
 * falls into the part of the curve that turns it black and garish, and the town
 * would be darker then than at midnight.
 */
const CURVE = Object.freeze({ fromDeg: 1, toDeg: -2.5 });
/**
 * The light at strength 1, on top of the rig's faint blue night floor: the sum
 * on level ground is a cool grey. The moon stands still, high in the south
 * east; it only tells one wall of a house from the next.
 */
const NIGHT_BASE = Object.freeze({
  sky: 0xbcc8de,
  ground: 0x9a9ca2,
  skyIntensity: 0.18,
  moon: 0xdfe4ee,
  moonIntensity: 0.2,
  /** Toward the moon: east, up, south. */
  moonAt: Object.freeze([0.55, 0.7, 0.45] as const),
});
/**
 * The sky's own glow over a town at strength 1, as it shows on the screen
 * (linear), whole at the horizon. The twilight is brighter for long, so it
 * comes later than the light on the ground.
 */
const SKY_GLOW = Object.freeze({
  fromDeg: -6,
  toDeg: -16,
  colour: Object.freeze([0.0044, 0.0062, 0.0116] as const),
  /** Down to 1/e this far up, degrees. */
  riseDeg: 40,
});
/** How much of a surface's colour the eye loses in so little light. */
const GREY = 0.5;
/** It leaves as the camera rises, where the globe's own night lights come, metres. */
const LEAVES = Object.freeze({ fromM: 15_000, toM: 60_000 });

/** `nightbase=` as a strength up to 4; undefined for none. */
export function nightBaseAtBoot(search: string): number | undefined {
  const value = Number(new URLSearchParams(search).get("nightbase") ?? 0);
  return value > 0 ? Math.min(MAX_STRENGTH, value) : undefined;
}

/** How far the sun is from one height to a lower one, eased, 0 to 1. */
function shareBetween(
  elevationRad: number,
  { fromDeg, toDeg }: { readonly fromDeg: number; readonly toDeg: number },
): number {
  const deg = (elevationRad * 180) / Math.PI;
  const way = (deg - fromDeg) / (toDeg - fromDeg);
  return smoothstep(Math.min(1, Math.max(0, way)));
}

/** How far the night is there, by the sun's height in radians. */
export function nightBaseShare(elevationRad: number): number {
  return shareBetween(elevationRad, DUSK);
}

/** How much of what the curve takes is given back, by the sun's height. */
export function nightCurveShare(elevationRad: number): number {
  return shareBetween(elevationRad, CURVE);
}

/** How much of it is drawn from a height over the city. */
export function nightBaseShareAt(heightM: number): number {
  const { fromM, toM } = LEAVES;
  const way = (heightM - fromM) / (toM - fromM);
  return 1 - smoothstep(Math.min(1, Math.max(0, way)));
}

/**
 * The colour to give the Neutral curve (at exposure 1) so that it shows `c`
 * itself at share 1, and what it shows of `c` today at share 0. The shader's
 * twin, for the tests.
 */
export function tonedAtNight(c: readonly number[], share: number): number[] {
  const x = Math.max(0, Math.min(...c));
  const taken = x < 0.04 ? 0.4 * Math.sqrt(x) - x : 0.04;
  return c.map((v) => v + share * taken);
}

/** The curve's inverse, under three's own name for it. */
export const NIGHT_TOE_GLSL = `
uniform float nightShare;
#ifdef TONE_MAPPING
vec3 nightToneMapping( vec3 c ) {
  float x = max( 0.0, min( c.r, min( c.g, c.b ) ) * toneMappingExposure );
  float taken = x < 0.04 ? 0.4 * sqrt( x ) - x : 0.04;
  return toneMapping( c + nightShare * taken / toneMappingExposure );
}
#define toneMapping nightToneMapping
#endif`;

/** Only the light a surface gives back: lamps and windows keep their colour. */
const GREY_GLSL = `
{
  float nightGrey = ${GREY.toFixed(2)} * nightShare;
  const vec3 nightLuma = vec3( 0.2126, 0.7152, 0.0722 );
  reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, vec3( dot( reflectedLight.directDiffuse, nightLuma ) ), nightGrey );
  reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, vec3( dot( reflectedLight.indirectDiffuse, nightLuma ) ), nightGrey );
}`;

export interface NightBase {
  /** Puts the two lights into the scene; dark until the sun is down. */
  addTo(scene: THREE.Scene): void;
  /** Patches the lit materials under `root` that are new. */
  applyTo(root: THREE.Object3D): void;
  /**
   * A tile set's `load-model` listener: the land around the city takes the
   * same curve, or it would stand yellow beside grey streets.
   */
  readonly onTile: (event: unknown) => void;
  /** The camera's height over the city, metres. */
  setHeight(heightM: number): void;
  /** The sun's height, radians. */
  setSun(elevationRad: number): void;
  /**
   * The sky's glow of now for a sky that is drawn at `exposure`: scene-linear
   * light to add, and the height where 1/e of it is left, degrees.
   */
  skyGlow(exposure: number): {
    readonly colour: readonly [number, number, number];
    readonly riseDeg: number;
  };
  /** Off while AR borrows the materials: its light is the room's. */
  setEnabled(on: boolean): void;
  dispose(): void;
}

/** The trial at a strength. */
export function createNightBase(strength: number): NightBase {
  const share = { value: 0 };
  const sky = new THREE.HemisphereLight(NIGHT_BASE.sky, NIGHT_BASE.ground, 0);
  sky.name = "night-base-sky";
  const moon = new THREE.DirectionalLight(NIGHT_BASE.moon, 0);
  moon.name = "night-base-moon";
  moon.position.set(...NIGHT_BASE.moonAt);
  const patched = new WeakSet<THREE.Material>();
  let night = 0;
  let curve = 0;
  let glow = 0;
  let near = 1;
  let enabled = true;
  const show = () => {
    const shown = enabled ? near : 0;
    share.value = shown * curve;
    sky.intensity = shown * night * strength * NIGHT_BASE.skyIntensity;
    moon.intensity = shown * night * strength * NIGHT_BASE.moonIntensity;
  };

  const patch = (material: THREE.Material) => {
    const where = "night base: the fragment shader";
    chainShaderPatch(
      material,
      (shader) => {
        shader.uniforms["nightShare"] = share;
        shader.fragmentShader = insertAfterAnchor(
          shader.fragmentShader,
          "#include <common>",
          NIGHT_TOE_GLSL,
          where,
        );
        // A shader of its own has no such light terms; it gets the curve alone.
        if (material instanceof THREE.ShaderMaterial) return;
        shader.fragmentShader = insertAfterAnchor(
          shader.fragmentShader,
          "#include <aomap_fragment>",
          GREY_GLSL,
          where,
        );
      },
      "night-base",
    );
  };

  const applyTo = (root: THREE.Object3D) => {
    root.traverse((object) => {
      const { material } = object as Partial<THREE.Mesh>;
      for (const m of material === undefined ? [] : [material].flat()) {
        const lit =
          m instanceof THREE.MeshStandardMaterial ||
          m instanceof THREE.MeshLambertMaterial ||
          // The far trees, whose shader has three's chunks (`forest-renderer.ts`).
          (m instanceof THREE.ShaderMaterial &&
            m.lights &&
            m.userData["atmosphereHaze"] === true);
        if (!lit || patched.has(m)) continue;
        patched.add(m);
        patch(m);
      }
    });
  };

  return {
    addTo(scene) {
      scene.add(sky, moon);
    },
    applyTo,
    onTile(event) {
      const { scene } = event as { scene?: THREE.Object3D };
      if (scene !== undefined) applyTo(scene);
    },
    setHeight(heightM) {
      near = nightBaseShareAt(heightM);
      show();
    },
    setSun(elevationRad) {
      night = nightBaseShare(elevationRad);
      curve = nightCurveShare(elevationRad);
      glow = shareBetween(elevationRad, SKY_GLOW);
      show();
    },
    skyGlow(exposure) {
      const now = enabled ? (glow * near) / exposure : 0;
      // With what the curve will take, as on the ground.
      const [r = 0, g = 0, b = 0] = tonedAtNight(
        SKY_GLOW.colour.map((c) => c * strength),
        1,
      );
      return { colour: [r * now, g * now, b * now], riseDeg: SKY_GLOW.riseDeg };
    },
    setEnabled(on) {
      enabled = on;
      show();
    },
    dispose() {
      for (const light of [sky, moon]) {
        light.removeFromParent();
        light.dispose();
      }
    },
  };
}
