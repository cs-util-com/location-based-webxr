# shell-edit-commands.ts

## Purpose

The writes an inspector's page gives it, as types: shared by the desktop's
shell, the kinds' panels and the page in AR, so that none of them has to name
the shell for it.

## Public API

- `TypedEditOutcome` - `"written"`, or `"refused"` (said by the page; the
  typed text stays in its field).
- `ShellEditCommands` - the page's edits, each one undo step. An optional one
  a page leaves out takes its controls with it.

`editor-shell.ts` passes both on for the modules that take them from there.

## Invariants & assumptions

- Types only: the module loads nothing.
- A page that has fewer of them picks from this list
  (`../../ar-edit/ar-edit-commands.ts`), so a changed signature reaches every
  page.

## Examples

```ts
const edits: Pick<ShellEditCommands, "text"> = {
  text: (id, text) => (rename(id, text) ? "written" : "refused"),
};
```

## Tests

Held by the type check; the commands themselves by `../after-edit.test.ts`
and `../../ar-edit/ar-edit-commands.test.ts`.
