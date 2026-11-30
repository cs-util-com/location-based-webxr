# drop-empty-file.ts

## Purpose

Cleans up after a refused file write. `writeFileOrAbort` creates the file
before it writes, so a write refused by a full disk leaves a 0-byte file. A
loader that finds it fails to parse it, and a message saying "the file is
missing" is then false. This removes it.

## Public API

- `dropEmptyFile(folder, name): Promise<void>`: removes `name` from `folder`
  when it exists and is empty. Never rejects; a failure is logged as a
  warning.
- `dropEmptyFiles(folder, consider?): Promise<void>`: `dropEmptyFile` for
  every file directly in `folder` whose name `consider` accepts (all by
  default): the empty files a killed page's unclosed writes left. Lists
  first, then removes. Never rejects.

## Invariants and defensive measures

- Only an EMPTY file is removed. An aborted write keeps the earlier content,
  and a complete earlier file must survive the cleanup.
- Best effort: an absent file (the create failed), an unreadable one, or a
  folder that refuses the removal is logged as a warning and otherwise
  ignored, so the original write error stays the one the caller reports.
- One implementation for every app: the Recorder's session metadata write
  (`storage/opfs-storage.ts`), the Tour Viewer's recording folder
  (`recording-folders.ts`) and the Recorder's completion of an unfinished
  recording use it.

## Examples

```ts
try {
  await writeFileOrAbort(handle, json);
} catch (err) {
  await dropEmptyFile(folder, 'session.json');
  throw err;
}
```

## Tests

- `drop-empty-file.test.ts`: removes an empty file, keeps a file with
  content, ignores an absent file, survives a refused removal and warns.
- `drop-empty-file.property.test.ts`: over random folders, the named file
  is removed exactly when it is empty and no other file is touched.
- `drop-empty-file.test.ts`, `dropEmptyFiles`: the empty files the filter
  accepts go, a written file and a file the filter refuses stay.
