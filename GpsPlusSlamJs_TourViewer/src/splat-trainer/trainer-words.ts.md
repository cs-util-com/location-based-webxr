# trainer-words.ts

## Purpose

Words and times the page says in more than one place.

## Public API

- `STAGE_WORDS` - what a stage of a training is called.
- `minutesText(seconds)` - "about 12 min", "about 2 hours"; "" for a time that
  is not a finite, non-negative number.
- `savedWord(state)` - "Saved", or "Download started" where nothing says that
  the file was kept.

## Tests

`trainer-page.test.ts` and `sharper-page.test.ts`.
