# refusal-words.ts

## Purpose

Why a splat page cannot go on with this browser, device or recording. One place, so
that the trainer page and the live page say the same.

## Public API

- `refusalWords(refusal) -> { head, body }`; `body` is a list of paragraphs, plain
  text to be escaped by the caller.

## Invariants & assumptions

- A recording without depth has words of its own (`code: "no-depth"`).

## Tests

`trainer-page.test.ts`.
