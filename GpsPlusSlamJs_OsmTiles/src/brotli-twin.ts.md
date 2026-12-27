# `brotli-twin.ts`

## Purpose

The rules of the brotli twin: a second, smaller object with the same content
as a stored tile, served in its place to clients that read brotli. The stored
tile stays the only file that is filled, refreshed, reported, verified and
deleted, so a twin can be lost or switched off without losing anything.

## Public API

- `twinObjectKey(cell)` - the twin's R2 key, `twins/osm/v<schema>/<cell>.json.br`,
  of a validated cell (`parseTileCell`).
- `acceptsBrotli(acceptEncoding)` - whether the client's own header names `br`
  without `q=0`. A `*`, an empty or a missing header is `false`.
- `isTwinOf(twin, tile)` - whether the twin object is brotli and its
  `sourceEtag` metadata equals the stored tile's `httpEtag`.

## Invariants & assumptions

- **No route serves the key** and it lies outside `state/`, the only prefix the
  Worker lists, so no marker count or sweep sees a twin.
- **The ETag is the whole link.** A tile that is refreshed or replaced has
  another ETag, which puts its old twin out of use at once, with no write. The
  next run of `scripts/repack-tiles.ts` makes a new one.
- A deleted tile answers `404` though its twin is still in the bucket.
- The Worker writes and deletes no twin.

## Example

```ts
if (acceptsBrotli(request.cf.clientAcceptEncoding)) {
  const twin = await env.TILES.get(twinObjectKey(cell));
  if (twin !== null && isTwinOf(twin, tile)) return twin.body;
}
```

## Tests

`brotli-twin.test.ts` (header forms, the key, the link), `routes.test.ts` (what
is served to whom) and `scripts/repack-tiles.test.ts` (a written twin is the one
the route picks).
