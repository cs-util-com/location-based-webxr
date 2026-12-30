# hud-enter-ar-gate.ts

## Purpose

The Enter-AR readiness gate of the recorder's setup screen: the permission status rows, the save-location flag, and the Enter-AR button/hint validation that combines them.

## Public API

- `setUnfinishedBlock(block)`: sets `hudState.unfinishedBlock` (the unfinished-zips sheet calls it after each change) and re-validates once the UI is initialised. The hint is `UNFINISHED_CHECKING_HINT` ("Checking for incomplete zips…") until the sheet's first load answers, then `UNFINISHED_HINT` while a decision is needed.
- `validateEnterButton(): void`: enables the Enter AR button iff (0) no recording's zip still needs a decision, (1) a save location is chosen, (2) mandatory permissions are ready, (3) a scenario is selected or a new-scenario name is entered; otherwise shows the matching hint. Throws if called before `initUI()` (reads `hudState.cachedElements`).
- `updatePermissionStatus(result: PermissionCheckResult, needed?: readonly MandatoryPermission[]): void` (`needed`: what the result insists on. Where it leaves the location out, its row says "Optional" or "Not needed", the button offers it until it was answered, and no error names it) - writes `hudState.permissionsReady`, renders the four permission rows (file storage, WebXR, GPS, camera), keeps the "Grant Permissions" button visible while any mandatory (AR/Location/Camera) or recommended (Compass) permission is ungranted, consolidates denied/mandatory errors into `#permission-error`, then re-runs `validateEnterButton()`. There is no Compass/orientation row, though `result.orientation` still keeps the button visible.
- `setPermissionsReady(ready: boolean): void` — `@internal` direct flag setter (tests / simulations).
- `setSaveLocationSelected(selected: boolean): void` / `getSaveLocationSelected(): boolean` - `@internal` save-location flag pair.

All are re-exported by [`hud.ts`](hud.ts) so HUD consumers and the wiring tests' `vi.mock('./ui/hud')` factories keep one seam; `hud.ts` also calls `validateEnterButton` internally (initUI wiring, `resetUIForNewRecording`, `populateScenarios`).

## Invariants & assumptions

- Shared flags (`permissionsReady`, `saveLocationSelected`, `unfinishedBlock`) and `cachedElements` live on [`hud-state.ts`](hud-state.ts.md)'s `hudState`; this module owns no state of its own.
- The folder-read step is deliberately NOT gated: it is an optional import/recovery step.
- Optional elements (`#enter-ar-hint`, `#permission-error`, `#btn-request-permissions`, per-permission rows) degrade gracefully when absent; only `cachedElements` is fail-fast.

## Example

```ts
import { updatePermissionStatus, validateEnterButton } from './ui/hud'; // via the hud seam
updatePermissionStatus(await checkAllPermissions());
validateEnterButton();
```

## Tests

Covered by the integration describes in `hud.test.ts` (`validateEnterButton`, `updatePermissionStatus — Grant Permissions button visibility`, permission-row rendering) — deliberately NOT moved with the extraction: they exercise the gate through `initUI()` + the real setup DOM, i.e. through the `hud.ts` seam the consumers use.
