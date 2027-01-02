/**
 * The town from straight above as one small picture: for every metre of
 * ground how much sky it sees between the houses, how high those are, how
 * high the ground lies, and how much sky the roof there sees. Drawn when
 * houses come or go or the view has moved on, never per frame; a surface then
 * needs one read where a screen effect draws the whole scene again.
 *
 * @see town-plan.ts.md
 */
import * as THREE from "three";

import { CONTACT_LIGHT } from "./contact-light.js";

/** Metres from the middle to the edge, texels across, and the re-centring. */
export const TOWN_PLAN = Object.freeze({
  halfM: 384,
  texels: 640,
  /** The view may leave the middle by this much before it is drawn anew. */
  moveM: 96,
});
/** Lower than any ground, relative to the picture's own level. */
const NOTHING_M = -4096;

const QUAD_VERTEX = `
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/**
 * Heights in, shares of the sky out. The notes stand here because a comment
 * inside the text would ship with the package.
 *
 * - `roofM`: the ground beside a house takes the roof's height, or the lane
 *   would darken the rim of the roof; a roof keeps its own, or a tower on it
 *   would stand in a pale ring.
 * - `turn`: each texel looks in directions of its own, or the steps show as
 *   stars.
 */
const SHARES = `
uniform highp sampler2D from;
float topAt( vec2 at ) {
  return texelFetch( from, clamp( ivec2( at ), ivec2( 0 ), ivec2( ${TOWN_PLAN.texels - 1} ) ), 0 ).r;
}
void main() {
  vec2 at = gl_FragCoord.xy;
  vec4 here = texelFetch( from, ivec2( at ), 0 );
  float floorM = here.g;
  float roofM = here.r;
  if ( roofM - floorM < 1.5 ) for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ )
    roofM = max( roofM, topAt( at + vec2( x, y ) ) );
  float turn = fract( 52.9829189 * fract( dot( floor( at ), vec2( 0.06711056, 0.00583715 ) ) ) );
  float open = 0.0;
  float roof = 0.0;
  float tall = 0.0;
  for ( int i = 0; i < ${CONTACT_LIGHT.directions}; i ++ ) {
    float a = ( float( i ) + turn ) * ${((2 * Math.PI) / CONTACT_LIGHT.directions).toFixed(7)};
    vec2 way = vec2( cos( a ), sin( a ) );
    float r = ${CONTACT_LIGHT.firstM.toFixed(2)};
    float slope = 0.0;
    float over = 0.0;
    float top = 0.0;
    for ( int k = 0; k < ${CONTACT_LIGHT.steps}; k ++ ) {
      float h = topAt( at + way * r * ${(TOWN_PLAN.texels / (2 * TOWN_PLAN.halfM)).toFixed(6)} );
      slope = max( slope, ( h - floorM ) / r );
      over = max( over, ( h - roofM ) / r );
      top = max( top, h - floorM );
      r *= ${CONTACT_LIGHT.growth.toFixed(2)};
    }
    open += 1.0 / ( 1.0 + slope * slope );
    roof += 1.0 / ( 1.0 + over * over );
    tall += top;
  }
  gl_FragColor = vec4( vec3( open, tall, roof ) / ${CONTACT_LIGHT.directions.toFixed(1)}, floorM );
}`;

/** The mean of nine: takes the grain of the turned directions away. */
const SOFTEN = `
uniform highp sampler2D from;
void main() {
  ivec2 at = ivec2( gl_FragCoord.xy );
  vec3 sum = vec3( 0.0 );
  for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ )
    sum += texelFetch( from, clamp( at + ivec2( x, y ), ivec2( 0 ), ivec2( ${TOWN_PLAN.texels - 1} ) ), 0 ).rgb;
  gl_FragColor = vec4( sum / 9.0, texelFetch( from, at, 0 ).a );
}`;

/** Writes a mesh's height over `levelM`; the largest of all stays. */
function heights(
  isGround: boolean,
  levelM: THREE.IUniform<number>,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { levelM },
    vertexShader: `
uniform float levelM;
varying float vHighM;
void main() {
  vec4 at = modelMatrix * vec4( position, 1.0 );
  vHighM = at.y - levelM;
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: `
varying float vHighM;
void main() { gl_FragColor = vec4( vHighM, ${isGround ? "vHighM" : NOTHING_M.toFixed(1)}, 0.0, 1.0 ); }`,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function pass(
  fragmentShader: string,
): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { from: { value: null } },
      vertexShader: QUAD_VERTEX,
      fragmentShader,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );
  quad.frustumCulled = false;
  return quad;
}

const target = (): THREE.WebGLRenderTarget =>
  new THREE.WebGLRenderTarget(TOWN_PLAN.texels, TOWN_PLAN.texels, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });

/** What the picture is drawn from. */
export interface TownPlanView {
  readonly renderer: THREE.WebGLRenderer;
  /** What the camera looks at; the picture is drawn around it. */
  readonly target: THREE.Vector3;
  readonly ground: THREE.Mesh;
  readonly buildings: readonly THREE.Mesh[];
}

export interface TownPlan {
  /**
   * The picture: r the share of the sky the ground sees, g the mean height
   * of the houses around it, b the share the roof there sees, a the ground's
   * height over `square.w`. North is up.
   */
  readonly picture: THREE.IUniform<THREE.Texture | null>;
  /** The middle (x, z), half the side (0 while nothing is drawn), the level. */
  readonly square: THREE.IUniform<THREE.Vector4>;
  /** Draws the picture when it is due; returns whether it did. */
  follow(view: TownPlanView): boolean;
  dispose(): void;
}

/** Three sends no such picture to a renderer that cannot draw into one. */
function canDraw(renderer: THREE.WebGLRenderer): boolean {
  return (
    renderer.extensions.has("EXT_color_buffer_float") ||
    renderer.extensions.has("EXT_color_buffer_half_float")
  );
}

/** One number for what is drawn and where: asked every frame, so no text. */
function keyOf(x: number, z: number, meshes: readonly THREE.Mesh[]): number {
  let key = 17;
  const add = (part: number) => {
    key = (Math.imul(key, 31) + Math.round(part * 8)) | 0;
  };
  add(x);
  add(z);
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const { elements } = mesh.matrixWorld;
    add(mesh.geometry.id);
    for (let i = 12; i < 15; i++) add(elements[i] ?? 0);
  }
  return key;
}

export function createTownPlan(): TownPlan {
  const { halfM, moveM } = TOWN_PLAN;
  const picture = { value: null as THREE.Texture | null };
  const square = { value: new THREE.Vector4(0, 0, 0, 0) };
  const levelM = { value: 0 };
  // Two targets: the heights are overwritten by the finished picture.
  const kept = target();
  const between = target();
  const house = heights(false, levelM);
  const land = heights(true, levelM);
  const shares = pass(SHARES);
  const soften = pass(SOFTEN);
  const camera = new THREE.OrthographicCamera(
    -halfM,
    halfM,
    halfM,
    -halfM,
    0,
    20_000,
  );
  camera.up.set(0, 0, -1);
  let drawn: number | undefined;
  // A restored graphics context brings the picture back empty.
  const forget = () => {
    drawn = undefined;
  };
  let canvas: EventTarget | undefined;

  const twin = (mesh: THREE.Mesh, material: THREE.Material): THREE.Mesh => {
    const copy = new THREE.Mesh(mesh.geometry, material);
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(mesh.matrixWorld);
    return copy;
  };

  const draw = (view: TownPlanView): void => {
    const { renderer } = view;
    const { shadowMap } = renderer;
    const before = {
      target: renderer.getRenderTarget(),
      autoClear: renderer.autoClear,
      colour: renderer.getClearColor(new THREE.Color()),
      alpha: renderer.getClearAlpha(),
      shadows: shadowMap.autoUpdate,
      shadowsDue: shadowMap.needsUpdate,
    };
    const into = (
      output: THREE.WebGLRenderTarget,
      ...what: THREE.Object3D[]
    ) => {
      const scene = new THREE.Scene();
      scene.add(...what);
      renderer.setRenderTarget(output);
      renderer.render(scene, camera);
    };
    renderer.autoClear = true;
    shadowMap.autoUpdate = false;
    shadowMap.needsUpdate = false;
    renderer.setClearColor(
      new THREE.Color().setRGB(NOTHING_M, NOTHING_M, 0),
      1,
    );
    try {
      into(
        kept,
        twin(view.ground, land),
        ...view.buildings.map((mesh) => twin(mesh, house)),
      );
      shares.material.uniforms["from"]!.value = kept.texture;
      into(between, shares);
      soften.material.uniforms["from"]!.value = between.texture;
      into(kept, soften);
    } finally {
      renderer.setRenderTarget(before.target);
      renderer.setClearColor(before.colour, before.alpha);
      renderer.autoClear = before.autoClear;
      shadowMap.autoUpdate = before.shadows;
      shadowMap.needsUpdate = before.shadowsDue;
      // Made anew for the next drawing: it is idle nearly always.
      between.dispose();
    }
  };

  return {
    picture,
    square,
    follow(view) {
      const { target: at, buildings } = view;
      const { value } = square;
      const hasMoved =
        drawn === undefined ||
        Math.max(Math.abs(at.x - value.x), Math.abs(at.z - value.y)) > moveM;
      const x = hasMoved ? Math.round(at.x) : value.x;
      const z = hasMoved ? Math.round(at.z) : value.y;
      const key = keyOf(x, z, [view.ground, ...buildings]);
      if (key === drawn || buildings.length === 0 || !canDraw(view.renderer)) {
        return false;
      }
      drawn = key;
      if (canvas === undefined) {
        canvas = view.renderer.domElement;
        canvas.addEventListener("webglcontextrestored", forget);
      }
      levelM.value = Math.round(at.y);
      camera.position.set(x, 10_000, z);
      camera.lookAt(x, 0, z);
      camera.updateMatrixWorld(true);
      draw(view);
      value.set(x, z, halfM, levelM.value);
      picture.value = kept.texture;
      return true;
    },
    dispose() {
      picture.value = null;
      square.value.z = 0;
      forget();
      canvas?.removeEventListener("webglcontextrestored", forget);
      for (const made of [kept, between, house, land]) made.dispose();
      for (const quad of [shares, soften]) {
        quad.geometry.dispose();
        quad.material.dispose();
      }
    },
  };
}
