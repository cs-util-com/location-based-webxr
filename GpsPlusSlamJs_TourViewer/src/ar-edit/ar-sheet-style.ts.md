# ar-sheet-style.ts

## Purpose

The styles of the AR sheet (`ar-sheet.ts`). The sheet draws the desktop
inspector's own elements, so it takes the inspector's own rules
(`editor/editor-shell/inspector.css`, `editor/long-text/long-text-editor.css`)
and adds `ar-sheet.css` (where it stands, larger text, a finger's sizes) and
`ar-add-list.css` (the list behind "Add").

## Public API

- `sheetStyles(shared, own)` - one stylesheet: `shared` inside
  `@scope (.ar-sheet)`, with what it sets on `:root` set on the sheet, then
  `own` as it is.
- `addSheetStyles(doc)` - puts them into `doc.head`, once per document.

## Invariants & assumptions

- **The page keeps its look.** The inspector's class names (`.chip`,
  `.note`, `.num`) are the page's too. The scope holds them inside the sheet.
- **A scoped rule wins over an equally specific one outside.** So a rule of
  `ar-sheet.css` that changes a property of a shared one is more specific:
  it names `.ar-sheet` as well.
- The page's design system stands in cascade layers, so every rule here
  wins over it. What only the design system sets (a letter spacing, a
  shadow) comes through and is taken back in `ar-sheet.css`.
- `@scope` needs Chrome 118. The page's AR runs in Chrome on Android only.
- The styles are text in the late part's script (`?inline`), so nothing of
  them loads before the first edit.

## Examples

```ts
sheetStyles(":root { --a: 1px } .chip { gap: var(--a) }", ".ar-sheet {}");
// @scope (.ar-sheet) { :scope { --a: 1px } .chip { gap: var(--a) } }
// .ar-sheet {}
```

## Tests

`ar-sheet-style.test.ts` reads the stylesheets off the disk: the
scope holds every shared rule, `:root` is gone, each own rule names the
sheet, one style element. How it looks on a phone's sizes is measured in
`playwright-tests/ar-layout.spec.js`.
