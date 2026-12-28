# `zip-check-page.ts`

## Purpose

Puts a `ZipCheckView` into the markup of `zip-write-check.html`.

## Public API

- `createZipCheckPage(document, onAction)` gives `render(view)`, `primary` (the large button, for the copy feedback) and `showText(text)` (a box to copy from by hand). Throws when an element of the markup is missing.

## Invariants

- A tap disables its button until the next `render`, so a double tap acts once.
- All text is set as `textContent`.

## Tests

`zip-check-page.test.ts`, against the real markup.
