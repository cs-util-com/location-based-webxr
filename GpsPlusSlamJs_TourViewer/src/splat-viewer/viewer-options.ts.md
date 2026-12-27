# viewer-options.ts

## Purpose

What the splat viewer's address asks for.

## Public API

- `viewerOptions(search, phone) -> { keep, handOver }`:
  - `?stretches=N` - hold at most N stretches at once, a whole number from 1.
    Absent or anything else: 2 on a phone, 5 on a computer
    (`near-stretches.ts`).
  - `?from=<page>&stretch=N` - open the walk the trainer page of that name
    hands over (`hand-over.ts`), at stretch N. The trainer page's links have it.
    Such a tab holds at most 2 stretches, also when `stretches` asks for more
    and for a file opened in it later: the trainer page may still be training
    beside it.

`&version=first|sharper` picks the version of the stretch; anything else counts
as not given.

## Tests

`viewer-options.test.ts`.
