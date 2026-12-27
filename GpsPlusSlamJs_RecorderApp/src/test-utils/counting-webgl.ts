/**
 * A real `THREE.WebGLRenderer` on a WebGL2 context that draws nothing and
 * adds up the texture storage it is asked for.
 *
 * jsdom has no WebGL. With this stand-in for the graphics card, three.js runs
 * its own bookkeeping (`renderer.info.memory`), uploads and frees exactly as
 * in a browser, and the bytes come from the sizes and mip levels three.js
 * allocates, not from a formula in the test.
 */
import * as THREE from 'three';

/** WebGL's constant, which three.js compares as a number. */
const SAMPLER_2D = 0x8b5e;

/** Bytes of one RGBA8 texture with `levels` mip levels. */
function storageBytes(levels: number, width: number, height: number): number {
  let bytes = 0;
  for (let level = 0; level < levels; level++) {
    bytes += Math.max(1, width >> level) * Math.max(1, height >> level) * 4;
  }
  return bytes;
}

export interface CountingRenderer {
  readonly renderer: THREE.WebGLRenderer;
  /** Bytes of the 2D textures allocated and not deleted, without three's own. */
  textureBytes(): number;
  /** Textures the renderer holds, without the ones three.js makes for itself. */
  textures(): number;
  geometries(): number;
  /**
   * Draw every object of `scene`, wherever it is. three.js uploads a texture
   * when its object is first in view, so this is the state after a user has
   * looked at everything.
   */
  drawAll(scene: THREE.Object3D): void;
}

export function createCountingRenderer(): CountingRenderer {
  const bytesOf = new Map<object, number>();
  let bound: object | null = null;

  const answers: Record<string, unknown> = {
    getContextAttributes: () => ({ alpha: true, antialias: false }),
    getShaderPrecisionFormat: () => ({
      precision: 23,
      rangeMin: 127,
      rangeMax: 127,
    }),
    getParameter: (name: string) => {
      if (name === 'VERSION') return 'WebGL 2.0';
      if (name === 'SCISSOR_BOX' || name === 'VIEWPORT') return [0, 0, 1, 1];
      return 4096;
    },
    getExtension: () => null,
    // Each program has one uniform, its picture: three.js uploads a texture
    // when it sets the uniform that samples it.
    getProgramParameter: (_program: unknown, name: string) => {
      if (name === 'ACTIVE_UNIFORMS') return 1;
      return name === 'ACTIVE_ATTRIBUTES' ? 0 : true;
    },
    getActiveUniform: () => ({ name: 'map', type: SAMPLER_2D, size: 1 }),
    getUniformLocation: () => ({}),
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    isContextLost: () => false,
    getError: () => 0,
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    createTexture: () => ({}),
    bindTexture: (_target: unknown, texture: object | null) => {
      bound = texture;
    },
    texStorage2D: (
      _target: unknown,
      levels: number,
      _format: unknown,
      width: number,
      height: number
    ) => {
      if (bound) bytesOf.set(bound, storageBytes(levels, width, height));
    },
    deleteTexture: (texture: object) => {
      bytesOf.delete(texture);
    },
  };
  // Every constant reads as its own name; every other call does nothing.
  const context = new Proxy(answers, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      if (key in target) return target[key];
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
      return key.startsWith('create') ? () => ({}) : () => undefined;
    },
  });

  const renderer = new THREE.WebGLRenderer({
    canvas: document.createElement('canvas'),
    context: context as unknown as WebGL2RenderingContext,
  });
  const camera = new THREE.PerspectiveCamera();
  return {
    renderer,
    textureBytes: () =>
      [...bytesOf.values()].reduce((sum, bytes) => sum + bytes, 0),
    textures: () => renderer.info.memory.textures,
    geometries: () => renderer.info.memory.geometries,
    drawAll(scene) {
      scene.traverse((object) => {
        object.frustumCulled = false;
      });
      renderer.render(scene, camera);
    },
  };
}
