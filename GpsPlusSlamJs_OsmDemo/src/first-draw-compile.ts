/**
 * Compiles the scene's programs before the view's first frame, the first with
 * a city and the first with a forest, so that none of them waits for the
 * shader links on the main thread.
 *
 * @see first-draw-compile.ts.md
 */
import type * as THREE from "three";

import {
  createCompileAhead,
  type CompileAheadRenderer,
} from "./world-compile-ahead.js";

export interface FirstDrawCompile {
  /**
   * Asked at the start of every frame: true while the frame must not draw.
   * Starts the compile when one is due.
   */
  holds(): boolean;
  /**
   * Something with materials of its own was put into the scene; only the
   * first of each kind counts.
   */
  arrived(what: "city" | "forests"): void;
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

/**
 * Runs `draw` with every draw in it turned into a compile, and does not wait
 * for the compiles; returns what `draw` returns.
 */
export function compileOnly<T>(
  renderer: CompileAheadRenderer,
  draw: () => T,
): T {
  let result: T | undefined;
  createCompileAhead(renderer, { drawsReadyPasses: false }).frame(() => {
    result = draw();
  });
  return result as T;
}

/**
 * three's `compileAsync` for a scene whose materials may be disposed while
 * it compiles: three's own reads such a material's program in a timer, throws
 * there and never settles. What comes in their place is compiled and waited
 * for too. Rejects when a compile throws or passes the hold's limit.
 */
export async function compileUntilReady(
  renderer: CompileAheadRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
): Promise<void> {
  const endsAt = performance.now() + HOLD_LIMIT_MS;
  let waited: boolean;
  do {
    waited = false;
    // A new one per compile: a material it already knows would not be waited
    // for again when it got another program meanwhile.
    const ahead = createCompileAhead(renderer);
    ahead.frame(() => renderer.compile(scene, camera));
    while (!ahead.done()) {
      if (performance.now() >= endsAt) throw new Error("not ready in time");
      waited = true;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    // Once more after a wait: the scene may need new programs by now.
  } while (waited);
}

export function createFirstDrawCompile(options: {
  readonly renderer: CompileAheadRenderer;
  /**
   * The frame's own drawing, run with every draw turned into a compile:
   * the shader patches before it, the scene and the passes after it. What
   * is left out here links in the shown frame.
   */
  readonly draw: () => void;
  /** The hold ended: ask for a frame. */
  readonly released: () => void;
  readonly timeoutMs?: number;
}): FirstDrawCompile {
  const { renderer, draw, released } = options;
  const timeoutMs = options.timeoutMs ?? HOLD_LIMIT_MS;
  let due = true;
  const seen = new Set<string>();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Compiles the frame's programs; returns the question "all ready?". */
  const compile = (): (() => boolean) => {
    // A new one per compile: a material it already knows would not be
    // waited for again when the city brings it another program.
    const ahead = createCompileAhead(renderer, { drawsReadyPasses: false });
    try {
      ahead.frame(draw);
    } catch (error) {
      console.warn("The shaders were not compiled ahead:", error);
      return () => true;
    }
    return () => ahead.done();
  };

  return {
    holds() {
      if (timer !== undefined) return true;
      if (!due) return false;
      due = false;
      const endsAt = performance.now() + timeoutMs;
      const ready = compile();
      if (ready() || performance.now() >= endsAt) return false;
      const poll = () => {
        timer = undefined;
        if (ready() || performance.now() >= endsAt) released();
        else timer = setTimeout(poll, POLL_MS);
      };
      timer = setTimeout(poll, POLL_MS);
      return true;
    },
    arrived(what) {
      if (disposed || seen.has(what)) return;
      seen.add(what);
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
      disposed = true;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
