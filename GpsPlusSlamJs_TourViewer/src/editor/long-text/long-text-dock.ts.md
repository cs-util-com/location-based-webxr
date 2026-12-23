# long-text-dock.ts

## Purpose

The long text's part of the 3D view's inspector, put together: the
writer (`long-text-writer.ts`) the inspector shows while a free long text
is selected, the phone preview (`long-text-preview.ts`) over the 3D view,
the inspector's "Wider" width and whether the preview shows.

## Public API

- The head buttons it owns (`act`): `lt-preview`, `lt-wide`.
- `createLongTextDock(deps)` -> `LongTextDock`; deps: `document`, `box?`
  and `inspectorRoot?` (without both no preview, without `inspectorRoot`
  no width), `treeRoot`, `kept`, `writeBody`, `writeView`,
  `readNarration?`, `editNarration?`, `loadPicture(path)`, `say`, `changed()` (its state changed outside a
  draw: the preview's own close or open button).
  - `sync(model | null)` - the inspector's long text; returns the
    writer's node to show, or null. The same model as last time does
    nothing (the shell draws five times a second).
  - `state()` - `{ preview, wide }` for the head buttons' pressed state;
    null for one the page has no room for, which is not drawn.
  - `act(name)` - runs `lt-preview` or `lt-wide`; false for any other, and for
    one the page has no room for.
  - `flush()` - the writer's typing written now.

## Invariants & assumptions

- The preview exists only while a long text is selected; it opens shown
  (or as it was last left) and is removed with the selection.
- No preview exists on a phone (`phoneWidth`, 700 px wide or less): the
  3D view above the panels has no room for one, and its styles hid it
  while it was still laid out and its pictures read on each change. A
  phone turned wide gets it back on the next draw, and one turned back
  loses it; "Preview" only flips the remembered open state there.
- The inspector carries the class `lw` while it holds a writer and
  `lw-wide` while wider; the phone is laid out again once the width has
  eased (200 ms).
- The sheet's pictures are read by asset id through the tour's image
  assets.

## Tests

- `long-text-dock.test.ts` (jsdom, the window's width stubbed): a
  preview on a desktop, none on a phone, one coming and going as the
  phone turns, and none for "Preview" pressed on a phone.
- Through the shell in a browser: `playwright-tests/editor3d-long-text.spec.js`.
- Through the shell in jsdom: `editor-shell/editor-shell.test.ts` ("the long text's preview": the head names the selected text's view; "a save while typing": the writer's typing written on `flush`).

## Narration

The dock passes the shell's `readNarration` / `editNarration` (and `voiceMaxBytes`, the page's autosave cap, when given) to the writer as `narration: { read, edit, voiceMaxBytes }`.

On a page that lacks one of the two, the dock gives the writer none. The writer then still draws a section saying so, and offers a narration under a pressed Captions; the dock takes both out of the writer's node, once when it is made and after each update, click and key.

## As a panel

`long-text-panel.ts` wraps the dock as the long text's row of the inspector's kind panels (`../kind-panels/kind-panels.ts`); the shell no longer makes the dock itself.
