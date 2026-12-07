# Draft records written only on change: what the settings retry leaves open

Status: open.

The fix in `src/tour-document-draft.ts` writes a refused settings record again at the next edit (`settingsUnsaved`). These points stay open beside it.

- **First: a placement at a new station is lost on the desktop when its settings record does not land.**
  - **What:** `src/editor/editor-draft.ts` (the open's `knownStations` filter) reads a record of an id the file lacks, with no `seen` base and a station neither the file nor the settings record knows, as a note deleted elsewhere; it is counted as replaced and its files removed, and the open does not say that part of the draft did not read. The phone's reader keeps such an object and mints its station again from its pose, so the two readers disagree on that record shape.
  - **Why it comes first:** object records and the settings record go into separate queues. A tab closed after an object's record landed and before the settings record that names its new station landed loses that object at the next desktop open, with no refusal at all: the retry in this fix never runs. With a refusal, the window is a tab closed before the next edit, and the refusal notice is said once per open (`told`), so a second refusal in the same open is silent.
  - **Suggested change:** one reader shape for both pages: read such a record as the phone does (the station minted again from the object's pose), or count it among the parts that did not read (`unreadDraft`). Pin it with shared-behaviour rows for a tab closed between the two queues and right after a refusal.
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
