# scene-folder.ts

## Purpose

What the store, the list and the import have to agree about: how the folder of a scene is called, when it is none that may be opened, and how its file is read.

## Public API

- `isSceneId(name) -> boolean` - whether a folder of this name is a scene. It is safe as a part of a path.
- `madeAt(sceneId) -> number` - when it was made, ms, by the clock of the phone that made it. Only for a name that `isSceneId`.
- `nameAfter(names, now, random) -> string` - a new name that sorts after all of `names`, also when the clock was set back.
- `markIn(files) -> string | undefined` - the file that says that the folder is no scene: `DELETED_FILE` (`scene-deleted`) or `IMPORTING_FILE` (`scene-importing`).
- `sceneIn(text, leftOut) -> TheaterScene` - the text of a scene's file as this page can use it. Throws an `Error` that says why it is none; `leftOut` hears where something was not usable.

## Invariants & assumptions

- A name is nine digits of time and four of chance, in base 36. The second half keeps two scenes of one moment apart.
- A marked folder is never opened, listed or written into. Its files are deleted before its mark.

## Example

```ts
const sceneId = nameAfter(await sceneIds(), Date.now(), Math.random());
const scene = sceneIn(await file.text(), (where) => log(where));
```

## Tests

- `scene-store.test.ts`, `scene-store.several.test.ts`, `scene-list.test.ts`, `scene-import.test.ts` - through the store.
