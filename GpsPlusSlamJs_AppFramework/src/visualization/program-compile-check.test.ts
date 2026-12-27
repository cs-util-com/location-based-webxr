import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  compileAndCheckPrograms,
  firstUnlinkedProgram,
  hasOwnProgramCheck,
  type CheckedRenderer,
} from './program-compile-check.js';

interface FakeProgram {
  name: string;
  diagnostics?: { runnable: boolean; programLog: string };
  used: number;
  getUniforms(): unknown;
}

/** A renderer whose compile gives each material the program `pick` names. */
type FakeRenderer = CheckedRenderer & {
  /** Every program ever made, failed ones included (three keeps them). */
  made: FakeProgram[];
  current: Map<THREE.Material, FakeProgram>;
};

/**
 * A program as three's `WebGLProgram`: the link check runs on the FIRST
 * use only, and only when `debug.checkShaderErrors` is on at that moment;
 * only then are the diagnostics written and `onShaderError` called.
 */
const program = (
  renderer: () => FakeRenderer,
  name: string,
  failure?: string
): FakeProgram => {
  const p: FakeProgram = {
    name,
    used: 0,
    getUniforms() {
      if (p.used++ > 0) return {};
      const r = renderer();
      if (!r.debug.checkShaderErrors) return {};
      p.diagnostics = {
        runnable: failure === undefined,
        programLog: failure ?? '',
      };
      if (failure !== undefined) {
        r.debug.onShaderError?.({} as never, {} as never, {}, {});
      }
      return {};
    },
  };
  renderer().made.push(p);
  return p;
};

const fakeRenderer = (
  pick: (r: FakeRenderer, material: THREE.Material) => FakeProgram,
  compileHook?: (r: FakeRenderer) => void
): { r: FakeRenderer; scene: THREE.Scene } => {
  const scene = new THREE.Scene();
  const current = new Map<THREE.Material, FakeProgram>();
  const r: FakeRenderer = {
    debug: { checkShaderErrors: false, onShaderError: null },
    properties: { get: (m) => ({ currentProgram: current.get(m as never) }) },
    made: [],
    current,
    compileAsync: (root) => {
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m !== undefined) current.set(m, pick(r, m));
      });
      compileHook?.(r);
      return Promise.resolve(undefined);
    },
  };
  return { r, scene };
};

const withMeshes = (scene: THREE.Scene, count: number) => {
  for (let i = 0; i < count; i++) {
    scene.add(
      new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    );
  }
  return scene;
};

const camera = new THREE.PerspectiveCamera();

describe('compileAndCheckPrograms', () => {
  // Why: a second watcher on the same renderer (the map demo's globe, which
  // fails as a whole on a program that did not link) must be able to leave
  // a program to the caller that checks it and has its own way out.
  it('marks the materials of a caller that owns their failure before the compile starts', async () => {
    const { r, scene } = fakeRenderer((self) => program(() => self, 'ok'));
    withMeshes(scene, 1);
    const [mesh] = scene.children as THREE.Mesh[];
    const material = mesh!.material as THREE.Material;
    expect(hasOwnProgramCheck(material)).toBe(false);
    let during: boolean | undefined;
    const compileAsync = r.compileAsync.bind(r);
    const watched = {
      debug: r.debug,
      properties: r.properties,
      compileAsync: (s: THREE.Object3D, c: THREE.Camera) => {
        during = hasOwnProgramCheck(material);
        return compileAsync(s, c);
      },
    };
    // The city's shadow switch checks its whole scene too, but answers for
    // that one switch only: its materials stay everybody's business.
    await compileAndCheckPrograms(watched, scene, camera);
    expect(during).toBe(false);
    expect(hasOwnProgramCheck(material)).toBe(false);
    await compileAndCheckPrograms(watched, scene, camera, {
      ownsFailure: true,
    });
    expect(during).toBe(true);
    expect(hasOwnProgramCheck(new THREE.Material())).toBe(false);
  });

  // Why: three's compileAsync only ever resolves, even for a program that
  // failed to link, so the switch can only learn of a failure from the
  // programs' diagnostics; a clean compile must read as success.
  it('resolves null when every current program linked', async () => {
    const { r, scene } = fakeRenderer((self) => program(() => self, 'ok'));
    withMeshes(scene, 2);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
    expect(r.made.every((p) => p.used === 1)).toBe(true);
  });

  // Why: the diagnostics are written on a program's first use, and only
  // with `debug.checkShaderErrors` on (the renderer here starts with it
  // off, as a page may). A check that did not turn it on, or did not force
  // that use, would let a failed link pass unseen.
  it('names a program whose diagnostics say it did not link', async () => {
    let n = 0;
    const { r, scene } = fakeRenderer((self) =>
      n++ === 0
        ? program(() => self, 'ok')
        : program(() => self, 'MeshStandardMaterial', 'too many uniforms')
    );
    withMeshes(scene, 2);
    const failure = await compileAndCheckPrograms(r, scene, camera);
    expect(failure).toContain('MeshStandardMaterial');
    expect(failure).toContain('too many uniforms');
  });

  // Why: three keeps a material's failed program until the material is
  // disposed. Switching back to a tier whose programs link must read as
  // success, or the switch could never leave a tier that failed (it would
  // revert INTO the broken one); so only the programs the materials use
  // now count.
  it('ignores a failed program the materials no longer use', async () => {
    let tier = 'high';
    const { r, scene } = fakeRenderer((self) =>
      tier === 'high'
        ? program(() => self, 'two shadows', 'too many samplers')
        : program(() => self, 'no shadows')
    );
    withMeshes(scene, 1);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toMatch(
      /two shadows/
    );
    tier = 'off';
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
    expect(r.made.some((p) => p.diagnostics?.runnable === false)).toBe(true);
  });

  // Why: three hands back the SAME cached program on a retry of a tier
  // that failed, already used once; its diagnostics from that first use
  // must still fail the retry, or a second click would read as success.
  it('fails a retry that gets the cached failed program back', async () => {
    const { r, scene } = fakeRenderer(() => failed);
    const failed = program(() => r, 'two shadows', 'too many samplers');
    withMeshes(scene, 1);
    await compileAndCheckPrograms(r, scene, camera);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toMatch(
      /two shadows/
    );
  });

  // Why: onShaderError is three's other failure signal; one that fires
  // while the compile runs must fail the switch even with no diagnostics.
  it('fails when onShaderError fires during the compile', async () => {
    const { r, scene } = fakeRenderer(
      (self) => program(() => self, 'a'),
      (self) => {
        if (self.debug.checkShaderErrors) {
          self.debug.onShaderError?.({} as never, {} as never, {}, {});
        }
      }
    );
    withMeshes(scene, 1);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toMatch(
      /shader error/
    );
  });

  // Why: the check borrows the renderer's debug settings for the compile
  // only; leaving them changed would silence the page's own error log.
  it("restores the renderer's debug settings, also after a failure", async () => {
    const own = () => undefined;
    const { r, scene } = fakeRenderer((self) =>
      program(() => self, 'x', 'bad')
    );
    withMeshes(scene, 1);
    r.debug.onShaderError = own;
    await compileAndCheckPrograms(r, scene, camera);
    expect(r.debug.onShaderError).toBe(own);
    expect(r.debug.checkShaderErrors).toBe(false);
    const { r: throwing } = fakeRenderer((self) => program(() => self, 'y'));
    throwing.compileAsync = () => Promise.reject(new Error('lost context'));
    await expect(
      compileAndCheckPrograms(throwing, scene, camera)
    ).resolves.toMatch(/lost context/);
    expect(throwing.debug.onShaderError).toBeNull();
  });

  // Why: the globe's live clouds and the city's shadow switch both check
  // on the map demo's one renderer, and their checks can overlap. Each
  // saving and restoring on its own would undo the other: the first to
  // end would turn the check off under the second (its failure then goes
  // unseen), and the second would restore the first's settings, leaving
  // the check on and a stale handler. A shader error while both run fails
  // both.
  it('keeps overlapping checks on one renderer apart and restores once both end', async () => {
    const own = () => undefined;
    const { r, scene } = fakeRenderer((self) => program(() => self, 'a'));
    withMeshes(scene, 1);
    r.debug.onShaderError = own;
    const finish: (() => void)[] = [];
    r.compileAsync = () =>
      new Promise((resolve) => finish.push(() => resolve(undefined)));
    const first = compileAndCheckPrograms(r, scene, camera);
    const second = compileAndCheckPrograms(r, scene, camera);
    expect(r.debug.checkShaderErrors).toBe(true);
    r.debug.onShaderError?.({} as never, {} as never, {}, {});
    finish[0]?.();
    await expect(first).resolves.toMatch(/shader error/);
    expect(r.debug.checkShaderErrors).toBe(true);
    expect(r.debug.onShaderError).not.toBe(own);
    const third = compileAndCheckPrograms(r, scene, camera);
    finish[1]?.();
    await expect(second).resolves.toMatch(/shader error/);
    expect(r.debug.checkShaderErrors).toBe(true);
    finish[2]?.();
    await expect(third).resolves.toBeNull();
    expect(r.debug.checkShaderErrors).toBe(false);
    expect(r.debug.onShaderError).toBe(own);
  });

  // Why: a compile that never resolves would hold the caller's frames
  // forever; past the timeout it is a failure, and the debug settings
  // come back.
  it('resolves a compile that never finishes as a failure', async () => {
    const { r, scene } = fakeRenderer((self) => program(() => self, 'z'));
    r.compileAsync = () => new Promise(() => undefined);
    await expect(
      compileAndCheckPrograms(r, scene, camera, { timeoutMs: 5 })
    ).resolves.toMatch(/did not finish within 5 ms/);
    expect(r.debug.onShaderError).toBeNull();
    expect(r.debug.checkShaderErrors).toBe(false);
  });

  // Why: a scene with nothing drawable (the city not loaded yet), or a
  // material three has no program for, is not a failure.
  it('treats a scene without programs as none failed', async () => {
    const { r, scene } = fakeRenderer((self) => program(() => self, 'a'));
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
    r.compileAsync = () => Promise.resolve(undefined);
    withMeshes(scene, 1);
    await expect(compileAndCheckPrograms(r, scene, camera)).resolves.toBeNull();
  });
});

describe('firstUnlinkedProgram', () => {
  // Why: a caller that compiled programs its own way (the demo's globe
  // switch, a frame at a time) must read a failed link the same way the
  // switch does: from the diagnostics of the program each material uses
  // now, forced with the check on, and the debug settings left as found.
  it('names the first unlinked current program of the given materials', () => {
    const { r } = fakeRenderer((self) => program(() => self, 'unused'));
    const good = new THREE.MeshBasicMaterial();
    const bad = new THREE.MeshBasicMaterial();
    r.current.set(
      good,
      program(() => r, 'ok')
    );
    r.current.set(
      bad,
      program(() => r, 'globe sky', 'too many varyings')
    );
    const failure = firstUnlinkedProgram(r, [good, bad]);
    expect(failure).toContain('globe sky');
    expect(failure).toContain('too many varyings');
    expect(r.debug.checkShaderErrors).toBe(false);
    expect(r.debug.onShaderError).toBeNull();
  });

  it('is null when every program linked or a material has none', () => {
    const { r } = fakeRenderer((self) => program(() => self, 'unused'));
    const linked = new THREE.MeshBasicMaterial();
    r.current.set(
      linked,
      program(() => r, 'ok')
    );
    expect(
      firstUnlinkedProgram(r, [linked, new THREE.MeshBasicMaterial()])
    ).toBeNull();
  });
});
