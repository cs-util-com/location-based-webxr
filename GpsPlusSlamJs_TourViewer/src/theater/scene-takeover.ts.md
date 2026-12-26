# scene-takeover.ts

## Purpose

What becomes of the `scene.json` of before once its play is in a `play.json`. A page of before may still be open in a tab. It reads `scene.json` and nothing else, and emptying the bin that it finds there deletes the folders of those takes, also of one that came back into the scene since. So `scene.json` goes on without a bin.

## Public API

- `settleOldFile(files, sceneId, log) -> Promise<void>` - does what is not done yet, in this order, and nothing where all is done:
  1. reads `play.json` back: without a play in it nothing else happens;
  2. copies `scene.json` byte for byte to `scene-before.json`, reads that and compares it;
  3. writes `scene.json` without its bin (`kept-alone.ts`), when it has one.
- It rejects when the disk refuses a step or gives back something else than was written. `scene.json` is as it was then.

## Invariants & assumptions

- It is called while the scene is held against other tabs that know of its lock, which a page of before does, too.
- **It can end at any step and be asked again.** Before the last step `scene.json` is what it was; the last step replaces it as a whole or not at all.
- **A copy that holds a scene is never written over.** `scene.json` may be without its bin by then. The same goes for a copy that was spoilt later, unless `scene.json` has a bin: then that is not what this function wrote.
- The copy is made of every `scene.json`, also of one without a bin: that it is there says that the play was written (`playInFolder` in `scene-folder.ts`).
- A page of before can put a take into the bin of `scene.json` again. The next time the scene is opened that bin is taken out, too, and logged (`old page wrote`). A bin in a `scene.json` that is the same as its copy is none of that: this page was cut off after the copy. In that page nothing keeps a person from deleting such a take, and then from emptying the bin.
- The takes that are no longer named are folders of their own for a page of before: it offers them one by one.
- A `scene.json` that holds no scene is left alone.

## Example

```ts
await files.write(`${sceneId}/${PLAY_FILE}`, playText(scene, play));
await settleOldFile(files, sceneId, log);
```

## Tests

- `scene-takeover.test.ts` - each kind of old play with the page ended and the disk refusing at every step, what is left for a page of before after a take came back, a disk that gives back something else, a copy that is there already or was spoilt, and a page of before that wrote again.
