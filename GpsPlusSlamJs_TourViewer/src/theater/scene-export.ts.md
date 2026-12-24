# scene-export.ts

## Purpose

What a person takes away of a scene: the takes they kept or have not decided about in one zip, or the log alone.

## Public API

- `exportScene(opened, scene, log, now) -> Promise<{ name, blob }>` - `scene.json`, `log.json`, a folder for each take that is in it, and the `scene-refused-*.json` that were put aside. `scene` and `log` are given as they are now, so an unsaved change is in it. Rejects when a file cannot be read.
- `exportLog(sceneId, log, now) -> { name, blob }` - the log's text as a file.
- Neither writes to the device or asks where to save.

## Invariants & assumptions

- **Takes that somebody decided against, `dropped`, `replaced` or `deleted`, have no files in the zip**: nobody expects their voice in a file that they hand on. Their entries in `scene.json` stay; they hold times, no sound and no movement.
- Kept takes are in it and those the scene does not name: takes nobody has decided about, and folders that cannot be read as a take. So are takes the disk did not take.
- The files are those on the disk, byte for byte, and only those this code writes: no swap file of a browser.
- Names: `YYYY-MM-DD-HHMM-theater-<4>.zip` and `...-theater-log-<4>.json`, the four the end of the scene's name.
- The zip holds a person's voice and movement. The log does not.

## Example

```ts
const { name, blob } = await exportScene(opened, scene, log.text(), new Date());
```

## Tests

- `scene-export.test.ts` - the zip read back and compared with the disk, takes that were decided against, files that are not ours, a scene file that was put aside, a full disk, a file that cannot be read, and the log alone without a byte of a voice.
