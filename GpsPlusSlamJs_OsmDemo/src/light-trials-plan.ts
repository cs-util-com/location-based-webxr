/**
 * The town from straight above, in two small pictures (`light-trials.ts`):
 * how much sky the ground sees, the height of the houses around it, the
 * ground's height and what stands on it; and the light of the street lamps.
 *
 * @see light-trials-plan.ts.md
 */
import * as THREE from "three";

import type { TrialFrame } from "./light-trials.js";

/** Metres from the middle to the edge, and texels across. */
const HALF_M = 512;
const TEXELS = 1024;
/** The view moves this far before the pictures are drawn again. */
const MOVE_M = 160;
/** Heights are kept above this, so the larger wins and zero is nothing. */
const LOW_M = 1000;

const quadVertex = `
varying vec2 vAt;
void main() { vAt = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const OPENNESS = `
uniform sampler2D raw;
varying vec2 vAt;
void main() {
  vec4 here = texture2D( raw, vAt );
  float floorM = here.g;
  float open = 0.0;
  float tall = 0.0;
  float turn = fract( sin( dot( floor( vAt * ${TEXELS}.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  for ( int i = 0; i < 16; i ++ ) {
    float a = ( float( i ) + turn ) * 0.3926991;
    vec2 way = vec2( cos( a ), sin( a ) ) / ${(2 * HALF_M).toFixed(1)};
    float slope = 0.0;
    float top = 0.0;
    float r = 1.2;
    for ( int k = 0; k < 6; k ++ ) {
      float h = texture2D( raw, vAt + way * r ).r - floorM;
      slope = max( slope, h / r );
      top = max( top, h );
      r *= 1.75;
    }
    open += 1.0 / ( 1.0 + slope * slope );
    tall += top;
  }
  gl_FragColor = vec4( open / 16.0, tall / 16.0, floorM - ${LOW_M}.0, here.r - ${LOW_M}.0 );
}`;

const SOFTEN = `
uniform sampler2D raw;
varying vec2 vAt;
void main() {
  vec4 here = texture2D( raw, vAt );
  vec2 sum = vec2( 0.0 );
  for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ )
    sum += texture2D( raw, vAt + vec2( x, y ) / ${TEXELS}.0 ).rg;
  gl_FragColor = vec4( sum / 9.0, here.ba );
}`;

/** One pass over a target. */
function quad(
  fragmentShader: string,
): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { raw: { value: null } },
      vertexShader: quadVertex,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

/** Writes a mesh's height; the largest of all stays. */
function heights(ground: boolean, lift = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `
varying float vY;
void main() {
  vec4 at = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
  at = instanceMatrix * at;
  #endif
  at = modelMatrix * at;
  vY = at.y + ${(LOW_M + lift).toFixed(1)};
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
    fragmentShader: `
varying float vY;
void main() { gl_FragColor = vec4( vY, ${ground ? "vY" : "0.0"}, 0.0, 0.0 ); }`,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

const lampMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    vertexShader: `
attribute float strength;
varying float vStrength;
void main() {
  vStrength = strength;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  gl_PointSize = ${((36 * TEXELS) / (2 * HALF_M)).toFixed(1)};
}`,
    fragmentShader: `
varying float vStrength;
void main() {
  float r = length( gl_PointCoord - 0.5 ) * 36.0;
  float fade = max( 0.0, 1.0 - r / 18.0 );
  // A lamp 5 m up: the light on level ground under it.
  gl_FragColor = vec4( vStrength * fade * 125.0 / pow( 25.0 + r * r, 1.5 ), 0.0, 0.0, 1.0 );
}`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

const target = (
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter,
) =>
  new THREE.WebGLRenderTarget(TEXELS, TEXELS, {
    type,
    format: THREE.RGBAFormat,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    generateMipmaps: false,
  });

export class CityPlan {
  readonly plan = { value: null as THREE.Texture | null };
  readonly lamps = { value: null as THREE.Texture | null };
  /** The middle (x, z), half the side, and 1 once drawn. */
  readonly square = { value: new THREE.Vector4(0, 0, HALF_M, 0) };
  private readonly targets = {
    raw: target(THREE.FloatType, THREE.NearestFilter),
    open: target(THREE.HalfFloatType, THREE.NearestFilter),
    plan: target(THREE.HalfFloatType, THREE.LinearFilter),
    lamps: target(THREE.HalfFloatType, THREE.LinearFilter),
  };
  private readonly camera = new THREE.OrthographicCamera(
    -HALF_M,
    HALF_M,
    HALF_M,
    -HALF_M,
    0,
    20_000,
  );
  private readonly house = heights(false);
  private readonly land = heights(true);
  private readonly lamp = lampMaterial();
  private readonly open = quad(OPENNESS);
  private readonly soft = quad(SOFTEN);
  private drawn = "";
  /** How long the last drawing took the page, ms, and how often it was done. */
  readonly cost = { ms: 0, times: 0 };

  follow(frame: TrialFrame): void {
    const x = Math.round(frame.target.x / MOVE_M) * MOVE_M;
    const z = Math.round(frame.target.z / MOVE_M) * MOVE_M;
    const houses: THREE.Mesh[] = [];
    frame.city.traverse((o) => {
      if (o.userData["cityLayer"] === "buildings") houses.push(o as THREE.Mesh);
    });
    const key = [
      x,
      z,
      frame.ground.geometry.id,
      frame.lamps?.geometry.id,
      ...houses.map((h) => h.geometry.id),
    ].join();
    if (key === this.drawn || houses.length === 0) return;
    this.drawn = key;
    const from = performance.now();
    this.draw(frame, x, z, houses);
    this.cost.ms = performance.now() - from;
    this.cost.times += 1;
    this.square.value.set(x, z, HALF_M, 1);
    this.plan.value = this.targets.plan.texture;
    this.lamps.value = this.targets.lamps.texture;
  }

  private draw(
    frame: TrialFrame,
    x: number,
    z: number,
    houses: readonly THREE.Mesh[],
  ): void {
    const { renderer } = frame;
    const { camera, targets } = this;
    camera.position.set(x, 10_000, z);
    // North up: a texel's v grows with -z.
    camera.up.set(0, 0, -1);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld(true);
    const copy = (mesh: THREE.Mesh, material: THREE.Material) => {
      const twin = new THREE.Mesh(mesh.geometry, material);
      twin.matrixAutoUpdate = false;
      mesh.updateWorldMatrix(true, false);
      twin.matrix.copy(mesh.matrixWorld);
      return twin;
    };
    const kept = {
      target: renderer.getRenderTarget(),
      autoClear: renderer.autoClear,
      colour: renderer.getClearColor(new THREE.Color()),
      alpha: renderer.getClearAlpha(),
      shadows: renderer.shadowMap.autoUpdate,
    };
    renderer.autoClear = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    const pass = (into: THREE.WebGLRenderTarget, ...what: THREE.Object3D[]) => {
      const scene = new THREE.Scene();
      scene.add(...what);
      renderer.setRenderTarget(into);
      renderer.render(scene, camera);
      scene.clear();
    };
    try {
      pass(
        targets.raw,
        copy(frame.ground, this.land),
        ...houses.map((h) => copy(h, this.house)),
      );
      this.open.material.uniforms["raw"]!.value = targets.raw.texture;
      pass(targets.open, this.open);
      this.soft.material.uniforms["raw"]!.value = targets.open.texture;
      pass(targets.plan, this.soft);
      const { lamps } = frame;
      if (lamps !== undefined && lamps.geometry.getAttribute("position")) {
        const points = new THREE.Points(lamps.geometry, this.lamp);
        points.frustumCulled = false;
        pass(targets.lamps, points);
      }
    } finally {
      renderer.setRenderTarget(kept.target);
      renderer.setClearColor(kept.colour, kept.alpha);
      renderer.autoClear = kept.autoClear;
      renderer.shadowMap.autoUpdate = kept.shadows;
    }
  }

  dispose(): void {
    for (const t of Object.values(this.targets)) t.dispose();
    for (const m of [this.house, this.land, this.lamp]) m.dispose();
    for (const q of [this.open, this.soft]) {
      q.geometry.dispose();
      q.material.dispose();
    }
  }
}
