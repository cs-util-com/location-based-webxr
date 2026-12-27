# One reader of the browser's storage - follow-up

`src/page-storage.ts` gives `localStorage`, or null where reading it throws. The
two splat pages use it. The same few lines still stand on their own in three
other modules of this package:

- `src/editor/editor-shell/editor-shell.ts`, the bottom panel's tab and the
  docked layout.
- `src/editor/edit-main.ts`, `browserStorage()`.
- `src/editor/long-text/kept-store.ts`, `defaultStorage()`. It reads
  `globalThis.localStorage` and gives null where there is none at all, so the
  shared function has to do that too before this one can go.

Nothing is wrong today: each copy behaves the same in a browser. Moving them over
is a change of its own, with the editor's tests as its gate.
