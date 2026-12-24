# scene-files.ts

## Purpose

Files in folders on this device, for recorded scenes. The seam between what a scene keeps (`scene-store.ts`) and the browser's private file system.

## Public API

- `SceneFiles` - paths are names joined by `/`; the empty path is the root.
  - `list(folder) -> { folders, files }` - names; empty when the folder is not there.
  - `read(path) -> Blob | null` - `null`: there is no such file.
  - `write(path, data)` - the whole file; makes its folders.
  - `remove(path)` - a file, or a folder with everything in it. None there is fine.
- `sceneFilesIn(folder) -> SceneFiles` - over any `FileSystemDirectoryHandle`.
- `deviceSceneFiles(navigator.storage) -> Promise<SceneFiles>` - the folder `theater` of the private file system. Rejects with an `Error` whose message can be shown when the browser gives the page none (a private window, an old browser).

## Invariants & assumptions

- "Not there" and "cannot be read" are never mixed up: only a missing name is an empty answer, every other failure rejects. A caller must not take a slow or broken disk for an empty one.
- A write that fails leaves the file as it was. Where there was none, an empty file stays: the browser makes the name before the content.
- Deleting a folder is not one step for the disk, and its order is unknown. A page that ends in between leaves some of the files.

## Example

```ts
const files = await deviceSceneFiles(navigator.storage);
await files.write("scene/scene.json", text);
```

## Tests

- `scene-files.test.ts` - over the framework's in-memory file system: read back, missing names, deletion, a disk that fails, a browser without private files.
