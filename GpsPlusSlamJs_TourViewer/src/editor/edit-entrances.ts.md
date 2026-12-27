# edit-entrances.ts

## Purpose

What each command of the desktop's page answers while the draft question is
open (`edit-lock.ts`'s `HeldAnswers`): the shell's stations, clipboard, edits
and folders, and the 3D view's edits. One place to read which ways into the
tour exist and that each is held.

## Public API

- `HELD_STATIONS`, `HELD_CLIPBOARD`, `HELD_EDITS`, `HELD_FOLDERS`,
  `HELD_SCENE_EDITS` - put in front of the commands with `askFirst`
  (`edit-main.ts`).

## Invariants & assumptions

- An answer reads as "not done" (`"refused"`, `false`, `null`, nothing), so a
  caller neither closes a field nor selects a thing that is not there.
- `PASSES` is for what only reads, selects, copies or asks by itself. Cut is
  held: it is the first half of a move.
- The session's own tables are beside the session (`editor-session.ts`): it
  is the last place before a file is read or written to the draft.

## Examples

```ts
const folders = askFirst(mayEdit, createFolderCommands(deps), HELD_FOLDERS);
```

## Tests

`edit-entrances.test.ts`: which commands pass, each other one asking once and
not running, the page putting every table in front, every gated action
dispatched only by the session or the folder commands (in every module the
page loads, the shared ones too), and the parts of the
page marked as looking only.

**What it cannot see:** a new listener in `edit-main.ts` that does work of its
own before it calls a held command. The command then refuses, but only after
that work.
