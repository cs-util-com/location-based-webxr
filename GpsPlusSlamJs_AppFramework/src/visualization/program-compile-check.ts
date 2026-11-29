/**
 * Compiles a scene's programs ahead of the next render and says whether
 * every one linked. three's `compileAsync` only ever resolves (a program
 * that failed to link reports `isReady()` too), so a failure is read from
 * `renderer.debug.onShaderError` during the compile and from each program's
 * diagnostics afterwards.
 *
 * @see program-compile-check.ts.md
 */

import type * as THREE from 'three';

/** The part of a `WebGLRenderer` the check reads (a fake in unit tests). */
export interface CheckedRenderer {
  readonly debug: {
    checkShaderErrors: boolean;
    onShaderError: THREE.WebGLDebug['onShaderError'];
  };
  readonly info: {
    readonly programs:
      | readonly {
          readonly name: string;
          readonly diagnostics?: {
            readonly runnable: boolean;
            readonly programLog: string;
          };
          getUniforms(): unknown;
        }[]
      | null;
  };
  compileAsync(scene: THREE.Object3D, camera: THREE.Camera): Promise<unknown>;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The first program that did not link, as a message, or `null`. */
function unlinked(renderer: CheckedRenderer): string | null {
  for (const program of renderer.info.programs ?? []) {
    // three runs its link check on a program's first use; force it now
    // rather than at the next render.
    program.getUniforms();
    const d = program.diagnostics;
    if (d !== undefined && !d.runnable) {
      return `the ${program.name} shader did not link: ${d.programLog}`;
    }
  }
  return null;
}

/**
 * Compiles `scene` as `camera` sees it and resolves `null` when every
 * program linked, otherwise a message naming the failure. Never rejects.
 * The renderer's debug settings are its own again when it resolves.
 */
export async function compileAndCheckPrograms(
  renderer: CheckedRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera
): Promise<string | null> {
  const { checkShaderErrors, onShaderError } = renderer.debug;
  let shaderError = false;
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = () => {
    shaderError = true;
  };
  try {
    await renderer.compileAsync(scene, camera);
    const failure = unlinked(renderer);
    if (failure !== null) return failure;
    return shaderError ? 'a shader error was reported while compiling' : null;
  } catch (error) {
    return `the shaders did not compile: ${messageOf(error)}`;
  } finally {
    renderer.debug.checkShaderErrors = checkShaderErrors;
    renderer.debug.onShaderError = onShaderError;
  }
}
