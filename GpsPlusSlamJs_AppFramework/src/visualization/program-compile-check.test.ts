import { describe, expect, it } from 'vitest';
import {
  compileAndCheckPrograms,
  type CheckedRenderer,
} from './program-compile-check.js';

interface FakeProgram {
  name: string;
  diagnostics?: { runnable: boolean; programLog: string };
  used: number;
  getUniforms(): unknown;
}

const program = (
  name: string,
  failure?: { log: string; viaCallback?: (r: FakeRenderer) => void },
  renderer?: () => FakeRenderer
): FakeProgram => {
  const p: FakeProgram = {
    name,
    used: 0,
    getUniforms() {
      // three runs its link check on the first use, as here.
      if (p.used++ === 0 && failure !== undefined) {
        p.diagnostics = { runnable: false, programLog: failure.log };
        failure.viaCallback?.(renderer!());
      }
      return {};
    },
  };
  return p;
};

/** A renderer whose program list the tests may replace. */
type FakeRenderer = Omit<CheckedRenderer, 'info'> & {
  programs: FakeProgram[];
  info: { programs: FakeProgram[] | null };
};

const fakeRenderer = (
  build: (self: () => FakeRenderer) => FakeProgram[],
  compileHook?: (r: FakeRenderer) => void
): FakeRenderer => {
  const r = {
    debug: {
      checkShaderErrors: false,
      onShaderError: null as CheckedRenderer['debug']['onShaderError'],
    },
    programs: [] as FakeProgram[],
    info: { programs: null as FakeProgram[] | null },
    compileAsync: () => {
      compileHook?.(r);
      return Promise.resolve(undefined);
    },
  } as FakeRenderer;
  r.programs = build(() => r);
  r.info.programs = r.programs;
  return r;
};

const scene = {} as never;
const camera = {} as never;

describe('compileAndCheckPrograms', () => {
  // Why: three's compileAsync only ever resolves, even for a program that
  // failed to link, so the switch can only learn of a failure from the
  // programs' diagnostics; a clean compile must read as success.
  it('resolves null when every program linked', async () => {
    const r = fakeRenderer(() => [program('a'), program('b')]);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
    expect(r.programs.every((p) => p.used === 1)).toBe(true);
  });

  // Why: the diagnostics are written on a program's first use, not by
  // compileAsync; without forcing that use a failed link passes unseen.
  it('names a program whose diagnostics say it did not link', async () => {
    const r = fakeRenderer(() => [
      program('ok'),
      program('MeshStandardMaterial', { log: 'too many uniforms' }),
    ]);
    const failure = await compileAndCheckPrograms(r, scene, camera);
    expect(failure).toContain('MeshStandardMaterial');
    expect(failure).toContain('too many uniforms');
  });

  // Why: onShaderError is three's other failure signal; one that fires
  // while the compile runs must fail the switch even with no diagnostics.
  it('fails when onShaderError fires during the compile', async () => {
    const r = fakeRenderer(
      () => [program('a')],
      (self) => self.debug.onShaderError?.({} as never, {} as never, {}, {})
    );
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toMatch(
      /shader error/
    );
  });

  // Why: the check borrows the renderer's debug settings for the compile
  // only; leaving them changed would silence the page's own error log.
  it("restores the renderer's debug settings, also after a failure", async () => {
    const own = () => undefined;
    const r = fakeRenderer(() => [program('x', { log: 'bad' })]);
    r.debug.onShaderError = own;
    r.debug.checkShaderErrors = false;
    await compileAndCheckPrograms(r, scene, camera);
    expect(r.debug.onShaderError).toBe(own);
    expect(r.debug.checkShaderErrors).toBe(false);
    const throwing = fakeRenderer(() => []);
    throwing.compileAsync = () => Promise.reject(new Error('lost context'));
    await expect(
      compileAndCheckPrograms(throwing, scene, camera)
    ).resolves.toMatch(/lost context/);
    expect(throwing.debug.onShaderError).toBeNull();
  });

  // Why: a renderer with no program list yet (nothing drawn) is not a
  // failure.
  it('treats a missing program list as none', async () => {
    const r = fakeRenderer(() => []);
    r.info.programs = null;
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
  });
});
