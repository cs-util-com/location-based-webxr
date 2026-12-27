# scene-list.ts

## Purpose

What a list says of a scene without opening it, for a tile with a small drawing of who plays when.

## Public API

- `contentOf(files, sceneId) -> Promise<SceneContent | null>` - what is in a scene; `null` when nothing is that anybody would miss (see below), or when the folder is marked as none. Rejects when the disk does not give the folder or its file, and with an `OtherVersion` for a play that another version of this page made.
  - `name` - what a person called it, or `null`. `importedFrom` - the scene it was made as, when it came from a file.
  - `lanes` - only those who play: `{ actorId, libraryId, name, figure?, place, takes }`, each take `{ takeId, startS, lengthS, isWaiting }` in the order they are played. `isWaiting`: nobody has decided about it, and opening the scene offers it. `place` is that among all who can play in the scene, so that a character has one colour everywhere. Somebody who was taken out and has a take that waits is among them, at the place where opening the scene brings them back. `figure` is what the play says of a figure of its own; its picture is not read.
  - `lengthS` - when the last take that is in the scene ends. A take that waits does not count.
  - `waiting` - how many takes wait. `unusable` - how much there is that this page cannot use: recordings, and scene files that were put aside. `refused` - how many of these are scene files.
- `hasCastOrScript(scene) -> boolean` - whether others play in it than in a new scene, or it has a script or something typed as one. A play in which nobody plays has no cast: nobody would miss it. `isPrepared(scene)` - that, or somebody in it has a base or settings of its own: something is in it without a take.
- `lanesOf(scene, kept, waiting) -> Lane[]` - the same for a scene that is open.
- `listed(sceneId, content | null, open) -> ListedScene` - the same with
  - `sceneId`, `madeAtMs` (when it was made, for one from a file the time of the original), `importedAtMs` (when it was taken in, or `null`).
  - `open` - `"here"`, `"elsewhere"`, `"no"` or `"unknown"`.
  - `isReadable` - `false` for a `content` of `null`: the disk did not give it, or it is of another version of this page. Nothing is known of what is in it.
  - `isOtherVersion` - tells the two apart: `true` when it stays so on this page. `listed` says `false`; `list` of the store knows better.

## Invariants & assumptions

- What a folder is that the scene does not name is decided by `takeIn` in `open-scene.ts`, as when the scene is opened.
- **No voice is opened.** Of the voice of a take that waits only the names of its files are looked at. Only where there is a single one it is asked for, to tell an empty one: that is what is left of a take that was cut off at once. So one difference is left: a voice of several files of which the first is empty waits here and cannot be read when the scene is opened. Nothing of it is deleted. The movement of such a take is read, for a take that was cut off has its length from there.
- **What is no content**: a scene without a name, without a take in any state, without a recording or a scene file that this page cannot use, whose characters are those of a new scene, with no base and no settings of their own, without a script, and beside whose takes there is no other file than `play.json`, `log.json`, `last-copy.json`, the pictures of figures and what a browser leaves there while it writes. The store deletes only such a scene unasked, so all others have to be in the list: one with nothing but a changed voice is, without lanes.
- Nothing is changed: a scene file that holds no scene stays where it is, and the takes beside it are listed as opening would offer them.
- **How sure `open` is.** `"here"` is certain. `"elsewhere"` and `"no"` are what the browser said when it was asked (`navigator.locks.query()`), and another tab can take or leave a scene a moment later. `"unknown"` is said by a browser that has no such question or did not answer. So a tile may show it, and only opening tells: that asks for the lock itself.
- A scene that is recorded in another tab at this moment has a take that waits.
- A take from the bin that an open page asks about again waits here, too: so its file has it.
- `importedFrom` can be a name of another kind than those of this page. Then `madeAtMs` is the time it was taken in.

## Example

```ts
const scenes = await store.list();
const copies = scenes.filter((one) => one.importedFrom === mine.sceneId);
```

## Tests

- `scene-store.several.test.ts` - that a scene with only settings, a cast or a script stays.
- `scene-list.test.ts` - through the store: what is said of a scene, that fifteen of them cost no voice and no write, that each folder is said to be what opening makes of it, empty, marked, spoilt and unreadable ones, and where one is open.
