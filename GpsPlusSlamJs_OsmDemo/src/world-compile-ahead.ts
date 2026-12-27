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
  /**
   * Runs `draw` with every draw turned into a compile, and throws as it does.
   * A compile that throws does not stop `draw`; its error comes out at the end.
   */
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

/** What three keeps per material: the last program, and one per variant. */
interface MaterialPrograms {
  currentProgram?: Polled;
  programs?: Map<string, Polled>;
}

/**
 * Runs `compile` with every object of `scene` holding what a render under
 * the scene's override material would draw it with (nothing for a hidden
 * one), as three's `compile` reads the objects' own materials only.
 */
function underOverride(scene: THREE.Object3D, compile: () => void): void {
  const override = (scene as THREE.Scene).overrideMaterial ?? null;
  if (override === null) {
    compile();
    return;
  }
  const own = new Map<{ material: unknown }, unknown>();
  const drawnWith = (m: THREE.Material) => (m.allowOverride ? override : m);
  const visit = (object: THREE.Object3D, shown: boolean) => {
    const visible = shown && object.visible;
    const holder = object as unknown as {
      material?: THREE.Material | THREE.Material[] | null;
    };
    const material = holder.material;
    if (material !== undefined && material !== null) {
      own.set(holder as { material: unknown }, material);
      holder.material = !visible
        ? null
        : Array.isArray(material)
          ? material.map(drawnWith)
          : drawnWith(material);
    }
    for (const child of object.children) visit(child, visible);
  };
  try {
    visit(scene, true);
    compile();
  } finally {
    for (const [object, material] of own) object.material = material;
  }
}

export function createCompileAhead(
  renderer: CompileAheadRenderer,
  options: {
    /**
     * Whether a pass whose own programs are ready is drawn (default true).
     * False for frames whose passes all draw again in the next real frame.
     */
    readonly drawsReadyPasses?: boolean;
  } = {},
): CompileAhead {
  const drawsReadyPasses = options.drawsReadyPasses ?? true;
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
      const errors: unknown[] = [];
      // A pass often puts its target or its override material back without a
      // `finally`: a compile that threw out of it would leave them bound.
      const compiles = (scene: THREE.Object3D, run: () => void): boolean => {
        try {
          underOverride(scene, run);
          return true;
        } catch (error) {
          errors.push(error);
          return false;
        }
      };
      renderer.render = (scene, camera) => {
        if (!drawsReadyPasses) {
          compiles(scene, () => {
            take(compile.call(renderer, scene, camera));
          });
          return;
        }
        let before = new Map<unknown, Polled | undefined>();
        let now = before;
        const compiled = compiles(scene, () => {
          before = programsOf(scene);
          take(compile.call(renderer, scene, camera));
          now = programsOf(scene);
        });
        if (!compiled) return;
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
      } catch (error) {
        errors.push(error);
      } finally {
        renderer.render = render;
        renderer.compile = compile;
      }
      // The first one: what came after may only follow from it.
      if (errors.length > 0) throw errors[0];
    },
    done() {
      for (const m of waiting) {
        // The programs the material has NOW (a disposed one has none), and
        // every one of them: a material on both a plain and an instanced
        // mesh gets two, and three names only the last as the current one.
        const state = renderer.properties.get(m) as
          MaterialPrograms | undefined;
        const programs = [
          state?.currentProgram,
          ...(state?.programs?.values() ?? []),
        ];
        if (programs.every((p) => p?.isReady === undefined || p.isReady())) {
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
