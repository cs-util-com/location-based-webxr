# check-results.ts

## Purpose

The results file of `two-phones-check.html`: what it holds, how it survives a reload, and what each part says in plain words.

## Public API

- `Results` - `preparations` (the first step), `rounds` (one per try to connect, with everything measured over that link), `failures`.
- `loadResults(storage)`, `saveResults(storage, results)`, `resultsText(device, results, now)`, `resultsFileName(now)`.
- `describeRound`, `describeCount`, `describeLock`, `describeFile` - the words on the page. `connectAdvice(round)` - what to try when the link did not open.
- `hasOpened(round)` - the link was open at least once.

## Invariants & assumptions

- The file holds the local network addresses of both phones, and their public ones where the browser reports any. The page says so. The codes themselves, with the link's password, are never written down.
- Advice names the likeliest cause first: no address, a hidden address, two different networks; then the permission that fails without a word.
- A kept round of another shape is dropped. Raise `VERSION` when the shape changes.

## Tests

- `check-results.test.ts`.
