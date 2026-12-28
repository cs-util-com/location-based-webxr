# actor-names.ts

## Purpose

When two who play have the same name, and which one is free. Knows only names, so that the play itself (`../theater-document.ts`) and its editor ask the same.

## Public API

- `namedLike(a, b) -> boolean` - whether two names are one to whoever reads them. Neither capitals nor the way a letter is stored tell them apart, nor marks that nobody sees: it is `nameKey` of `script-text.ts`, so that a text and a stage never disagree about it.
- `freeName(name, taken) -> string` - `name`, or with the first number from 2 on that none of `taken` has. Never longer than a name can be, if `name` is not, and never cut in the middle of a letter.

Neither throws.

## Example

```ts
freeName("Ada", ["ada", "Ada 2"]); // "Ada 3"
```

## Tests

- `actor-names.test.ts` - capitals, stored forms, numbers, the longest name, a name cut at an emoji or a space.
- `../theater-document.test.ts`, `cast-editor.test.ts` - in a play.
