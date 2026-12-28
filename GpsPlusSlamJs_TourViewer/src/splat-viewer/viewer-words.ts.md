# viewer-words.ts

## Purpose

Every sentence the splat viewer says that depends on something: how a stretch
turned out, what comes next on the walk, what is wrong with a file or a
browser. For a person who knows nothing of splats.

## Public API

- `lookOf(stretch, canShow) -> Look` - `good`, `weak`, `poor`, or for one that
  cannot be shown `missing` (not in the file) or `refused` (in the file, but it
  could not be opened here). A stretch nobody judged is `weak`, so that it
  never passes for good.
- `wordOf(look)`, `longOf(look, whole)` - one word, one sentence: about "this
  stretch", or about "your walk" when that is all one piece (`whole`).
- `reasonsOf(stretch)`, `tipOf(stretch)` - why, and what would help; "" for
  neither.
- `seamWords(from, { look, stretch }, metres)` - round the seam into the next
  stretch; "" when there is nothing to say.
- `TROUBLES[kind] -> { title, text, action, other? }` - what stops the page,
  with what its button does (`choose` a file, `reload`, show it `again`), or
  null, and a second button where there are two ways on: when the page that
  made the walk is gone, asking again or opening the saved file.
- `TROUBLE_OF_FILE`, `TROUBLE_OF_STRETCH` - the reader's refusals as these.

## Invariants & assumptions

- The reasons are the file's own texts and not trusted: show the result as
  text, never as HTML. One this page does not know is said as it stands.
- No sentence names a splat, a PLY, a decibel or WebGL.

## Example

```ts
seamWords("good", { look: "weak", stretch }, 4.2); // "Blurry in 5 m: ..."
```

## Tests

`viewer-words.test.ts`.
