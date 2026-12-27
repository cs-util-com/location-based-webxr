# text-prompt.ts

## Purpose

A prompt that a person takes to an AI app of their own, to come back with a text for the play. The page asks no AI and sends nothing.

## Public API

- `promptFor(names) -> string` - in English, with the form that `script-text.ts` reads. It ends where the person can write what the play is about, and works without that.
- `FORM` - a short text in that form, for an empty page.

## Invariants & assumptions

- The names stand in it as they are on the stage, so that the lines come back to their figures.

## Example

```ts
await navigator.clipboard.writeText(promptFor(["King", "Ada"]));
```

## Tests

- `text-prompt.test.ts` - the names, the form, and that the page reads its own example.
