# page-storage.ts

## Purpose

The browser's `localStorage` for a page that must also work without it.

## Public API

- `pageStorage() -> Storage | null` - null where the browser throws as soon as
  the storage is read, as with storage forbidden for the site.

## Invariants & assumptions

- A storage that is there can still throw when it is written (full) or read:
  whoever uses it handles that.

## Example

```ts
const log = createRunLog({ storage: pageStorage(), now });
```

## Tests

`page-storage.test.ts`.
