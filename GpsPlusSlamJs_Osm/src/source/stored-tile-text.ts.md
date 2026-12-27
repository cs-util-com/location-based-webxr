# `source/stored-tile-text.ts`

## Purpose

The text `CachingSource` stores a tile as, and a look at that text's map data
time without decoding it. Writer and reader of the layout sit together, because
the look depends on where the writer puts the time.

## Public API

Internal to the package (used by `caching-source.ts`).

- `tileText(result): string`: the tile as JSON, `osmBaseTimestamp` last. It
  holds what `JSON.stringify(result)` holds; only the order can differ.
- `dataTimeAtEnd(text): string | undefined`: the `osmBaseTimestamp` that ends
  the text. Never throws.

## Invariants & assumptions

- **For a text that is a whole tile, a reported time is the tile's own.** The
  last brace closes the tile, so the member before it belongs to the tile and
  not to a map object's tags; and inside a string every quote is escaped, so
  the letters `,"osmBaseTimestamp":"` cannot be part of a tag's value.
- **`undefined` means "not seen", not "no time".** The time may be written
  elsewhere, be longer than the 80 characters looked at, or need an escape. The
  caller decodes the tile then.
- **The text is not validated.** One that was cut off right behind a tag of the
  same name ends as a tile does. So the caller must decode the text before it
  keeps it for this time; to overwrite it, no check is needed.
- **Tiles stored before this module existed are read as they are.** The sources
  always added the time last, so their texts have the same end, and the key's
  schema version stays.

## Examples

```ts
dataTimeAtEnd(tileText(tile)); // tile.osmBaseTimestamp
dataTimeAtEnd('{"tile":"871fa199affffff","features":['); // undefined
```

## Tests

`stored-tile-text.property.test.ts`: for tags and texts built from the very
letters the look searches for, a reported time is always the decoded tile's,
the time of every written tile is found wherever the source put it, and the
written tile decodes to the same content. `caching-source.test.ts` has the
decode count, the cut-off text and the earlier layout as a literal.
