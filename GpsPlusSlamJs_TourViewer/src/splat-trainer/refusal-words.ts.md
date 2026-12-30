# refusal-words.ts

## Purpose

Why the splat page cannot go on with this browser, device or recording.

## Public API

- `refusalWords({ kind, reason, code? }) -> { head, body }`; `kind` is `no-webgpu`,
  `no-adapter` or `recording`; `body` is a list of paragraphs, plain
  text to be escaped by the caller.

## Invariants & assumptions

- A recording without depth has words of its own (`code: "no-depth"`).

## Tests

`../splat-live/live-opening.test.ts` and `../splat-live/live-words.test.ts`.
