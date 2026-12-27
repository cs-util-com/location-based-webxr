# Draft records written only on change: what the settings retry leaves open

Status: partially done (two items done; four remain open).

The fix in `src/tour-document-draft.ts` writes a refused settings record again at the next edit (`settingsUnsaved`). These points stay open beside it.

- **Done: a placement at a new station is lost on the desktop when its settings record does not land.**
  - **What:** `src/editor/editor-draft.ts` no longer drops an unknown-station record with no `seen` base; restore seats it by the station rule as the phone does, and `src/creator-draft.ts`'s `follow` sets `settingsUnsaved` when copying the settings record fails.
- **`opfs-draft-store.ts` `keys()` turns a failed listing into `[]`.**
  - **What:** `keys()` catches directory listing errors and returns an empty array. In `src/creator-draft.ts`, `follow` iterates `await from.keys()`: when listing fails, the loop copies nothing, returns `true`, and `warnNoBackup` is never called.
  - **Suggested change:** distinguish a failed listing from an empty namespace in the `DraftFileStore` contract, and have `follow` treat a failed listing as a copy failure that sets `settingsUnsaved` and calls `warnNoBackup`.
- **Done: a tab closed in the middle of an undo loses no station's move.**
  - **What:** when an undo brings a station back, `followDocument` lets the settings record land before the object's own writes.
- **The codes record has the same change-only trigger.**
  - **What:** `followDocument` writes the codes record only when `codesRecord` changes, so a refused write of it stays refused until the codes change again. The property's fault space never refuses the codes key.
  - **Why it is weaker:** the record is a whole snapshot (the code in hand and the levels the hosted zip lacks), and no object or station names a level by id, so no later write leaves a record that points at a missing one. A lost level is said when its write is refused.
  - **Suggested change:** a `codesUnsaved` twin of `settingsUnsaved`, and the codes key added to the property's refused families, so this class is caught where it can recur.
- **The flag turns true only when the refused write resolves.**
  - **What:** an edit issued while a settings write is still in flight reads `settingsUnsaved` as false. The phone awaits each change's writes (`backedUp`); the desktop's listener does not, so two desktop edits inside one write's latency both skip the retry, and a third makes it.
  - **Suggested change:** mark the record unsaved when a write is issued and clear it only when the latest one lands, at the cost of one redundant write for an edit inside the window.
- **The direct record removals do not touch the flag.**
  - **What:** in `src/creator-draft.ts` the two record removals (`writeSettings(..., null)`) do not go through `saveSettings`, so a landed removal does not clear a flag an earlier refusal left set (cost: one redundant write at the next edit).
  - **Suggested change:** set the flag in `writeSettings`, so every record write decides it.
