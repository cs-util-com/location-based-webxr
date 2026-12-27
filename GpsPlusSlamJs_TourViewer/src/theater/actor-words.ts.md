# actor-words.ts

## Purpose

How somebody who plays is called within a sentence: `the King`, but `Ada`. Every sentence of the page that names somebody asks here.

## Public API

- `called(name) -> string` - within a sentence.
- `allCalledFirst(names) -> string` - several of them where the sentence begins: `The King, the Jester, and Ada`.
- `calledFirst(name) -> string` - where the sentence begins: `The King`, `Ada`.

Neither throws. Nobody has an empty name; it is called `the character`.

## Invariants & assumptions

- **Only the name decides.** The characters of a new scene are named by what they are, so whoever is called `King` is "the King", drawn by the page or not. Any other name is one of a person. Some callers, like a file that is not opened, know nothing but the name.
- A name that is written small stays so where a sentence begins, also one like `the artist`.

## Example

```ts
`${calledFirst(name)}'s take is saved.`; // "The King's take is saved."
```

## Tests

- `actor-words.test.ts` - both kinds of name, no name, a name that begins with "the".
- `page-view.test.ts`, `pin-view.test.ts` - in the sentences of AR.
