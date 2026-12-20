# `ui/hud-menu-items.ts`

## Purpose

The HUD menu's entries, as one list of `HudMenuItem`s for
`createHudOverflowMenu` (`hud-overflow-menu.ts`): today only the alignment
debug panel when `?debug=1` mounted it. Adding an entry is adding one object
here; the menu only lays the list out and hides its dots when no entry is
visible.

## Public API

- `HUD_MENU_KEEP_OUT_IDS`: the ids of the controls the open menu must never
  cover (its `keepOut`): Start, Stop, the recording dot, Mark Point, New
  Reference Point and the map pill of the recording row, and in replay the
  play/speed pill, the progress, the camera toggle and the replay map pill.
- `HudMenuDebugPanel`: the `toggle()` the debug entry calls (the debug
  wheel's).
- `createHudMenuItems({ getDebugPanel })`:
  - `getDebugPanel()`: the panel, or null without `?debug=1`.
  - Returns:
    - `alignment-debug` (group `debug`): shown iff `getDebugPanel()` is not
      null; closes the menu, then toggles the panel.

## Invariants and defensive measures

- **The debug entry is read at each open and layout**, so it follows the
  panel's existence without the menu knowing about `?debug=1`.
- **The menu closes before the panel opens**, so the two never stack.

## Example

```ts
const items = createHudMenuItems({
  getDebugPanel: () => debugWheel,
});
createHudOverflowMenu({ ...pillParts, items, isRecording, keepOut });
```

## Tests

- `hud-menu-keep-out.test.ts` (reads `index.html`): every keep-out id
  exists, and every button of the recording and the replay row sits inside
  a kept-out control.
- `hud-menu-items.test.ts`: no copy entries exist; the debug entry's
  visibility and close-then-toggle order.
