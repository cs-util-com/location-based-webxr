# Folder Manager

## Purpose

Encapsulates folder/save-location selection, scenario management, and OPFS scenario caching.

## Public API

### `createFolderManager(deps: FolderManagerDeps): FolderManager`

Factory function that creates a folder manager instance with injected dependencies.

**Returned methods:**

- `handleOpenFolder()`: opens the folder dialog, so call it within the tap. It then reads the recordings (`deps.readRecordings`), adds the folder's scenarios to the known ones, and indexes the reference points. Nothing of it holds a recording up. On a device that cannot record it only reads the recordings. A cancelled dialog changes nothing; every other failure is `folderFailed` in the store with its reason.
- `handleChooseSaveLocation()`: opens the save dialog for the zip. Chosen, cancelled or failed lands in `startScreen.saveFile`.
- `handleScenarioChange(name)`: makes a scenario the current one and loads its reference points. When it is not in the browser's storage and a folder is open, its directory is created so that the points can be recovered into it. Without a folder, the default scenario and a name given on this page count as empty, also when another one was chosen in between, because they have no directory before their first recording; any other one is an error. The points of the scenario before are cleared at once.
- `loadAndDisplayRefPoints(handle)`: loads reference points, collapses sibling clusters in memory (`mergeSiblingRefPoints`: durable neighbour twins and legacy ids heal without file rewrites), averages the GPS of each id, and dispatches them to the store. Returns `{ refPointCount, observationCount }`.
- `getCurrentScenarioName()`, `setCurrentScenarioName(name)`: the `scenario` slice.
- `getCachedOpfsScenarios()`, `setCachedOpfsScenarios(scenarios)`: the scenarios found in the browser's storage.
- `abortActiveIndexing()`: aborts a running indexing pass; a no-op otherwise.
- `reset()`: aborts a running pass and empties the scenario name and the cached scenarios.

### `FolderManagerDeps`

- `getStore()`, `showError(text)`, `updateStatus(text)`.
- `readRecordings(folder)`: reads the folder's recordings into the store (`ui/older-recordings.ts`). It never rejects.
- `onIndexingSettled?(outcome)`: the end of an indexing pass, for the toast. Its progress is in the store (`pointsImport`).

UI functions are injected (not imported directly) to respect the `storage/ → ui/` dependency boundary rule enforced by dependency-cruiser. The module has no DOM access.

## Invariants & Assumptions

- A device that cannot record needs neither a scenario nor reference points for a next recording, so neither is read there.
- **Eager indexing pass:** `indexRefPointDefinitionsFromFolder` scans all ZIPs newest-first and groups definitions per scenario; each bucket is **gap-filled into its own scenario store** via the side-effect-free `getScenarioDirectoryHandle` (strict routing, no cross-scenario bleed). The gap-fill acceptance is first-accepted-wins over newest-first buckets: a definition is written only if its H3 cell is not covered by an existing entry or an earlier-accepted definition, exactly or as a `h3CellsMatch` gridDisk neighbor (`isCellCovered`; legacy non-H3 ids compare exactly). Existing entries are never modified; the newest recording wins a neighbor cluster.
- **Single-flight:** a new folder pick (or `reset()`/`abortActiveIndexing()`) aborts the running pass, and a folder replaced while its scenarios were read (or could not be read) starts none (`AbortError` settles as `{status: 'aborted'}`, never as an error). The pass never throws - failures are in the store and in `onIndexingSettled({status: 'error'})`.
- **Current-scenario refresh (early publish):** the active scenario's bucket is persisted FIRST and published immediately once durable, `loadAndDisplayRefPoints` re-run (store dispatch, map markers, status line), without waiting for the other scenarios' buckets; the end-of-pass refresh only runs if the active scenario changed meanwhile. The "active scenario" is resolved robustly (`resolveActiveScenarioName`: `scenario.currentScenarioName` → `recording.sessionMetadata.contextTag` → the default scenario); the fallback covers an empty scenario slice (each recording used to start on a fresh store with an empty one; the reset now keeps the slice).
- **Lazy safety net:** `loadAndDisplayRefPoints` still triggers recovery when a scenario's store is empty and a read folder is open — it runs the same indexing pass but persists **only the current scenario's bucket** (D4a; Slice 5b). It no-ops while an eager pass is live (no double-scan/double-write).
- A load that ends after another scenario was chosen or named shows nothing.
- The scenarios of the browser's storage, of the folder and of its zips are merged without duplicates. The current scenario stays the current one.
- `loadAndDisplayRefPoints` clears existing visualized ref points before displaying new ones.
- **Ref-point import**: `loadAndDisplayRefPoints` dispatches `setImportedRefPointEntries` into the flat `refPoints` slice - the canonical store source for the H3 matcher. Each averaged ref point becomes a single `RefPointEntry` with `timestamp: 0` (sidecar entries are not live observations) and a synthesised `rawGpsPoint` carrying the averaged lat/lon and (optional) altitude. (The legacy `deps.setImportedRefPoints` double-write was removed.) Conflict rule: when an action-log replay (the action-loader translator) later appends `addRefPointEntry` rows for the same H3 cell, the new entries are appended after the sidecar entries; `selectKnownAnchorsByCell` keeps the first-non-null-`name` per cell, so the human-readable label from the sidecar wins for the `displayName` while live observations still contribute their own lat/lon snapshots to `state.refPoints.entries` for downstream consumers.
- Each dialog needs only its own picker: `isExternalStorageSupported('save-file')` for the file, `'folder'` for the folder.

## Examples

```ts
const folderManager = createFolderManager({
  getStore: () => store,
  showError,
  updateStatus,
  readRecordings: (folder) => olderRecordings.read(folder),
});
await folderManager.handleOpenFolder();
```

## Tests

- `folder-manager.test.ts`: opening a folder on a device with and without AR, both dialogs with their failures, a scenario change (one that ends late, one that fails, one without a directory), loading and averaging reference points, reset, and the indexing pass (per scenario, gap fill, the newest wins, early refresh, single flight, failure and abort, the lazy recovery).
