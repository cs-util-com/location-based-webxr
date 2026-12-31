/**
 * Folder Manager Tests
 *
 * Tests for the folder-manager module.
 *
 * Tests the factory function `createFolderManager(deps)` which encapsulates:
 * - handleOpenFolder: folder picker + ref point import + scenario discovery
 * - handleChooseSaveLocation: save file picker
 * - handleScenarioChange: scenario dropdown change handler
 * - cachedOpfsScenarios: OPFS scenario cache
 * - currentScenarioName: current scenario name state
 *
 * What the start screen shows of it is asserted on the store's `startScreen`
 * slice (its real reducer), so no jsdom environment is required.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createFolderManager,
  type FolderManagerDeps,
  type FolderManager,
} from './folder-manager';
import {
  listScenariosFromFolder,
  extractScenarioNamesFromZips,
} from './recording-discovery';
import type { RecorderStore } from '../state/recorder-store';
import { refPointsReducer } from '../state/ref-points-slice';
import {
  initialStartScreenState,
  permissionsRead,
  scenarioAdded,
  selectStartScreen,
  startScreenReducer,
  type StartScreenState,
} from '../state/start-screen-slice';

// --- Mock all direct dependencies ---

vi.mock('./external-file-storage', () => ({
  isExternalStorageSupported: vi.fn(() => true),
  selectReadFolder: vi.fn(),
  selectSaveFile: vi.fn(),
  getReadFolderHandle: vi.fn(),
}));

// The folder/zip scan. Defaults are (re)installed in beforeEach, individual tests override with vi.mocked(...).
vi.mock('./recording-discovery', () => ({
  listScenariosFromFolder: vi.fn(),
  extractScenarioNamesFromZips: vi.fn(),
}));

vi.mock('./scenario-storage', () => ({
  setCurrentScenario: vi.fn(),
  ensureScenarioDirectory: vi.fn(),
  getScenarioDirectoryHandle: vi.fn(),
}));

vi.mock('../storage/ref-point-loader', () => ({
  loadAllRefPoints: vi.fn(() => []),
  flattenRefPointsToMarks: vi.fn(() => []),
  averageGpsPerRefPoint: vi.fn(() => []),
  writeRefPointDefinition: vi.fn(),
}));

vi.mock('../storage/ref-point-recovery', () => ({
  indexRefPointDefinitionsFromFolder: vi.fn(() =>
    Promise.resolve({
      definitionsByScenario: new Map(),
      zipFilesScanned: 0,
      errors: [],
    })
  ),
}));

vi.mock('../storage/ref-point-merge', () => ({
  // Passthrough spy: the merge algorithm has its own unit/property tests
  // (ref-point-merge.test.ts). Here we only pin that loadAndDisplayRefPoints
  // routes the loaded definitions THROUGH the merge and consumes its result.
  mergeSiblingRefPoints: vi.fn((defs: unknown) => defs),
}));

vi.mock('gps-plus-slam-app-framework/geo/h3-proximity', () => ({
  // Defaults: every id counts as H3, cells match only on equality. Individual
  // tests override h3CellsMatch to simulate gridDisk neighbor overlap.
  isH3Index: vi.fn(() => true),
  h3CellsMatch: vi.fn((a: string, b: string) => a === b),
}));

vi.mock('gps-plus-slam-app-framework/utils/logger', () => ({
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}));

// Now import mocked modules for assertion
import {
  isExternalStorageSupported,
  selectReadFolder,
  selectSaveFile,
  getReadFolderHandle,
} from './external-file-storage';
import {
  setCurrentScenario,
  ensureScenarioDirectory,
  getScenarioDirectoryHandle,
} from './scenario-storage';
import { indexRefPointDefinitionsFromFolder } from '../storage/ref-point-recovery';
import {
  loadAllRefPoints,
  flattenRefPointsToMarks,
  averageGpsPerRefPoint,
  writeRefPointDefinition,
  type RefPointDefinition,
} from '../storage/ref-point-loader';
import { h3CellsMatch } from 'gps-plus-slam-app-framework/geo/h3-proximity';

// ============================================================================
// Helpers
// ============================================================================

const mockFolderHandle = {
  kind: 'directory',
  name: 'TestFolder',
} as unknown as FileSystemDirectoryHandle;

/**
 * Creates a minimal mock RecorderStore that handles scenario/setCurrentScenarioName
 * and the start screen's actions, backing them with a simple in-memory state.
 */
function createMockStore(): RecorderStore {
  const state = {
    recording: {
      isRecording: false,
      sessionMetadata: null,
      actionCount: 0,
      failedWriteCount: 0,
    },
    scenario: {
      currentScenarioName: '',
    },
    refPoints: refPointsReducer(undefined, { type: 'x' }),
    gpsData: null,
    startScreen: initialStartScreenState,
  };
  return {
    getState: () => state,
    dispatch: vi.fn((action: { type: string; payload?: unknown }) => {
      if (action.type === 'scenario/setCurrentScenarioName') {
        state.scenario.currentScenarioName = action.payload as string;
      }
      state.refPoints = refPointsReducer(state.refPoints, action);
      state.startScreen = startScreenReducer(state.startScreen, action);
    }),
    subscribe: () => () => {},
  } as unknown as RecorderStore;
}

function createDefaultDeps(
  overrides: Partial<FolderManagerDeps> = {}
): FolderManagerDeps {
  const mockStore = overrides.getStore?.() ?? createMockStore();
  return {
    getStore: () => mockStore,
    showError: vi.fn(),
    updateStatus: vi.fn(),
    readRecordings: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

function createFolderManagerWithDefaults(
  overrides: Partial<FolderManagerDeps> = {}
): {
  manager: FolderManager;
  deps: FolderManagerDeps;
  store: RecorderStore;
  start: () => StartScreenState;
} {
  const deps = createDefaultDeps(overrides);
  const manager = createFolderManager(deps);
  const store = deps.getStore();
  return {
    manager,
    deps,
    store,
    start: () => selectStartScreen(store.getState()),
  };
}

// ============================================================================
// Tests
// ============================================================================

describe('createFolderManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset mockReturnValue for isExternalStorageSupported
    // (vi.clearAllMocks does NOT reset mockReturnValue/mockResolvedValue)
    vi.mocked(isExternalStorageSupported).mockReturnValue(true);

    // Empty-folder defaults for the scan, for the same reason: a scan that
    // resolved to `undefined` would blow up in the Promise.all destructuring
    // of every test that does not care about scenario discovery.
    vi.mocked(listScenariosFromFolder).mockResolvedValue([]);
    vi.mocked(extractScenarioNamesFromZips).mockResolvedValue([]);
    vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue({
      definitionsByScenario: new Map(),
      zipFilesScanned: 0,
      errors: [],
    });
  });

  // ========================================================================
  // State management
  // ========================================================================

  describe('scenario name state', () => {
    it('should initialize currentScenarioName as empty string', () => {
      // Why: Default state must be empty so handleStartRecording knows no scenario was selected
      const { manager } = createFolderManagerWithDefaults();
      expect(manager.getCurrentScenarioName()).toBe('');
    });

    it('should update currentScenarioName via setter', () => {
      // Why: Scenario dropdown changes must be reflected in state
      const { manager } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Paris');
      expect(manager.getCurrentScenarioName()).toBe('Paris');
    });

    it('should persist the last selected scenario name', () => {
      // Why: Multiple changes should always reflect the most recent selection
      const { manager } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('A');
      manager.setCurrentScenarioName('B');
      expect(manager.getCurrentScenarioName()).toBe('B');
    });
  });

  describe('OPFS scenario cache', () => {
    it('should initialize cachedOpfsScenarios as empty array', () => {
      // Why: Default state must be empty before OPFS is initialized
      const { manager } = createFolderManagerWithDefaults();
      expect(manager.getCachedOpfsScenarios()).toEqual([]);
    });

    it('should update cachedOpfsScenarios via setter', () => {
      // Why: OPFS initialization provides scenario names that must be cached
      const { manager } = createFolderManagerWithDefaults();
      manager.setCachedOpfsScenarios(['Paris', 'Berlin']);
      expect(manager.getCachedOpfsScenarios()).toEqual(['Paris', 'Berlin']);
    });
  });

  describe('reset', () => {
    it('should reset all state to defaults', () => {
      // Why: Test isolation requires full state reset between tests
      const { manager } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Paris');
      manager.setCachedOpfsScenarios(['Berlin']);
      manager.reset();
      expect(manager.getCurrentScenarioName()).toBe('');
      expect(manager.getCachedOpfsScenarios()).toEqual([]);
    });
  });

  // ========================================================================
  // handleOpenFolder
  // ========================================================================

  describe('handleOpenFolder', () => {
    beforeEach(() => {
      vi.mocked(selectReadFolder).mockResolvedValue({
        success: true,
        folderName: 'TestFolder',
      } as never);
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);
    });

    it('should return early when external storage is not supported', async () => {
      // Why: Must guard against missing File System Access API
      vi.mocked(isExternalStorageSupported).mockReturnValue(false);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(start().older.folder).toMatchObject({
        status: 'failed',
        reason: 'This browser cannot open folders.',
      });
      expect(selectReadFolder).not.toHaveBeenCalled();
      expect(isExternalStorageSupported).toHaveBeenCalledWith('folder');
    });

    it('hands the folder to the reader of its recordings', async () => {
      // Why: the list to replay from and the map both show what the reader
      // finds, on a phone with AR as well as on a computer.
      const { manager, deps } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(deps.readRecordings).toHaveBeenCalledExactlyOnceWith(
        mockFolderHandle
      );
    });

    it('only reads the recordings where recording is not possible', async () => {
      // Why: a computer without AR only replays; writing reference points of
      // a folder into its browser storage would serve no recording there.
      const { manager, deps, store } = createFolderManagerWithDefaults();
      const no = { supported: false, granted: null };
      const yes = { supported: true, granted: true };
      store.dispatch(
        permissionsRead({
          webxr: no,
          camera: yes,
          geolocation: yes,
          orientation: yes,
          fileSystem: yes,
          allMandatoryReady: false,
        })
      );

      await manager.handleOpenFolder();

      expect(deps.readRecordings).toHaveBeenCalledWith(mockFolderHandle);
      expect(listScenariosFromFolder).not.toHaveBeenCalled();
      expect(indexRefPointDefinitionsFromFolder).not.toHaveBeenCalled();
    });

    it('should return early when user cancels folder picker', async () => {
      // Why: User cancellation is not an error — no side effects expected
      vi.mocked(selectReadFolder).mockResolvedValue({
        success: false,
        reason: 'cancelled',
      } as never);
      const { manager, deps, start } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(deps.showError).not.toHaveBeenCalled();
      expect(start()).toEqual(initialStartScreenState);
    });

    it('should show error when folder picker fails', async () => {
      // Why: Non-cancellation failures should inform the user
      vi.mocked(selectReadFolder).mockResolvedValue({
        success: false,
        reason: 'error',
        error: 'Access denied',
      } as never);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(start().older.folder).toMatchObject({
        status: 'failed',
        reason: 'Access denied',
      });
    });

    it('should show error when folder handle is not available', async () => {
      // Why: Edge case where selectReadFolder succeeds but getReadFolderHandle returns null
      vi.mocked(getReadFolderHandle).mockReturnValue(null);
      const { manager, deps, start } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(start().older.folder).toMatchObject({
        status: 'failed',
        reason: 'It could not be opened.',
      });
      expect(deps.readRecordings).not.toHaveBeenCalled();
    });

    it('should call listScenariosFromFolder with the folder handle', async () => {
      // Why: Must scan for scenario subdirectories
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(listScenariosFromFolder).toHaveBeenCalledWith(mockFolderHandle);
    });

    it('should call extractScenarioNamesFromZips', async () => {
      // Why: Top-level ZIPs with scenario prefixes must also contribute
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(extractScenarioNamesFromZips).toHaveBeenCalledWith(
        mockFolderHandle
      );
    });

    it('should merge OPFS, folder, and zip scenarios — deduplicated and sorted', async () => {
      // Why: Dropdown must show unified, sorted, deduplicated scenario list
      vi.mocked(listScenariosFromFolder).mockResolvedValue(['Paris', 'Munich']);
      vi.mocked(extractScenarioNamesFromZips).mockResolvedValue(['Tokyo']);
      const { manager, start } = createFolderManagerWithDefaults();
      manager.setCachedOpfsScenarios(['Paris', 'Berlin']);

      await manager.handleOpenFolder();

      expect(start().scenarios).toEqual(['Berlin', 'Munich', 'Paris', 'Tokyo']);
    });

    it('names the folder while it is read', async () => {
      // Why: the reader fills the list and settles the folder; until then the
      // screen must say which folder it is reading.
      vi.mocked(listScenariosFromFolder).mockResolvedValue(['Paris', 'Munich']);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(start().older.folder).toEqual({
        status: 'reading',
        name: 'TestFolder',
        reason: '',
      });
    });

    it('should handle unexpected errors during folder scan', async () => {
      // Why: Must not crash on unexpected exceptions
      vi.mocked(listScenariosFromFolder).mockRejectedValue(
        new Error('Network error')
      );
      const { manager, deps } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      // The recordings of the folder may still be readable, so the folder
      // itself is not marked as failed.
      expect(deps.showError).toHaveBeenCalledWith(
        'The scenarios of this folder could not be read.'
      );
      expect(deps.readRecordings).toHaveBeenCalled();
    });
  });

  // ========================================================================
  // handleChooseSaveLocation
  // ========================================================================

  describe('handleChooseSaveLocation', () => {
    it('should return early when external storage is not supported', async () => {
      // Why: Must guard against missing File System Access API
      vi.mocked(isExternalStorageSupported).mockReturnValue(false);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleChooseSaveLocation();

      expect(start().saveFile).toEqual({
        status: 'failed',
        reason: 'This browser cannot save into a file you choose.',
      });
      expect(selectSaveFile).not.toHaveBeenCalled();
      // Only the save picker: choosing where to save needs no folder.
      expect(isExternalStorageSupported).toHaveBeenCalledWith('save-file');
    });

    it('should return early when user cancels', async () => {
      // Why: User cancellation is not an error
      vi.mocked(selectSaveFile).mockResolvedValue({
        success: false,
        reason: 'cancelled',
      } as never);
      const { manager, deps, start } = createFolderManagerWithDefaults();

      await manager.handleChooseSaveLocation();

      expect(deps.showError).not.toHaveBeenCalled();
      expect(start().saveFile).toEqual({ status: 'cancelled' });
    });

    it('should show error when save picker fails', async () => {
      // Why: Failure should inform the user
      vi.mocked(selectSaveFile).mockResolvedValue({
        success: false,
        reason: 'error',
        error: 'Disk full',
      } as never);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleChooseSaveLocation();

      expect(start().saveFile).toEqual({
        status: 'failed',
        reason: 'Disk full',
      });
    });

    it('names the chosen file on success', async () => {
      // Why: a chosen file is what lets AR open, and the screen names it
      vi.mocked(selectSaveFile).mockResolvedValue({
        success: true,
        fileName: 'recording.zip',
      } as never);
      const { manager, start } = createFolderManagerWithDefaults();

      await manager.handleChooseSaveLocation();

      expect(start().saveFile).toEqual({
        status: 'chosen',
        name: 'recording.zip',
      });
    });
  });

  // ========================================================================
  // handleScenarioChange
  // ========================================================================

  describe('handleScenarioChange', () => {
    it('should update currentScenarioName', async () => {
      // Why: Scenario change must update internal state
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('New Scenario');

      expect(manager.getCurrentScenarioName()).toBe('New Scenario');
    });

    it('should call setCurrentScenario to update storage', async () => {
      // Why: Storage layer must know which scenario is active
      vi.mocked(setCurrentScenario).mockResolvedValue(mockFolderHandle);
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('Paris');

      expect(setCurrentScenario).toHaveBeenCalledWith('Paris');
    });

    it('should load and display ref points when scenario handle is returned', async () => {
      // Why: Changing scenario must load its ref points for the AR view
      vi.mocked(setCurrentScenario).mockResolvedValue(mockFolderHandle);
      const { loadAllRefPoints } = await import('../storage/ref-point-loader');
      vi.mocked(loadAllRefPoints).mockResolvedValue([]);
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('Paris');

      expect(loadAllRefPoints).toHaveBeenCalledWith(mockFolderHandle);
    });

    it('should update status with ref point info', async () => {
      // Why: User needs feedback on what ref points are in this scenario
      vi.mocked(setCurrentScenario).mockResolvedValue(mockFolderHandle);
      const { loadAllRefPoints, flattenRefPointsToMarks } =
        await import('../storage/ref-point-loader');
      vi.mocked(loadAllRefPoints).mockResolvedValue([
        { name: 'pt1', observations: [] },
        { name: 'pt2', observations: [] },
      ] as never);
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([
        { lat: 0, lng: 0, name: 'pt1' },
        { lat: 1, lng: 1, name: 'pt2' },
        { lat: 2, lng: 2, name: 'pt2' },
      ] as never);
      const { manager, deps } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('Paris');

      expect(deps.updateStatus).toHaveBeenCalledWith(
        'Scenario: Paris | 2 ref points (3 observations)'
      );
    });

    it('should show error when scenario handle is null', async () => {
      // Why: Failed scenario load must inform the user
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      vi.mocked(getReadFolderHandle).mockReturnValue(null); // no folder to recover from
      const { manager, deps } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('BadScenario');

      expect(deps.showError).toHaveBeenCalledWith(
        'Failed to load scenario: BadScenario'
      );
    });

    it('should handle errors in scenario loading', async () => {
      // Why: Must not crash on storage errors
      vi.mocked(setCurrentScenario).mockRejectedValue(new Error('OPFS error'));
      const { manager, deps } = createFolderManagerWithDefaults();

      await manager.handleScenarioChange('BrokenScenario');

      expect(deps.showError).toHaveBeenCalledWith(
        'Error loading scenario: BrokenScenario'
      );
    });
  });

  // ========================================================================
  // loadAndDisplayRefPoints
  // ========================================================================

  describe('what is shown belongs to the current scenario', () => {
    const average = (id: string) => ({ id, name: id, lat: 1, lon: 2 });
    const shown = (store: RecorderStore) =>
      store.getState().refPoints.entries.map((entry) => entry.id);
    beforeEach(() => {
      vi.mocked(getReadFolderHandle).mockReturnValue(null);
      vi.mocked(setCurrentScenario).mockResolvedValue(mockFolderHandle);
      vi.mocked(loadAllRefPoints).mockResolvedValue([]);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([
        average('old'),
      ] as never);
    });

    // Why this test matters: the first scenario loads by itself when the page
    // opens. A person who chose or named another one meanwhile would
    // otherwise see its points under their own choice, and record with them.
    it('drops the points of a scenario that is no longer the current one', async () => {
      let read!: (defs: RefPointDefinition[]) => void;
      vi.mocked(loadAllRefPoints).mockImplementationOnce(
        () => new Promise((resolve) => (read = resolve))
      );
      const { manager, deps, store } = createFolderManagerWithDefaults();
      const loading = manager.handleScenarioChange('Paris');
      await vi.waitFor(() => expect(read).toBeDefined());
      manager.setCurrentScenarioName('Pier');
      read([]);
      await loading;
      expect(shown(store)).toEqual([]);
      expect(deps.updateStatus).not.toHaveBeenCalled();
    });

    // Why this test matters: a scenario that cannot be loaded must not keep
    // the points of the one before under its name.
    it('shows no points of the scenario before when a load fails', async () => {
      const { manager, store } = createFolderManagerWithDefaults();
      await manager.handleScenarioChange('Paris');
      expect(shown(store)).toEqual(['old']);
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      await manager.handleScenarioChange('BadScenario');
      expect(shown(store)).toEqual([]);
    });

    // Why this test matters: the default scenario has no directory before its
    // first recording, and neither has a new name. Having nothing saved is
    // the truth about them, not an error.
    it('takes the default scenario and a new one without a directory as empty', async () => {
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      const { manager, deps, store } = createFolderManagerWithDefaults();
      await manager.handleScenarioChange('Default Scenario');
      manager.setCurrentScenarioName('Pier');
      await manager.handleScenarioChange('Pier');
      expect(shown(store)).toEqual([]);
      expect(deps.showError).not.toHaveBeenCalled();
    });

    // Why this test matters: a person may change their mind before the first
    // recording. A name the page still lists must not fail when it is chosen.
    it('takes a new name that was left and is chosen again as empty', async () => {
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      const { manager, deps, store } = createFolderManagerWithDefaults();
      store.dispatch(scenarioAdded('Pier'));
      await manager.handleScenarioChange('Default Scenario');
      await manager.handleScenarioChange('Pier');
      expect(shown(store)).toEqual([]);
      expect(deps.showError).not.toHaveBeenCalled();
    });

    // Why this test matters: a directory that was there when the page opened
    // and cannot be opened now is a failure, also for the current scenario.
    it('reports a current scenario whose directory was there', async () => {
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      const { manager, deps } = createFolderManagerWithDefaults();
      manager.setCachedOpfsScenarios(['Paris']);
      manager.setCurrentScenarioName('Paris');
      await manager.handleScenarioChange('Paris');
      expect(deps.showError).toHaveBeenCalledWith(
        'Failed to load scenario: Paris'
      );
    });
  });

  describe('loadAndDisplayRefPoints', () => {
    it('should load and flatten ref points from a scenario handle', async () => {
      // Why: loadAllRefPoints + flattenRefPointsToMarks are the entry
      // points for sidecar-imported ref points. The result counts must
      // reflect both the number of definitions and the total observation
      // count.
      const { loadAllRefPoints, flattenRefPointsToMarks } =
        await import('../storage/ref-point-loader');
      const mockDefs = [
        { name: 'pt1', observations: [{ lat: 0, lng: 0, name: 'pt1' }] },
      ] as never;
      const mockMarks = [{ lat: 0, lng: 0, name: 'pt1' }] as never;
      vi.mocked(loadAllRefPoints).mockResolvedValue(mockDefs);
      vi.mocked(flattenRefPointsToMarks).mockReturnValue(mockMarks);
      const { manager } = createFolderManagerWithDefaults();

      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(loadAllRefPoints).toHaveBeenCalledWith(mockFolderHandle);
      expect(flattenRefPointsToMarks).toHaveBeenCalledWith(mockDefs);
      expect(result).toEqual({ refPointCount: 1, observationCount: 1 });
    });

    it('routes loaded definitions through the sibling merge and consumes its result (D6a)', async () => {
      // Why: durable neighbor-cell twins and legacy-id duplicates must be
      // collapsed BEFORE display/averaging/matcher dispatch — existing
      // stores heal in memory without any file rewrite. This pins the seam:
      // loaded defs go in, everything downstream consumes the merge OUTPUT.
      const { loadAllRefPoints, flattenRefPointsToMarks } =
        await import('../storage/ref-point-loader');
      const { mergeSiblingRefPoints } =
        await import('../storage/ref-point-merge');
      const loadedDefs = [
        { id: 'twin-a', name: 'Door', createdAt: 1, observations: [] },
        { id: 'twin-b', name: 'Door', createdAt: 2, observations: [] },
      ] as never;
      const mergedDefs = [
        { id: 'twin-a', name: 'Door', createdAt: 1, observations: [] },
      ] as never;
      vi.mocked(loadAllRefPoints).mockResolvedValue(loadedDefs);
      // Once — clearAllMocks does NOT reset implementations, so a sticky
      // override would leak the merged result into every later test.
      vi.mocked(mergeSiblingRefPoints).mockReturnValueOnce(mergedDefs);
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([]);
      const { manager } = createFolderManagerWithDefaults();

      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(mergeSiblingRefPoints).toHaveBeenCalledWith(loadedDefs);
      expect(flattenRefPointsToMarks).toHaveBeenCalledWith(mergedDefs);
      expect(result.refPointCount).toBe(1);
    });

    it('should dispatch setImportedRefPointEntries into refPoints (Step 5.5)', async () => {
      // Why: post-Step-5.5 the OPFS sidecar fast-path populates the new flat
      // `refPoints` slice via `setImportedRefPointEntries`. The matcher
      // (`selectKnownAnchorsByCell`) reads from there since Step 5.4. Each
      // averaged ref point becomes a single `RefPointEntry` carrying the
      // human-readable `name` and a `rawGpsPoint` synthesised from the
      // averaged lat/lon/alt (timestamp 0 — sidecar entries are not
      // live observations).
      const { loadAllRefPoints, averageGpsPerRefPoint } =
        await import('../storage/ref-point-loader');
      vi.mocked(loadAllRefPoints).mockResolvedValue([
        { id: 'p1', name: 'P1', createdAt: 1000, observations: [] },
        { id: 'p2', name: 'P2', createdAt: 2000, observations: [] },
      ] as never);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([
        { id: 'p1', name: 'P1', lat: 50.0, lon: 8.0, alt: 100 },
        { id: 'p2', name: 'P2', lat: 51.0, lon: 9.0 },
      ]);
      const { manager, store } = createFolderManagerWithDefaults();

      await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(store.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'refPoints/setImportedRefPointEntries',
          payload: [
            expect.objectContaining({
              id: 'p1',
              name: 'P1',
              timestamp: 0,
              rawGpsPoint: expect.objectContaining({
                latitude: 50.0,
                longitude: 8.0,
                altitude: 100,
              }),
            }),
            expect.objectContaining({
              id: 'p2',
              name: 'P2',
              timestamp: 0,
              rawGpsPoint: expect.objectContaining({
                latitude: 51.0,
                longitude: 9.0,
              }),
            }),
          ],
        })
      );
    });

    // NOTE: the direct mapOverlay addPriorMarkers/clearPriorMarkers dep was
    // removed because it was dead code (it ran at scenario-selection time,
    // before the lazily created AR minimap ever existed). The minimap now
    // renders ref points from the store via wireRefPointMapMarkers, fed by the
    // setImportedRefPointEntries dispatch asserted above.

    it('should recover ONLY the current scenario bucket from ZIPs when OPFS is empty (strict routing)', async () => {
      // Why: when OPFS is cleared, ref
      // points are recovered from the read folder's ZIPs via the shared
      // indexing pass, but only the CURRENT scenario's bucket is written.
      // Definitions belonging to other scenarios must NOT bleed into this
      // scenario's store (the eager folder-pick pass covers them).
      const recoveredDef = {
        id: 'h3-cell-a',
        name: 'Bench',
        createdAt: 1000,
        observations: [
          {
            sessionId: 'session-1',
            timestamp: 1000,
            arPose: { position: [1, 2, 3], rotation: [0, 0, 0, 1] },
            gpsPoint: { latitude: 50.1, longitude: 8.1 },
          },
        ],
      } as unknown as RefPointDefinition;
      const foreignDef = {
        id: 'h3-cell-z',
        name: 'Other scenario point',
        createdAt: 2000,
        observations: [],
      } as unknown as RefPointDefinition;

      // 1st call: OPFS-empty check. 2nd: gap-fill accepted-list. 3rd (after
      // the write): re-load with data.
      vi.mocked(loadAllRefPoints)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValue([recoveredDef]);
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue({
        definitionsByScenario: new Map([
          ['Paris', [recoveredDef]],
          ['Berlin', [foreignDef]],
        ]),
        zipFilesScanned: 2,
        errors: [],
      });
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);

      const { manager } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Paris');
      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);

      // Recovery ran via the shared indexing pass over the read folder.
      expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalledWith(
        mockFolderHandle
      );
      // Only the current scenario's bucket was written — no bleed.
      const writtenIds = vi
        .mocked(writeRefPointDefinition)
        .mock.calls.map(([, def]) => def.id);
      expect(writtenIds).toEqual(['h3-cell-a']);
      // After recovery, ref points are loaded and displayed.
      expect(result.refPointCount).toBe(1);
    });

    it('lazy recovery resolves the scenario via the recording contextTag when the scenario slice is empty (regression pin)', async () => {
      // Why: same hazard as the post-indexing refresh. A recording's own
      // scenario is its sessionMetadata.contextTag. When Start Recording
      // built a new store, that store's scenario slice was empty, and
      // without the shared resolver the lazy recovery looked up the ''
      // bucket and recovered nothing. The reset that replaced the new store
      // keeps the slice; the empty slice stays here as the worst case.
      const def: RefPointDefinition = {
        id: 'cell-a',
        name: 'cell-a',
        createdAt: 1,
        observations: [],
      };
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue({
        definitionsByScenario: new Map([['Paris', [def]]]),
        zipFilesScanned: 1,
        errors: [],
      });
      vi.mocked(loadAllRefPoints)
        .mockResolvedValueOnce([]) // empty-store check
        .mockResolvedValueOnce([]) // gap-fill accepted list
        .mockResolvedValue([def]); // re-load after write
      const { flattenRefPointsToMarks, averageGpsPerRefPoint } =
        await import('../storage/ref-point-loader');
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([] as never);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([]);
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);

      const recordingStore = {
        getState: () => ({
          recording: {
            isRecording: true,
            sessionMetadata: { contextTag: 'Paris', startTime: 123 },
            actionCount: 0,
            failedWriteCount: 0,
          },
          scenario: { currentScenarioName: '' },
          refPoints: { entries: [] },
          gpsData: null,
        }),
        dispatch: vi.fn(),
        subscribe: () => () => {},
      } as unknown as RecorderStore;
      const { manager } = createFolderManagerWithDefaults({
        getStore: () => recordingStore,
      });

      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(writeRefPointDefinition).toHaveBeenCalledWith(
        mockFolderHandle,
        def
      );
      expect(result.refPointCount).toBe(1);
    });

    it('should NOT attempt recovery when OPFS has data', async () => {
      // Why: Recovery should only run when OPFS is empty — unnecessary
      // ZIP scanning would slow down normal scenario changes.
      const { loadAllRefPoints } = await import('../storage/ref-point-loader');

      vi.mocked(loadAllRefPoints).mockResolvedValue([
        { id: 'p1', name: 'existing', createdAt: 1, observations: [] },
      ] as never);
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);

      const { manager } = createFolderManagerWithDefaults();
      await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(indexRefPointDefinitionsFromFolder).not.toHaveBeenCalled();
    });

    it('should NOT attempt recovery when no read folder is available', async () => {
      // Why: Without a read folder, there are no ZIPs to recover from.
      const { loadAllRefPoints } = await import('../storage/ref-point-loader');

      vi.mocked(loadAllRefPoints).mockResolvedValue([]);
      // Earlier tests set non-empty return values; mockReturnValue persists
      // across clearAllMocks, so re-assert the empty defaults explicitly.
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([] as never);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([]);
      vi.mocked(getReadFolderHandle).mockReturnValue(null);

      const { manager } = createFolderManagerWithDefaults();
      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);

      expect(indexRefPointDefinitionsFromFolder).not.toHaveBeenCalled();
      expect(result).toEqual({ refPointCount: 0, observationCount: 0 });
    });

    it('should handle recovery errors gracefully', async () => {
      // Why: Recovery failures should not crash scenario selection —
      // user can still record, just without prior ref points.
      const { loadAllRefPoints } = await import('../storage/ref-point-loader');

      vi.mocked(loadAllRefPoints).mockResolvedValue([]);
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([] as never);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([]);
      vi.mocked(indexRefPointDefinitionsFromFolder).mockRejectedValue(
        new Error('ZIP read failure')
      );
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);

      const { manager } = createFolderManagerWithDefaults();
      // Should not throw
      const result = await manager.loadAndDisplayRefPoints(mockFolderHandle);
      expect(result).toEqual({ refPointCount: 0, observationCount: 0 });
    });
  });

  // ========================================================================
  // handleScenarioChange — OPFS recovery (Problem 2)
  // ========================================================================

  describe('handleScenarioChange — OPFS recovery', () => {
    it('should create scenario directory and proceed when OPFS scenario is missing but read folder available', async () => {
      // Why: After browser data clear, the scenario directory is gone.
      // When a read folder with ZIPs is available, we should create
      // the directory so recovery can populate it.
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      vi.mocked(ensureScenarioDirectory).mockResolvedValue(mockFolderHandle);
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);
      const { loadAllRefPoints } = await import('../storage/ref-point-loader');
      vi.mocked(loadAllRefPoints).mockResolvedValue([]);

      const { manager, deps } = createFolderManagerWithDefaults();
      await manager.handleScenarioChange('Harbour');

      expect(ensureScenarioDirectory).toHaveBeenCalledWith('Harbour');
      // Should not show error since recovery path was taken
      expect(deps.showError).not.toHaveBeenCalled();
    });

    it('should show error when OPFS scenario missing and no read folder', async () => {
      // Why: Without a read folder, cannot create and recover — show error.
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      vi.mocked(getReadFolderHandle).mockReturnValue(null);

      const { manager, deps } = createFolderManagerWithDefaults();
      await manager.handleScenarioChange('Unknown');

      expect(deps.showError).toHaveBeenCalledWith(
        'Failed to load scenario: Unknown'
      );
    });

    it('should show error when ensureScenarioDirectory also fails', async () => {
      // Why: If even creating the directory fails (e.g., OPFS not initialized),
      // must inform the user.
      vi.mocked(setCurrentScenario).mockResolvedValue(null);
      vi.mocked(ensureScenarioDirectory).mockResolvedValue(null);
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);

      const { manager, deps } = createFolderManagerWithDefaults();
      await manager.handleScenarioChange('Broken');

      expect(deps.showError).toHaveBeenCalledWith(
        'Failed to load scenario: Broken'
      );
    });
  });

  // ==========================================================================
  // Eager ref-point indexing on folder pick
  // ==========================================================================
  describe('eager ref-point indexing on folder pick', () => {
    /** Minimal RefPointDefinition fixture (observations irrelevant here). */
    function mkDef(id: string, name: string = id): RefPointDefinition {
      return { id, name, createdAt: 1, observations: [] };
    }

    /** Per-scenario-name directory-handle stubs, capturable by name. */
    function stubScenarioHandles(): Map<string, FileSystemDirectoryHandle> {
      const handles = new Map<string, FileSystemDirectoryHandle>();
      vi.mocked(getScenarioDirectoryHandle).mockImplementation(
        (name: string) => {
          let handle = handles.get(name);
          if (!handle) {
            handle = {
              kind: 'directory',
              name,
            } as unknown as FileSystemDirectoryHandle;
            handles.set(name, handle);
          }
          return Promise.resolve(handle);
        }
      );
      return handles;
    }

    function indexResult(
      buckets: Array<[string, RefPointDefinition[]]>,
      zipFilesScanned = buckets.length
    ) {
      return {
        definitionsByScenario: new Map(buckets),
        zipFilesScanned,
        errors: [] as string[],
      };
    }

    beforeEach(() => {
      // Re-assert defaults: vi.clearAllMocks (outer beforeEach) clears calls
      // but keeps implementations, and earlier tests may have overridden them.
      vi.mocked(selectReadFolder).mockResolvedValue({
        success: true,
        folderName: 'TestFolder',
      });
      vi.mocked(getReadFolderHandle).mockReturnValue(mockFolderHandle);
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([])
      );
      vi.mocked(loadAllRefPoints).mockResolvedValue([]);
      // Earlier tests set non-empty values; mockReturnValue persists across
      // clearAllMocks, so re-assert the empty defaults for this describe.
      vi.mocked(flattenRefPointsToMarks).mockReturnValue([] as never);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([]);
      vi.mocked(h3CellsMatch).mockImplementation(
        (a: string, b: string) => a === b
      );
      stubScenarioHandles();
    });

    /**
     * Why this test matters:
     * Picking the folder must start the indexing pass at once, after the
     * scenarios are listed, and its progress must reach the screen.
     */
    it('starts indexing immediately on folder pick, forwarding progress', async () => {
      vi.mocked(listScenariosFromFolder).mockResolvedValue(['Paris']);
      let resolveIndex!: (v: ReturnType<typeof indexResult>) => void;
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        () =>
          new Promise((res) => {
            resolveIndex = res;
          })
      );
      const { manager, start } = createFolderManagerWithDefaults();

      const openPromise = manager.handleOpenFolder();
      await vi.waitFor(() =>
        expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalledTimes(1)
      );

      // The scenarios can be chosen before the pass settled.
      expect(start().scenarios).toEqual(['Paris']);

      const [handleArg, optsArg] = vi.mocked(indexRefPointDefinitionsFromFolder)
        .mock.calls[0]!;
      expect(handleArg).toBe(mockFolderHandle);
      expect(optsArg?.signal).toBeInstanceOf(AbortSignal);

      optsArg!.onProgress!({ done: 1, total: 3 });
      expect(start().older.pointsImport).toEqual({
        kind: 'running',
        done: 1,
        total: 3,
      });

      resolveIndex(indexResult([]));
      await openPromise;
      expect(start().older.pointsImport).toEqual({
        kind: 'done',
        points: 0,
        zips: 3,
      });
    });

    /**
     * Why this test matters:
     * strict per-scenario routing: each bucket lands in ITS scenario's
     * OPFS directory; nothing is written into other scenarios' stores.
     */
    it('persists each scenario bucket into its own scenario directory', async () => {
      const defA = mkDef('cell-a');
      const defB = mkDef('cell-b');
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([
          ['Paris', [defA]],
          ['Berlin', [defB]],
        ])
      );
      const handles = stubScenarioHandles();
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(getScenarioDirectoryHandle).toHaveBeenCalledWith('Paris', {
        create: true,
      });
      expect(getScenarioDirectoryHandle).toHaveBeenCalledWith('Berlin', {
        create: true,
      });
      expect(vi.mocked(writeRefPointDefinition).mock.calls).toEqual(
        expect.arrayContaining([
          [handles.get('Paris'), defA],
          [handles.get('Berlin'), defB],
        ])
      );
      expect(writeRefPointDefinition).toHaveBeenCalledTimes(2);
    });

    /**
     * Why this test matters:
     * D4b — gap-fill: existing entries are never rewritten; only definitions
     * whose H3 cell is not yet covered (exact or neighbor match) are added.
     */
    it('gap-fills only uncovered cells and never rewrites existing entries', async () => {
      vi.mocked(loadAllRefPoints).mockResolvedValue([mkDef('cell-a')]);
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([
          ['Paris', [mkDef('cell-a', 'Reimported A'), mkDef('cell-c')]],
        ])
      );
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      const written = vi
        .mocked(writeRefPointDefinition)
        .mock.calls.map(([, def]) => def.id);
      expect(written).toEqual(['cell-c']);
    });

    it('skips definitions whose cell neighbor-matches an existing entry', async () => {
      vi.mocked(loadAllRefPoints).mockResolvedValue([mkDef('cell-a')]);
      vi.mocked(h3CellsMatch).mockImplementation(
        (a: string, b: string) =>
          a === b ||
          (a === 'cell-a' && b === 'cell-b') ||
          (a === 'cell-b' && b === 'cell-a')
      );
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([['Paris', [mkDef('cell-b')]]])
      );
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(writeRefPointDefinition).not.toHaveBeenCalled();
    });

    /**
     * Why this test matters:
     * D4b-ii — within one pass, the NEWEST definition wins a neighbor-matched
     * cluster. Buckets arrive newest-first from the indexing pass; the
     * acceptance loop must be first-accepted-wins.
     */
    it('writes only the newest definition of a neighbor-matched cluster', async () => {
      vi.mocked(h3CellsMatch).mockImplementation(
        (a: string, b: string) =>
          a === b ||
          (a === 'cell-n1' && b === 'cell-n2') ||
          (a === 'cell-n2' && b === 'cell-n1')
      );
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        // Bucket order is newest-first (pinned by the Slice-1 tests).
        indexResult([
          ['Paris', [mkDef('cell-n1', 'Newest'), mkDef('cell-n2', 'Older')]],
        ])
      );
      const { manager } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      const written = vi
        .mocked(writeRefPointDefinition)
        .mock.calls.map(([, def]) => def.id);
      expect(written).toEqual(['cell-n1']);
    });

    /**
     * Why this test matters:
     * The folder is opened to get reference points back: when the selected
     * scenario gains points, the app must show them right away (store
     * dispatch + status line).
     */
    it('refreshes the selected scenario when it gained definitions', async () => {
      const def = mkDef('cell-a');
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([['Paris', [def]]])
      );
      // First call: gap-fill check (empty store). Later calls: the refresh
      // re-load sees the freshly written definition.
      vi.mocked(loadAllRefPoints)
        .mockResolvedValueOnce([])
        .mockResolvedValue([def]);
      const scenarioHandle = {
        kind: 'directory',
        name: 'Paris',
      } as unknown as FileSystemDirectoryHandle;
      vi.mocked(setCurrentScenario).mockResolvedValue(scenarioHandle);

      const { manager, deps, store } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Paris');

      await manager.handleOpenFolder();

      expect(setCurrentScenario).toHaveBeenCalledWith('Paris');
      expect(store.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'refPoints/setImportedRefPointEntries',
        })
      );
      expect(deps.updateStatus).toHaveBeenCalledWith(
        'Scenario: Paris | 1 ref points (0 observations)'
      );
    });

    /**
     * Why this test matters:
     * The active scenario's points must become visible as soon as ITS bucket is
     * durable, not after every other scenario's bucket has been persisted too. The pass persists the active
     * scenario first and publishes (store dispatch + status)
     * before touching the remaining buckets, and must not refresh a second
     * time at the end of the pass.
     */
    it('publishes the active scenario before persisting the other buckets (early publish)', async () => {
      const defParis = mkDef('cell-p');
      const defBerlin = mkDef('cell-b');
      // Berlin arrives FIRST in the map — the pass must reorder.
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([
          ['Berlin', [defBerlin]],
          ['Paris', [defParis]],
        ])
      );
      // loadAllRefPoints sequence: Paris gap-check (empty) → refresh re-load
      // (has the new def) → Berlin gap-check (empty).
      vi.mocked(loadAllRefPoints)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([defParis])
        .mockResolvedValue([]);
      const scenarioHandle = {
        kind: 'directory',
        name: 'Paris',
      } as unknown as FileSystemDirectoryHandle;
      vi.mocked(setCurrentScenario).mockResolvedValue(scenarioHandle);

      const { manager, store } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Paris');

      await manager.handleOpenFolder();

      // The publish dispatch happened BEFORE Berlin's bucket was written.
      const dispatchMock = store.dispatch as unknown as {
        mock: {
          calls: Array<[{ type?: string }]>;
          invocationCallOrder: number[];
        };
      };
      const publishIdx = dispatchMock.mock.calls.findIndex(
        ([action]) => action?.type === 'refPoints/setImportedRefPointEntries'
      );
      expect(publishIdx).toBeGreaterThanOrEqual(0);
      const publishOrder = dispatchMock.mock.invocationCallOrder[publishIdx]!;

      const writeMock = vi.mocked(writeRefPointDefinition).mock;
      const berlinIdx = writeMock.calls.findIndex(
        ([, def]) => def.id === 'cell-b'
      );
      expect(berlinIdx).toBeGreaterThanOrEqual(0);
      const berlinOrder = writeMock.invocationCallOrder[berlinIdx]!;

      expect(publishOrder).toBeLessThan(berlinOrder);

      // No duplicate refresh at the end of the pass.
      expect(setCurrentScenario).toHaveBeenCalledTimes(1);
    });

    // Why this test matters: a person who never chose a scenario records into
    // the default one. Points that come back for it must show there, or the
    // screen keeps saying that none are saved.
    it('refreshes the default scenario while none was chosen', async () => {
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([['Default Scenario', [mkDef('cell-a')]]])
      );
      vi.mocked(setCurrentScenario).mockResolvedValue(mockFolderHandle);
      vi.mocked(averageGpsPerRefPoint).mockReturnValue([
        { id: 'cell-a', name: 'a', lat: 1, lon: 2 },
      ] as never);
      const { manager, store } = createFolderManagerWithDefaults();

      await manager.handleOpenFolder();

      expect(store.getState().refPoints.entries.map((e) => e.id)).toEqual([
        'cell-a',
      ]);
    });

    it('does not refresh when the selected scenario gained nothing', async () => {
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([['Paris', [mkDef('cell-a')]]])
      );
      const { manager } = createFolderManagerWithDefaults();
      manager.setCurrentScenarioName('Berlin');

      await manager.handleOpenFolder();

      expect(setCurrentScenario).not.toHaveBeenCalled();
    });

    /**
     * Why this test matters:
     * Starting a recording while the indexing pass is still running must still
     * populate ref points when the pass finishes. Root cause when this failed:
     * `handleStartRecording` built a new store whose `scenario` slice was empty (the selection
     * travelled only via the session metadata's `contextTag`), so a refresh
     * that read `scenario.currentScenarioName` from the current store
     * silently returned early. The reset that replaced the new store keeps
     * the slice; the refresh still falls back to the recording metadata's
     * `contextTag`, pinned here with the empty slice as the worst case.
     */
    it('refreshes via the recording metadata contextTag when a recording starts mid-pass with an empty scenario slice', async () => {
      const def = mkDef('cell-a');
      let resolveIndex!: (v: ReturnType<typeof indexResult>) => void;
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        () =>
          new Promise((res) => {
            resolveIndex = res;
          })
      );
      // Gap-fill check sees an empty store; the refresh re-load sees the
      // freshly written definition.
      vi.mocked(loadAllRefPoints)
        .mockResolvedValueOnce([])
        .mockResolvedValue([def]);
      const scenarioHandle = {
        kind: 'directory',
        name: 'Paris',
      } as unknown as FileSystemDirectoryHandle;
      vi.mocked(setCurrentScenario).mockResolvedValue(scenarioHandle);

      // Boot store: dropdown selection 'Paris' lives in its scenario slice.
      const bootStore = createMockStore();
      let activeStore = bootStore;
      const { manager } = createFolderManagerWithDefaults({
        getStore: () => activeStore,
      });
      manager.setCurrentScenarioName('Paris');

      const openPromise = manager.handleOpenFolder();
      await vi.waitFor(() =>
        expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalled()
      );

      // Recording starts mid-pass: EMPTY scenario slice, the
      // scenario carried only in recording.sessionMetadata.contextTag.
      const recordingStore = {
        getState: () => ({
          recording: {
            isRecording: true,
            sessionMetadata: { contextTag: 'Paris', startTime: 123 },
            actionCount: 0,
            failedWriteCount: 0,
          },
          scenario: { currentScenarioName: '' },
          refPoints: { entries: [] },
          gpsData: null,
        }),
        dispatch: vi.fn(),
        subscribe: () => () => {},
      } as unknown as RecorderStore;
      activeStore = recordingStore;

      resolveIndex(indexResult([['Paris', [def]]]));
      await openPromise;

      // The refresh must reach the RECORDING store.
      expect(setCurrentScenario).toHaveBeenCalledWith('Paris');
      expect(recordingStore.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'refPoints/setImportedRefPointEntries',
        })
      );
    });

    /**
     * Why this test matters:
     * Single-flight: a new folder pick replaces the running pass, so the old
     * signal must abort (settling as 'aborted', never as an error).
     */
    it('aborts the previous pass when a new folder is picked', async () => {
      const signals: AbortSignal[] = [];
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        (_handle, opts) => {
          signals.push(opts!.signal!);
          return new Promise((res, rej) => {
            opts!.signal!.addEventListener('abort', () =>
              rej(new DOMException('Aborted', 'AbortError'))
            );
            if (signals.length === 2) {
              res(indexResult([]));
            }
          });
        }
      );
      const onIndexingSettled = vi.fn();
      const { manager, deps } = createFolderManagerWithDefaults({
        onIndexingSettled,
      });

      const first = manager.handleOpenFolder();
      await vi.waitFor(() => expect(signals).toHaveLength(1));
      const second = manager.handleOpenFolder();
      await Promise.all([first, second]);

      expect(signals[0]!.aborted).toBe(true);
      expect(onIndexingSettled).toHaveBeenCalledWith({ status: 'aborted' });
      expect(deps.showError).not.toHaveBeenCalled();
    });

    // Why this test matters: a person who picked the wrong folder picks the
    // right one at once. The wrong one, read later, must not end its import.
    it('drops a folder that was replaced while its scenarios were read', async () => {
      const wrong = { name: 'wrong' } as FileSystemDirectoryHandle;
      const right = { name: 'right' } as FileSystemDirectoryHandle;
      let scanned!: (names: string[]) => void;
      vi.mocked(listScenariosFromFolder).mockImplementation((folder) =>
        folder === wrong
          ? new Promise((resolve) => (scanned = resolve))
          : Promise.resolve([])
      );
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([])
      );
      const { manager, start } = createFolderManagerWithDefaults();

      vi.mocked(getReadFolderHandle).mockReturnValue(wrong);
      const first = manager.handleOpenFolder();
      await vi.waitFor(() =>
        expect(listScenariosFromFolder).toHaveBeenCalledWith(wrong)
      );
      vi.mocked(getReadFolderHandle).mockReturnValue(right);
      await manager.handleOpenFolder();
      scanned(['Elsewhere']);
      await first;

      const read = vi.mocked(indexRefPointDefinitionsFromFolder).mock.calls;
      expect(read.map(([folder]) => folder)).toEqual([right]);
      expect(start().scenarios).not.toContain('Elsewhere');
    });

    // Why this test matters: the same holds when the wrong folder cannot be
    // read, a card pulled out for example: its error is nobody's any more.
    it('drops a replaced folder whose scenarios could not be read', async () => {
      const wrong = { name: 'wrong' } as FileSystemDirectoryHandle;
      const right = { name: 'right' } as FileSystemDirectoryHandle;
      let failed!: (reason: Error) => void;
      vi.mocked(listScenariosFromFolder).mockImplementation((folder) =>
        folder === wrong
          ? new Promise((_resolve, reject) => (failed = reject))
          : Promise.resolve([])
      );
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([])
      );
      const { manager, deps } = createFolderManagerWithDefaults();

      vi.mocked(getReadFolderHandle).mockReturnValue(wrong);
      const first = manager.handleOpenFolder();
      await vi.waitFor(() =>
        expect(listScenariosFromFolder).toHaveBeenCalledWith(wrong)
      );
      vi.mocked(getReadFolderHandle).mockReturnValue(right);
      await manager.handleOpenFolder();
      failed(new Error('gone'));
      await first;

      const read = vi.mocked(indexRefPointDefinitionsFromFolder).mock.calls;
      expect(read.map(([folder]) => folder)).toEqual([right]);
      expect(deps.showError).not.toHaveBeenCalled();
    });

    it('surfaces a non-abort failure on the screen and via the settled callback', async () => {
      vi.mocked(indexRefPointDefinitionsFromFolder).mockRejectedValue(
        new Error('boom')
      );
      const onIndexingSettled = vi.fn();
      const { manager, start } = createFolderManagerWithDefaults({
        onIndexingSettled,
      });

      await manager.handleOpenFolder();

      expect(start().older.pointsImport).toEqual({
        kind: 'failed',
        reason: 'boom',
      });
      expect(onIndexingSettled).toHaveBeenCalledWith({
        status: 'error',
        message: 'boom',
      });
    });

    it('reports a success outcome with written count and scan stats', async () => {
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        (_handle, opts) => {
          opts?.onProgress?.({ done: 0, total: 2 });
          opts?.onProgress?.({ done: 2, total: 2 });
          return Promise.resolve(
            indexResult([['Paris', [mkDef('cell-a')]]], 2)
          );
        }
      );
      const onIndexingSettled = vi.fn();
      const { manager } = createFolderManagerWithDefaults({
        onIndexingSettled,
      });

      await manager.handleOpenFolder();

      expect(onIndexingSettled).toHaveBeenCalledWith({
        status: 'success',
        refPointsWritten: 1,
        zipFilesScanned: 2,
        zipFilesTotal: 2,
        errors: [],
      });
    });

    /**
     * Why this test matters:
     * The lazy scenario-change recovery stays as a safety net but must NOT
     * race the eager pass (double-scan, double-write). While a pass is live it
     * no-ops; afterwards it works again.
     */
    it('lazy recovery no-ops while a pass is active and works again afterwards', async () => {
      let resolveIndex!: (v: ReturnType<typeof indexResult>) => void;
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        () =>
          new Promise((res) => {
            resolveIndex = res;
          })
      );
      const scenarioHandle = {
        kind: 'directory',
        name: 'X',
      } as unknown as FileSystemDirectoryHandle;
      vi.mocked(setCurrentScenario).mockResolvedValue(scenarioHandle);

      const { manager } = createFolderManagerWithDefaults();

      const openPromise = manager.handleOpenFolder();
      await vi.waitFor(() =>
        expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalled()
      );

      // Empty OPFS + read folder available would normally trigger the lazy
      // recovery (which itself runs the indexer) — while the eager pass is
      // live it must no-op, so the indexer has run exactly once (the pass).
      await manager.handleScenarioChange('X');
      expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalledTimes(1);

      resolveIndex(indexResult([]));
      await openPromise;

      // …and the lazy safety net works again once the pass has settled.
      vi.mocked(indexRefPointDefinitionsFromFolder).mockResolvedValue(
        indexResult([])
      );
      await manager.handleScenarioChange('X');
      expect(indexRefPointDefinitionsFromFolder).toHaveBeenCalledTimes(2);
    });

    it('reset() aborts an active pass', async () => {
      let signal: AbortSignal | undefined;
      vi.mocked(indexRefPointDefinitionsFromFolder).mockImplementation(
        (_handle, opts) => {
          signal = opts!.signal;
          return new Promise((_res, rej) => {
            opts!.signal!.addEventListener('abort', () =>
              rej(new DOMException('Aborted', 'AbortError'))
            );
          });
        }
      );
      const { manager } = createFolderManagerWithDefaults();

      const openPromise = manager.handleOpenFolder();
      await vi.waitFor(() => expect(signal).toBeDefined());

      manager.reset();

      expect(signal!.aborted).toBe(true);
      await openPromise;
    });
  });
});
