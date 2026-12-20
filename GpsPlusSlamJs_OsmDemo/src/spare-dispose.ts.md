# `spare-dispose.ts`

## Purpose

A view frees its renderer when it is disposed. Where the renderer was only
lent to it, the lender goes on drawing with it and frees it later.

## Public API

- `spareDispose(lent, cleanUp): void`: runs `cleanUp` while `lent.dispose()`
  does nothing, then gives `lent` its own `dispose` back.

## Invariants & assumptions

- `lent` comes back as it was, also when `cleanUp` throws: an own `dispose`
  is restored, one from the class is uncovered again.
- `cleanUp` is synchronous; a `dispose()` it calls later is not held off.

## Examples

```ts
spareDispose(renderer, () => {
  view.dispose();
});
```

## Tests

`spare-dispose.test.ts`: an own `dispose`, one from the class, and a clean-up
that throws.

No test data required.
