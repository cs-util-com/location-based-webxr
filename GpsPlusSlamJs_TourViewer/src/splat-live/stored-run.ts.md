# stored-run.ts

## Purpose

Whether an earlier visit left a run in the browser's storage, asked before any of the code that
could go on with it is loaded.

## Public API

- `hasStoredRun(navigator) -> Promise<boolean>`. Never rejects.
- `RUN_NAMESPACE` - where the page keeps its run.

## Invariants & assumptions

- It only looks whether a file is there: no lock is taken, nothing is read, written or deleted.
  Whether it is a run, whose it is and whether it is whole, `run-keeper.ts` finds out.
- A storage that does not answer counts as one with a run in it: a splat nobody is told of is
  as good as lost. Without a storage or locks there is none.

## Example

`if (await hasStoredRun(navigator)) await loadTheRun();`

## Tests

`stored-run.test.ts`.
