# Soft reset and imported ref points: follow-ups

The soft reset (`resetForNewRecording()` in `src/main.ts`) now carries the imported ref points into the fresh store and shows their count. These items came up next to that fix and are left for their own change.

## 1. The start of a recording drops the imported ref points for a moment

- `handleStartRecording` in `src/recording/recording-session-handlers.ts` creates a fresh store and then starts `loadPriorReferencePoints()` without waiting for it.
- Until that read of the scenario finishes, the live store holds no known anchors. A Capture tap in that window matches against an empty set and can create a second ref point for a cell that is already known.
- How long the window lasts depends on `loadAndDisplayRefPoints`, which can include a zip recovery; not measured.
- Next step: reproduce it as a test (a Capture tap between the swap and the end of the load), then carry the imported entries into the new store the same way the soft reset does (`selectImportedRefPointEntries`), or wait for the load before marks are accepted.

## 2. A clear in the soft reset that changes nothing

- When the read folder permission is lost, `resetForNewRecording()` dispatches `setImportedRefPointEntries([])` to the fresh store, which already holds no ref points.
- Keeping it guards against a future store factory that seeds entries; removing it is less code with the same behaviour, and the test "clears folder selection when read permission is lost" covers the outcome either way.
- Next step: remove it, or keep it with a comment that says why.

## 3. The Public API table in `src/main.ts.md`

- It is a 3-column table with very long cells, so a one-cell edit reflows every row and the diff hides what changed.
- Next step: convert it to nested bullets (one bullet per export, its type and description as sub-bullets), keeping every field.

## 4. A lesson for this package

- The unit-test store mock in `src/main.test.ts` returned the same object from every `createRecorderStore()` call, so a new store kept the old store's ref points and a store swap that dropped them passed every test. The mock now resets the ref points like the real store does.
- The package has no `docs/lessons-learned.md` yet; this is a candidate first entry: a store-factory mock must start each store in the real store's initial state for every slice a test reads after a swap.
