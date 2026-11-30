# `ui/hud-menu-items.ts`

## Purpose

The HUD menu's entries, as one list of `HudMenuItem`s for
`createHudOverflowMenu` (`hud-overflow-menu.ts`): Copy log for everyone,
and the alignment debug panel when `?debug=1` mounted it. Adding an entry is
adding one object here; the menu only lays the list out.

## Public API

- `HUD_MENU_COPY_LOG_LABEL` (`Copy log`), the title of the manual-copy
  sheet as well. The debug entry's label (`Alignment debug panel`) is
  module-private.
- `HUD_MENU_KEEP_OUT_IDS`: the ids of the controls the open menu must never
  cover (its `keepOut`): Start, Stop, the recording dot, Mark Point, New
  Reference Point and the map pill of the recording row, and in replay the
  play/speed pill, the progress, the camera toggle and the replay map pill.
- `HudMenuDebugPanel`: the `toggle()` the debug entry calls (the debug
  wheel's).
- `createHudMenuItems({ copyLog, getDebugPanel })`:
  - `copyLog`: the `CopyLogDeps` of `copy-log-button.ts` (text, clipboard
    write, toast).
  - `getDebugPanel()`: the panel, or null without `?debug=1`.
  - Returns, in order:
    - `copy-log`: always shown; runs `copyLogWithFeedback` on the row, closes
      the menu after a copy and opens the manual-copy sheet after a refusal.
      Its `notify` drops the refusal's error toast (the sheet says it); the
      other toasts pass through.
    - `alignment-debug` (group `debug`): shown iff `getDebugPanel()` is not
      null; closes the menu, then toggles the panel.

## Invariants and defensive measures

- **Copy log ends visibly on both outcomes**: a toast after a copy; after
  a refusal the menu stays open on the sheet, which says the browser
  refused, so the text can be copied by hand. No error toast is shown on
  top of the sheet (the summary's own Copy Log button keeps its toast). The row is busy (disabled, busy label) while the write runs.
- **The debug entry is read at each open**, so it follows the panel's
  existence without the menu knowing about `?debug=1`.
- **The menu closes before the panel opens**, so the two never stack.

## Example

```ts
const items = createHudMenuItems({
  copyLog: { getText: currentLogText, notify: toast },
  getDebugPanel: () => debugWheel,
});
createHudOverflowMenu({ ...pillParts, items, isRecording, keepOut });
```

## Tests

- `hud-menu-keep-out.test.ts` (reads `index.html`): every keep-out id
  exists, and every button of the recording and the replay row sits inside
  a kept-out control.
- `hud-menu-items.test.ts`: the copied path (write, toast, menu closed, row
  enabled), the refused path (no error toast, sheet with the text, menu kept),
  and the debug entry's visibility and close-then-toggle order.
