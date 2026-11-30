# `ui/unfinished-sheet.ts`

## Purpose

The setup screen's blocking sheet of recordings whose zip on the phone is incomplete. It is a port of the chosen prototype (`public/prototypes/unfinished-zip-1-alert-sheet/`), with its styles in `styles/unfinished-sheet.css` under `.uz`. The sheet has these parts:

- a card per recording, each with "Complete zip", "Save as a new file" and "Accept loss";
- a foot with "Complete all" and "Accept loss for all";
- two dialogs: the guide, which names the file to pick, and the loss confirm, which needs a tick.

The sheet is drawn from the store's `unfinishedSheet` slice with `textContent` only. Recording data never reaches `innerHTML`; the icons are SVG built from constant paths.

## Public API

- `wireUnfinishedSheet(storeRef, roots, actions, onBlocking, blockedOf)`:
  - draws from the current store and follows every store swap;
  - each attach calls `actions.refresh()`, because a new store knows nothing yet;
  - one delegated click maps `data-act` and `data-key` to the actions;
  - Escape leaves a dialog, never the sheet;
  - `onBlocking(blockedOf(state))` runs on each change, and `main.ts` passes it to `setUnfinishedBlocking`;
  - it returns a disposer that also removes the listeners.
- `renderSheet(sheet, state)`: draws the sheet and keeps the body's scroll position.
- `renderDialog(root, scrim, state, shownKey)`: draws the open dialog and returns its identity; a redraw with the same identity keeps the tick and the focus.
- `handleSheetClick(target, actions)`: the delegated click.
- `sheetShown(state, screen)`: true on the setup screen while there is a card or the load failed.
- `spaceLine(state)`: the one-line space warning, or null. It is shown on the sheet and in `#setup-space-line`.
- `cardHeading(card)`: the title (start date, else list time, else the folder name) and the duration, when both ends are known.
- `formatBytes(bytes)`.

## Roots (`index.html`)

- `#unfinished-sheet-backdrop`
- `#unfinished-sheet` (`.uz`, `role="alertdialog"`)
- `#unfinished-scrim`
- `#unfinished-dialog` (`.uz`)
- `#setup-space-line`

## Invariants

- Every button is disabled while a zip is written.
- A failure notice comes from the actions and keeps the card's three ways out.
- Focus moves to the sheet title when the sheet first shows, and to the dialog title when a dialog opens.

## Tests

- `unfinished-sheet.test.ts` (jsdom) covers:
  - when the sheet shows;
  - the load on attach and on swap;
  - cards (names first, "Status unknown") and click mapping;
  - progress and the disabled buttons;
  - the actions after a failure;
  - the guide and Escape;
  - the loss tick;
  - unblocking;
  - the space line;
  - the retry.
- `playwright-tests/session-packaging.spec.js` covers it in the browser.
