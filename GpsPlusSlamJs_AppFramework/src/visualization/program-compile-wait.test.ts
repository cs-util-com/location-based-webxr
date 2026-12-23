/**
 * Why these tests matter: three's own `compileAsync` polls its programs
 * from a timer with no guard. A context lost and restored between two
 * checks makes it throw there, outside any catch, and never settle; a
 * context that stays lost makes it resolve as if the compile had worked,
 * since a lost context must answer every completion query with true
 * (KHR_parallel_shader_compile). The shared wait must settle in each case
 * and call a loss a failure.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  compileAndCheckPrograms,
  compileWatchingContext,
} from './program-compile-check.js';

/**
 * A renderer with three 0.185.1's compile state: a properties table that a
 * restore replaces and a dispose empties, and programs that report ready
 * while the context is lost, as the extension demands.
 */
function lossyRenderer({ parallel = true, count = 1 } = {}) {
  const canvas = new EventTarget();
  const added = vi.spyOn(canvas, 'addEventListener');
  const removed = vi.spyOn(canvas, 'removeEventListener');
  const control = { ready: false, lost: false };
  let table = new WeakMap<object, { currentProgram?: unknown }>();
  const properties = {
    get(m: unknown) {
      const key = m as object;
      const entry = table.get(key) ?? {};
      table.set(key, entry);
      return entry;
    },
  };
  const isReady = vi.fn(() => control.lost || control.ready);
  const scene = new THREE.Scene();
  const materials = Array.from({ length: count }, () => {
    const material = new THREE.MeshBasicMaterial();
    material.addEventListener('dispose', () => table.delete(material));
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
    return material;
  });
  const compile = vi.fn(() => {
    for (const m of materials) {
      properties.get(m).currentProgram = {
        name: 'lit',
        diagnostics: { runnable: true, programLog: '' },
        getUniforms: () => ({}),
        isReady,
      };
    }
    return new Set<THREE.Material>(materials);
  });
  /** three's own wait, line for line: a poll in a timer with no guard. */
  const compileAsync = () => {
    const waiting = compile();
    return new Promise<void>((resolve) => {
      const check = () => {
        waiting.forEach((m) => {
          const { currentProgram } = properties.get(m) as {
            currentProgram: { isReady(): boolean };
          };
          if (currentProgram.isReady()) waiting.delete(m);
        });
        if (waiting.size === 0) resolve();
        else setTimeout(check, 10);
      };
      if (parallel) check();
      else setTimeout(check, 10);
    });
  };
  return {
    renderer: {
      debug: { checkShaderErrors: false, onShaderError: null },
      properties,
      compile,
      compileAsync,
      domElement: canvas,
      extensions: {
        has: (name: string) =>
          parallel && name === 'KHR_parallel_shader_compile',
      },
      getContext: () => ({ isContextLost: () => control.lost }),
    },
    scene,
    materials,
    control,
    isReady,
    compile,
    listeners: () => added.mock.calls.length - removed.mock.calls.length,
    /** The context goes; its event comes later, as a task of its own. */
    loseSilently: () => {
      control.lost = true;
    },
    lose: () => {
      control.lost = true;
      canvas.dispatchEvent(new Event('webglcontextlost'));
    },
    restore: () => {
      control.lost = false;
      table = new WeakMap();
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    },
  };
}

const camera = new THREE.PerspectiveCamera();

/** Starts the wait; `outcome()` is what it settled with so far. */
function start(gpu: ReturnType<typeof lossyRenderer>) {
  let outcome = 'pending';
  compileWatchingContext(gpu.renderer, gpu.scene, camera).then(
    () => (outcome = 'ready'),
    (e: unknown) => (outcome = (e as Error).message)
  );
  return () => outcome;
}

describe('compileWatchingContext', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Why: the plain case; every program is waited for, and nothing is left
  // behind (a listener per compile would pile up on the page's canvas).
  it('resolves once every program is ready and leaves nothing behind', async () => {
    const gpu = lossyRenderer({ count: 2 });
    const outcome = start(gpu);
    await vi.advanceTimersByTimeAsync(50);
    expect(outcome()).toBe('pending');
    gpu.control.ready = true;
    await vi.advanceTimersByTimeAsync(10);
    expect(outcome()).toBe('ready');
    expect(gpu.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  // Why: at a loss every program turns "ready", so a wait that trusts
  // `isReady()` reports success for programs that no longer exist.
  it('reports a loss although every program then says ready', async () => {
    for (const lostAtMs of [0, 5, 10, 25]) {
      const gpu = lossyRenderer();
      const outcome = start(gpu);
      await vi.advanceTimersByTimeAsync(lostAtMs);
      gpu.lose();
      await vi.advanceTimersByTimeAsync(10);
      expect(outcome(), `lost at ${lostAtMs} ms`).toMatch(/context was lost/);
      expect(gpu.listeners()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  // Why: the browser queues `webglcontextlost` as a task; a check can run
  // after the loss and before the event, and must not read it as success.
  it('reports a loss whose event has not come yet', async () => {
    const gpu = lossyRenderer();
    const outcome = start(gpu);
    gpu.loseSilently();
    await vi.advanceTimersByTimeAsync(10);
    expect(outcome()).toMatch(/context was lost/);
  });

  // Why: after a restore the context is fine again and the table is empty:
  // three's poll reads `undefined.isReady()` there. A throw in a timer
  // would fail this test as an uncaught error.
  it('settles with a failure when lost and restored between two checks', async () => {
    for (const parallel of [true, false]) {
      for (const lostAtMs of [0, 5, 25]) {
        const gpu = lossyRenderer({ parallel });
        gpu.control.ready = !parallel;
        const outcome = start(gpu);
        if (parallel) await vi.advanceTimersByTimeAsync(lostAtMs);
        gpu.lose();
        gpu.restore();
        await vi.advanceTimersByTimeAsync(10);
        expect(outcome(), `${parallel} ${lostAtMs}`).toMatch(
          /context was lost/
        );
        expect(vi.getTimerCount()).toBe(0);
      }
    }
  });

  // Why: a context lost before the call fires no event any more, and a
  // compile in it cannot even create a shader.
  it('fails at once in a context that is already lost', async () => {
    for (const parallel of [true, false]) {
      const gpu = lossyRenderer({ parallel });
      gpu.loseSilently();
      const outcome = start(gpu);
      await vi.advanceTimersByTimeAsync(0);
      expect(outcome()).toMatch(/context was lost/);
      expect(gpu.compile).not.toHaveBeenCalled();
      expect(gpu.isReady).not.toHaveBeenCalled();
      expect(gpu.listeners()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  // Why: without the extension `isReady()` is true from the start, so a
  // check at once would settle before the driver had any time to compile;
  // with it the answer is real and a cached program needs no wait.
  it('checks at once with the extension, after one step without', async () => {
    const withIt = lossyRenderer({ parallel: true });
    withIt.control.ready = true;
    const at = start(withIt);
    await vi.advanceTimersByTimeAsync(0);
    expect(at()).toBe('ready');

    const without = lossyRenderer({ parallel: false });
    without.control.ready = true;
    const later = start(without);
    await vi.advanceTimersByTimeAsync(9);
    expect(without.isReady).not.toHaveBeenCalled();
    expect(later()).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(later()).toBe('ready');
  });

  // Why: a material disposed under the wait has no program; reading it
  // unguarded is the same throw in a timer.
  it('fails when a program is gone', async () => {
    const gpu = lossyRenderer();
    const outcome = start(gpu);
    gpu.materials[0]?.dispose();
    await vi.advanceTimersByTimeAsync(10);
    expect(outcome()).toMatch(/program is gone/);
    expect(gpu.listeners()).toBe(0);
  });

  // Why: a compile that throws is a failure of the wait, never a throw
  // into the caller, and leaves no listener.
  it('rejects when the compile throws', async () => {
    const gpu = lossyRenderer();
    gpu.compile.mockImplementation(() => {
      throw new Error('no shader');
    });
    const outcome = start(gpu);
    await vi.advanceTimersByTimeAsync(0);
    expect(outcome()).toBe('no shader');
    expect(gpu.listeners()).toBe(0);
  });
});

describe('compileAndCheckPrograms, when the context is lost', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Starts the check on a plain renderer; `verdict()` is `pending` so far. */
  function check(gpu: ReturnType<typeof lossyRenderer>) {
    let verdict: string | null = 'pending';
    void compileAndCheckPrograms(gpu.renderer, gpu.scene, camera).then(
      (v) => (verdict = v)
    );
    return () => verdict;
  }

  // Why: a caller holds the page's frames over this check (the map demo's
  // shadow switch). three's own wait throws in a timer after a loss and a
  // restore and never settles, so the picture stood still until the 15 s
  // timeout. The loss is swept from the start to just before that timeout.
  it('fails within one poll step of a loss and a restore', async () => {
    const sweep = [
      ...[0, 5, 10, 25, 1000, 14_980].map((ms) => ({ ms, parallel: true })),
      // Without the extension the wait ends at its first check, at 10 ms.
      ...[0, 5, 9].map((ms) => ({ ms, parallel: false })),
    ];
    for (const { ms, parallel } of sweep) {
      const at = `lost at ${ms} ms, parallel ${parallel}`;
      const gpu = lossyRenderer({ parallel });
      gpu.control.ready = !parallel;
      const verdict = check(gpu);
      await vi.advanceTimersByTimeAsync(ms);
      expect(verdict(), at).toBe('pending');
      gpu.lose();
      gpu.restore();
      await vi.advanceTimersByTimeAsync(10);
      expect(verdict(), at).toMatch(/context was lost/);
      expect(gpu.renderer.debug.checkShaderErrors, at).toBe(false);
      expect(gpu.renderer.debug.onShaderError, at).toBeNull();
      expect(gpu.listeners(), at).toBe(0);
      expect(vi.getTimerCount(), at).toBe(0);
    }
  });

  // Why: while the context stays lost every program says it is ready, so
  // three's own wait ends as a success and the switch would report a tier
  // whose programs do not exist.
  it('fails when the context stays lost', async () => {
    for (const ms of [0, 5, 10, 25]) {
      const gpu = lossyRenderer();
      const verdict = check(gpu);
      await vi.advanceTimersByTimeAsync(ms);
      gpu.lose();
      await vi.advanceTimersByTimeAsync(10);
      expect(verdict(), `lost at ${ms} ms`).toMatch(/context was lost/);
    }
  });
});
