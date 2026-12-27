# scene-removal.ts

## Purpose

How a scene of this phone is deleted: held against other tabs, marked so that no page opens what is left of it, then emptied.

## Public API

- `createSceneRemoval({ files, locks, log }) -> SceneRemoval`
  - `removeForeign(sceneId) -> "gone" | "left" | "unsure" | "busy" | "other"` - deletes a scene that another version of this page made, which this one cannot open. `busy`: another tab has it. `other`: it is none of these any more; nothing was deleted. Rejects when it could not begin (the scene is as it was then), and with a `NoLocks` where nobody knows whether another tab has it.
  - `hold`, `isMarked`, `markDeleted`, `clear` - the steps of it, for `scene-store.ts`, which deletes the scene that is open and finishes deletions that were interrupted.
- `Removal` - what became of it: `gone`, `left` (it is not opened any more; the next page deletes the rest), `unsure` (the disk did not say; none of its files are gone).
- `NoLocks`, `SceneLocks`, `LOCKS` - the locks by which tabs tell each other which scene they have.

## Invariants & assumptions

- **The mark is the first that is written and the last that goes.** A page that ends in between leaves a scene that no page opens, and `openLast` of the store finishes it.
- **Whether a scene is of another version is looked at again**, once it is held: the list may be old, and one that can be opened is never deleted unseen here.
- What is in such a scene is not known, so nobody can be told, and no copy of it be saved.

## Example

```ts
const removal = createSceneRemoval({ files, locks, log });
if ((await removal.removeForeign(sceneId)) === "gone") await refresh();
```

## Tests

- `scene-cards.test.ts` - a scene of another version that is deleted, held by another tab, readable by now, on a disk that refuses or keeps a part of it.
- `scene-store.test.ts`, `scene-store.several.test.ts` - the same steps for the scene that is open, with a page that dies at each of them.
