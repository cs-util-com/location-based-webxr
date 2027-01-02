# ar-edit-loader.ts

## Purpose

Loads the code that edits an item in AR (`ar-edit/index.ts`). It brings the
desktop editor's inspector along, so it is no part of what a visitor's or a
creator's page loads at its start.

## Public API

- `createArEditLoader({ fetchPart?, reachHost?, idle? })` - returns an `ArEditLoader`.
  - `load()` - the code, as an `ArEditPart` (`ar-gesture-host.ts`). One
    fetch, shared by every call. Rejects with `HostOutOfReach` when the
    page's host does not answer or the code did not come within
    `LOADED_WITHIN_MS` (20 s) of this call, and with the browser's own error
    when the code itself failed; the next call then tries again.
  - `ahead()` - the same at an idle moment, at the latest after ten
    seconds. Failures stay silent.
  - `fetchPart`, `reachHost`, `idle` - given by tests; by default the
    `import()`, a `HEAD` request for the page's own script past the browser's
    copy, and `requestIdleCallback` (a timeout where the browser has none).
- `inTime(work, late?)` - `work`'s answer or its own error, or a
  `HostOutOfReach` once `LOADED_WITHIN_MS` have passed; `late` runs just
  before that. `work` itself goes on. Also limits the Worker that makes a
  picture smaller (`ar-edit/ar-smaller-picture.ts`).

## Invariants & assumptions

- **The only module at the top of `src/` that names `ar-edit/`, and only in
  an `import()`** (`config/.dependency-cruiser.cjs`). The build makes a
  part of its own of it, whose size `app-bundle.test.ts` limits.
- **The host is asked before every `import()`.** Chrome keeps a failed
  `import()` for the page's life, so one try in a dead spot, even the one
  ahead of the first "Edit", would take the editing away until the page is
  loaded again. A connection lost between the answer and the last file still
  does that; the page then says to load it again (`creator-ar-edit.ts`).
- **Each call has a time limit of its own.** On a weak signal a request hangs
  instead of failing, and "Opening…" would stand for minutes. The limit
  counts from the call, not from the fetch it shares: one that began ahead
  may have hung for a while when "Edit" is tapped. After the limit the next
  call asks anew.
- **Code that came is kept** for the page's life, also when it came too late
  for the call that asked, and needs no connection after that: the host is
  not asked again. Code that is only in the browser's own cache still needs
  the host's answer, because nothing tells whether all of its files are
  there, and an `import()` that fails is lost for the page.
- It keeps no state of the page: whether the sheet is opening is the
  store's (`creator-selection-slice.ts`).

## Examples

```ts
const loader = createArEditLoader();
loader.ahead(); // an AR session started
const { createArSheet } = await loader.load(); // "Edit"
```

## Tests

`ar-edit-loader.test.ts`: one fetch, no `import()` in a dead spot, a retry
after either failure and after an answer or code that did not come in time,
the full wait of an "Edit" tapped during a load ahead, late code kept,
ahead only when idle. In the browser:
`playwright-tests/object-editing.spec.js`.
