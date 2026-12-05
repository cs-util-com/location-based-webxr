# tour-arbitraries.ts

**Purpose:** test-only fast-check generators of tour content, shared by
the framework's and the Tour Viewer's property tests, so every property
about blocks, stories and caps runs against the same deliberately hostile
picture of the format. Built and shipped under `./test-utils/*` for that
reason; no production module imports it.

## Public API

- `TOUR_ARBITRARY_ASSETS` - the assets every generated block and manifest
  names: two images (`gate`, `knight`, with sizes), an audio (`voice`), a
  model (`arch`), a video (`clip`).
- `tourTextArbitrary(rule, { over? })` - a text for a `TourTextRule`:
  counting exactly 1 to `rule.max` in the rule's own unit (biased to 1,
  the cap and one under it), or with `over: true` one to three over it.
  Code point texts mix letters, a precomposed letter, a lone combining
  mark, surrogate pairs, CJK, whitespace runs (tab, newline, no-break and
  ideographic spaces, CRLF) and outside padding; UTF-16 texts never start
  with whitespace and count spaces as written.
- `tourIdArbitrary` - ids from a small pool that collides with asset ids,
  short random ids, and ids at the 64-character limit.
- `tourLocalPoseArbitrary` - a local pose with a yaw-only unit quaternion
  (exact through JSON and the reader's renormalisation; never `-0`).
- `TOUR_FREE_VIEWS` - the views a free block of each kind may take: a table of its own, equal to the format's `TOUR_FREE_BLOCK_VIEWS` (a test holds the two together), so every world view is round-tripped.
- `tourBlockArbitrary(id, 'free' | 'story', kinds?)` - a valid version 5
  block record: a free one in a view its kind may stand free in, a story one in any view of its
  kind. An audio block's world fields come from the format's own bounds
  (`radiusM` from the radius ones, `maxM` from the reach ones) and its
  optional inner calm `minM` lies within the reach bounds and below `maxM`
  when both stand, so the reader's `minM < maxM` rule is under property
  coverage.
- `tourStationChildrenArbitrary({ maxStories?, maxFreeBlocks?,
maxStoryChildren?, maxFolders? })` - a valid version 5 children list
  (defaults 4, 4, 5, 0): titled stories (`kind: 'folder', role: 'story'`,
  possibly empty) of blocks in any view with an
  advance of every mode, choices whose options jump back or forward to a
  child of the same story or continue, and quizzes of every answer type;
  free blocks in a world view; stories and free blocks in a shuffled
  order; every id in the list unique. With `maxFolders` > 0, plain
  folders (optional pose, turned about Up, and optional `scale: 1`, the
  only value the reader takes) nest in the top level or in each other and
  hold some of the free blocks; every composed block stays within the
  format's 10 km of its station at the deepest nest (8 folders).
- `tourStationChildrenPlacedArbitrary(size?)` - the same list with
  `placed` (`TourChildrenPlacement`): the generator's own record of
  every id it put where (stories, story blocks, top-level blocks, folder
  blocks, folders, all), the oracle for the walkers' properties.
- `tourManifestArbitrary(size?)` - a valid version 5 `tour.json` record
  of one to four stations, each with a generated children list (same
  `TourStationChildrenSize` options as `tourStationChildrenArbitrary`,
  defaulting to `{ maxStories: 2, maxFreeBlocks: 3, maxStoryChildren: 4 }`
  with `maxFolders` defaulting to `0`), child ids unique across the tour (an
  id another station already uses is renamed, and the gotos naming it with
  it), order `fixed` or `any`, assets `TOUR_ARBITRARY_ASSETS`.

```ts
import fc from 'fast-check';
import { tourStationChildrenArbitrary } from 'gps-plus-slam-app-framework/test-utils/tour-arbitraries';

fc.assert(
  fc.property(tourStationChildrenArbitrary({ maxStories: 2 }), (record) => {
    expect(parse(record)).toEqual(record);
  })
);
```

## Tests

- `tour-arbitraries.test.ts` - counts as claimed for every rule, the
  boundaries reached, `over` texts over and failing, the hostile spellings
  actually produced, surrogate pairs counted twice in UTF-16, ids at 64
  characters and colliding with asset ids, manifests accepted by the reader
  with blocks of every kind, stories of every child kind and free blocks;
  children lists accepted by the reader, reaching no
  story and four, an empty story, a free block after a story, every child
  kind and gotos back and forward.
- `tour-arbitraries.bundle.test.ts` - builds this entry with the package's
  own build settings and asserts it imports `fast-check` by name and
  carries none of its code.
- `../ar/tour-story.property.test.ts` - reads every generated station
  content, which is the check that the generators stay inside the format.
