# file-drop.ts

## Purpose

A file dropped anywhere on a page that opens files.

## Public API

- `attachFileDrop({ win, over, file, signal })`. `over(true)` while a file is held over the
  page, `file(file)` once it is dropped. `signal` ends the listening.

## Invariants & assumptions

- The first file counts, whatever it is: who takes it judges it.
- Something dragged that is no file changes nothing. The browser never opens what is dropped
  in place of the page.

## Example

`attachFileDrop({ win: window, over: show, file: open, signal })`.

## Tests

`file-drop.test.ts`, `../splat-live/live-opening.test.ts`.
