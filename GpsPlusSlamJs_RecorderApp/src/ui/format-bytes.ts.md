# `format-bytes.ts`

## Purpose

A byte count as the start screen and its pages show it.

## Public API

- `formatBytes(bytes)`: one digit below 100 MB, none up to 1 GB, then GB with one digit. It expects a finite count of zero or more and does not check it.

## Example

```ts
formatBytes(1536 * 1024 * 1024); // "1.5 GB"
```

## Tests

- `format-bytes.test.ts`.
