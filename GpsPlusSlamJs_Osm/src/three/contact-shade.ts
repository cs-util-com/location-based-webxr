/**
 * Darker lanes, courtyards, wall feet and inner corners, with a little damp
 * and dirt where walls meet the ground: one read of the town's picture from
 * above (`town-plan.ts`) in every lit surface, no pass over the screen.
 *
 * @see contact-shade.ts.md
 */
import * as THREE from "three";

import { CONTACT_LIGHT, CONTACT_LIGHT_GLSL } from "./contact-light.js";
import { insertAfterAnchor } from "./shader-anchor.js";
import { createTownPlan, type TownPlanView } from "./town-plan.js";

/** Puts a patch on a material after the ones it has (the app's own way). */
export type ChainPatch = (
  material: THREE.Material,
  patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
  keySuffix: string,
) => unknown;

export interface ContactShadeOptions {
  readonly chain: ChainPatch;
  /** How much damp and dirt, 0 to 1. Default 1. */
  readonly dirt?: number;
}

export interface ContactShade {
  /** Patches the lit, solid materials under `root` that are new. */
  applyTo(root: THREE.Object3D): void;
  /**
   * Before a frame: draws the town's picture when it is due, from the houses
   * under `city`. Returns whether it did.
   */
  follow(
    view: Omit<TownPlanView, "buildings"> & { readonly city: THREE.Object3D },
  ): boolean;
  /** Off leaves every surface as it is without this, pixel for pixel. */
  setEnabled(on: boolean): void;
  dispose(): void;
}

const HEAD = `
uniform highp sampler2D contactPlan;
uniform vec4 contactSquare;
uniform vec2 contactLook;
float contactHash( vec2 at ) {
  vec3 p = fract( vec3( at.xyx ) * 0.1031 );
  p += dot( p, p.yzx + 33.33 );
  return fract( ( p.x + p.y ) * p.z );
}
float contactNoise( vec2 at ) {
  vec2 from = floor( at );
  vec2 way = at - from;
  way *= way * ( 3.0 - 2.0 * way );
  return mix(
    mix( contactHash( from ), contactHash( from + vec2( 1.0, 0.0 ) ), way.x ),
    mix( contactHash( from + vec2( 0.0, 1.0 ) ), contactHash( from + 1.0 ), way.x ), way.y );
}
${CONTACT_LIGHT_GLSL}`;

/**
 * After the light has fallen on the surface, so nothing else of the material
 * has to know. `contactLook`: x on or off, y the dirt. The notes stand here
 * because a comment inside the text would ship with the package.
 *
 * - `along`: along the wall, so that no two metres of it are alike.
 * - `reachM`: a garden wall is no house, it has hardly a foot.
 * - `near`: close to a wall the ground sees a good deal less than half a lane
 *   away.
 * - `dirt`: brown-grey where the sky dries it, greener where it hardly does.
 */
const BODY = `
if ( contactLook.x > 0.0 && contactSquare.z > 0.0 ) {
  vec3 contactAt = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
  vec2 contactAway = abs( contactAt.xz - contactSquare.xy ) / contactSquare.z;
  float contactIn = 1.0 - smoothstep( 0.82, 0.97, max( contactAway.x, contactAway.y ) );
  if ( contactIn > 0.0 ) {
    vec3 up = ( vec4( normal, 0.0 ) * viewMatrix ).xyz;
    bool isWall = abs( up.y ) < 0.35;
    vec2 at = contactAt.xz;
    #ifdef CONTACT_HOUSE
    if ( isWall ) at += normalize( up.xz ) * ${CONTACT_LIGHT.outM.toFixed(1)};
    #endif
    vec2 place = ( at - contactSquare.xy ) / ( 2.0 * contactSquare.z );
    vec4 town = textureLod( contactPlan, vec2( place.x, -place.y ) + 0.5, 0.0 );
    float highM = max( 0.0, contactAt.y - town.a - contactSquare.w );
    float share = shareAtHeight( town.r, town.g, highM );
    float dark = 1.0;
    float damp = 0.0;
    #ifdef CONTACT_HOUSE
    if ( isWall ) {
      share = shareAtHeight( min( 1.0, town.r * ${CONTACT_LIGHT.wallGain.toFixed(2)} ), town.g, highM );
      dark = footLine( highM );
      if ( contactLook.y > 0.0 && highM < 4.0 ) {
        float along = dot( contactAt.xz, vec2( -up.z, up.x ) );
        float where = contactNoise( contactAt.xz / 9.0 );
        float reachM = ( 0.15 + 1.2 * where * where + 0.45 * contactNoise( vec2( along * 1.3, where * 7.0 ) ) ) * smoothstep( 1.0, 5.0, town.g );
        float grain = contactNoise( vec2( along * 3.1, contactAt.y * 2.3 ) );
        damp = ( 1.0 - smoothstep( 0.45 * reachM, reachM * ( 0.8 + 0.4 * grain ) + 0.01, highM ) ) * ( 0.2 + 0.6 * where );
      }
    } else {
      share = mix( share, min( 1.0, town.b * 1.2 ), smoothstep( 1.0, 3.0, highM ) );
    }
    #else
    if ( contactLook.y > 0.0 && highM < 1.0 && up.y > 0.7 ) {
      float near = 1.0 - smoothstep( 0.3, 0.62, town.r );
      float spot = 0.6 * contactNoise( contactAt.xz * 0.45 ) + 0.4 * contactNoise( contactAt.xz * 1.7 );
      damp = near * smoothstep( 0.4, 0.75, spot ) * 0.35;
    }
    #endif
    dark = mix( 1.0, dark * contactDark( share ), contactIn );
    vec3 dirt = mix( vec3( 0.62, 0.66, 0.53 ), vec3( 0.70, 0.65, 0.58 ), smoothstep( 0.25, 0.6, town.r ) );
    dirt = mix( vec3( 1.0 ), dirt, damp * contactLook.y * contactIn );
    reflectedLight.indirectDiffuse *= dark * dirt;
    reflectedLight.indirectSpecular *= dark * dark;
    reflectedLight.directDiffuse *= mix( 1.0, dark, ${CONTACT_LIGHT.direct.toFixed(2)} ) * dirt;
  }
}`;

/** Lit, solid, and drawn by three's own shader. */
function takesShade(material: THREE.Material): boolean {
  return (
    (material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshLambertMaterial) &&
    !material.transparent &&
    material.userData["water"] !== true
  );
}

export function createContactShade(options: ContactShadeOptions): ContactShade {
  const { chain, dirt = 1 } = options;
  if (!(dirt >= 0 && dirt <= 1)) {
    throw new RangeError(`dirt must be from 0 to 1, got ${dirt}`);
  }
  const plan = createTownPlan();
  const look = { value: new THREE.Vector2(1, dirt) };
  const patched = new WeakSet<THREE.Material>();

  const patch = (material: THREE.Material, isHouse: boolean) => {
    const where = "contact shade: the fragment shader";
    chain(
      material,
      (shader) => {
        shader.uniforms["contactPlan"] = plan.picture;
        shader.uniforms["contactSquare"] = plan.square;
        shader.uniforms["contactLook"] = look;
        shader.fragmentShader = insertAfterAnchor(
          insertAfterAnchor(
            shader.fragmentShader,
            "#include <common>",
            `${isHouse ? "\n#define CONTACT_HOUSE" : ""}${HEAD}`,
            where,
          ),
          "#include <aomap_fragment>",
          BODY,
          where,
        );
      },
      `contact-shade${isHouse ? "-house" : ""}`,
    );
  };

  return {
    applyTo(root) {
      root.traverse((object) => {
        const { material } = object as Partial<THREE.Mesh>;
        if (material === undefined) return;
        const isHouse = object.userData["cityLayer"] === "buildings";
        for (const m of Array.isArray(material) ? material : [material]) {
          if (patched.has(m) || !takesShade(m)) continue;
          patched.add(m);
          patch(m, isHouse);
        }
      });
    },
    follow({ city, ...view }) {
      if (look.value.x === 0) return false;
      const buildings: THREE.Mesh[] = [];
      city.traverse((object) => {
        if (object.userData["cityLayer"] === "buildings") {
          buildings.push(object as THREE.Mesh);
        }
      });
      return plan.follow({ ...view, buildings });
    },
    setEnabled(on) {
      look.value.x = on ? 1 : 0;
    },
    dispose() {
      plan.dispose();
    },
  };
}
