# `worker/outer-heights.ts`

## Purpose

The heights of the ground beyond the near square, out to where the user's map
cell and its six neighbours end: read from the source, and judged against the
near square.

## Public API

- `OUTER_RING`: 5568 m to each side, a height every 48 m.
- `MAX_EDGE_STEP_M`: 30 m, the largest step at the joint (95th percentile).
- `readOuterHeights(provider, frame, near, ring, signal?)`: all points with
  their heights, or `undefined` when one is missing.
- `withOuterPart(near, ring, outer)`: the joined grid, or `near` itself when
  there is no outer part, no near heights, or a step that is too large.

## Invariants & assumptions

- **Whole or not at all.** With one missing height, or with a source that lies
  higher all round, the near square stays alone and the page shows what it
  showed before there was an outer part. How far the held grid reaches
  (`extentM`) is the one value that says which.
- **Not through the terrain store,** which fills gaps with an average and holds
  them as heights.
- **The points do not wait for the near heights.** They follow from the near
  square's shape, so both are asked for at the same moment.
- **Raw heights**, above the source's zero. The near grid's `datum` is taken
  off for both parts by whoever reads the joined grid.
- **The limit was chosen on 38 places.** Where two sources meet, the step is 3
  to 22 m; in Reykjavik 69 m, because one source gives the city heights about
  65 m too large. Any limit between gives the same answer at all of them.

## Example

```ts
const outer = await readOuterHeights(provider, frame, near, OUTER_RING);
const field = withOuterPart(near, OUTER_RING, outer);
```

## Tests

`outer-heights.test.ts` reads made-up tiles through the real tile provider:
every height at its place, one failed tile of four, a step at the edge, a few
bad posts at the edge, nothing read.
