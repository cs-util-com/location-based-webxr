/**
 * The globe's frames compiled, not drawn: while a frame runs through
 * `frame`, every draw becomes three's `compile` for the same scene, camera
 * and bound target, so the programs the frame would use are built (in
 * parallel where the device has `KHR_parallel_shader_compile`) without a
 * frame waiting on their link. `done` says when all of them are ready. A
 * pass into its own target whose programs its own compile built, all
 * ready, is still drawn (see `render` below).
 *
 * @see world-compile-ahead.ts.md
 */
import type * as THREE from "three";
import {
  firstUnlinkedProgram,
  hasOwnProgramCheck,
} from "gps-plus-slam-app-framework/visualization/program-compile-check";

/** The part of a `WebGLRenderer` this uses (a fake in unit tests). */
export interface CompileAheadRenderer {
  render(scene: THREE.Object3D, camera: THREE.Camera): void;
  compile(
    scene: THREE.Object3D,
    camera: THREE.Camera,
    targetScene?: THREE.Object3D | null,
  ): Set<THREE.Material>;
  readonly properties: { get(object: unknown): unknown };
  /** The bound target; null while drawing to the canvas. */
  getRenderTarget(): unknown;
  readonly debug: {
    checkShaderErrors: boolean;
    onShaderError: THREE.WebGLDebug["onShaderError"];
  };
}

export interface CompileAhead {
  /** Runs `draw` with every draw turned into a compile; throws as it does. */
  frame(draw: () => void): void;
  /** Whether every program the frames used is ready (linked or failed). */
  done(): boolean;
  /**
   * The first program that did not link, as a message, or null. Call it
   * once `done` is true: a program still compiling blocks until it is.
   */
  failure(): string | null;
  /** How many materials the frames compiled. */
  seen(): number;
  /** Forgets the materials. */
  dispose(): void;
}

interface Polled {
  isReady?: () => boolean;
}

export function createCompileAhead(
  renderer: CompileAheadRenderer,
): CompileAhead {
  const all = new Set<THREE.Material>();
  /** The materials whose program was not ready when last asked. */
  const waiting = new Set<THREE.Material>();
  /** The materials whose program a frame's `render` built. */
  const built = new Set<unknown>();
  const take = (materials: Iterable<THREE.Material>) => {
    for (const m of materials) {
      // A pass that owns its program's failure (the live clouds' compose) has
      // its own way out of a failed link: it must not fail the globe.
      if (all.has(m) || hasOwnProgramCheck(m)) continue;
      all.add(m);
      waiting.add(m);
    }
  };
  /** The program each material of `scene` uses now (undefined: none). */
  const programsOf = (scene: THREE.Object3D) => {
    const programs = new Map<unknown, Polled | undefined>();
    scene.traverse((object) => {
      const material = (object as { material?: unknown }).material;
      if (material === undefined || material === null) return;
      for (const m of Array.isArray(material) ? material : [material]) {
        const state = renderer.properties.get(m) as
          { currentProgram?: Polled } | undefined;
        programs.set(m, state?.currentProgram);
      }
    });
    return programs;
  };
  return {
    frame(draw) {
      // Both are the renderer's own properties (set in its constructor),
      // so the originals go back as they were.
      // eslint-disable-next-line @typescript-eslint/unbound-method -- put back unbound as found, called with `.call`
      const { render, compile } = renderer;
      renderer.render = (scene, camera) => {
        const before = programsOf(scene);
        take(compile.call(renderer, scene, camera));
        const now = programsOf(scene);
        let drawable = now.size > 0;
        for (const [m, program] of now) {
          if (program === undefined || program !== before.get(m)) {
            built.add(m);
          }
          if (
            built.has(m) ||
            (program?.isReady !== undefined && !program.isReady())
          ) {
            drawable = false;
          }
        }
        // A pass into its own target whose programs its own compile built
        // (not these frames) and which are all ready stalls nothing: it is
        // drawn, as a pass that draws only once (the live clouds' compose)
        // would otherwise lose its draw. The globe's own passes stay
        // compiles, and a canvas draw is drawn again every frame anyway.
        if (drawable && renderer.getRenderTarget() !== null) {
          render.call(renderer, scene, camera);
        }
      };
      renderer.compile = (scene, camera, targetScene) => {
        const compiled = compile.call(renderer, scene, camera, targetScene);
        take(compiled);
        return compiled;
      };
      try {
        draw();
      } finally {
        renderer.render = render;
        renderer.compile = compile;
      }
    },
    done() {
      for (const m of waiting) {
        // The program the material uses NOW: three replaces it when a
        // define changes, and the old one is never ready.
        const state = renderer.properties.get(m) as
          { currentProgram?: Polled } | undefined;
        const program = state?.currentProgram;
        if (program?.isReady === undefined || program.isReady()) {
          waiting.delete(m);
        }
      }
      return waiting.size === 0;
    },
    failure: () => firstUnlinkedProgram(renderer, all),
    seen: () => all.size,
    dispose() {
      all.clear();
      waiting.clear();
      built.clear();
    },
  };
}
