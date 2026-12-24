/**
 * The city's ground beside the globe (`?world`, a trial): a patch on the
 * ground's materials that puts the painted map over the base colour the globe
 * has around the city (the framework's `ground-base-colour.ts`), by the
 * weights of `world-ground.ts`. At street level the patch is switched off and
 * the ground is the city's own.
 *
 * @see ground-base.ts.md
 */
import * as THREE from "three";
import { insertAfterAnchor } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { GROUND_BASE_GLSL } from "gps-plus-slam-app-framework/visualization/ground-base-colour";
import type { GroundCut } from "gps-plus-slam-globe/view";
import type { EnuFrame } from "osm-h3";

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

export interface GroundBaseOptions {
  /** The ground's lit material, with or without the land-use tint. */
  readonly lit: THREE.Material;
  /** The height ramp's unlit material. */
  readonly ramp: THREE.Material;
  readonly ground: THREE.Mesh;
  /**
   * Its lights give the unlit ramp the base colour as lit ground has it.
   * They are the scene's own children.
   */
  readonly scene: THREE.Scene;
  /** The ground's neutral colour, sRGB 0xRRGGBB. */
  readonly neutral: () => number;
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
  /** The satellite picture, or undefined: the neutral stays. */
  setCut(cut: PlacedCut | undefined): void;
  /** Gives a material in the ground's world the bare base colour. */
  paintBare(material: THREE.Material): void;
  /** The neutral in linear light, shared with the globe. */
  readonly near: THREE.Vector3;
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
  readonly uGroundMix: { value: number };
  readonly uGroundGain: { value: number };
}

/**
 * Gives the globe's land the city's base colour at a camera distance, or its
 * own picture (undefined).
 */
export function feedGlobeGround(
  surface: GlobeGroundUniforms,
  near: THREE.Vector3,
  distanceM: number | undefined,
): void {
  surface.uGroundOn.value = distanceM === undefined ? 0 : 1;
  if (distanceM === undefined) return;
  surface.uGroundNear.value.copy(near);
  surface.uGroundMix.value = worldGroundAt(distanceM).landMix;
  surface.uGroundGain.value = WORLD_GROUND.satelliteGain;
}

const DECLARATIONS = `
varying vec2 vGroundBaseXZ;
uniform float baseOn;
uniform vec3 baseNear;
uniform float baseLandMix;
uniform float baseSeaMix;
uniform float baseGain;
uniform float basePaint;
uniform float basePaintSea;
uniform float baseEdgeM;
uniform vec3 baseFlatLight;
uniform vec3 baseSquare;
uniform sampler2D baseCut;
uniform vec4 baseCutPlace;
${GROUND_BASE_GLSL}
vec3 groundBaseHere() {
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
  return mix( baseNear, groundBaseColour( baseNear, sum.rgb, sum.a, baseLandMix, baseSeaMix, baseGain ), known );
}`;

const BARE = `
diffuseColor.rgb = groundBaseHere();`;

const LIT = `
if ( baseOn > 0.0 ) {
  vec3 base = groundBaseHere();
#ifdef GROUND_TINT
  float inside = smoothstep( 0.0, max( groundFade, baseEdgeM ), min( groundEdge.x, groundEdge.y ) ) * groundOn;
  base = mix( base, groundPaint, inside * mix( basePaintSea, basePaint, groundLand ) );
#endif
  diffuseColor.rgb = base;
}`;

/** The ramp has no light of its own: the base takes the flat ground's. */
const RAMP = `
if ( baseOn > 0.0 ) {
  vec2 fromEdge = baseSquare.zz - abs( vGroundBaseXZ - baseSquare.xy );
  float inside = smoothstep( 0.0, max( 0.01, baseEdgeM - ${WORLD_GROUND.edgeNearM.toFixed(1)} ), min( fromEdge.x, fromEdge.y ) );
  diffuseColor.rgb = mix( groundBaseHere() * baseFlatLight, diffuseColor.rgb, basePaint * inside );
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
function flatGroundLight(scene: THREE.Scene, into: THREE.Vector3): void {
  into.set(0, 0, 0);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const add = ({ r, g, b }: THREE.Color, weight: number) => {
    into.x += r * weight;
    into.y += g * weight;
    into.z += b * weight;
  };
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

/**
 * Patches the ground's materials for good; call it before the first land-use
 * tint is applied, since the tint's removal restores the hook it found. A
 * chunk that three.js renames throws when the material compiles.
 */
export function createGroundBase(options: GroundBaseOptions): GroundBase {
  const { lit, ramp, ground, scene, neutral } = options;
  const missing: PlacedCut = {
    texture: noCut(),
    east: 0,
    north: 0,
    widthM: 1,
    heightM: 1,
  };
  const near = new THREE.Vector3();
  const uniforms = {
    baseOn: { value: 0 },
    baseNear: { value: near },
    baseLandMix: { value: 0 },
    baseSeaMix: { value: 0 },
    baseGain: { value: WORLD_GROUND.satelliteGain },
    basePaint: { value: 1 },
    basePaintSea: { value: 1 },
    baseEdgeM: { value: 0 },
    baseFlatLight: { value: new THREE.Vector3(1, 1, 1) },
    /** Centre x and z, half width. */
    baseSquare: { value: new THREE.Vector3(0, 0, 1) },
    baseCut: { value: missing.texture },
    /** South-west corner and size, east and north. */
    baseCutPlace: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  const install = (material: THREE.Material, name: string, code: string) => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the material as `this`.
    const previous = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      const vertex = `ground base (${name}): the vertex shader`;
      shader.vertexShader = insertAfterAnchor(
        insertAfterAnchor(
          shader.vertexShader,
          "#include <common>",
          "\nvarying vec2 vGroundBaseXZ;",
          vertex,
        ),
        "#include <begin_vertex>",
        "\nvGroundBaseXZ = (modelMatrix * vec4(transformed, 1.0)).xz;",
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
    // eslint-disable-next-line @typescript-eslint/unbound-method -- as above.
    const previousKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () =>
      `${previousKey.call(material)}|ground-base-${name}`;
    material.needsUpdate = true;
  };
  install(lit, "lit", LIT);
  install(ramp, "ramp", RAMP);
  const colour = new THREE.Color();
  return {
    near,
    follow(distanceM) {
      const on = distanceM !== undefined && distanceM > WORLD_GROUND.edgeFromM;
      uniforms.baseOn.value = on ? 1 : 0;
      colour.setHex(neutral());
      near.set(colour.r, colour.g, colour.b);
      const at = worldGroundAt(on ? distanceM : 0);
      // Also at street level: the wall at the edge has no switch.
      uniforms.baseLandMix.value = at.landMix;
      uniforms.baseSeaMix.value = at.seaMix;
      if (!on) return;
      uniforms.basePaint.value = at.paint;
      uniforms.basePaintSea.value = at.paintSea;
      uniforms.baseEdgeM.value = at.edgeM;
      uniforms.baseSquare.value.x = ground.position.x;
      uniforms.baseSquare.value.y = ground.position.z;
      if (ground.material === ramp) {
        flatGroundLight(scene, uniforms.baseFlatLight.value);
      }
    },
    setExtent(halfM) {
      uniforms.baseSquare.value.z = halfM;
    },
    setCut(cut) {
      const { texture, east, north, widthM, heightM } = cut ?? missing;
      uniforms.baseCut.value = texture;
      uniforms.baseCutPlace.value.set(east, north, widthM, heightM);
    },
    paintBare(material) {
      install(material, "bare", BARE);
    },
  };
}
