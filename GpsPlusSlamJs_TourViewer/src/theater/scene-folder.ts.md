# scene-folder.ts

## Purpose

What the store, the list and the import have to agree about: how the folder of a scene is called, when it is none that may be opened, and how its files are read.

## Public API

- `isSceneId(name) -> boolean` - whether a folder of this name is a scene. It is safe as a part of a path.
- `madeAt(sceneId) -> number` - when it was made, ms, by the clock of the phone that made it. Only for a name that `isSceneId`.
- `nameAfter(names, now, random) -> string` - a new name that sorts after all of `names`, also when the clock was set back.
- `markIn(files) -> string | undefined` - the file that says that the folder is no scene: `DELETED_FILE` (`scene-deleted`) or `IMPORTING_FILE` (`scene-importing`).
- `PLAY_FILE` (`play.json`) holds the play. `SCENE_FILE` (`scene.json`) held it before there was a `PLAY_FILE`, and `BEFORE_FILE` (`scene-before.json`) is that one as it was when the play was taken over (`scene-takeover.ts`).
- `movementsIn(files, sceneId) -> (takeId) -> Promise<StoredMovement | null>` - reads how the takes of a folder move.
- `playInFolder(files, sceneId, leftOut) -> { scene, playId, recorded, from, refused }` - the play of a folder, without a change to it. `from` is the file it is from, `null` where none holds one and it is a new play; `refused` are the files that hold none, with the reason, also a `play.json` that was lost, or one that is `from` and of which a clip outside the bin could not be used. There has to be a copy of each before it is written over. Rejects when the disk does not give a file, and with a `NewerPlay`.
- `playOf(name, text, leftOut, isStrict = false) -> { scene, playId, recorded, lost }` - the text of one of the two files as this page can use it; `isStrict` as `playIn` in `play-file.ts` has it. Throws an `Error` that says why it is none, or a `NewerPlay`; `leftOut` hears where something was not usable.
- `playIdOf(play, sceneId) -> string` - the name of the play: that of the file, else the scene that it was first made as.

## Invariants & assumptions

- A name is nine digits of time and four of chance, in base 36. The second half keeps two scenes of one moment apart.
- **`scene.json` is read only where no `play.json` holds a play.** Only `scene-takeover.ts` writes over it, and it is deleted with the whole folder alone. An empty file was made and never written, and counts for none.
- **A `play.json` that is empty or gone beside a `scene-before.json` was lost**, for that one is made after it. It is among the `refused`, as one that is spoilt.
- **A play that is read in place of a refused one comes without its bin** (`kept-alone.ts`). It is older than what was lost, and a take in its bin may have been back in the scene. Such takes are offered one by one, as any that no file names. Where the movement of a take cannot be read that is needed to say where the next one stands, `leftOut` hears of it. `scene-before.json` is read last, where `scene.json` holds nothing either.
- What a take needs that `scene.json` did not have is worked out when it is read: `leftAtS` (`withLeft` in `theater-document.ts`). The same file gives the same play each time.
- A marked folder is never opened, listed or written into. Its files are deleted before its mark.

## Example

```ts
const sceneId = nameAfter(await sceneIds(), Date.now(), Math.random());
const { scene } = await playInFolder(files, sceneId, (where) => log(where));
```

## Tests

- `scene-takeover.test.ts`, `scene-store.test.ts`, `scene-store.several.test.ts`, `scene-list.test.ts`, `scene-import.test.ts` - through the store.
