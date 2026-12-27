# text-file.ts

## Purpose

The text in a file that somebody chose, whatever program wrote it.

## Public API

- `textInFile(file) -> Promise<string>` - rejects with words to show for a file that is too long, that is no text or that is empty, and as the browser does when it cannot be read.

## Invariants & assumptions

- UTF-8, UTF-16 with its mark, and otherwise Windows-1252. Another old encoding comes with wrong letters: nothing in the file tells it.
- A file with a zero byte is no text: that is what a word processor's own files have.
- More than 4 bytes for each character that a script may have is not read at all. Whether what was read is too long is said by `script-text.ts`.

## Example

```ts
editor.type(await textInFile(file));
```

## Tests

- `text-file.test.ts` - each encoding, and each reason why not.
