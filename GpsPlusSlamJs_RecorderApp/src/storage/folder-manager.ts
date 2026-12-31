/**
 * Folder Manager
 *
 * Encapsulates folder/save-location selection, scenario management, and
 * OPFS scenario caching.
 *
 * `FolderManagerDeps` injects exactly two kinds of dependency, and nothing
 * else belongs in it:
 *   1. State that changes over the app lifecycle and is owned elsewhere —
 *      the live store. What the start screen shows of a folder, a save
 *      file or a scenario is dispatched into its `startScreen` slice.
 *   2. UI effects this storage module may not import: dependency-cruiser's
 *      `no-storage-importing-ui` forbids storage → ui, so the HUD's status
 *      line, the error line, the toast and the reading of the folder's
 *      recordings arrive as callbacks.
 *
 * Everything else is imported directly. In particular the folder/zip SCAN is
 * a plain import (`recording-discovery`): no callback for something
 * importable.
 */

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
import {
  loadAllRefPoints,
  flattenRefPointsToMarks,
  averageGpsPerRefPoint,
  writeRefPointDefinition,
  type RefPointDefinition,
} from '../storage/ref-point-loader';
import { indexRefPointDefinitionsFromFolder } from '../storage/ref-point-recovery';
import { mergeSiblingRefPoints } from '../storage/ref-point-merge';
import {
  listScenariosFromFolder,
  extractScenarioNamesFromZips,
} from './recording-discovery';
import {
  isH3Index,
  h3CellsMatch,
} from 'gps-plus-slam-app-framework/geo/h3-proximity';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { setCurrentScenarioName } from '../state/scenario-slice';
import { setImportedRefPointEntries } from '../state/ref-points-slice';
import {
  folderFailed,
  folderReading,
  pointsImportMoved,
  saveFileSettled,
  scenariosFound,
  selectStartScreen,
  startProblemShown,
} from '../state/start-screen-slice';
import type { RecorderStore } from '../state/recorder-store';
import { DEFAULT_SCENARIO } from './session-zip-naming';

const log = createLogger('FolderManager');

/**
 * Is a definition's cell already represented among the accepted ids?
 * H3 ids match exactly or as gridDisk neighbors (`h3CellsMatch`, catching GPS
 * jitter across recordings — same pattern as the importer's dedupe); legacy
 * non-H3 ids (pre-March-2026 zips) fall back to exact comparison.
 */
function isCellCovered(id: string, acceptedIds: readonly string[]): boolean {
  if (!isH3Index(id)) {
    return acceptedIds.includes(id);
  }
  return acceptedIds.some(
    (accepted) =>
      accepted === id || (isH3Index(accepted) && h3CellsMatch(accepted, id))
  );
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Terminal outcome of the eager ref-point indexing pass started by a folder
 * pick. Consumed by the progress UI
 * (durable end state) and the completion toast — always via the
 * `FolderManagerDeps['onIndexingSettled']` callback type (kept unexported:
 * knip flags exports with no external importer).
 */
type RefPointIndexingOutcome =
  | {
      status: 'success';
      /** Definitions newly written across all scenarios (gap-fill, D4b). */
      refPointsWritten: number;
      /** ZIPs successfully read. */
      zipFilesScanned: number;
      /** ZIPs discovered in the folder (including failed ones). */
      zipFilesTotal: number;
      /** Per-ZIP / per-entry error messages (non-fatal). */
      errors: string[];
    }
  | { status: 'error'; message: string }
  | { status: 'aborted' };

export interface FolderManagerDeps {
  /** Access the current store instance (may change between recordings). */
  getStore: () => RecorderStore;
  /** UI: show an error. */
  showError: (msg: string) => void;
  /** UI: update main status line. */
  updateStatus: (msg: string) => void;
  /** Read the picked folder's recordings into the store. Never rejects. */
  readRecordings: (folder: FileSystemDirectoryHandle) => Promise<void>;
  /** UI: terminal outcome of the eager indexing pass (the toast). */
  onIndexingSettled?: (outcome: RefPointIndexingOutcome) => void;
}

export interface FolderManager {
  /** Handle "Open Previous Recordings" button click. */
  handleOpenFolder(): Promise<void>;
  /** Handle "Choose Save Location" button click. */
  handleChooseSaveLocation(): Promise<void>;
  /** Handle scenario dropdown change. */
  handleScenarioChange(scenarioName: string): Promise<void>;
  /** Load, flatten, and display ref points from a scenario directory. */
  loadAndDisplayRefPoints(
    handle: FileSystemDirectoryHandle
  ): Promise<{ refPointCount: number; observationCount: number }>;

  /** Get current scenario name. */
  getCurrentScenarioName(): string;
  /** Set current scenario name. */
  setCurrentScenarioName(name: string): void;
  /** Get cached OPFS scenarios. */
  getCachedOpfsScenarios(): string[];
  /** Set cached OPFS scenarios. */
  setCachedOpfsScenarios(scenarios: string[]): void;

  /**
   * Abort the eager ref-point indexing pass, if one is running. Safe to call
   * anytime; used on app teardown and implied by reset().
   */
  abortActiveIndexing(): void;

  /** Reset all state to defaults. */
  reset(): void;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createFolderManager(deps: FolderManagerDeps): FolderManager {
  // --- State ---
  let cachedOpfsScenarios: string[] = [];
  /**
   * Single-flight guard for the eager ref-point indexing pass:
   * a new folder pick aborts and replaces the running pass, and the lazy
   * scenario-change recovery no-ops while a pass is live.
   */
  let activeIndexing: { abort: AbortController } | null = null;

  // --- Public API ---

  async function handleOpenFolder(): Promise<void> {
    const { dispatch, getState } = deps.getStore();
    if (!isExternalStorageSupported('folder')) {
      dispatch(folderFailed('This browser cannot open folders.'));
      return;
    }

    const result = await selectReadFolder();
    if (!result.success) {
      if (result.reason !== 'cancelled') {
        dispatch(folderFailed(result.error ?? 'It could not be opened.'));
      }
      return;
    }

    log.info('Opened folder for reading:', result.folderName);
    dispatch(folderReading(result.folderName));

    const folderHandle = getReadFolderHandle();
    if (!folderHandle) {
      log.error('Folder handle not available after selection');
      dispatch(folderFailed('It could not be opened.'));
      return;
    }

    const read = deps.readRecordings(folderHandle);
    // A device that cannot record needs neither a scenario for the next
    // recording nor the reference points for it.
    const { permissions } = selectStartScreen(getState());
    if (permissions?.webxr.supported === false) return read;

    try {
      const [folderScenarios, zipScenarios] = await Promise.all([
        listScenariosFromFolder(folderHandle),
        extractScenarioNamesFromZips(folderHandle),
      ]);
      // Another folder was picked meanwhile: its import must not be replaced
      // by this one's.
      if (getReadFolderHandle() !== folderHandle) return await read;
      const allScenarios = [
        ...new Set([
          ...cachedOpfsScenarios,
          ...selectStartScreen(getState()).scenarios,
          ...folderScenarios,
          ...zipScenarios,
        ]),
      ].sort();
      dispatch(scenariosFound(allScenarios));
    } catch (err) {
      log.error('Unexpected error during folder scan:', err);
      if (getReadFolderHandle() !== folderHandle) return await read;
      deps.showError('The scenarios of this folder could not be read.');
    }

    // Eagerly index the folder's ZIPs into per-scenario ref points. The pass
    // never blocks entering AR; it reports into the store and handles its own
    // errors.
    await Promise.all([read, runEagerRefPointIndexing(folderHandle)]);
  }

  /**
   * Run the eager full-folder indexing pass: index all ZIPs (newest-first,
   * scenario-grouped), gap-fill each scenario's OPFS store (D4a/D4b/D4b-ii),
   * refresh the currently selected scenario if it gained points, and report
   * the terminal outcome. Never throws: failures surface in the store and via
   * `onIndexingSettled`, aborts settle silently as `{status: 'aborted'}`.
   */
  async function runEagerRefPointIndexing(
    folderHandle: FileSystemDirectoryHandle
  ): Promise<void> {
    // Single-flight: a new folder pick replaces (and aborts) a running pass.
    activeIndexing?.abort.abort();
    const abort = new AbortController();
    const entry = { abort };
    activeIndexing = entry;

    let zipFilesTotal = 0;
    try {
      const result = await indexRefPointDefinitionsFromFolder(folderHandle, {
        signal: abort.signal,
        onProgress: (progress) => {
          zipFilesTotal = progress.total;
          if (progress.total > 0) {
            deps
              .getStore()
              .dispatch(pointsImportMoved({ kind: 'running', ...progress }));
          }
        },
      });
      const written = await persistIndexedDefinitions(
        result.definitionsByScenario,
        abort.signal
      );
      // Late re-check: if the active scenario changed after its bucket was
      // persisted (or persisted without an early publish), refresh now.
      if (written.publishedScenario !== resolveActiveScenarioName()) {
        await refreshCurrentScenarioAfterIndexing(written.byScenario);
      }
      deps.getStore().dispatch(
        pointsImportMoved({
          kind: 'done',
          points: written.total,
          zips: zipFilesTotal,
        })
      );
      deps.onIndexingSettled?.({
        status: 'success',
        refPointsWritten: written.total,
        zipFilesScanned: result.zipFilesScanned,
        zipFilesTotal,
        errors: result.errors,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        log.info('Eager ref-point indexing aborted');
        // A newer pass has its own progress in the store by now.
        if (activeIndexing === entry || activeIndexing === null) {
          deps.getStore().dispatch(pointsImportMoved(null));
        }
        deps.onIndexingSettled?.({ status: 'aborted' });
      } else {
        const message = err instanceof Error ? err.message : 'Unknown error';
        log.warn('Eager ref-point indexing failed:', message);
        deps
          .getStore()
          .dispatch(pointsImportMoved({ kind: 'failed', reason: message }));
        deps.onIndexingSettled?.({ status: 'error', message });
      }
    } finally {
      if (activeIndexing === entry) {
        activeIndexing = null;
      }
    }
  }

  /**
   * Persist per-scenario definitions into their own OPFS stores (strict
   * routing, D4a) via the side-effect-free scenario handle accessor, so the
   * user's selected scenario never changes underneath them.
   *
   * The ACTIVE scenario's bucket is persisted FIRST and published (store
   * dispatch + status line) immediately once durable so
   * its points do not wait for the other scenarios' buckets. Returns which
   * scenario was early-published (if any) so the caller can skip the redundant
   * end-of-pass refresh.
   */
  async function persistIndexedDefinitions(
    definitionsByScenario: Map<string, RefPointDefinition[]>,
    signal: AbortSignal
  ): Promise<{
    total: number;
    byScenario: Map<string, number>;
    publishedScenario: string | null;
  }> {
    const byScenario = new Map<string, number>();
    let total = 0;
    let publishedScenario: string | null = null;

    // Active scenario first (stable order otherwise — buckets keep their
    // newest-first-encounter grouping from the indexing pass).
    const activeName = resolveActiveScenarioName();
    const ordered = [...definitionsByScenario.entries()].sort(
      ([a], [b]) => Number(b === activeName) - Number(a === activeName)
    );

    for (const [scenarioName, defs] of ordered) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const handle = await getScenarioDirectoryHandle(scenarioName, {
        create: true,
      });
      if (!handle) {
        log.warn('Cannot open scenario directory for indexing:', scenarioName);
        continue;
      }
      const written = await gapFillScenarioStore(handle, defs);
      if (written > 0) {
        byScenario.set(scenarioName, written);
        total += written;
        log.info(`Indexed ${written} new ref point(s) into "${scenarioName}"`);
        // Early publish: the user's scenario is durable — show it now.
        if (scenarioName === activeName && publishedScenario === null) {
          await refreshCurrentScenarioAfterIndexing(byScenario);
          publishedScenario = scenarioName;
        }
      }
    }
    return { total, byScenario, publishedScenario };
  }

  /**
   * Gap-fill one scenario store (D4b/D4b-ii): walk the bucket in order
   * (newest recording first) and write only definitions whose H3 cell is not
   * yet covered — by an existing entry or by an earlier-accepted definition
   * of this pass (first-accepted-wins ⇒ newest wins a neighbor cluster).
   * Existing entries are never modified.
   */
  async function gapFillScenarioStore(
    scenarioHandle: FileSystemDirectoryHandle,
    defs: RefPointDefinition[]
  ): Promise<number> {
    const existing = await loadAllRefPoints(scenarioHandle);
    const acceptedIds = existing.map((d) => d.id);
    let written = 0;
    for (const def of defs) {
      if (isCellCovered(def.id, acceptedIds)) continue;
      await writeRefPointDefinition(scenarioHandle, def);
      acceptedIds.push(def.id);
      written++;
    }
    return written;
  }

  /**
   * Resolve which scenario the user is currently working in: the dropdown
   * selection in the store's `scenario` slice, falling back to the session
   * metadata's `contextTag`. Reading just the scenario slice made the
   * post-indexing refresh silently no-op when a recording started mid-pass,
   * back when each recording had a fresh store with an empty scenario slice
   * ("Recovered N" toast fired but no points ever appeared); the reset now
   * keeps the slice, so the fallback matters only when it is empty. While
   * nothing was chosen and nothing runs, it is the default scenario.
   */
  function resolveActiveScenarioName(): string {
    const state = deps.getStore().getState();
    return (
      state.scenario.currentScenarioName ||
      state.recording.sessionMetadata?.contextTag ||
      DEFAULT_SCENARIO
    );
  }

  /** Whether `name` is still the scenario to show, for a load that ends late. */
  const isActive = (name: string): boolean =>
    resolveActiveScenarioName() === name;

  /**
   * After the pass, a selected scenario that gained definitions is loaded
   * again into the store, so the start screen and the map show its points.
   */
  async function refreshCurrentScenarioAfterIndexing(
    writtenByScenario: Map<string, number>
  ): Promise<void> {
    const current = resolveActiveScenarioName();
    if (!writtenByScenario.has(current)) return;
    const handle = await setCurrentScenario(current);
    if (!handle) return;
    await showScenario(current, handle);
  }

  async function handleChooseSaveLocation(): Promise<void> {
    const { dispatch } = deps.getStore();
    if (!isExternalStorageSupported('save-file')) {
      dispatch(
        saveFileSettled({
          status: 'failed',
          reason: 'This browser cannot save into a file you choose.',
        })
      );
      return;
    }

    const result = await selectSaveFile();

    if (!result.success) {
      dispatch(
        saveFileSettled(
          result.reason === 'cancelled'
            ? { status: 'cancelled' }
            : {
                status: 'failed',
                reason: result.error ?? 'The place could not be opened.',
              }
        )
      );
      return;
    }

    log.info('Save location chosen:', result.fileName);
    dispatch(saveFileSettled({ status: 'chosen', name: result.fileName }));
  }

  /**
   * OPFS recovery: the scenario's directory may be gone after the browser
   * data was cleared. With a read folder open it is created, so that recovery
   * can fill it with ref points.
   */
  async function openScenario(
    scenarioName: string
  ): Promise<FileSystemDirectoryHandle | null> {
    const handle = await setCurrentScenario(scenarioName);
    if (handle || !getReadFolderHandle()) return handle;
    log.info('Scenario not in OPFS, creating its directory:', scenarioName);
    return ensureScenarioDirectory(scenarioName);
  }

  async function handleScenarioChange(scenarioName: string): Promise<void> {
    log.info('Scenario changed to:', scenarioName);
    const { dispatch, getState } = deps.getStore();
    const again = isActive(scenarioName);
    // The default scenario and a name given on this page have no directory
    // before their first recording: nothing saved is the truth about them.
    const listed = selectStartScreen(getState()).scenarios;
    const mayBeUnsaved =
      (again ||
        scenarioName === DEFAULT_SCENARIO ||
        listed.includes(scenarioName)) &&
      !cachedOpfsScenarios.includes(scenarioName);
    dispatch(setCurrentScenarioName(scenarioName));
    // The points of the one before are not this scenario's.
    if (!again) dispatch(setImportedRefPointEntries([]));

    try {
      const handle = await openScenario(scenarioName);
      if (handle) {
        await showScenario(scenarioName, handle);
        if (isActive(scenarioName)) dispatch(startProblemShown(null));
      } else if (mayBeUnsaved && !getReadFolderHandle()) {
        dispatch(startProblemShown(null));
      } else {
        deps.showError(`Failed to load scenario: ${scenarioName}`);
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error';
      log.error('Error changing scenario:', errMsg);
      deps.showError(`Error loading scenario: ${scenarioName}`);
    }
  }

  /** Load a scenario's points into the store and say how many there are. */
  async function showScenario(
    scenarioName: string,
    handle: FileSystemDirectoryHandle
  ): Promise<void> {
    const { refPointCount, observationCount } = await loadRefPoints(
      handle,
      () => isActive(scenarioName)
    );
    if (!isActive(scenarioName)) return;
    deps.updateStatus(
      `Scenario: ${scenarioName} | ${refPointCount} ref points (${observationCount} observations)`
    );
  }

  /**
   * Lazy safety net: recover the CURRENT scenario's ref points from the read
   * folder's ZIPs when its OPFS store is empty. Uses the same indexing pass
   * as the eager folder-pick flow, but persists only the current scenario's
   * bucket (strict routing, D4a — definitions of other scenarios must not
   * bleed into this store; the eager pass covers them at pick time).
   * Returns the re-loaded definitions, or [] on failure / no read folder.
   */
  async function tryRecoverRefPointsFromZips(
    opfsHandle: FileSystemDirectoryHandle
  ): Promise<RefPointDefinition[]> {
    // The eager pass already scans the whole folder and gap-fills every
    // scenario — racing it here would double-scan and double-write. The
    // pass refreshes the current scenario itself when it gains points.
    if (activeIndexing) {
      log.info('Skipping lazy ref-point recovery — eager indexing pass active');
      return [];
    }
    const readFolder = getReadFolderHandle();
    if (!readFolder) return [];
    try {
      // Swap-robust scenario resolution — see resolveActiveScenarioName.
      const scenarioName = resolveActiveScenarioName();
      log.info(
        `OPFS empty — recovering ref points from ZIPs for "${scenarioName}"...`
      );
      const result = await indexRefPointDefinitionsFromFolder(readFolder);
      const bucket = result.definitionsByScenario.get(scenarioName) ?? [];
      const written = await gapFillScenarioStore(opfsHandle, bucket);
      if (written > 0) {
        log.info(
          `Recovered ${written} ref points from ${result.zipFilesScanned} ZIPs`
        );
        return await loadAllRefPoints(opfsHandle);
      }
    } catch (err) {
      log.warn('Ref point recovery from ZIPs failed:', err);
    }
    return [];
  }

  /** `isWanted` is asked after the reading, which takes a while: what nobody
   *  waits for any more is not shown. */
  async function loadRefPoints(
    handle: FileSystemDirectoryHandle,
    isWanted: () => boolean
  ): Promise<{ refPointCount: number; observationCount: number }> {
    let refPointDefs = await loadAllRefPoints(handle);

    // OPFS recovery (Problem 2): when OPFS refPoints/ is empty and a read
    // folder with prior session ZIPs is available, recover full definitions
    // from ZIPs, persist them to OPFS, and re-load.
    if (refPointDefs.length === 0) {
      refPointDefs = await tryRecoverRefPointsFromZips(handle);
    }

    // D6(a): collapse sibling clusters (durable neighbor-cell twins, legacy
    // ids) IN MEMORY — display, capture-matching, and averaging all consume
    // merged definitions, so existing stores heal without any file rewrite.
    refPointDefs = mergeSiblingRefPoints(refPointDefs);

    const allObservations = flattenRefPointsToMarks(refPointDefs);
    const counts = {
      refPointCount: refPointDefs.length,
      observationCount: allObservations.length,
    };
    if (!isWanted()) return counts;

    // Compute averaged GPS per ref point ID for H3 + 2D map
    const averaged = averageGpsPerRefPoint(refPointDefs);

    // Populate the flat `refPoints` slice, the single source of truth. Each
    // averaged ref point becomes a single sidecar `RefPointEntry` with
    // `timestamp: 0` (sidecar imports are not live observations). The 3D
    // visualizer subscribes to `selectRefPointEntries` and renders one sphere
    // per cell; the proximity matcher uses `selectKnownAnchorsByCell` over the
    // same slice.
    deps.getStore().dispatch(
      setImportedRefPointEntries(
        averaged.map((rp) => ({
          id: rp.id,
          timestamp: 0,
          name: rp.name,
          rawGpsPoint: {
            id: `imported-${rp.id}`,
            latitude: rp.lat,
            longitude: rp.lon,
            ...(rp.alt !== undefined ? { altitude: rp.alt } : {}),
            timestamp: 0,
          },
        }))
      )
    );

    // NOTE: no direct 2D-map call here any more. The live minimap renders
    // ref points from the store via wireRefPointMapMarkers: the
    // setImportedRefPointEntries dispatch above is what feeds it. The previous
    // deps.mapOverlay.addPriorMarkers call was dead code: it ran at
    // scenario-selection time, before the lazily created overlay ever existed.

    return counts;
  }

  function abortActiveIndexing(): void {
    activeIndexing?.abort.abort();
    activeIndexing = null;
  }

  function reset(): void {
    abortActiveIndexing();
    deps.getStore().dispatch(setCurrentScenarioName(''));
    cachedOpfsScenarios = [];
  }

  return {
    handleOpenFolder,
    handleChooseSaveLocation,
    handleScenarioChange,
    loadAndDisplayRefPoints: (handle) => loadRefPoints(handle, () => true),
    abortActiveIndexing,
    getCurrentScenarioName: () =>
      deps.getStore().getState().scenario.currentScenarioName,
    setCurrentScenarioName: (name: string) => {
      deps.getStore().dispatch(setCurrentScenarioName(name));
    },
    getCachedOpfsScenarios: () => cachedOpfsScenarios,
    setCachedOpfsScenarios: (scenarios: string[]) => {
      cachedOpfsScenarios = scenarios;
    },
    reset,
  };
}
