/**
 * Compiles the frame's programs before the view's first frame and before the
 * first frame with a city, so that neither waits for the shader links on the
 * main thread.
 *
 * @see first-draw-compile.ts.md
 */
import type * as THREE from "three";

/** The part of a `WebGLRenderer` this uses (a fake in unit tests). */
export interface FirstDrawRenderer {
  compile(scene: THREE.Object3D, camera: THREE.Camera): Set<THREE.Material>;
  /** three's per-object state; a material's holds its `currentProgram`. */
  readonly properties: { get(object: unknown): unknown };
}

export interface FirstDrawCompile {
  /**
   * Asked at the start of every frame: true while the frame must not draw.
   * Starts the compile when one is due.
   */
  holds(): boolean;
  /** A city was put into the scene; only the first one counts. */
  cityArrived(): void;
  /**
   * The canvas is drawn outside a frame, which waits for the links in view
   * itself: a running hold ends now, with its release, and a compile that is
   * due is not needed any more, so the next frame draws.
   */
  drawnOutside(): void;
  /** Ends the hold without a release. */
  dispose(): void;
}

/** How often the programs are asked whether they are ready. */
const POLL_MS = 10;

/**
 * The longest hold. The compiles measured took one to two seconds on a
 * laptop; a phone may be several times slower. Past it the frame draws and
 * waits for the rest, as it would without the hold.
 */
const HOLD_LIMIT_MS = 15_000;

export function createFirstDrawCompile(options: {
  readonly renderer: FirstDrawRenderer;
  readonly scene: THREE.Object3D;
  readonly camera: THREE.Camera;
  /**
   * What the frame does to the materials before it renders. A shader patch
   * left out here gives programs that no frame uses.
   */
  readonly prepare: () => void;
  /** Compiles what the frame draws besides the scene; returns its materials. */
  readonly compileMore?: () => Iterable<THREE.Material>;
  /** The hold ended: ask for a frame. */
  readonly released: () => void;
  readonly timeoutMs?: number;
}): FirstDrawCompile {
  const { renderer, scene, camera, prepare, compileMore, released } = options;
  const timeoutMs = options.timeoutMs ?? HOLD_LIMIT_MS;
  let due = true;
  let citySeen = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Drops the materials that are ready; true when none is left. */
  const settle = (waiting: Set<THREE.Material>): boolean => {
    for (const material of waiting) {
      // A disposed material has no program any more: nothing to wait for.
      const state = renderer.properties.get(material) as
        { currentProgram?: { isReady(): boolean } } | undefined;
      const program = state?.currentProgram;
      if (program === undefined || program.isReady()) waiting.delete(material);
    }
    return waiting.size === 0;
  };

  const compile = (): Set<THREE.Material> => {
    try {
      prepare();
      const materials = renderer.compile(scene, camera);
      for (const m of compileMore?.() ?? []) materials.add(m);
      return materials;
    } catch (error) {
      console.warn("The shaders were not compiled ahead:", error);
      return new Set();
    }
  };

  return {
    holds() {
      if (timer !== undefined) return true;
      if (!due) return false;
      due = false;
      const endsAt = performance.now() + timeoutMs;
      const waiting = compile();
      if (settle(waiting) || performance.now() >= endsAt) return false;
      const poll = () => {
        timer = undefined;
        if (settle(waiting) || performance.now() >= endsAt) released();
        else timer = setTimeout(poll, POLL_MS);
      };
      timer = setTimeout(poll, POLL_MS);
      return true;
    },
    cityArrived() {
      if (citySeen) return;
      citySeen = true;
      due = true;
    },
    drawnOutside() {
      due = false;
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      released();
    },
    dispose() {
      due = false;
      citySeen = true;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
