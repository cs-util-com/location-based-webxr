# edit-commands.ts

## Purpose

The editor's five selection commands (Copy, Cut, Paste, Duplicate and
Delete) as data: for the selection and the clipboard as they are, whether
each could act and its title (what it would do, with its key, or why it
cannot). The Edit menu (`drawEditItems` in `editor-shell.ts`), the object
menu (a right click or a long press on an object in the 3D view, a right
click or the context-menu key on a tree row) and the ground menu's Paste
here all read these, so every place a command is offered agrees on when
it is. Pure: no DOM, no store.

## Public API

- `EDIT_COMMANDS` - `["copy", "cut", "paste", "duplicate", "delete"]`, the
  menus' order; `EditCommand` its member.
- `EditCommandState` - `{ enabled, title }`.
- `editCommandStates(doc, view, model, titleOf)` - every command's state
  for `view`'s selection in `doc`; `model` is the selection's inspector
  model (null: none), `titleOf` a station's title by its id.
- `pasteState(doc, view, titleOf)` - Paste alone.
- `pasteHereState(doc, view, station, titleOf)` - the ground menu's Paste
  here: the Paste of `station` (`station:<id>`, the one whose found circle
  was pressed) as if it were selected alone; `station` null: none was
  pressed.
- `pasteTitle(paste, titleOf)` - the title of a Paste `pasteOf` allows:
  "Paste into", "Move to", "Paste after" or "Move after" the station.
- The words: `NOTHING_TO_DUPLICATE`, `NOTHING_TO_DELETE`,
  `SEVERAL_PICKED` (Duplicate and Delete with several rows picked),
  `PASTE_HERE_NO_STATION`, `NEW_STATION_NO_GROUND` (the ground menu's New
  station here where no ground has loaded).

## Invariants & assumptions

- Copy, Cut and Paste are enabled exactly when `clipboard.ts` (`copyOf`,
  `cutOf`, `pasteOf`) would act, and a disabled one's title is that
  rule's reason: a menu never offers a click the page then refuses.
- Duplicate is enabled exactly when the bottom bar offers it
  (`barActions`); Delete for any selection but a code (read-only here).
- With several rows picked, Duplicate and Delete are off, titled
  `SEVERAL_PICKED`: the page runs them on the selection alone (the last
  row picked), while Copy and Cut act on the whole pick, so a menu opened
  on one picked row would otherwise delete or duplicate another.
- Paste and Duplicate are off while a paste or a duplicate still runs
  (`view.duplicating`), titled `EDIT_STILL_RUNNING`: a second one would
  make nothing. Their outcome is the page's toast.
- Paste here with a station equals Paste with that station selected and
  nothing picked. Outside every circle it says `PASTE_HERE_NO_STATION`
  once there is something to paste and nothing runs; otherwise the
  clipboard's own reason (nothing copied) or `EDIT_STILL_RUNNING` comes
  first.

## Examples

```ts
const states = editCommandStates(doc, view, inspectorModel(view), titleOf);
for (const command of EDIT_COMMANDS) {
  setItemDisabled(items[command], !states[command].enabled);
  items[command].title = states[command].title;
}
```

## Tests

- `edit-commands.test.ts`: nothing selected and nothing copied, each
  saying why; a note's Copy, Cut, Duplicate and Delete with their keys; no
  Delete for a code, Duplicate for a story and a folder; Duplicate and
  Delete off with several rows picked, Copy still on; Paste and
  Duplicate off while one runs; Paste's titles for a copy, a cut, copied
  and cut stations; Paste here into the pressed station, refused outside
  every circle, while a paste runs and for a cut into its own station.
- `edit-commands.property.test.ts` (fast-check): for any selection, pick
  and clipboard, Copy, Cut and Paste enabled exactly when `clipboard.ts`
  would act, with its reason or its title; Duplicate and Delete never
  enabled with two or more rows picked; Paste here with a station is
  the Paste of that station selected.
- Through the shell: "the context menus" and "the Edit menu's Copy,
  Paste, Duplicate and Delete" in `editor-shell.test.ts`.
