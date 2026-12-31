/**
 * The measured surface as lines that show how far each spot is: pale at
 * first, clearer with each step, green and quiet once it is complete.
 *
 * A skin of {@link OcclusionMesh} (style `'view-coverage'`), which owns it and
 * hides what lies behind the surface. The shader needs to know where in its
 * quad a pixel lies, so each quad has four corners of its own here, unlike in
 * the shared geometry of the other skins.
 *
 * @see coverage-lines.ts.md
 */
import * as THREE from 'three';
import { WEBXR_TO_NUE } from '../ar/webxr-nue-basis.js';
import { glslFloat } from '../utils/glsl-float.js';

/** How far the cell with this packed key (`cell-key.ts`) is, 0 to 1. */
export type CellLevel = (key: number) => number;

/** A line comes this much nearer to its new level (63 %) in so many
 *  milliseconds: a photo is seen to work, and nothing blinks. */
export const FOLLOW_MS = 260;

/** The corners of a quad `a b c d`, and its triangles `a b c`, `a c d`. */
const CORNERS = [0, 0, 1, 0, 1, 1, 0, 1] as const;
const TRIANGLES = [0, 1, 2, 0, 2, 3] as const;
/** Where the corners stand among the six indices of such a quad. */
const CORNER_INDEX = [0, 1, 2, 5] as const;

const VERTEX_SHADER = `
uniform float elapsed;
attribute vec4 mark; // Place in the quad, level before, level to come.
varying float done;
varying vec2 at;
void main() {
  done = mark.w + (mark.z - mark.w) * exp(-elapsed / ${glslFloat(FOLLOW_MS)});
  at = mark.xy;
  vec4 v = modelViewMatrix * vec4(position, 1.0);
  // 2 cm nearer than the surface that hides, or the two would flicker.
  v.xyz *= 1.0 - 0.02 / max(0.2, length(v.xyz));
  gl_Position = projectionMatrix * v;
}`;

const FRAGMENT_SHADER = `
uniform float px;
varying float done;
varying vec2 at;
void main() {
  // Distance to the nearest side of the quad in screen pixels.
  vec2 w = max(fwidth(at), vec2(1e-5));
  vec2 e = min(at, 1.0 - at) / w;
  float d = min(e.x, e.y) / px;
  float clear = smoothstep(0.0, 0.7, done);
  float calm = smoothstep(0.93, 1.0, done);
  // Green before it gets quiet: finished, not lost.
  float green = smoothstep(0.8, 0.93, done);
  float wide = mix(mix(0.35, 1.1, clear), 0.4, calm);
  float line = 1.0 - smoothstep(wide - 0.3, wide + 0.5, d);
  float edge = 1.0 - smoothstep(wide + 0.3, wide + 1.4, d);
  // Where the sides run together the net would be a white patch.
  float dense = 1.0 - smoothstep(0.12, 0.35, max(w.x, w.y) * px);
  float a = mix(mix(0.4, 0.95, clear), 0.5, calm) * mix(0.25, 1.0, dense);
  vec3 tint = mix(vec3(1.0), vec3(0.35, 1.0, 0.6), green);
  // The dark edge keeps a pale line readable on a bright wall.
  float net = max(line, edge * 0.4 * (1.0 - calm)) * a;
  // A light coat, so that finished does not hang on thin lines alone.
  float coat = 0.13 * calm;
  gl_FragColor = vec4(mix(vec3(0.0), tint, max(line, calm)), max(net, coat));
}`;

const NO_CELLS = new Float64Array();

/** Half a step of the stored levels: nearer than this to where it goes, a
 *  level stands still on the screen. */
const STILL = 0.5 / 255;

const toByte = (level: number): number =>
  Math.round(Math.min(1, Math.max(0, level)) * 255);

export class CoverageLines {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly now: () => number;
  /** Vertex of the shared surface under each corner drawn here. */
  private cornerVertex = new Uint32Array();
  /** Per vertex of the shared surface: its cell, or none for all of them. */
  private cells: Float64Array | undefined;
  /** Per vertex: the level at `since`, and the one it follows. */
  private from = new Float32Array();
  private to = new Float32Array();
  private since = 0;

  /** @param now a monotonic clock in milliseconds, for tests. */
  constructor(now: () => number = () => performance.now()) {
    this.now = now;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { px: { value: 1 }, elapsed: { value: 0 } },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.name = 'occupancy-occluder-view-coverage';
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix.copy(WEBXR_TO_NUE);
    this.mesh.onBeforeRender = (renderer) => {
      material.uniforms.elapsed!.value = this.now() - this.since;
      material.uniforms.px!.value = pixelSize(renderer);
      material.uniformsNeedUpdate = true;
    };
  }

  /**
   * Draw a new surface: quads as every mesher emits them (`a b c`, `a c d`).
   * A cell whose level is still moving goes on from the one it shows now; every
   * other starts at its own. Tell {@link setLevels} of new levels before, or
   * cells that stood still jump to them. Without `cells` everything is drawn as level 0.
   */
  setSurface(
    positions: Float32Array,
    indices: Uint32Array,
    cells: Float64Array | undefined,
    level: CellLevel
  ): void {
    // Plain loops here and below: at 100 000 corners they take about half the
    // time that callbacks and typed-array iterators do.
    const shown = this.moving();

    const quads = indices.length / 6;
    const corners = quads * 4;
    const cornerVertex = new Uint32Array(corners);
    const place = new Float32Array(corners * 3);
    const index = new Uint32Array(indices.length);
    for (let q = 0; q < quads; q++) {
      for (let c = 0; c < 4; c++) {
        const v = indices[q * 6 + CORNER_INDEX[c]!]!;
        const o = q * 4 + c;
        cornerVertex[o] = v;
        place[o * 3] = positions[v * 3]!;
        place[o * 3 + 1] = positions[v * 3 + 1]!;
        place[o * 3 + 2] = positions[v * 3 + 2]!;
      }
      for (let i = 0; i < 6; i++) index[q * 6 + i] = q * 4 + TRIANGLES[i]!;
    }
    this.cornerVertex = cornerVertex;
    this.cells = cells;
    const vertices = positions.length / 3;
    this.to = new Float32Array(vertices);
    this.from = new Float32Array(vertices);
    if (cells) {
      for (let v = 0; v < vertices; v++) {
        const to = level(cells[v]!);
        this.to[v] = to;
        this.from[v] = shown.get(cells[v]!) ?? to;
      }
    }

    const mark = new Uint8Array(corners * 4);
    for (let o = 0; o < corners; o++) {
      mark[o * 4] = CORNERS[(o % 4) * 2]! * 255;
      mark[o * 4 + 1] = CORNERS[(o % 4) * 2 + 1]! * 255;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(place, 3));
    geometry.setAttribute('mark', new THREE.BufferAttribute(mark, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.writeLevels();
  }

  /** The levels changed, the surface did not. */
  setLevels(level: CellLevel): void {
    const { cells } = this;
    if (!cells) return;
    const to = new Float32Array(cells.length);
    let changed = false;
    for (let v = 0; v < to.length; v++) {
      to[v] = level(cells[v]!);
      changed ||= to[v] !== this.to[v];
    }
    if (!changed) return;
    const fade = this.fade();
    for (let v = 0; v < to.length; v++) this.from[v] = this.shown(v, fade);
    this.to = to;
    this.writeLevels();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  /** What is left of the last step, 1 to 0, as in the vertex shader. */
  private fade(): number {
    return Math.exp(-(this.now() - this.since) / FOLLOW_MS);
  }

  /**
   * The level on the screen, by cell, of what still moves. Only that: most of
   * a surface stands still, and filling the map with all of it was the slowest
   * part of a rebuild.
   */
  private moving(): Map<number, number> {
    const shown = new Map<number, number>();
    const fade = this.fade();
    const cells = this.cells ?? NO_CELLS;
    for (let v = 0; v < cells.length; v++) {
      if (Math.abs(this.from[v]! - this.to[v]!) * fade > STILL) {
        shown.set(cells[v]!, this.shown(v, fade));
      }
    }
    return shown;
  }

  private shown(v: number, fade: number): number {
    return this.to[v]! + (this.from[v]! - this.to[v]!) * fade;
  }

  /** Send `from` and `to` to the corners; the step begins now. */
  private writeLevels(): void {
    this.since = this.now();
    const mark = this.mesh.geometry.getAttribute(
      'mark'
    ) as THREE.BufferAttribute;
    const { cornerVertex, from, to } = this;
    const bytes = mark.array;
    for (let o = 0; o < cornerVertex.length; o++) {
      const v = cornerVertex[o]!;
      bytes[o * 4 + 2] = toByte(from[v]!);
      bytes[o * 4 + 3] = toByte(to[v]!);
    }
    mark.needsUpdate = true;
  }
}

const viewport = new THREE.Vector4();

/**
 * Pixels of the picture for one pixel of the page. In AR the session has a
 * picture of its own size, which fills the screen.
 */
function pixelSize(renderer: THREE.WebGLRenderer): number {
  if (!renderer.xr.isPresenting) return renderer.getPixelRatio();
  const size = renderer.getCurrentViewport(viewport).z / globalThis.innerWidth;
  return size > 0 && Number.isFinite(size) ? size : renderer.getPixelRatio();
}
