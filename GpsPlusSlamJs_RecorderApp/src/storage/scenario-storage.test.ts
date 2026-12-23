/**
 * Scenario Storage Tests
 *
 * Covers the recorder-owned scenario directory layer built on top of the
 * framework's generic OPFS primitives.
 *
 * Why these tests matter:
 * - They pin the exact `scenarios/{name}/recording-{ts}/{actions,images}` OPFS
 *   layout the recorder depends on. A regression here silently breaks every
 *   recorder ZIP export, which resolves sessions by that path.
 * - They prove the recorder can reproduce the scenario behaviour on top of the
 *   framework's *generic* OPFS primitives, so the framework never needs to know
 *   about scenarios.
 * - They guard the cross-store invariant (module-level scenario state, not
 *   per-backend-instance) so a selection made during setup survives into a new
 *   recording store.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  initStorage,
  startSession,
  setCurrentScenario,
  ensureScenarioDirectory,
  getScenarioDirectoryHandle,
  getCurrentScenarioHandle,
  clearRefPointsCacheForAllScenarios,
  resetForNewSession,
  resetScenarioStorage,
  ScenarioWrappingStorageBackend,
} from './scenario-storage';
import type { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { installOPFSMocks } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';

/** Navigate the mock OPFS tree, asserting each segment exists. */
async function resolvePath(
  root: MockOPFSDirectoryHandle,
  ...segments: string[]
): Promise<FileSystemDirectoryHandle> {
  let handle: FileSystemDirectoryHandle = root;
  for (const segment of segments) {
    handle = await handle.getDirectoryHandle(segment);
  }
  return handle;
}

describe('scenario-storage — error handling before init', () => {
  beforeEach(() => {
    resetScenarioStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('startSession throws when storage not initialized', async () => {
    await expect(startSession('TestScenario')).rejects.toThrow(
      /not initialized/i
    );
  });

  it('setCurrentScenario returns null when storage not initialized', async () => {
    expect(await setCurrentScenario('TestScenario')).toBeNull();
  });

  it('getCurrentScenarioHandle returns null initially', () => {
    expect(getCurrentScenarioHandle()).toBeNull();
  });

  it('clearRefPointsCacheForAllScenarios throws when storage not initialized', async () => {
    await expect(clearRefPointsCacheForAllScenarios()).rejects.toThrow(
      /OPFS scenarios directory is unavailable/i
    );
  });

  it('initStorage throws a descriptive error when OPFS is unavailable', async () => {
    vi.stubGlobal('navigator', { storage: undefined });
    await expect(initStorage()).rejects.toThrow(/OPFS.*not supported/i);
  });
});

describe('scenario-storage — with OPFS mocks', () => {
  let opfsRoot: MockOPFSDirectoryHandle;
  let cleanup: () => void;

  beforeEach(() => {
    resetScenarioStorage();
    const mocks = installOPFSMocks();
    opfsRoot = mocks.root;
    cleanup = mocks.cleanup;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('initStorage returns an empty list for a fresh store', async () => {
    expect(await initStorage()).toHaveLength(0);
  });

  it('initStorage discovers existing scenario folders', async () => {
    await initStorage();
    await startSession('Scenario1');
    resetScenarioStorage();

    const scenarios = await initStorage();
    expect(scenarios).toContain('Scenario1');
  });

  it('startSession creates the scenarios/{name}/recording-{ts}/ layout', async () => {
    await initStorage();
    const result = await startSession('NewScenario');

    expect(result.scenarioPath).toBe('NewScenario');
    expect(result.sessionPath).toMatch(/^recording-/);

    // The session dir and its actions/images children must exist under
    // scenarios/{name}/ — the path ZIP export later resolves.
    await expect(
      resolvePath(
        opfsRoot,
        'gps-plus-slam',
        'scenarios',
        'NewScenario',
        result.sessionPath,
        'actions'
      )
    ).resolves.toBeDefined();
    await expect(
      resolvePath(
        opfsRoot,
        'gps-plus-slam',
        'scenarios',
        'NewScenario',
        result.sessionPath,
        'images'
      )
    ).resolves.toBeDefined();
  });

  it('getCurrentScenarioHandle returns the scenario after a session starts', async () => {
    await initStorage();
    await startSession('MyScenario');

    const handle = getCurrentScenarioHandle();
    expect(handle).not.toBeNull();
    expect(handle?.name).toBe('MyScenario');
  });

  it('setCurrentScenario returns a handle for an existing scenario', async () => {
    await initStorage();
    await startSession('MyScenario');
    resetForNewSession();

    const handle = await setCurrentScenario('MyScenario');
    expect(handle).not.toBeNull();
    expect(handle?.name).toBe('MyScenario');
  });

  it('setCurrentScenario returns null for a non-existent scenario', async () => {
    await initStorage();
    expect(await setCurrentScenario('NopeScenario')).toBeNull();
  });

  it('ensureScenarioDirectory creates a scenario directory on demand', async () => {
    await initStorage();
    const handle = await ensureScenarioDirectory('RecoveredScenario');
    expect(handle).not.toBeNull();
    expect(handle?.name).toBe('RecoveredScenario');

    // Now discoverable by a fresh init.
    resetScenarioStorage();
    expect(await initStorage()).toContain('RecoveredScenario');
  });

  describe('clearRefPointsCacheForAllScenarios', () => {
    beforeEach(async () => {
      await initStorage();
    });

    it('reports zero scenarios when none exist', async () => {
      const result = await clearRefPointsCacheForAllScenarios();
      expect(result.scenariosScanned).toBe(0);
      expect(result.scenariosCleared).toBe(0);
      expect(result.errors).toEqual([]);
    });

    it('does not surface a scenario without a refPoints/ cache as an error', async () => {
      await startSession('NoCacheScenario');
      const result = await clearRefPointsCacheForAllScenarios();
      expect(result.scenariosScanned).toBe(1);
      // Note: the OPFS mock's removeEntry resolves even for a missing entry, so
      // the production NotFoundError "skip, don't count" branch can't be
      // exercised here — the load-bearing claim of this test is that a missing
      // cache never lands in `errors`.
      expect(result.errors).toEqual([]);
    });

    it('removes an existing refPoints/ cache and counts it cleared', async () => {
      await startSession('CachedScenario');
      const scenarioHandle = getCurrentScenarioHandle()!;
      await scenarioHandle.getDirectoryHandle('refPoints', { create: true });

      const result = await clearRefPointsCacheForAllScenarios();
      expect(result.scenariosScanned).toBe(1);
      expect(result.scenariosCleared).toBe(1);
      expect(result.errors).toEqual([]);

      // Cache is gone.
      await expect(
        scenarioHandle.getDirectoryHandle('refPoints')
      ).rejects.toThrow();
    });
  });
});

describe('ScenarioWrappingStorageBackend', () => {
  let opfsRoot: MockOPFSDirectoryHandle;
  let cleanup: () => void;

  beforeEach(async () => {
    resetScenarioStorage();
    const mocks = installOPFSMocks();
    opfsRoot = mocks.root;
    cleanup = mocks.cleanup;
    await initStorage();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('createSession nests the session under scenarios/{contextTag}/ at the given timestamp', async () => {
    const backend = new ScenarioWrappingStorageBackend();
    const timestamp = new Date(Date.UTC(2025, 1, 28, 14, 30, 11));

    const { sessionName } = await backend.createSession(timestamp, 'BackendSc');

    expect(sessionName).toBe('recording-2025-02-28_14-30-11utc');
    await expect(
      resolvePath(
        opfsRoot,
        'gps-plus-slam',
        'scenarios',
        'BackendSc',
        sessionName
      )
    ).resolves.toBeDefined();
  });

  it('drops the previous scenario handle when a FLAT session follows a scenario session', async () => {
    // Why this test matters: it pins the OBSERVABLE contract — after a flat
    // session, getCurrentScenarioHandle() must answer null. (The accessor's
    // empty-name guard already delivered that; the flat branch now also nulls
    // the retained handle reference so module state stays coherent instead of
    // merely masked.)
    const backend = new ScenarioWrappingStorageBackend();
    await backend.createSession(
      new Date(Date.UTC(2025, 1, 28, 14, 30, 11)),
      'StaleSc'
    );
    expect(getCurrentScenarioHandle()?.name).toBe('StaleSc');

    await backend.createSession(new Date(Date.UTC(2025, 1, 28, 14, 30, 12))); // flat
    expect(getCurrentScenarioHandle()).toBeNull();
  });

  it('round-trips action / frame / metadata writes into the scenario session', async () => {
    const backend = new ScenarioWrappingStorageBackend();
    const timestamp = new Date(Date.UTC(2025, 0, 2, 3, 4, 5));
    const { sessionName } = await backend.createSession(timestamp, 'RoundTrip');

    await backend.writeAction({ type: 'gpsData/recordGpsEvent' }, 1);
    await backend.writeFrame(new Blob(['img'], { type: 'image/jpeg' }), 1);
    await backend.writeSessionMetadata({
      version: 1,
      startedAt: timestamp.toISOString(),
      endedAt: timestamp.toISOString(),
      contextTag: 'RoundTrip',
      actionCount: 1,
      frameCount: 1,
      userAgent: 'test',
    });

    const sessionHandle = await resolvePath(
      opfsRoot,
      'gps-plus-slam',
      'scenarios',
      'RoundTrip',
      sessionName
    );
    await expect(
      sessionHandle.getFileHandle('session.json')
    ).resolves.toBeDefined();
    const actionsHandle = await sessionHandle.getDirectoryHandle('actions');
    await expect(
      actionsHandle.getFileHandle('000001.json')
    ).resolves.toBeDefined();
    const imagesHandle = await sessionHandle.getDirectoryHandle('images');
    await expect(
      imagesHandle.getFileHandle('frame-000001.jpg')
    ).resolves.toBeDefined();
  });

  // Why: the size warning counts what this reports. A failed write put
  // nothing in the recording, and a listener that throws must not turn a
  // written file into a reported write failure.
  it('reports the bytes of a written file, none for a failed one, and outlives a throwing listener', async () => {
    const heard: number[] = [];
    const backend = new ScenarioWrappingStorageBackend({
      onBytesWritten: (bytes) => {
        heard.push(bytes);
        throw new Error('listener');
      },
    });
    // No session yet: the write is refused.
    await expect(backend.writeFrame(new Blob(['abc']), 1)).rejects.toThrow();
    expect(heard).toEqual([]);

    await backend.createSession(new Date(0), 'Sized');
    await expect(
      backend.writeFrame(new Blob(['abc']), 1)
    ).resolves.toBeUndefined();
    expect(heard).toEqual([3]);
  });

  it('listSessions returns the sessions recorded under the current scenario', async () => {
    const backend = new ScenarioWrappingStorageBackend();
    const a = await backend.createSession(
      new Date(Date.UTC(2025, 0, 1, 0, 0, 0)),
      'ListSc'
    );
    const b = await backend.createSession(
      new Date(Date.UTC(2025, 0, 1, 0, 0, 1)),
      'ListSc'
    );

    const sessions = await backend.listSessions();
    expect(sessions).toContain(a.sessionName);
    expect(sessions).toContain(b.sessionName);
  });
});

describe('scenario-storage — getScenarioDirectoryHandle (side-effect-free)', () => {
  let opfsRoot: MockOPFSDirectoryHandle;
  let cleanup: () => void;

  beforeEach(async () => {
    resetScenarioStorage();
    const mocks = installOPFSMocks();
    opfsRoot = mocks.root;
    cleanup = mocks.cleanup;
    await initStorage();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  /**
   * Why this test matters:
   * The eager ref-point indexing pass writes into MANY scenario directories
   * while the user's selected scenario must stay current. setCurrentScenario /
   * ensureScenarioDirectory repoint the module-level current-scenario state as
   * a side effect; this accessor must not.
   */
  it('creates and returns a scenario dir without repointing the current scenario', async () => {
    const currentHandle = await ensureScenarioDirectory('Current');
    expect(getCurrentScenarioHandle()).toBe(currentHandle);

    const other = await getScenarioDirectoryHandle('Other', { create: true });

    expect(other).not.toBeNull();
    await expect(
      resolvePath(opfsRoot, 'gps-plus-slam', 'scenarios', 'Other')
    ).resolves.toBeDefined();
    // Current scenario is untouched.
    expect(getCurrentScenarioHandle()).toBe(currentHandle);
  });

  it('returns null for a missing scenario when create is not requested', async () => {
    expect(await getScenarioDirectoryHandle('DoesNotExist')).toBeNull();
  });

  /**
   * Why this test matters:
   * The documented contract maps ONLY "missing scenario without create" (and
   * uninitialized storage) to null. A catch-all null used to swallow real
   * storage failures (QuotaExceededError etc.) too — the eager indexing pass
   * then skipped the scenario and reported SUCCESS with fewer points written.
   * Unexpected errors must propagate so folder-manager's error channel
   * surfaces them to the user.
   */
  it('rethrows unexpected storage failures instead of masking them as null', async () => {
    const scenRoot = await resolvePath(opfsRoot, 'gps-plus-slam', 'scenarios');
    vi.spyOn(scenRoot, 'getDirectoryHandle').mockRejectedValueOnce(
      new DOMException('quota exceeded', 'QuotaExceededError')
    );

    await expect(
      getScenarioDirectoryHandle('Any', { create: true })
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });
  });

  /**
   * Why this test matters:
   * A FILE occupying a scenario name makes getDirectoryHandle reject with
   * TypeMismatchError — that scenario is genuinely unusable, and pretending
   * it "does not exist" (null) would silently drop its indexed points. The
   * loud failure is deliberate: unknown probe outcomes rethrow rather than
   * mislabelling the error as "does not exist".
   */
  it('rethrows TypeMismatchError when a file occupies the scenario name', async () => {
    const scenRoot = await resolvePath(opfsRoot, 'gps-plus-slam', 'scenarios');
    await scenRoot.getFileHandle('Collide', { create: true });

    await expect(
      getScenarioDirectoryHandle('Collide', { create: true })
    ).rejects.toMatchObject({ name: 'TypeMismatchError' });
  });

  it('returns null when storage is not initialized', async () => {
    resetScenarioStorage();
    vi.stubGlobal('navigator', { storage: undefined });
    expect(
      await getScenarioDirectoryHandle('Any', { create: true })
    ).toBeNull();
  });
});
