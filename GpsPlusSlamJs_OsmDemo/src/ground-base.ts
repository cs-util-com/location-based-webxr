/**
 * The city's ground beside the globe: a patch on the
 * ground's materials that puts the painted map over the base colour the globe
 * has around the city (the framework's `ground-base-colour.ts`), by the
 * weights of `world-ground.ts`. At street level the patch is switched off and
 * the ground is the city's own.
 *
 * @see ground-base.ts.md
 */
import * as THREE from "three";
import {
  chainShaderPatch,
  insertAfterAnchor,
  type ShaderPatch,
} from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import {
  GROUND_BASE_GLSL,
  isLowCountry,
  lowRegionMark,
} from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import type { GroundCut } from "gps-plus-slam-globe/view";
import type { EnuFrame } from "osm-h3";

import type { NoonLook } from "./noon-look.js";
import { OUTER_RING } from "./worker/outer-heights.js";
import { EARTH_RADIUS_M, RIM_BAND_M } from "./worker/rim-blend.js";
import { WORLD_GROUND, worldGroundAt } from "./world-ground.js";

/** The satellite picture under the city, placed in metres east and north. */
interface PlacedCut {
  readonly texture: THREE.Texture;
  /** The south-west corner from the frame's origin. */
  readonly east: number;
  readonly north: number;
  readonly widthM: number;
  readonly heightM: number;
}

/**
 * Set to true in the `userData` of a see-through material that `paintCity`
 * should fade by its alpha in place of its colour.
 */
export const LEAVES_BY_STRENGTH = "leavesByStrength";

export interface GroundBaseOptions {
  /** The ground's lit material, with or without the land-use tint. */
  readonly lit: THREE.Material;
  /** The height ramp's unlit material. */
  readonly ramp: THREE.Material;
  readonly ground: THREE.Mesh;
  /**
   * Its lights give the unlit ramp the base colour as lit ground has it, and
   * the gain between the two sides. They are the scene's own children.
   */
  readonly scene: THREE.Scene;
  /** The light on level ground that comes from the scene's environment. */
  readonly skyLight?: () => THREE.Color | undefined;
  /** The ground's neutral colour, sRGB 0xRRGGBB. */
  readonly neutral: () => number;
  /** The painted water's colour, sRGB 0xRRGGBB. */
  readonly water: () => number;
  /** The noon look, which changes the ground's colour after this patch. */
  readonly noon?: Pick<NoonLook, "setFar" | "grade"> | undefined;
}

export interface GroundBase {
  /**
   * Sets the colours for a camera distance, before the frame is drawn;
   * undefined gives the ground back to the city, as any distance up to
   * `WORLD_GROUND.edgeFromM` does.
   */
  follow(distanceM: number | undefined): void;
  /** The ground square's half width, for the height ramp's soft edge. */
  setExtent(halfM: number): void;
  /**
   * The ground's heights and the one its y = 0 stands for, m: the water
   * outside the painted map is drawn by them. `centre` in degrees.
   */
  setHeights(field: {
    readonly heights: ArrayLike<number>;
    readonly datum: number;
    readonly extentM: number;
    readonly centre: { readonly lat: number; readonly lng: number };
  }): void;
  /** The satellite picture, or undefined: the neutral stays. */
  setCut(cut: PlacedCut | undefined): void;
  /**
   * Gives the wall at the ground's edge the bare base colour, by the height
   * of its upper edge (the attribute `groundTop`, m over the ground's y = 0).
   */
  paintBare(material: THREE.Material): void;
  /**
   * Lets every new material under `city` go over into the ground's base colour
   * with the painted map, so that the houses leave with it. Call it before
   * the haze patches them.
   */
  paintCity(city: THREE.Object3D): void;
  /**
   * Takes the light the globe gives level ground at the city, per unit
   * colour and in the city's exposure, and sets the gain by it: at a low sun
   * the two lights part, and the city stands on a square of its own colour.
   */
  matchGlobe(light: THREE.Vector3): void;
  /** The neutral as level ground shows it in the light of now. */
  litNeutral(into: THREE.Vector3): THREE.Vector3;
  /** The neutral in linear light, as shown, shared with the globe. */
  readonly near: THREE.Vector3;
  /** The painted water in linear light, shared with the globe. */
  readonly sea: THREE.Vector3;
  /** The globe's light over the city's, per channel, shared with the globe. */
  readonly gain: THREE.Vector3;
  /**
   * What the city's ground is lit up by here, per channel, for a later patch
   * that paints a colour of its own on it: gain times lift is the ratio of the
   * two lights.
   */
  readonly lift: THREE.Vector3;
}

/** Keeps the satellite picture at its place on the Earth. */
export interface CutPlacer {
  /** The picture to show, placed in the frame of now. */
  show(cut: GroundCut | undefined): void;
  /** The frame the city's metres count from; places the held picture again. */
  moveTo(frame: EnuFrame): void;
}

export function createCutPlacer(
  ground: Pick<GroundBase, "setCut">,
  frame: EnuFrame,
): CutPlacer {
  let held: GroundCut | undefined;
  let frameNow = frame;
  const place = () => {
    if (held === undefined) {
      ground.setCut(undefined);
      return;
    }
    const { south, west, north, east } = held.box;
    const from = frameNow.toEnu({ lat: south, lng: west });
    const to = frameNow.toEnu({ lat: north, lng: east });
    ground.setCut({
      texture: held.texture,
      east: from.x,
      north: from.y,
      widthM: to.x - from.x,
      heightM: to.y - from.y,
    });
  };
  return {
    show(cut) {
      held = cut;
      place();
    },
    moveTo(next) {
      frameNow = next;
      place();
    },
  };
}

/** The globe's uniforms for the ground around a city (its surface material). */
export interface GlobeGroundUniforms {
  readonly uGroundOn: { value: number };
  readonly uGroundNear: { readonly value: THREE.Vector3 };
  readonly uGroundSea: { readonly value: THREE.Vector3 };
  readonly uGroundMix: { value: number };
  readonly uGroundPicture: { value: number };
  readonly uGroundGain: { readonly value: THREE.Vector3 };
}

/**
 * Gives the globe's land the city's base colour at a camera distance, or its
 * own picture (undefined).
 */
export function feedGlobeGround(
  surface: GlobeGroundUniforms,
  { near, sea, gain }: Pick<GroundBase, "near" | "sea" | "gain">,
  distanceM: number | undefined,
): void {
  surface.uGroundOn.value = distanceM === undefined ? 0 : 1;
  if (distanceM === undefined) return;
  surface.uGroundNear.value.copy(near);
  surface.uGroundSea.value.copy(sea);
  const { landMix, picture } = worldGroundAt(distanceM);
  surface.uGroundMix.value = landMix;
  surface.uGroundPicture.value = picture;
  surface.uGroundGain.value.copy(gain);
}

const DECLARATIONS = `
varying vec2 vGroundBaseXZ;
varying float vGroundBaseY;
uniform float baseOn;
uniform vec3 baseNear;
uniform vec3 baseSea;
uniform vec3 baseHeights;
uniform float baseLandMix;
uniform float baseSeaMix;
uniform float basePicture;
uniform vec3 baseGain;
uniform vec3 baseLift;
uniform float basePaint;
uniform float baseEdgeM;
uniform vec3 baseFlatLight;
uniform vec3 baseSquare;
uniform sampler2D baseCut;
uniform vec4 baseCutPlace;
${GROUND_BASE_GLSL}
// The height over the sea. The rim is drawn lowered by the Earth's curve
// (worker/rim-blend.ts): 2 to 5 m, which made the rivers land there.
float groundHeightHere() {
  vec2 fromEdge = baseSquare.zz - abs( vGroundBaseXZ - baseSquare.xy );
  float rim = 1.0 - smoothstep( 0.0, ${RIM_BAND_M.toFixed(1)}, min( fromEdge.x, fromEdge.y ) );
  return vGroundBaseY + baseHeights.x + baseHeights.z * rim * dot( vGroundBaseXZ, vGroundBaseXZ ) / ${(2 * EARTH_RADIUS_M).toFixed(1)};
}
// "painted" is the painted map's own water. It only adds to the heights':
// the map says land too where it has not loaded.
vec3 groundBaseHere( float painted ) {
  vec2 at = vec2( vGroundBaseXZ.x, -vGroundBaseXZ.y );
  ivec2 last = textureSize( baseCut, 0 ) - 1;
  vec2 texel = ( at - baseCutPlace.xy ) / baseCutPlace.zw * vec2( last + 1 ) - 0.5;
  vec2 from = floor( texel );
  vec2 part = texel - from;
  // The bilinear sample by hand: a missing texel has an alpha under 0, which a
  // filter would mix with the land's 1 into the water's 0. The neutral stays
  // by the missing ones' share.
  vec4 sum = vec4( 0.0 );
  float known = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    ivec2 corner = ivec2( i & 1, i >> 1 );
    vec4 cut = texelFetch( baseCut, clamp( ivec2( from ) + corner, ivec2( 0 ), last ), 0 );
    vec2 share = mix( 1.0 - part, part, vec2( corner ) );
    float weight = share.x * share.y * step( 0.0, cut.a );
    sum += cut * weight;
    known += weight;
  }
  sum /= max( known, 1e-6 );
  float heightM = groundHeightHere();
  float water = groundWater( ( 1.0 - sum.a ) * known, groundSeaAt( heightM ), 0.0, baseHeights.y, heightM );
  float land = 1.0 - max( water, painted );
  return mix( mix( baseNear, baseSea, ( 1.0 - land ) * baseSeaMix ), groundBaseColour( baseNear, baseSea, sum.rgb, sum.a, land, baseLandMix, baseSeaMix, basePicture, baseGain ), known );
}`;

const VERTEX = `
vec4 groundBaseAt = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
groundBaseAt = instanceMatrix * groundBaseAt;
#endif
groundBaseAt = modelMatrix * groundBaseAt;
vGroundBaseXZ = groundBaseAt.xz;
vGroundBaseY = groundBaseAt.y;`;

const BARE_VERTEX = `
vGroundBaseY = ( modelMatrix * vec4( position.xy, groundTop, 1.0 ) ).y;`;

const BARE = `
diffuseColor.rgb = groundBaseHere( 0.0 ) * baseLift;`;

const LIT = `
if ( baseOn > 0.0 ) {
#ifdef GROUND_TINT
  float fromEdge = min( groundEdge.x, groundEdge.y );
  float known = smoothstep( 0.0, max( groundFade, min( baseEdgeM, ${WORLD_GROUND.edgeWaterM.toFixed(1)} ) ), fromEdge ) * groundOn;
  float inside = smoothstep( 0.0, max( groundFade, baseEdgeM ), fromEdge ) * groundOn;
  vec3 base = mix( groundBaseHere( known * ( 1.0 - groundLand ) ), groundPaint, inside * basePaint );
#else
  vec3 base = groundBaseHere( 0.0 );
#endif
  diffuseColor.rgb = base * baseLift;
}
#ifdef GROUND_FAR_WATER
#define ATM_HAZE_WATER groundFarWater
#endif`;

/** What a house keeps of itself. At the ground's own edge they leave first. */
const CITY_SHARE = `
  vec2 fromEdge = baseSquare.zz - abs( vGroundBaseXZ - baseSquare.xy );
  float inside = smoothstep( 0.0, max( 0.01, baseEdgeM - ${WORLD_GROUND.edgeNearM.toFixed(1)} ), min( fromEdge.x, fromEdge.y ) );
  float own = basePaint * inside;`;

const CITY = `
if ( baseOn > 0.0 ) {${CITY_SHARE}
  if ( own < 1.0 ) diffuseColor.rgb = mix( groundBaseHere( 0.0 ), diffuseColor.rgb, own );
  diffuseColor.rgb *= baseLift;
}`;

/**
 * What is drawn in its hue at full strength cannot go over into a colour, so
 * it leaves by its strength, with the same share as the houses.
 */
const CITY_STRENGTH = `
if ( baseOn > 0.0 ) {${CITY_SHARE}
  diffuseColor.a *= own;
}`;

/** The ramp has no light of its own: the base takes the flat ground's. */
const RAMP = `
if ( baseOn > 0.0 ) {
  vec2 fromEdge = baseSquare.zz - abs( vGroundBaseXZ - baseSquare.xy );
  float inside = smoothstep( 0.0, max( 0.01, baseEdgeM - ${WORLD_GROUND.edgeNearM.toFixed(1)} ), min( fromEdge.x, fromEdge.y ) );
  diffuseColor.rgb = mix( groundBaseHere( 0.0 ) * baseLift * baseFlatLight, diffuseColor.rgb, basePaint * inside );
}`;

/** One texel without a picture. */
function noCut(): THREE.DataTexture {
  const unknown = THREE.DataUtils.toHalfFloat(-1);
  const texture = new THREE.DataTexture(
    Uint16Array.from([0, 0, 0, unknown]),
    1,
    1,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.needsUpdate = true;
  return texture;
}

/** The light a flat, unshadowed, matte ground gives back per unit colour. */
export function flatGroundLight(
  scene: THREE.Scene,
  sky: THREE.Color | undefined,
  into: THREE.Vector3,
): void {
  into.set(0, 0, 0);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const add = ({ r, g, b }: THREE.Color, weight: number) => {
    into.x += r * weight;
    into.y += g * weight;
    into.z += b * weight;
  };
  if (sky !== undefined) add(sky, 1 / Math.PI);
  for (const o of scene.children) {
    if (!o.visible) continue;
    if (o instanceof THREE.DirectionalLight) {
      o.getWorldPosition(from).sub(o.target.getWorldPosition(to)).normalize();
      add(o.color, (o.intensity * Math.max(0, from.y)) / Math.PI);
    } else if (
      o instanceof THREE.HemisphereLight ||
      o instanceof THREE.AmbientLight
    ) {
      add(o.color, o.intensity / Math.PI);
    }
  }
}

/** The city's own part of a light ratio, by how far the camera is out. */
function liftOf(ratio: number, share: number): number {
  return Math.max(1, ratio / WORLD_GROUND.gainMax) ** share;
}

/**
 * Patches the ground's materials for good; call it before the first land-use
 * tint is applied, since the tint's removal restores the hook it found. A
 * chunk that three.js renames throws when the material compiles.
 */
export function createGroundBase(options: GroundBaseOptions): GroundBase {
  const { lit, ramp, ground, scene, neutral, water, skyLight, noon } = options;
  const missing: PlacedCut = {
    texture: noCut(),
    east: 0,
    north: 0,
    widthM: 1,
    heightM: 1,
  };
  const near = new THREE.Vector3();
  /** The neutral where the noon look comes after this patch. */
  const plain = new THREE.Vector3();
  const sea = new THREE.Vector3();
  const gain = new THREE.Vector3(1, 1, 1);
  /** What of the globe's light the gain does not hold, on the city's side. */
  const lift = new THREE.Vector3(1, 1, 1);
  let liftShare = 0;
  const own = new THREE.Vector3();
  const { gainMin, ratioMax } = WORLD_GROUND;
  const uniforms = {
    baseOn: { value: 0 },
    baseNear: { value: near },
    baseSea: { value: sea },
    /** The height of y = 0, m; the low country's mark; 1 with a lowered rim.
     *  Until the heights come the ground is flat at 0 m: no sea by that. */
    baseHeights: { value: new THREE.Vector3(0, 1, 0) },
    baseLandMix: { value: 0 },
    baseSeaMix: { value: 0 },
    basePicture: { value: 0 },
    baseGain: { value: gain },
    baseLift: { value: lift },
    basePaint: { value: 1 },
    baseEdgeM: { value: 0 },
    baseFlatLight: { value: new THREE.Vector3(1, 1, 1) },
    /** Centre x and z, half width. */
    baseSquare: { value: new THREE.Vector3(0, 0, 1) },
    baseCut: { value: missing.texture },
    /** South-west corner and size, east and north. */
    baseCutPlace: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  const beforeNoon = { ...uniforms, baseNear: { value: plain } };
  const install = (
    material: THREE.Material,
    name: string,
    code: string,
    more = { declare: "", vertex: "" },
    values: typeof uniforms = uniforms,
  ) => {
    const patch: ShaderPatch = (shader) => {
      Object.assign(shader.uniforms, values);
      const vertex = `ground base (${name}): the vertex shader`;
      shader.vertexShader = insertAfterAnchor(
        insertAfterAnchor(
          shader.vertexShader,
          "#include <common>",
          "\nvarying vec2 vGroundBaseXZ;\nvarying float vGroundBaseY;" +
            more.declare,
          vertex,
        ),
        "#include <begin_vertex>",
        VERTEX + more.vertex,
        vertex,
      );
      const fragment = `ground base (${name}): the fragment shader`;
      shader.fragmentShader = insertAfterAnchor(
        insertAfterAnchor(
          shader.fragmentShader,
          "#include <common>",
          DECLARATIONS,
          fragment,
        ),
        "#include <color_fragment>",
        code,
        fragment,
      );
    };
    chainShaderPatch(material, patch, `ground-base-${name}`);
  };
  install(lit, "lit", LIT, undefined, beforeNoon);
  // Asks the haze for the sky it fades towards: the painted water beyond the
  // waves mirrors it (`ATM_HAZE_WATER`), or it is a dark strip at a low sun.
  lit.userData["atmosphereHazeSky"] = true;
  install(ramp, "ramp", RAMP);
  const colour = new THREE.Color();
  const painted = new WeakSet<THREE.Material>();
  const paintHouse = (material: THREE.Material) => {
    if (painted.has(material)) return;
    painted.add(material);
    // As the haze: what takes no fog or brings its own shader stays as it is.
    const { fog } = material as THREE.Material & { fog?: boolean };
    if (fog !== true || material instanceof THREE.ShaderMaterial) return;
    if (material instanceof THREE.SpriteMaterial) return;
    if (material.userData[LEAVES_BY_STRENGTH] === true) {
      install(material, "city-strength", CITY_STRENGTH);
    } else install(material, "city", CITY, undefined, beforeNoon);
  };
  return {
    near,
    sea,
    gain,
    lift,
    matchGlobe(light) {
      flatGroundLight(scene, skyLight?.(), own);
      // Before the sky's first tables, and in a night without any light.
      own.addScalar(1e-6);
      gain.copy(light).divide(own).clampScalar(0, ratioMax);
      // Gain times lift is the whole ratio, so both sides show one colour.
      lift.set(
        liftOf(gain.x, liftShare),
        liftOf(gain.y, liftShare),
        liftOf(gain.z, liftShare),
      );
      gain.divide(lift);
      gain.set(
        Math.max(gain.x, gainMin),
        Math.max(gain.y, gainMin),
        Math.max(gain.z, gainMin),
      );
    },
    litNeutral(into) {
      flatGroundLight(scene, skyLight?.(), into);
      colour.setHex(neutral());
      own.set(colour.r, colour.g, colour.b);
      noon?.grade(own);
      return into.multiply(own);
    },
    follow(distanceM) {
      const on = distanceM !== undefined && distanceM > WORLD_GROUND.edgeFromM;
      uniforms.baseOn.value = on ? 1 : 0;
      colour.setHex(neutral());
      plain.set(colour.r, colour.g, colour.b);
      colour.setHex(water());
      sea.set(colour.r, colour.g, colour.b);
      const at = worldGroundAt(on ? distanceM : 0);
      noon?.setFar(at.landMix);
      near.copy(plain);
      noon?.grade(near);
      liftShare = at.lift;
      if (!on) lift.set(1, 1, 1);
      // Also at street level: the wall at the edge has no switch.
      uniforms.baseLandMix.value = at.landMix;
      uniforms.baseSeaMix.value = at.seaMix;
      uniforms.basePicture.value = at.picture;
      if (!on) return;
      uniforms.basePaint.value = at.paint;
      uniforms.baseEdgeM.value = at.edgeM;
      uniforms.baseSquare.value.x = ground.position.x;
      uniforms.baseSquare.value.y = ground.position.z;
      if (ground.material === ramp) {
        flatGroundLight(scene, skyLight?.(), uniforms.baseFlatLight.value);
      }
    },
    setExtent(halfM) {
      uniforms.baseSquare.value.z = halfM;
    },
    setHeights({ heights, datum, extentM, centre }) {
      uniforms.baseHeights.value.set(
        datum,
        lowRegionMark(centre) || (isLowCountry(heights) ? 1 : 0),
        // The near square alone gets no rim.
        extentM >= OUTER_RING.extentM ? 1 : 0,
      );
    },
    setCut(cut) {
      const { texture, east, north, widthM, heightM } = cut ?? missing;
      uniforms.baseCut.value = texture;
      uniforms.baseCutPlace.value.set(east, north, widthM, heightM);
    },
    paintBare(material) {
      install(material, "bare", BARE, {
        declare: "\nattribute float groundTop;",
        vertex: BARE_VERTEX,
      });
    },
    paintCity(city) {
      city.traverse((object) => {
        const { material } = object as THREE.Mesh;
        if (material === undefined) return;
        if (Array.isArray(material)) material.forEach(paintHouse);
        else paintHouse(material);
      });
    },
  };
}
