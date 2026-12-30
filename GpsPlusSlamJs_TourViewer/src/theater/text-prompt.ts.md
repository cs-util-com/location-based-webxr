# text-prompt.ts

## Purpose

A prompt that a person takes to an AI app of their own, to come back with a text for the play. The page asks no AI and sends nothing.

## Public API

- `promptFor(names) -> string` - in English, with the form that `script-text.ts` reads. It makes the app hold a conversation: it first asks what the play is about, then a few things at a time, shows a version, changes it until both are content, and only then gives the text, alone in one code block. The person adds nothing to the prompt.
- `FORM` - a short text in that form, for an empty page.

## Invariants & assumptions

- The names stand in it as they are on the stage, so that the lines come back to their figures.

## Example

```ts
await navigator.clipboard.writeText(promptFor(["King", "Ada"]));
```

## Tests

- `text-prompt.test.ts` - the names, the form, that it begins with a question and gives the text last, and that the page reads its own example, also inside a code block.
