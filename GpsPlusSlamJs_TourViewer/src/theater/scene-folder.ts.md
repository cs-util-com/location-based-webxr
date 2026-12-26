# scene-folder.ts

## Purpose

What the store, the list and the import have to agree about: how the folder of a scene is called, when it is none that may be opened, and how its files are read.

## Public API

- `isSceneId(name) -> boolean` - whether a folder of this name is a scene. It is safe as a part of a path.
- `madeAt(sceneId) -> number` - when it was made, ms, by the clock of the phone that made it. Only for a name that `isSceneId`.
- `nameAfter(names, now, random) -> string` - a new name that sorts after all of `names`, also when the clock was set back.
- `markIn(files) -> string | undefined` - the file that says that the folder is no scene: `DELETED_FILE` (`scene-deleted`) or `IMPORTING_FILE` (`scene-importing`).
- `PLAY_FILE` (`play.json`) holds the play. `OLD_FILE` (`scene.json`) held it in the versions before. It is not read: a folder or a file that has it and no `PLAY_FILE` is one of an older page.
- `playInFolder(files, sceneId, leftOut) -> { scene, playId, recorded, refused }` - the play of a folder, without a change to it, or a new one. `refused` is `{ file, reason }` for a file that holds none, or that has something `lost` (`play-file.ts`), else `null`. There has to be a copy of it before it is written over. Rejects when the disk does not give the file, and with an `OtherVersion`.
- `playOf(text, leftOut, isStrict = false) -> { scene, playId, recorded, lost }` - the text of the file as this page can use it; `isStrict` as `playIn` in `play-file.ts` has it. Throws an `Error` that says why it is none, or an `OtherVersion`; `leftOut` hears where something was not usable.

## Invariants & assumptions

- A name is nine digits of time and four of chance, in base 36. The second half keeps two scenes of one moment apart.
- A `play.json` that is empty was made and never written, and counts for none. So the play is a new one, and all takes in the folder are offered.
- A marked folder is never opened, listed or written into. Its files are deleted before its mark.

## Example

```ts
const sceneId = nameAfter(await sceneIds(), Date.now(), Math.random());
const { scene } = await playInFolder(files, sceneId, (where) => log(where));
```

## Tests

- `scene-refused.test.ts`, `scene-store.test.ts`, `scene-store.several.test.ts`, `scene-list.test.ts`, `scene-import.test.ts` - through the store.
