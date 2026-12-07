# Draft records written only on change: what the settings retry leaves open

Status: open.

The fix in `src/tour-document-draft.ts` writes a refused settings record again at the next edit (`settingsUnsaved`). These points stay open beside it.

- **The desktop open drops a record whose station no record holds, without a word.**
  - **What:** `src/editor/editor-draft.ts` (the open's `knownStations` filter) reads a record of an id the file lacks, with no `seen` base and a station neither the file nor the settings record knows, as a note deleted elsewhere; it is counted as replaced and its files removed. The phone's reader keeps such an object and mints its station again from its pose.
  - **Why it matters:** with the retry, the window is a tab closed between a refused settings write and the next edit. A placement there is lost on the desktop, and the open does not say that part of the draft did not read; the refusal itself was said when it happened.
  - **Suggested change:** read such a record as the phone does (the station minted again from the object's pose), or count it among the parts that did not read (`unreadDraft`), with a shared-behaviour row for a tab closed right after the refusal.
- **The codes record has the same change-only trigger.**
  - **What:** `followDocument` writes the codes record only when `codesRecord` changes, so a refused write of it stays refused until the codes change again. The property's fault space never refuses the codes key.
  - **Why it is weaker:** the record is a whole snapshot (the code in hand and the levels the hosted zip lacks), and no object or station names a level by id, so no later write leaves a record that points at a missing one. A lost level is said when its write is refused.
  - **Suggested change:** a `codesUnsaved` twin of `settingsUnsaved`, and the codes key added to the property's refused families, so this class is caught where it can recur.
- **The flag turns true only when the refused write resolves.**
  - **What:** an edit issued while a settings write is still in flight reads `settingsUnsaved` as false. The phone awaits each change's writes (`backedUp`); the desktop's listener does not, so two desktop edits inside one write's latency both skip the retry, and a third makes it.
  - **Suggested change:** mark the record unsaved when a write is issued and clear it only when the latest one lands, at the cost of one redundant write for an edit inside the window.
- **The phone's flag is guarded by tour, not by open, and covers `saveSettings` writes only.**
  - **What:** in `src/creator-draft.ts` a refused write still in flight across a close and a reopen of the same tour sets the flag for the new open (cost: one redundant write). The two direct record removals (`writeSettings(..., null)`) bypass the counter, so a landed removal does not clear a flag an earlier refusal left set.
  - **Suggested change:** move the counter and the flag into `writeSettings`, guarded by `ctx.openGeneration` as `present` is, so every record write decides it.
