/**
 * The high ice clouds: drawn-out streaks on one curved sheet about 9 km up, a
 * few texture reads a pixel.
 *
 * - **The streaks** are a tile drawn on the graphics card from the clouds'
 *   own noise: sparse tufts, then each texel the mean of the tufts along a
 *   wind that turns slowly over the tile. A strip a frame, so that no frame
 *   of the globe's start carries it (`iceBakeStrips` counts the reads); until
 *   it is whole the sheet is not drawn, then it fades in (`createIceStreaks`).
 * - **The sheet** (`CLOUD_ICE_GLSL`) reads the tile twice, at two scales, so
 *   the period does not show, and the cloud map for where there is ice.
 *
 * `globe-cloud-shell-volume-pass.ts` draws it. The idea of one sheet of
 * drawn-out streaks is the open-source renderer Cloud Atlas's
 * (github.com/Michalogene/cloud-atlas, MIT); no code of it is used here.
 *
 * @see globe-cloud-ice.ts.md
 */
import * as THREE from "three";

import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

/** The streaks' tile and the sheet, in the high layer's lattice cells. */
export const CLOUD_ICE = {
  /** The texture's side (texels). */
  size: 512,
  /** Lattice cells a period spans on the layer (one cell is 6 km). */
  tileCells: 16,
  /** The wider read that hides the period (whole periods of the lattice). */
  wideCells: 64,
  /** Steps along the wind when the streaks are drawn out. */
  steps: 40,
  /** The optical depth of the densest streak seen from straight above. */
  depth: 0.9,
  /** How long the whole tile takes to fade in (ms). */
  fadeMs: 1500,
  /** The longest frame the fade counts (ms): after a pause it goes on. */
  frameMs: 50,
} as const;

/** One frame's part of the tile's drawing. */
interface IceBakeStrip {
  readonly pass: "tufts" | "smear";
  /** Its first row and its rows (texels). */
  readonly y: number;
  readonly rows: number;
  /** The texture reads it makes. */
  readonly reads: number;
}

/** The two passes: how many strips each, and the reads of a texel. */
const PASSES = [
  { pass: "tufts", strips: 4, reads: 16 },
  { pass: "smear", strips: 8, reads: CLOUD_ICE.steps },
] as const;

/** The tile's drawing, a strip a frame, in order. */
export function iceBakeStrips(): readonly IceBakeStrip[] {
  const { size } = CLOUD_ICE;
  return PASSES.flatMap(({ pass, strips, reads }) => {
    const rows = size / strips;
    return Array.from({ length: strips }, (_, i) => ({
      pass,
      y: i * rows,
      rows,
      reads: rows * size * reads,
    }));
  });
}

const BAKE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

/**
 * What the wind draws out: red sparse tufts of the clouds' lattice
 * (`uLattice`), green a soft veil, blue the wind's turn. Every read wraps at
 * the tile.
 */
export const CLOUD_ICE_TUFTS_GLSL = /* glsl */ `
uniform sampler2D uLattice;
varying vec2 vUv;
float tileNoise( vec2 uv, float cells, vec2 patchAt ) {
  vec2 q = uv * cells;
  vec2 i = floor( q );
  vec2 f = q - i;
  f = f * f * ( 3.0 - 2.0 * f );
  ivec2 a = ivec2( mod( i, cells ) + patchAt );
  ivec2 b = ivec2( mod( i + 1.0, cells ) + patchAt );
  return mix(
    mix( texelFetch( uLattice, a, 0 ).r, texelFetch( uLattice, ivec2( b.x, a.y ), 0 ).r, f.x ),
    mix( texelFetch( uLattice, ivec2( a.x, b.y ), 0 ).r, texelFetch( uLattice, b, 0 ).r, f.x ), f.y );
}
void main() {
  float tuft = smoothstep( 0.6, 0.95, tileNoise( vUv, 96.0, vec2( 40.0, 300.0 ) ) );
  float fine = smoothstep( 0.55, 0.95, tileNoise( vUv, 220.0, vec2( 420.0, 60.0 ) ) );
  float veil = tileNoise( vUv, 24.0, vec2( 700.0, 500.0 ) );
  float turn = tileNoise( vUv, 4.0, vec2( 200.0, 700.0 ) );
  gl_FragColor = vec4( 0.6 * tuft + 0.4 * fine, veil, turn, 1.0 );
}`;

/** The tufts drawn out along the wind: red the streaks, green the veil. */
export const CLOUD_ICE_SMEAR_GLSL = /* glsl */ `
uniform sampler2D uTufts;
varying vec2 vUv;
void main() {
  vec2 uv = vUv;
  vec2 drawn = vec2( 0.0 );
  float sum = 0.0;
  for ( int k = 0; k < ${CLOUD_ICE.steps}; k++ ) {
    float w = exp( -2.5 * float( k ) / ${glslFloat(CLOUD_ICE.steps)} );
    vec3 tufts = textureLod( uTufts, uv, 0.0 ).rgb;
    drawn += w * tufts.rg;
    sum += w;
    float turn = 2.6 * ( tufts.b - 0.5 );
    uv -= 0.0028 * vec2( cos( turn ), sin( turn ) );
  }
  drawn /= sum;
  gl_FragColor = vec4( clamp( 2.4 * drawn.r, 0.0, 1.0 ), clamp( 1.6 * drawn.g - 0.4, 0.0, 1.0 ), 0.0, 1.0 );
}`;

/** Below this cover the streaks thin out, to none under a clear map. Without
 *  it the densest veil drew them where the map has no cloud. */
const ICE_FULL_FROM_COVER = 0.05;

const smoothstep = (from: number, to: number, x: number): number => {
  const share = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return share * share * (3 - 2 * share);
};

/** The shader's `region`: the share of the streaks at a map's `cover` where
 *  the tile's veil is `veil`. */
export const cloudIceRegion = (cover: number, veil: number): number =>
  smoothstep(0.8 - 2 * cover, 1.2 - 2 * cover, veil) *
  smoothstep(0, ICE_FULL_FROM_COVER, cover);

/**
 * The sheet, for a ray that crosses the layer's middle at `p` (model km) after
 * `t` km: premultiplied colour and alpha. The cover is the high layer's, from
 * the cloud map; `uIceIn` its fade-in. A chunk of the shell's fragment, whose
 * uniforms and map read it uses, with `atmSoftPhase` of the framework's soft
 * light.
 */
export const CLOUD_ICE_GLSL = /* glsl */ `
uniform sampler2D uIceStreaks;
uniform float uIceIn;
vec4 iceSheet( vec3 p, float t, float slant, vec3 dir, vec3 sunT, vec3 zenith ) {
  vec2 pKm = globeShellChartKm( p ) / uCells.x;
  vec4 b = uBasis[0];
  vec2 q = vec2( b.x * pKm.x - b.y * pKm.y, b.y * pKm.x + b.x * pKm.y ) + b.zw;
  float footprint = t * uPixelAngle / max( slant, 0.1 );
  float cover = shellMap( globeShellMapUv( p ), footprint, length( normalize( p ).xy ) ) * uCloudOpacity * uCoverGain * uShellIn;
  float texelKm = ATM_LIVE_CELL[0] * uCells.x * ${glslFloat(CLOUD_ICE.tileCells)} / ${glslFloat(CLOUD_ICE.size)};
  float lod = log2( max( footprint / texelKm, 1.0 ) );
  vec2 near = textureLod( uIceStreaks, q / ${glslFloat(CLOUD_ICE.tileCells)}, lod ).rg;
  vec2 wide = textureLod( uIceStreaks, q.yx * vec2( 1.0, -1.0 ) / ${glslFloat(CLOUD_ICE.wideCells)}, max( lod - 2.0, 0.0 ) ).rg;
  float region = smoothstep( 0.8 - 2.0 * cover, 1.2 - 2.0 * cover, wide.g ) * smoothstep( 0.0, ${glslFloat(ICE_FULL_FROM_COVER)}, cover );
  float depth = ${glslFloat(CLOUD_ICE.depth)} * region * ( near.r * ( 0.5 + 0.8 * wide.r ) + 0.12 * near.g ) / max( slant, 0.25 );
  float alpha = uIceIn * ( 1.0 - exp( -depth ) ) * smoothstep( 0.0, SHELL_LIMB_SLOPE, slant );
  float lobe = min( atmSoftPhase( dot( dir, uSun ), 0.7 ), 6.0 );
  vec3 light = ATM_RADIANCE_SCALE * sunT * ( 0.16 + 0.05 * lobe ) + zenith * SHELL_SKY_AMBIENT;
  return vec4( light * alpha, alpha );
}
`;

/** The streaks' tile and its way into the picture. */
export interface IceStreaks {
  /** The tile, with mipmaps once `step` has returned more than 0. */
  readonly texture: THREE.Texture;
  /**
   * Once a frame that draws the sheet: the next strip of the tile, or the
   * fade-in once it is whole. Returns the sheet's share now, 0 (not yet) to 1.
   * Puts the render target back. A restored context starts it again.
   */
  step(nowMs: number): number;
  /**
   * Draws the tile again from its first strip, and fades it in again: for a
   * caller whose compile-only frames took the draws of `step`.
   */
  redraw(): void;
  dispose(): void;
}

/** A tile target: 8 bits, wrapping, without depth. */
const tileTarget = (minFilter: THREE.MinificationTextureFilter) => {
  const target = new THREE.WebGLRenderTarget(CLOUD_ICE.size, CLOUD_ICE.size, {
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter,
    generateMipmaps: false,
  });
  target.scissorTest = true;
  return target;
};

/** A full-screen triangle drawing `fragment` with `uniforms`; `onDrawn` after
 *  each real draw, not after one that was only compiled. */
function bakePass(
  fragment: string,
  uniforms: Record<string, THREE.IUniform>,
  onDrawn: () => void,
): { scene: THREE.Scene; dispose(): void } {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: BAKE_VERTEX,
    fragmentShader: fragment,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.onAfterRender = onDrawn;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return {
    scene,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** The streaks for `renderer`, from the clouds' `lattice` (its uniform). */
export function createIceStreaks(
  renderer: THREE.WebGLRenderer,
  lattice: THREE.IUniform<THREE.Texture | null>,
): IceStreaks {
  const strips = iceBakeStrips();
  const targets = {
    tufts: tileTarget(THREE.LinearFilter),
    smear: tileTarget(THREE.LinearMipmapLinearFilter),
  };
  let next = 0;
  const counted = () => {
    next += 1;
  };
  const passes = {
    tufts: bakePass(CLOUD_ICE_TUFTS_GLSL, { uLattice: lattice }, counted),
    smear: bakePass(
      CLOUD_ICE_SMEAR_GLSL,
      { uTufts: { value: targets.tufts.texture } },
      counted,
    ),
  };
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let share = 0;
  let lastMs = 0;
  const redraw = () => {
    next = 0;
    share = 0;
  };
  renderer.domElement.addEventListener("webglcontextrestored", redraw);

  const draw = ({ pass, y, rows }: IceBakeStrip) => {
    const target = targets[pass];
    target.scissor.set(0, y, CLOUD_ICE.size, rows);
    // three makes the mipmaps after a draw into the target: once, at the end.
    target.texture.generateMipmaps =
      pass === "smear" && y + rows === CLOUD_ICE.size;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(passes[pass].scene, camera);
    renderer.setRenderTarget(previous);
  };

  return {
    texture: targets.smear.texture,
    step(nowMs) {
      const strip = strips[next];
      if (strip !== undefined) {
        draw(strip);
      } else if (share < 1) {
        const passed = Math.min(Math.max(nowMs - lastMs, 1), CLOUD_ICE.frameMs);
        share = Math.min(1, share + passed / CLOUD_ICE.fadeMs);
      }
      lastMs = nowMs;
      return share;
    },
    redraw,
    dispose() {
      renderer.domElement.removeEventListener("webglcontextrestored", redraw);
      for (const pass of ["tufts", "smear"] as const) {
        targets[pass].dispose();
        passes[pass].dispose();
      }
    },
  };
}
