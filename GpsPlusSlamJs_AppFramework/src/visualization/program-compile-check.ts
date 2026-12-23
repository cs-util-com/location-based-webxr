/**
 * Compiles a scene's programs ahead of the next render and says whether
 * every one its materials now use linked. three's `compileAsync` only ever
 * resolves (a program that failed to link reports `isReady()` too), so a
 * failure is read from `renderer.debug.onShaderError` during the compile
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

/** The part of a `WebGLRenderer` the check reads (a fake in unit tests). */
export interface CheckedRenderer {
  readonly debug: {
    checkShaderErrors: boolean;
    onShaderError: THREE.WebGLDebug['onShaderError'];
  };
  /** three's per-object render state; a material's holds `currentProgram`. */
  readonly properties: { get(object: unknown): unknown };
  compileAsync(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown>;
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
function materialsOf(scene: THREE.Object3D): object[] {
  const materials: object[] = [];
  scene.traverse((object) => {
    const material = (object as { material?: object | object[] | null })
      .material;
    if (material === undefined || material === null) return;
    const list: readonly object[] = Array.isArray(material)
      ? (material as readonly object[])
      : [material];
    materials.push(...list);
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

/** The materials checked with `ownsFailure`, see `hasOwnProgramCheck`. */
const owned = new WeakSet<object>();

/**
 * Whether a `compileAndCheckPrograms` with `ownsFailure` checks, or has
 * checked, this material's program: its caller answers for a failed link
 * whenever the material is drawn, so another watcher of the same renderer
 * need not.
 */
export function hasOwnProgramCheck(material: object): boolean {
  return owned.has(material);
}

/**
 * Compiles `scene` as `camera` sees it and resolves `null` when every
 * program its materials now use linked, otherwise a message naming the
 * failure (a compile past `timeoutMs` is one). Never rejects. The
 * renderer's debug settings are its own again once the last overlapping
 * check on it has resolved. `ownsFailure` is for a pass that is the only one
 * to draw these materials and has its own way out when they do not link; a
 * check of a scene that others draw too leaves it off.
 */
export async function compileAndCheckPrograms(
  renderer: CheckedRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  {
    timeoutMs = COMPILE_TIMEOUT_MS,
    ownsFailure = false,
  }: { readonly timeoutMs?: number; readonly ownsFailure?: boolean } = {}
): Promise<string | null> {
  let shaderError = false;
  const release = borrowDebug(renderer.debug, () => {
    shaderError = true;
  });
  const limit = timeout(timeoutMs);
  if (ownsFailure) for (const m of materialsOf(scene)) owned.add(m);
  try {
    const late = await Promise.race([
      renderer.compileAsync(scene, camera).then(() => false as const),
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
