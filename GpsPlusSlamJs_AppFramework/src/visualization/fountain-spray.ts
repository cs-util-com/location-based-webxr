/**
 * The jets of fountains: drops that fly up from each jet's foot and fall in a
 * parabola, as one `THREE.Points` for all jets.
 *
 * WHERE A DROP IS follows from the time alone, in the vertex shader: nothing
 * is kept or uploaded per frame, and a stopped clock shows a jet standing
 * still. The drops are lit like any surface, so a jet is grey at night.
 *
 * @see fountain-spray.ts.md
 */
import * as THREE from 'three';

import {
  chainShaderPatch,
  insertAfterAnchor,
} from '../utils/chain-shader-patch.js';
import { glslFloat } from '../utils/glsl-float.js';
import { mulberry32 } from '../utils/mulberry32.js';

const GRAVITY = 9.81;

/** Drops in one jet. */
export const DROPS_PER_JET = 160;

/** How far a drop lands from the foot at most, as a share of the height. */
const SPREAD = 0.32;

/** A drop's width at the foot and what it gains until it lands, metres. */
const DROP_M = 0.07;
const DROP_GROWS_M = 0.12;

const OPACITY = 0.8;

/** The foot of a jet in the scene (y up) and how high it rises, metres. */
export interface SprayJet {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heightM: number;
}

/**
 * Where a drop is `t` seconds on: the twin of the shader. `phase` (0 to 1) is
 * its place in the flight at t = 0, `reach` (0 to 1) how far out it lands.
 */
export function sprayDropAt(
  heightM: number,
  phase: number,
  reach: number,
  t: number
): { readonly up: number; readonly out: number } {
  const speed = Math.sqrt(2 * GRAVITY * heightM);
  const flightS = (2 * speed) / GRAVITY;
  const turns = t / flightS + phase;
  const part = turns - Math.floor(turns);
  // v·t − g·t²/2 over the flight, written by the height it reaches.
  return {
    up: 4 * heightM * part * (1 - part),
    out: SPREAD * heightM * reach * part,
  };
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 sprayDrop;
uniform float uSprayTime;
uniform float uSprayPixels;
uniform vec2 uSprayNear;
varying float vSprayFade;`;

const VERTEX = /* glsl */ `
float sprayFlight = 2.0 * sqrt(2.0 * sprayDrop.w / ${glslFloat(GRAVITY)});
float sprayPart = fract(uSprayTime / sprayFlight + sprayDrop.x);
float sprayOut = ${glslFloat(SPREAD)} * sprayDrop.w * sprayDrop.z * sprayPart;
transformed += vec3(cos(sprayDrop.y) * sprayOut, 4.0 * sprayDrop.w * sprayPart * (1.0 - sprayPart), sin(sprayDrop.y) * sprayOut);`;

const SIZE = /* glsl */ `
float sprayDistance = length(mvPosition.xyz);
vSprayFade = 1.0 - smoothstep(uSprayNear.x, uSprayNear.y, sprayDistance);
float sprayPx = (${glslFloat(DROP_M)} + ${glslFloat(DROP_GROWS_M)} * sprayPart) * sqrt(sprayDrop.w) * uSprayPixels * projectionMatrix[1][1] / max(0.1, -mvPosition.z);
// A drop smaller than a pixel gets paler instead.
vSprayFade *= min(1.0, sprayPx);
gl_PointSize = max(1.0, sprayPx);
if (vSprayFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`;

const FRAGMENT_PARS = /* glsl */ `
varying float vSprayFade;`;

const FRAGMENT = /* glsl */ `
vec2 sprayAt = 2.0 * gl_PointCoord - 1.0;
float sprayRound = 1.0 - dot(sprayAt, sprayAt);
if (sprayRound <= 0.0) discard;
diffuseColor.a *= sprayRound * vSprayFade;`;

const buffer = new THREE.Vector2();

/** All jets of a place as one draw. */
export class FountainSpray {
  readonly object: THREE.Points<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly uniforms = {
    uSprayTime: { value: 0 },
    /** Half the height of the picture in pixels. */
    uSprayPixels: { value: 400 },
    uSprayNear: { value: new THREE.Vector2() },
  };

  /** RangeError unless 0 <= fromM < toM: where the jets fade out, metres. */
  constructor(near: { readonly fromM: number; readonly toM: number }) {
    if (!(near.fromM >= 0 && near.toM > near.fromM)) {
      throw new RangeError('the spray needs 0 <= fromM < toM');
    }
    this.uniforms.uSprayNear.value.set(near.fromM, near.toM);
    const material = new THREE.MeshStandardMaterial({
      color: 0xf2f7fa,
      roughness: 1,
      transparent: true,
      opacity: OPACITY,
      depthWrite: false,
    });
    material.name = 'fountain-spray';
    chainShaderPatch(
      material,
      (shader) => {
        Object.assign(shader.uniforms, this.uniforms);
        for (const [side, anchor, code] of [
          ['vertexShader', '#include <common>', VERTEX_PARS],
          ['vertexShader', '#include <begin_vertex>', VERTEX],
          ['vertexShader', '#include <project_vertex>', SIZE],
          ['fragmentShader', '#include <common>', FRAGMENT_PARS],
          ['fragmentShader', '#include <color_fragment>', FRAGMENT],
        ] as const) {
          shader[side] = insertAfterAnchor(
            shader[side],
            anchor,
            code,
            `fountain spray: the ${side}`
          );
        }
      },
      'fountain-spray'
    );
    this.object = new THREE.Points(sprayGeometry([]), material);
    this.object.visible = false;
    this.object.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      const height = target?.height ?? renderer.getDrawingBufferSize(buffer).y;
      this.uniforms.uSprayPixels.value = height / 2;
    };
  }

  /** Replaces the jets. RangeError for one that is not finite or not high. */
  setJets(jets: readonly SprayJet[]): void {
    const geometry = sprayGeometry(jets);
    this.object.geometry.dispose();
    this.object.geometry = geometry;
    this.object.visible = jets.length > 0;
  }

  /** The clock, seconds. */
  setTime(seconds: number): void {
    this.uniforms.uSprayTime.value = seconds;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

/** The drops of `jets`: the same at every visit. */
function sprayGeometry(jets: readonly SprayJet[]): THREE.BufferGeometry {
  const count = jets.length * DROPS_PER_JET;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const drop = new Float32Array(count * 4);
  const box = new THREE.Box3();
  const random = mulberry32(1);
  jets.forEach(({ x, y, z, heightM }, jet) => {
    if (!(heightM > 0) || ![x, y, z, heightM].every(Number.isFinite)) {
      throw new RangeError('a jet needs a finite foot and a height over 0');
    }
    for (let i = 0; i < DROPS_PER_JET; i += 1) {
      const at = jet * DROPS_PER_JET + i;
      position.set([x, y, z], at * 3);
      normal.set([0, 1, 0], at * 3);
      drop.set(
        // Evenly over the flight, so the jet never thins out in waves.
        [
          (i + random()) / DROPS_PER_JET,
          2 * Math.PI * random(),
          // Closer round the middle: a jet is a column that frays.
          random(),
          heightM * (0.75 + 0.25 * random()),
        ],
        at * 4
      );
    }
    const reach = SPREAD * heightM;
    box.expandByPoint(new THREE.Vector3(x - reach, y, z - reach));
    box.expandByPoint(new THREE.Vector3(x + reach, y + heightM, z + reach));
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('sprayDrop', new THREE.BufferAttribute(drop, 4));
  // NOT FROM THE POSITIONS: they are the feet, the drops fly over them.
  geometry.boundingBox = box;
  geometry.boundingSphere = box.isEmpty()
    ? new THREE.Sphere(new THREE.Vector3(), 0)
    : box.getBoundingSphere(new THREE.Sphere());
  return geometry;
}
