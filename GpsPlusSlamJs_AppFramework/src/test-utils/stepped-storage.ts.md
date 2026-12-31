# stepped-storage.ts

## Purpose

Test-only: one browser's private storage as several tabs or pages open it, on the in-memory file system of `browser-mocks.ts`. Every change a tab makes is a step at which it can fail, die or be held, and every look can fail, so a test can try each point of a sequence in turn. Tabs share one lock manager; one that dies lets go of its locks, as in a browser.

## Public API

- `steppedStorage(dirName)`: the browser; `dirName` is the draft namespace that `keys()`, `text(key)` and `write(key, text)` mean (`keys(other)` lists another one). `root` is the origin's own folder.
- `.tab()`: a `Tab` with `nav` (`storage` and `locks`), the `steps` and `looks` taken so far, the switches `dieAt`, `failAt`, `failOf`, `tornOf`, `unreadable`, `garbled`, `failLookAt`, `failLooks`, `failLookOf`, `holdOf`, and `release()`, `die()`.

## Invariants

- A name that is not there is refused with `NotFoundError`, any other trouble with another error, as real storage does.
- A step's text is `create|write|close|remove <store key>`, a look's `find <store key>` or `list`.

## Tests

Used by `storage/scan-handover.test.ts` and the Tour Viewer's specs of the kept run.
