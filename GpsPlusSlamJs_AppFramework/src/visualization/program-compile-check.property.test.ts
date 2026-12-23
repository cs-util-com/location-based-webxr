/**
 * Property test for the compile check.
 *
 * Why this file matters: a switch that reverts on a failed link trusts this
 * verdict both ways. Whatever mix of linked and unlinked programs, shader
 * errors and starting debug settings, the verdict must be `null` exactly
 * when nothing failed, and the renderer's debug settings must come back
 * unchanged. The fake reports a failure only while
 * `debug.checkShaderErrors` is on, as three does, so a check that forgot to
 * turn it on fails here whenever the page had it off.
 */
import fc from 'fast-check';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  compileAndCheckPrograms,
  type CheckedRenderer,
} from './program-compile-check.js';

describe('compileAndCheckPrograms, any mix of programs', () => {
  it('is null exactly when no program failed and no error fired', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { maxLength: 8 }),
        fc.boolean(),
        fc.boolean(),
        async (links, errorFires, checkBefore) => {
          const own = () => undefined;
          const scene = new THREE.Scene();
          const programs = new Map<THREE.Material, object>();
          const fire = () => {
            if (renderer.debug.checkShaderErrors) {
              renderer.debug.onShaderError?.({} as never, {} as never, {}, {});
            }
          };
          links.forEach((linked, i) => {
            const material = new THREE.MeshBasicMaterial();
            scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
            let used = false;
            const p: {
              name: string;
              isReady(): boolean;
              diagnostics?: { runnable: boolean; programLog: string };
              getUniforms(): unknown;
            } = {
              name: `p${i}`,
              isReady: () => true,
              getUniforms() {
                if (used || !renderer.debug.checkShaderErrors) return {};
                used = true;
                p.diagnostics = { runnable: linked, programLog: 'x' };
                if (!linked) fire();
                return {};
              },
            };
            programs.set(material, p);
          });
          const renderer: CheckedRenderer = {
            debug: { checkShaderErrors: checkBefore, onShaderError: own },
            properties: {
              get: (m) => ({ currentProgram: programs.get(m as never) }),
            },
            extensions: { has: () => true },
            domElement: new EventTarget(),
            getContext: () => ({ isContextLost: () => false }),
            compile: () => {
              if (errorFires) fire();
              return new Set(programs.keys());
            },
          };
          const verdict = await compileAndCheckPrograms(
            renderer,
            scene,
            new THREE.PerspectiveCamera()
          );
          const failed = errorFires || links.some((l) => !l);
          expect(verdict === null).toBe(!failed);
          expect(renderer.debug.onShaderError).toBe(own);
          expect(renderer.debug.checkShaderErrors).toBe(checkBefore);
        }
      )
    );
  });
});
