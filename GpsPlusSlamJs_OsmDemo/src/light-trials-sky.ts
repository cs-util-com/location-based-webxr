/**
 * What the light trials hang into the air: the moon in its true place and
 * phase with its own light, and falling rain near the camera.
 *
 * @see light-trials-sky.ts.md
 */
import * as THREE from "three";

import type { MoonSight } from "./light-trials-year.js";
import type { TrialFrame } from "./light-trials.js";

const MOON_M = 1800;
/** Twice its true half degree: a phone shows the true one as a dot. */
const MOON_WIDE = 2 * Math.tan((0.5 * Math.PI) / 180);

export class NightSky {
  private readonly light = new THREE.DirectionalLight(0xc3d2f0, 0);
  private readonly moon = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.ShaderMaterial({
      uniforms: {
        lit: { value: 1 },
        side: { value: 1 },
        strength: { value: 0 },
        sunAt: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: `
uniform float lit;
uniform float strength;
uniform vec2 sunAt;
varying vec2 vAt;
float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f );
  return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + 1.0 ), f.x ), f.y ); }
void main() {
  float r = length( vAt );
  float halo = strength * lit * 0.05 * pow( max( 0.0, 1.0 - r / 3.0 ), 2.5 );
  float a = halo;
  vec3 c = vec3( 0.75, 0.84, 1.0 );
  if ( r < 1.02 ) {
    vec2 at = vec2( dot( vAt, sunAt ), dot( vAt, vec2( -sunAt.y, sunAt.x ) ) );
    float rim = sqrt( max( 0.0, 1.0 - at.y * at.y ) );
    float edge = rim * ( 1.0 - 2.0 * lit );
    float day = smoothstep( edge - 0.06, edge + 0.06, at.x );
    float seas = 0.62 + 0.45 * n( vAt * 2.1 + 4.0 ) - 0.12 * n( vAt * 7.0 );
    float disc = 1.0 - smoothstep( 0.96, 1.02, r );
    a = max( a, disc * mix( 0.05, 1.0, day ) * strength );
    c = mix( c, vec3( 1.0, 0.97, 0.9 ) * seas, disc );
  }
  gl_FragColor = vec4( c * a, a );
  #include <colorspace_fragment>
}`,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
      depthWrite: false,
      fog: false,
    }),
  );

  constructor() {
    this.light.name = "lt-moonlight";
    this.moon.name = "lt-moon";
    this.moon.renderOrder = 50;
    this.moon.frustumCulled = false;
  }

  follow(
    frame: TrialFrame,
    share: number,
    sight: MoonSight,
    _instantMs: number,
    _place: { readonly lat: number; readonly lng: number },
  ): void {
    if (share > 0 && this.moon.parent === null) {
      frame.scene.add(this.light, this.light.target, this.moon);
    }
    const [x, y, z] = sight.direction;
    const up = THREE.MathUtils.smoothstep(y, -0.02, 0.12);
    this.moon.visible = share * up > 0;
    // The true fall of light with the phase is steeper than the lit share.
    this.light.intensity = 0.42 * share * up * Math.pow(sight.lit, 1.6);
    if (!this.moon.visible) return;
    this.light.position.set(x, y, z).multiplyScalar(1000);
    this.light.target.position.set(0, 0, 0);
    const { camera } = frame;
    this.moon.position.set(x, y, z).multiplyScalar(MOON_M).add(camera.position);
    this.moon.scale.setScalar((MOON_M * MOON_WIDE) / 2);
    this.moon.up.set(0, 1, 0);
    this.moon.lookAt(camera.position);
    const { uniforms } = this.moon.material;
    uniforms["strength"]!.value = share * up;
    uniforms["lit"]!.value = sight.lit;
    // The bright side looks to where the sun has gone down.
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(
      this.moon.quaternion,
    );
    const high = new THREE.Vector3(0, 1, 0).applyQuaternion(
      this.moon.quaternion,
    );
    const sun = frame.sun.position.clone().normalize();
    const at = new THREE.Vector2(sun.dot(right), sun.dot(high)).normalize();
    uniforms["sunAt"]!.value.copy(at);
  }

  dispose(): void {
    for (const o of [this.light, this.light.target, this.moon])
      o.removeFromParent();
    this.light.dispose();
    this.moon.geometry.dispose();
    this.moon.material.dispose();
  }
}

const DROPS = 2600;
const BOX_M = 26;

/** Streaks in a box round the camera that falls through itself. */
export class Rain {
  private readonly time = { value: 0 };
  private readonly strength = { value: 0 };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly drops: THREE.LineSegments<
    THREE.BufferGeometry,
    THREE.ShaderMaterial
  >;

  constructor() {
    const at = new Float32Array(DROPS * 6);
    const end = new Float32Array(DROPS * 2);
    let seed = 7;
    const next = () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    for (let i = 0; i < DROPS; i++) {
      const p = [next(), next(), next()];
      at.set([...p, ...p], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
    geometry.setAttribute("end", new THREE.BufferAttribute(end, 1));
    this.drops = new THREE.LineSegments(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { time: this.time, strength: this.strength, eye: this.eye },
        vertexShader: `
attribute float end;
uniform float time;
uniform vec3 eye;
varying float vFade;
void main() {
  vec3 box = position * ${BOX_M.toFixed(1)};
  box.y -= time * 9.0;
  vec3 at = mod( box - eye, ${BOX_M.toFixed(1)} ) - ${(BOX_M / 2).toFixed(1)};
  float away = length( at );
  at += end * vec3( 0.05, 0.42, 0.02 );
  vFade = smoothstep( 1.5, 4.0, away ) * ( 1.0 - smoothstep( 9.0, 13.0, away ) ) * ( 0.35 + 0.65 * end );
  gl_Position = projectionMatrix * viewMatrix * vec4( at + eye, 1.0 );
}`,
        fragmentShader: `
uniform float strength;
varying float vFade;
void main() { gl_FragColor = vec4( vec3( 0.78, 0.82, 0.88 ), 0.26 * strength * vFade ); }`,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    this.drops.name = "lt-rain";
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 60;
  }

  follow(frame: TrialFrame, strength: number): void {
    if (strength > 0 && this.drops.parent === null) frame.scene.add(this.drops);
    this.drops.visible = strength > 0;
    this.strength.value = Math.min(1, strength);
    this.time.value = (performance.now() / 1000) % 1000;
    this.eye.value.copy(frame.camera.position);
  }

  dispose(): void {
    this.drops.removeFromParent();
    this.drops.geometry.dispose();
    this.drops.material.dispose();
  }
}
