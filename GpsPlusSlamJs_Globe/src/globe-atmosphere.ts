/**
 * The globe's atmosphere seen from space: the lit limb's bright band just
 * inside the Earth's edge, the soft blue halo a little way out into space,
 * and the blue veil over the day side, all from ONE ray march through the
 * framework's physical atmosphere. It reuses the framework's transmittance
 * and multi-scattering tables (which depend on neither the camera nor the
 * sun), so nothing here is tuned per effect: the rim is brightest where
 * the sun shines and fades across the terminator because the tables say
 * so. Moved out of the globe lab as a pure refactor.
 *
 * A full-screen pass drawn after the Earth: each pixel's ray is intersected
 * with the atmosphere's top and the ground analytically (in a frame where
 * the WGS84 ellipsoid is the model's ground sphere), marched in `steps`
 * samples packed towards the ray's densest point, and blended as the
 * in-scattered light plus what lies behind dimmed by the ray's
 * transmittance. Rays that miss the atmosphere are discarded at once.
 *
 * @see globe-atmosphere.ts.md
 */
import * as THREE from "three";

import {
  ATMOSPHERE_COMMON_GLSL,
  ATMOSPHERE_RADIANCE_SCALE,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-glsl";
import { WebGlAtmosphereDevice } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-luts";
import {
  EARTH_ATMOSPHERE,
  mieExtinctionForVisibility,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";

import {
  type AtmosphereLook,
  CHAPMAN_GLSL,
  GLOBE_ATMOSPHERE,
  atmosphereLook,
  ellipsoidToModel,
} from "./globe-atmosphere-frame.js";
import { GLOBE_RIM_GLSL, RIM } from "./globe-rim.js";
import { lowSunShare } from "./globe-sun-air.js";
import { fullScreenPass } from "./globe-full-screen.js";
import { SCENE_DEPTH_GLSL } from "./globe-scene-depth.js";

/**
 * A full-screen triangle; each corner's ray direction in the model frame
 * (`uViewToModel`: the camera's rotation, the world to ECEF, ECEF to the
 * model's axes). Points of the far plane are affine in NDC, so the
 * interpolated direction is exact up to its length.
 */
const VERTEX = /* glsl */ `
uniform mat4 uInverseProjection;
uniform mat3 uViewToModel;
varying vec3 vDirection;
void main() {
  vec4 view = uInverseProjection * vec4( position.xy, 1.0, 1.0 );
  vDirection = uViewToModel * ( view.xyz / view.w );
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

/**
 * The march. The ray's parameter t runs from where it enters the air to
 * where it leaves it or meets the ground; the samples are packed
 * quadratically towards t*, the ray's point nearest the centre clamped into
 * that span, from both sides, so the thin dense layer at the limb is not
 * stepped over (for a ray to the ground t* is the ground end).
 *
 * `uThickness` k draws the shell k times thicker: a sample at altitude h
 * reads the air at h / k and its step counts 1 / k, which keeps a
 * VERTICAL ray's optical depth. A grazing ray's does not keep: through an
 * exponential layer of scale height H it is about n0 H Ch(R / H, mu), with
 * Chapman's function Ch(x, mu) about sqrt(pi x / 2) at mu = 0 and 1 / mu
 * for a steep ray, so at the limb a k times thicker shell holds only
 * 1 / sqrt(k) of it. Each ray's steps are therefore weighted by
 * `grazingCompensation` (the frame module): Ch(R / H, mu) / Ch(R / (k H),
 * mu), normalised to 1 straight down, with mu the ray's zenith cosine at
 * its LOWEST point in the air (the limb's tangent point, the ground hit,
 * or, from inside the shell, the camera when the ray climbs). Rayleigh
 * and Mie are weighted each with its own scale height. About sqrt(k) at
 * the limb, 1 for a vertical ray and at k = 1, so the limb's colour does
 * not change with k, only its width.
 */
const FRAGMENT = /* glsl */ `
${ATMOSPHERE_COMMON_GLSL}
uniform sampler2D atmTransmittanceLut;
uniform sampler2D atmMultiScatteringLut;
uniform vec3 uCamera;
uniform vec3 uSun;
uniform float uRadiance;
uniform float uThickness;
// The space pass's share of the SKY: 1 above the hand-over edge, 1 - the
// ground sky's weight below it.
uniform float uSkyShare;
// Its share of the GROUND: 1 by default, the veil kept below the hand-over
// (fading it there broke the hand-over's continuity); the lab's
// atmoGround=0 fades it as the sky's, a comparison.
uniform float uGroundShare;
// The drawn relief's depth (globe-scene-depth.ts), weighted by
// uSceneDepthWeight: at 1 a ray ends at the relief and a relief pixel is
// ground, never sky. Without it the rays end at the ellipsoid, and relief
// standing above its limb was treated as sky (whose share is 0 below the
// hand-over): the hard edge. The weight follows the hand-over's, so at its
// 80 km edge (weight 0) the pass is exactly the one without the depth, and
// the depth does not switch on as a jump.
${SCENE_DEPTH_GLSL}
uniform float uSceneDepthWeight;
// The vertex shader's view-to-model map: linear, so a view point's model
// length is the march's t along the same (normalised) ray.
uniform mat3 uViewToModel;
varying vec3 vDirection;

// Chapman's grazing-incidence function and the compensation (the frame
// module's chapman, grazingCompensation and lowestPointMu).
${CHAPMAN_GLSL}
${GLOBE_RIM_GLSL}
// The air's brightest channel before the tone curve, and how much it holds.
uniform float uRimMost;
uniform float uRimShare;

// One step of the march. wR and wM weight the Rayleigh (with ozone) and
// the Mie parts of the air: 1 / k times each one's grazing compensation.
void atmSpaceSample( vec3 p, float dt, float phaseR, float phaseM,
                     float wR, float wM,
                     inout vec3 radiance, inout vec3 throughput ) {
  float pr = length( p );
  float h = max( 0.0, pr - ATM_GROUND_RADIUS ) / uThickness;
  float r = ATM_GROUND_RADIUS + h;
  float sunCos = dot( p, uSun ) / pr;
  vec3 rs; float ms; vec3 extinction;
  atmMedium( h, rs, ms, extinction );
  vec3 sunT = atmSampleTransmittance( atmTransmittanceLut, r, sunCos );
  vec3 multi = atmSampleMultiScattering( atmMultiScatteringLut, r, sunCos );
  float mieExt = ms / ATM_MIE_ALBEDO;
  vec3 rsW = rs * wR;
  float msW = ms * wM;
  vec3 single = ATM_RADIANCE_SCALE * sunT * ( rsW * phaseR + vec3( msW * phaseM ) );
  vec3 source = single + multi * ( rsW + vec3( msW ) );
  vec3 sigma = max( ( extinction - vec3( mieExt ) ) * wR + vec3( mieExt * wM ), vec3( 1e-9 ) );
  vec3 stepT = exp( -sigma * dt );
  radiance += throughput * ( source - source * stepT ) / sigma;
  throughput *= stepT;
}

void main() {
  vec3 dir = normalize( vDirection );
  vec3 o = uCamera;
  float top = ATM_GROUND_RADIUS + ( ATM_TOP_RADIUS - ATM_GROUND_RADIUS ) * uThickness;
  float b = dot( o, dir );
  float oo = dot( o, o );
  float disc = b * b - ( oo - top * top );
  if ( disc <= 0.0 ) discard;
  float tExit = -b + sqrt( disc );
  if ( tExit <= 0.0 ) discard;
  float tEnter = max( 0.0, -b - sqrt( disc ) );
  float discG = b * b - ( oo - ATM_GROUND_RADIUS * ATM_GROUND_RADIUS );
  float tGround = discG > 0.0 ? -b - sqrt( discG ) : -1.0;
  bool hitsGround = tGround > 0.0;
  float tEnd = hitsGround ? tGround : tExit;
  // How much of the pixel is ground: 1 on the ellipsoid, the depth's
  // weight on relief above its limb, 0 for the sky.
  float groundness = hitsGround ? 1.0 : 0.0;
  if ( uSceneDepthWeight > 0.0 ) {
    vec2 depthUv = gl_FragCoord.xy / vec2( textureSize( uSceneDepth, 0 ) );
    float sceneDepth = texture2D( uSceneDepth, depthUv ).r;
    if ( sceneDepth < 1.0 ) {
      float tRelief = length( uViewToModel * sceneViewPoint( depthUv, sceneDepth ) );
      tEnd = mix( tEnd, min( tEnd, tRelief ), uSceneDepthWeight );
      groundness = max( groundness, uSceneDepthWeight );
    }
  }
  if ( tEnd <= tEnter ) discard;
  // The sky below the hand-over is the ground sky's: no march for nothing.
  float share = mix( uSkyShare, uGroundShare, groundness );
  if ( share <= 0.0 ) discard;
  float tMid = clamp( -b, tEnter, tEnd );
  // The grazing compensation (see above), at the ray's lowest point.
  float muRay = atmLowestPointMu( o, dir, tEnter, tEnd );
  float wR = atmGrazingCompensation( uThickness, muRay, ATM_GROUND_RADIUS / ATM_RAYLEIGH_SCALE_HEIGHT ) / uThickness;
  float wM = atmGrazingCompensation( uThickness, muRay, ATM_GROUND_RADIUS / ATM_MIE_SCALE_HEIGHT ) / uThickness;
  float cosTheta = dot( dir, uSun );
  float phaseR = atmRayleighPhase( cosTheta );
  float phaseM = atmMiePhase( cosTheta );
  vec3 radiance = vec3( 0.0 );
  vec3 throughput = vec3( 1.0 );
  const int NEAR = ATM_SPACE_STEPS / 2;
  const int FAR = ATM_SPACE_STEPS - NEAR;
  float lenA = tMid - tEnter;
  for ( int k = 0; k < NEAR; k++ ) {
    float u0 = 1.0 - float( k ) / float( NEAR );
    float u1 = 1.0 - float( k + 1 ) / float( NEAR );
    float um = 1.0 - ( float( k ) + 0.5 ) / float( NEAR );
    atmSpaceSample( o + dir * ( tMid - um * um * lenA ),
                    ( u0 * u0 - u1 * u1 ) * lenA, phaseR, phaseM, wR, wM, radiance, throughput );
  }
  float lenB = tEnd - tMid;
  for ( int k = 0; k < FAR; k++ ) {
    float u0 = float( k ) / float( FAR );
    float u1 = float( k + 1 ) / float( FAR );
    float um = ( float( k ) + 0.5 ) / float( FAR );
    atmSpaceSample( o + dir * ( tMid + um * um * lenB ),
                    ( u1 * u1 - u0 * u0 ) * lenB, phaseR, phaseM, wR, wM, radiance, throughput );
  }
  // The in-scattered light, and the share of the ground behind it that
  // comes through: one grey value, the mean over R, G, B (a per-channel
  // veil needs the ground's own shader). Space behind keeps its stars.
  float through = mix( 1.0, dot( throughput, vec3( 1.0 / 3.0 ) ), groundness );
  vec3 air = radiance * uRadiance;
  if ( uRimShare > 0.0 ) air = mix( air, globeRimColour( air, uRimMost ), uRimShare );
  gl_FragColor = vec4( air * share, ( 1.0 - through ) * share );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Added to the clouds that stand over the limb, or to land that is lit, even
  // a limited air sums up to white: what lies behind gives way to it. Not the
  // sun, where no land stands before it.
  float givesWay = uRimShare * mix( globeRimGivesWay( cosTheta ), 1.0, groundness );
  gl_FragColor.a = max( gl_FragColor.a, givesWay * max( gl_FragColor.r, max( gl_FragColor.g, gl_FragColor.b ) ) );
}`;

/**
 * The drawn relief's depth (`globe-scene-depth.ts`): its depth
 * texture, the camera it was drawn with, and whether it was drawn this
 * frame.
 */
interface SceneDepth {
  readonly fresh: boolean;
  readonly texture: THREE.Texture;
  readonly camera: { readonly projectionMatrixInverse: THREE.Matrix4 };
}

/** What `render` is told each frame. */
interface GlobeAtmosphereFrame {
  /** The tiles group's world matrix (the ECEF frame's placement). */
  worldFromEcef: THREE.Matrix4;
  /** The sun's unit direction in ECEF. */
  sunEcef: THREE.Vector3;
  /** The Earth's sun light's intensity. */
  sunIntensity: number;
  /** The share of the sky's light, 0-1 (default 1). */
  skyShare?: number;
  /** The share of the veil over the ground, 0-1 (default 1). */
  groundShare?: number;
  /** The drawn relief's depth, or null (default). */
  sceneDepth?: SceneDepth | null;
  /** The depth's weight, 0-1 (default 1). */
  sceneDepthWeight?: number;
  /**
   * True holds the air at a low sun under the brightness where the tone curve
   * turns every colour white (`globe-rim.ts`); absent: as it is.
   */
  keepRimColour?: boolean;
}

export interface GlobeAtmosphere {
  /** False where float colour buffers cannot be rendered: no pass. */
  readonly supported: boolean;
  /** A copy of the current look. */
  readonly look: AtmosphereLook;
  /** Sets any of steps, strength, thickness; RangeError as atmosphereLook. */
  setLook(input: Partial<AtmosphereLook>): void;
  /**
   * Draws the pass over the current frame. `camera` is the globe's
   * (updated world matrix), `worldFromEcef` the tiles group's world
   * matrix (the ECEF frame's placement), `sunEcef` a unit vector and
   * `sunIntensity` the Earth's sun light's, so the air and the ground are
   * lit by the same sun. `skyShare` (0-1, default 1) scales the light of
   * the rays that miss the ground: the ground sky takes over the sky's
   * pixels below the hand-over edge. `groundShare` (0-1, default 1)
   * scales the veil over the ground the same way: the framework haze
   * takes the ground below the edge. Nothing is drawn when both are 0.
   * RangeError for a share or depth weight outside 0-1.
   */
  render(camera: THREE.Camera, frame: GlobeAtmosphereFrame): void;
  /**
   * The sun's transmittance table (the spherical cloud volume's sun),
   * drawn on first use; null where the pass is unsupported.
   */
  transmittance(): THREE.Texture | null;
  /**
   * Draws the two tables again at the next use, as after a context
   * restore: for a caller whose compile-only frames took their draw.
   */
  redrawTables(): void;
  dispose(): void;
}

/** RangeError unless `value` is in 0-1 (NaN included). */
function requireUnit(name: string, value: number): void {
  if (!(value >= 0 && value <= 1)) {
    throw new RangeError(`${name} must be 0-1, got ${value}`);
  }
}

/**
 * The atmosphere pass for a renderer. The two tables are built on the
 * first draw (they depend on neither the camera nor the sun).
 * `ellipsoidRadii` are the globe ellipsoid's radii in metres; RangeError
 * as `ellipsoidToModel` for a radius that is not positive and finite.
 */
export function createGlobeAtmosphere(
  renderer: THREE.WebGLRenderer,
  ellipsoidRadii: readonly [number, number, number],
): GlobeAtmosphere {
  const device = new WebGlAtmosphereDevice(renderer);
  const toModel = ellipsoidToModel(
    [...ellipsoidRadii],
    EARTH_ATMOSPHERE.groundRadiusKm,
  );
  const scaleToModel = new THREE.Matrix3().set(
    toModel[0],
    0,
    0,
    0,
    toModel[1],
    0,
    0,
    0,
    toModel[2],
  );
  let look = atmosphereLook({});
  const uniforms = {
    atmMieExtinction: {
      value: mieExtinctionForVisibility(GLOBE_ATMOSPHERE.visibilityKm),
    },
    atmTransmittanceLut: { value: device.transmittance },
    atmMultiScatteringLut: { value: device.multiScattering },
    atmSkyViewLut: { value: device.skyView },
    atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
    atmSunCosZenith: { value: 1 },
    atmObserverRadius: { value: EARTH_ATMOSPHERE.groundRadiusKm },
    atmRadianceToScene: { value: 1 },
    uInverseProjection: { value: new THREE.Matrix4() },
    uViewToModel: { value: new THREE.Matrix3() },
    uCamera: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uRadiance: { value: 0 },
    uThickness: { value: look.thickness },
    uSkyShare: { value: 1 },
    uGroundShare: { value: 1 },
    uSceneDepth: { value: null as THREE.Texture | null },
    uSceneInverseProjection: { value: new THREE.Matrix4() },
    uSceneDepthWeight: { value: 0 },
    uRimMost: { value: 1 },
    uRimShare: { value: 0 },
  };
  let built = false;
  // A restored WebGL context comes back without the two tables (they are
  // drawn once, into render targets three cannot refill): draw them again.
  const stopListening = device.onContextRestored(() => {
    built = false;
  });
  const material = new THREE.ShaderMaterial({
    defines: { ATM_SPACE_STEPS: look.steps },
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    // Premultiplied: the light added, what lies behind times (1 - alpha);
    // the canvas's own alpha kept.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const triangle = fullScreenPass(material);
  /** Whether the pass's current program exists (built or drawn once). */
  let compiled = false;
  const ecefFromWorld = new THREE.Matrix4();
  const rotation = new THREE.Matrix3();
  const cameraEcef = new THREE.Vector3();
  /** The drawn relief's depth, only when drawn this frame. */
  const setDepth = (sceneDepth: SceneDepth | null, weight: number) => {
    const depth = sceneDepth?.fresh === true ? sceneDepth : null;
    uniforms.uSceneDepthWeight.value = depth ? weight : 0;
    if (depth) {
      uniforms.uSceneDepth.value = depth.texture;
      uniforms.uSceneInverseProjection.value.copy(
        depth.camera.projectionMatrixInverse,
      );
    }
  };
  /**
   * The rim's limit, after the camera and the sun are set: by the sun under
   * the camera, not under the rim, for the rim beside the sun has day already
   * while the view stands in the evening.
   */
  const setRim = (keepRimColour: boolean) => {
    const { uCamera, uSun, uRimMost, uRimShare } = uniforms;
    uRimMost.value = RIM.most / Math.max(renderer.toneMappingExposure, 1e-3);
    uRimShare.value = keepRimColour
      ? lowSunShare(uCamera.value.dot(uSun.value) / uCamera.value.length())
      : 0;
  };
  /** The two tables, drawn once (they depend on neither camera nor sun). */
  const buildTables = () => {
    if (built) return;
    device.render("transmittance", uniforms);
    device.render("multiScattering", uniforms);
    built = true;
  };
  return {
    get supported() {
      return device.supported;
    },
    get look() {
      return { ...look };
    },
    setLook(input) {
      look = atmosphereLook({ ...look, ...input });
      uniforms.uThickness.value = look.thickness;
      if (material.defines.ATM_SPACE_STEPS !== look.steps) {
        material.defines.ATM_SPACE_STEPS = look.steps;
        material.needsUpdate = true;
        compiled = false;
      }
    },
    render(
      camera,
      {
        worldFromEcef,
        sunEcef,
        sunIntensity,
        skyShare = 1,
        groundShare = 1,
        sceneDepth = null,
        sceneDepthWeight = 1,
        keepRimColour = false,
      },
    ) {
      requireUnit("skyShare", skyShare);
      requireUnit("groundShare", groundShare);
      requireUnit("sceneDepthWeight", sceneDepthWeight);
      uniforms.uSkyShare.value = skyShare;
      uniforms.uGroundShare.value = groundShare;
      setDepth(sceneDepth, sceneDepthWeight);
      if (!device.supported) return;
      if (skyShare === 0 && groundShare === 0) {
        // Nothing to draw (near the ground), but the program is built now,
        // for the target bound at this call, so the first frame that does
        // draw it does not stall on the link.
        if (!compiled) triangle.compile(renderer);
        compiled = true;
        return;
      }
      compiled = true;
      buildTables();
      ecefFromWorld.copy(worldFromEcef).invert();
      uniforms.uInverseProjection.value.copy(camera.projectionMatrixInverse);
      uniforms.uViewToModel.value
        .copy(scaleToModel)
        .multiply(rotation.setFromMatrix4(ecefFromWorld))
        .multiply(rotation.setFromMatrix4(camera.matrixWorld));
      cameraEcef.setFromMatrixPosition(camera.matrixWorld);
      cameraEcef.applyMatrix4(ecefFromWorld);
      uniforms.uCamera.value.set(
        cameraEcef.x * toModel[0],
        cameraEcef.y * toModel[1],
        cameraEcef.z * toModel[2],
      );
      uniforms.uSun.value
        .set(
          sunEcef.x * toModel[0],
          sunEcef.y * toModel[1],
          sunEcef.z * toModel[2],
        )
        .normalize();
      setRim(keepRimColour);
      // The tables hold radiance for a sun of ATMOSPHERE_RADIANCE_SCALE:
      // per unit of that, times the scene's sun and the look's strength.
      uniforms.uRadiance.value =
        (sunIntensity * look.strength) / ATMOSPHERE_RADIANCE_SCALE;
      triangle.render(renderer);
    },
    transmittance() {
      if (!device.supported) return null;
      buildTables();
      return device.transmittance;
    },
    redrawTables() {
      built = false;
    },
    dispose() {
      stopListening();
      device.dispose();
      material.dispose();
      triangle.dispose();
    },
  };
}
