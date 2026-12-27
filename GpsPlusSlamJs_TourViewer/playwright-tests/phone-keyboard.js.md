# phone-keyboard.js

## Purpose

A phone's on-screen keyboard for the browser tests. A browser on a desk has none, so the visual viewport is made shorter and the page answers by its real path (`src/editor/editor-shell/phone-keyboard.ts`).

## Public API

- `fieldsOutOfSight(page, { fields, keyboards, topPx, at? }) -> Promise<string[]>` - focuses each field (`fields`, a selector each) over each keyboard (`keyboards`, heights in px) and tells which could not be seen whole. Empty: all of them could.
  - `topPx` - what stands above the panels: a field that begins higher is out of sight.
  - `at` - where down the field, from 0 to 1, something else may not lie over it. By default the middle.
  - A selector that finds nothing is told as well.

## Invariants & assumptions

- The keyboard is gone again when the call ends; the last field keeps the focus.
- The field before is left first, so one that is folded while another is typed in is there again.
- It waits three frames after each focus. The page brings a field into sight two frames after it was focused.

## Example

```js
expect(
  await fieldsOutOfSight(page, {
    fields: ['.ar-sheet [data-field="title"]'],
    keyboards: [200, 300],
    topPx: 0,
  }),
).toEqual([]);
```

## Tests

- `editor3d-phone.spec.js` (the docked panels) and `ar-layout.spec.js` (the sheet in AR) use it.
