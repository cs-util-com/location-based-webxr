/**
 * Property test for the compile check.
 *
 * Why this file matters: a switch that reverts on a failed link trusts this
 * verdict both ways. Whatever mix of linked and unlinked programs and shader
 * errors, the verdict must be `null` exactly when nothing failed, and the
 * renderer's debug settings must come back unchanged.
 */
import fc from 'fast-check';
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
          const programs = links.map((linked, i) => {
            const p: {
              name: string;
              diagnostics?: { runnable: boolean; programLog: string };
              getUniforms(): unknown;
            } = {
              name: `p${i}`,
              getUniforms() {
                if (!linked)
                  p.diagnostics = { runnable: false, programLog: 'x' };
                return {};
              },
            };
            return p;
          });
          const renderer: CheckedRenderer = {
            debug: { checkShaderErrors: checkBefore, onShaderError: own },
            info: { programs },
            compileAsync: () => {
              if (errorFires) {
                renderer.debug.onShaderError?.(
                  {} as never,
                  {} as never,
                  {},
                  {}
                );
              }
              return Promise.resolve();
            },
          };
          const verdict = await compileAndCheckPrograms(
            renderer,
            {} as never,
            {} as never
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
