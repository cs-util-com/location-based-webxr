# kept-keys.ts

## Purpose

Names what is kept of a recording's training: the key a stretch is known
by, and the store keys of the files. Pure but for the hash.

## Public API

- `RESULT_FORMAT` - what a trained splat means. A developer raises it when
  a change moves or turns the splats or changes what the PLY says; the
  comment in the code says when.
- `stretchKeyOf(photoNames, trainer, resultFormat?) -> Promise<string>` -
  SHA-256 (64 hex digits) over the names of the photos the stretch trains
  on, in order, the kind of trainer and the result format. Rejects where
  Web Crypto is missing (a page without https), where the recording's
  reader fails first.
- `isStretchKey(key)`.
- `isContentKey(key)` - not empty and without a slash; asked where a job is
  taken (`kept-lock.ts`).
- `jobPrefix(contentKey)`, `jobRecordKey(contentKey)`,
  `stretchFileKey(contentKey, stretchKey, file)`,
  `stretchRecordKey(contentKey, stretchKey)` - the layout:
  - `<content key>/job`
  - `<content key>/<stretch key>/record`
  - `<content key>/<stretch key>/<random>.ply` and `.jpg`
- `contentKeyOf(key)` - the recording a store key belongs to, or null.
- `parseStretchFile(key) -> { stretchKey, file } | null` - null for the
  job's record and for every file this layout does not know.

## Invariants & assumptions

- **Not in the stretch key:** its position along the walk (another cut of
  the walk gives it to other photos), the page's version and the training
  settings (a new version must not throw away an hour of training). The
  last two are in the record, for the log.
- A content key holds no slash. The reader's is `local-file:` and hex.
  Under `a/b` the files would read back as those of `a`: never cleaned up,
  and listed and deleted as `a`.
- A file name stays below the 255 characters a file system takes: the
  longest, escaped, has about 170.

## Example

```ts
const key = await stretchKeyOf(["frame-1.jpg", "frame-2.jpg"], "gpu");
stretchRecordKey(recording.contentKey, key);
```

## Tests

`kept-keys.test.ts`: every part of the hash changes it; keys read back as
what they name, foreign ones as nothing.
