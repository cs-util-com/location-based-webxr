/**
 * Compiles a scene's programs ahead of the next render and says whether
 * every one its materials now use linked. A program that failed to link
 * reports `isReady()` too, so a wait for it only ever ends well: a failure
 * is read from `renderer.debug.onShaderError` during the compile
 * and from each current program's diagnostics afterwards.
 *
 * @see program-compile-check.ts.md
 */

import type * as THREE from 'three';

/** The part of a three `WebGLProgram` the check reads. */
interface CheckedProgram {
  readonly name: string;
  readonly diagnostics?: {
    readonly runnable: boolean;
    readonly programLog: string;
  };
  getUniforms(): unknown;
}

/** The part of a `WebGLRenderer` the wait reads (a fake in unit tests). */
export interface WatchedRenderer {
  /** three's per-object render state; a material's holds `currentProgram`. */
  readonly properties: { get(object: unknown): unknown };
  readonly extensions: { has(name: string): boolean };
  /** The canvas, which fires `webglcontextlost`. */
  readonly domElement: EventTarget;
  getContext(): { isContextLost(): boolean };
  compile(scene: THREE.Object3D, camera: THREE.Camera): Set<THREE.Material>;
}

/** The part of a `WebGLRenderer` the check reads (a fake in unit tests). */
export interface CheckedRenderer extends WatchedRenderer {
  readonly debug: {
    checkShaderErrors: boolean;
    onShaderError: THREE.WebGLDebug['onShaderError'];
  };
}

/**
 * How long a compile may run before it counts as failed. The slowest
 * compile measured for a city tier switch was about 1.9 s (desktop, without
 * `compileAsync`), and a phone may be several times slower; 15 s leaves
 * that room while a compile that never resolves still hands the caller its
 * frames back within a wait a user puts up with.
 */
const COMPILE_TIMEOUT_MS = 15_000;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The materials under `scene`, as `compile` walks them. */
function materialsOf(scene: THREE.Object3D): unknown[] {
  const materials: unknown[] = [];
  scene.traverse((object) => {
    const material = (object as { material?: unknown }).material;
    if (material === undefined || material === null) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      materials.push(m);
    }
  });
  return materials;
}

/**
 * The programs the materials use now. three keeps a material's older
 * programs (a failed one included) until the material is disposed, so
 * `renderer.info.programs` would still name a tier the scene has left.
 */
function currentPrograms(
  renderer: Pick<CheckedRenderer, 'properties'>,
  materials: Iterable<unknown>
): Set<CheckedProgram> {
  const programs = new Set<CheckedProgram>();
  for (const m of materials) {
    const state = renderer.properties.get(m) as
      { currentProgram?: CheckedProgram } | undefined;
    const program = state?.currentProgram;
    if (typeof program?.getUniforms === 'function') programs.add(program);
  }
  return programs;
}

/**
 * The first program the `materials` use now that did not link, as a
 * message, or `null`. Forces three's link check (a program's first use,
 * with `debug.checkShaderErrors` on) and leaves that setting as found.
 * A program still compiling blocks here until it is done.
 */
export function firstUnlinkedProgram(
  renderer: Pick<CheckedRenderer, 'properties' | 'debug'>,
  materials: Iterable<unknown>
): string | null {
  const { checkShaderErrors } = renderer.debug;
  renderer.debug.checkShaderErrors = true;
  try {
    for (const program of currentPrograms(renderer, materials)) {
      // three runs its link check on a program's first use; force it now
      // rather than at the next render.
      program.getUniforms();
      const d = program.diagnostics;
      if (d !== undefined && !d.runnable) {
        return `the ${program.name} shader did not link: ${d.programLog}`;
      }
    }
    return null;
  } finally {
    renderer.debug.checkShaderErrors = checkShaderErrors;
  }
}

type Debug = CheckedRenderer['debug'];

/** The debug settings a renderer had before its first running check. */
interface Borrowed {
  readonly checkShaderErrors: boolean;
  readonly onShaderError: Debug['onShaderError'];
  /** One mark per running check; a shader error marks them all. */
  readonly active: Set<() => void>;
}

/**
 * The running checks per renderer (keyed by its `debug` object). Checks on
 * one renderer can overlap (the globe's live clouds and the city's shadow
 * switch share the map demo's renderer): the first saves the settings, the
 * last to end puts them back, so neither undoes the other's.
 */
const borrowed = new WeakMap<Debug, Borrowed>();

/** Turns the checks on for one more check; returns what ends it. */
function borrowDebug(debug: Debug, mark: () => void): () => void {
  let held = borrowed.get(debug);
  if (held === undefined) {
    const active = new Set<() => void>();
    held = {
      checkShaderErrors: debug.checkShaderErrors,
      onShaderError: debug.onShaderError,
      active,
    };
    borrowed.set(debug, held);
    debug.checkShaderErrors = true;
    debug.onShaderError = () => {
      for (const m of active) m();
    };
  }
  const own = held;
  own.active.add(mark);
  return () => {
    own.active.delete(mark);
    if (own.active.size > 0 || borrowed.get(debug) !== own) return;
    borrowed.delete(debug);
    debug.checkShaderErrors = own.checkShaderErrors;
    debug.onShaderError = own.onShaderError;
  };
}

/** Resolves `true` after `ms`, or never once `clear` ran. */
function timeout(ms: number): { done: Promise<true>; clear(): void } {
  let handle: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<true>((resolve) => {
    handle = setTimeout(() => resolve(true), ms);
  });
  return { done, clear: () => clearTimeout(handle) };
}

/** Between two checks of the programs, ms (as three polls). */
const POLL_STEP_MS = 10;

const nextStep = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, POLL_STEP_MS);
  });

/**
 * three's `compileAsync` (0.185.1) with the context watched: compiles
 * `scene` before it returns, then asks each material's program every 10 ms
 * whether it is ready. Rejects once the context was lost, before the call
 * or since, or when a program is gone (its material was disposed).
 *
 * three's own poll has no guard. A context lost AND restored between two
 * checks replaces the properties table, so the poll throws in a timer,
 * outside any catch, and never settles. While the context stays lost, it
 * resolves as if the compile had worked: a lost context must answer every
 * completion query with true (KHR_parallel_shader_compile).
 */
export async function compileWatchingContext(
  renderer: WatchedRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera
): Promise<void> {
  // The event is a task of its own, so a check can run between the loss and
  // it: the context is asked too. The event alone tells of a loss that a
  // restore has already undone.
  let lostSince = false;
  const onLost = () => {
    lostSince = true;
  };
  const assertContext = () => {
    if (lostSince || renderer.getContext().isContextLost()) {
      throw new Error('the WebGL context was lost');
    }
  };
  assertContext();
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', onLost);
  try {
    const waiting = new Set(renderer.compile(scene, camera));
    // Without the extension a program reports ready from the start: one
    // step first gives the driver time to compile (as three does).
    if (!renderer.extensions.has('KHR_parallel_shader_compile')) {
      await nextStep();
    }
    for (;;) {
      assertContext();
      for (const material of waiting) {
        const { currentProgram } = renderer.properties.get(material) as {
          currentProgram?: { isReady(): boolean };
        };
        if (!currentProgram) throw new Error('a program is gone');
        if (currentProgram.isReady()) waiting.delete(material);
      }
      if (waiting.size === 0) return;
      await nextStep();
    }
  } finally {
    canvas.removeEventListener('webglcontextlost', onLost);
  }
}

/**
 * Compiles `scene` as `camera` sees it and resolves `null` when every
 * program its materials now use linked, otherwise a message naming the
 * failure (a context lost meanwhile and a compile past `timeoutMs` are
 * failures too). `renderer.compile` runs before the call returns. Never
 * rejects. The renderer's debug settings are its own again once the last
 * overlapping check on it has resolved.
 */
export async function compileAndCheckPrograms(
  renderer: CheckedRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  { timeoutMs = COMPILE_TIMEOUT_MS }: { readonly timeoutMs?: number } = {}
): Promise<string | null> {
  let shaderError = false;
  const release = borrowDebug(renderer.debug, () => {
    shaderError = true;
  });
  const limit = timeout(timeoutMs);
  try {
    const late = await Promise.race([
      compileWatchingContext(renderer, scene, camera).then(
        () => false as const
      ),
      limit.done,
    ]);
    if (late) return `the shaders did not finish within ${timeoutMs} ms`;
    const failure = firstUnlinkedProgram(renderer, materialsOf(scene));
    if (failure !== null) return failure;
    return shaderError ? 'a shader error was reported while compiling' : null;
  } catch (error) {
    return `the shaders did not compile: ${messageOf(error)}`;
  } finally {
    limit.clear();
    release();
  }
}
