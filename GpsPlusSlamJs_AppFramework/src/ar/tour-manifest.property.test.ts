/**
 * Why this test matters: the creator's session writes the manifest and the
 * visitor's reads it, on different phones, days apart. The property that
 * makes that safe is exact round-trip: any manifest the writer accepts
 * parses back to the same records - every station's geo pose and every
 * block's local pose bit for bit (nothing may nudge a local pose) - across
 * the bounded manifests this file generates (one to four stations sized by
 * `MANIFEST_CHILDREN_SIZE`: free blocks in every world view, single- and
 * multi-story stations with short stories of blocks, choices and quizzes,
 * tour details, station descriptions and card images, without plain
 * folders), not only the hand-written examples. A tour of a newer minor is
 * never written back: it was read without what this reader does not know.
 */

// Activates the core library's licence before any module under test loads.
import '../test-setup';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  TOUR_FREE_VIEWS,
  tourIdArbitrary,
  tourManifestArbitrary,
} from '../test-utils/tour-arbitraries';
import {
  parseTourManifest,
  serializeTourManifest,
  TOUR_MANIFEST_MINOR,
} from './tour-manifest';
import { TOUR_FREE_BLOCK_VIEWS } from './tour-blocks';
import { tourObjects } from './tour-station-pose';
import { isTourStoryBlock, tourStationBlocks, tourStories } from './tour-story';

/** What a card image or the cover may name: an image asset, another
 *  asset, a block id, or nothing the tour has. */
const imagePick = fc.option(
  fc.constantFrom('gate', 'voice', 'block', 'no-such-image'),
  { nil: undefined }
);

const stationExtraArbitrary = fc.record({
  description: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  image: imagePick,
});
const needsNoGpsArbitrary = fc.option(fc.boolean(), { nil: undefined });
const optionalTourIdArbitrary = fc.option(tourIdArbitrary, { nil: undefined });
const optionalSavesArbitrary = fc.option(
  fc.array(tourIdArbitrary, { minLength: 1, maxLength: 5 }),
  { nil: undefined }
);
const tourDescriptionArbitrary = fc.option(
  fc.stringMatching(/^[A-Za-z]{1,40}$/),
  { nil: undefined }
);

/**
 * Per-station children caps for generated manifests, chosen to keep this file
 * cheap while exercising multi-story serialization (measured 4.4-5.9 s with
 * Vitest startup over 7 of 8 runs on a desktop under load from other test
 * runs, one outlier at 9.8 s):
 * - `maxStories: 2` keeps 0, 1 and 2 stories per station so stations with two
 *   stories reach `serializeTourManifest`, while giving up 3+ stories per
 *   station.
 * - `maxFreeBlocks: 6` keeps 0 to 6 free blocks interleaved with stories and
 *   draws enough free blocks across `MANIFEST_RUNS` manifests to hit every
 *   world view (the coverage check below), while giving up 7+ free blocks per
 *   station. Free blocks have no children, so they are the cheap dimension to
 *   spend on that coverage.
 * - `maxStoryChildren: 2` keeps empty stories, single-child stories and
 *   two-child stories mixing blocks, choices and quizzes, while giving up
 *   longer stories of 3+ children (`tour-story.property.test.ts` covers longer
 *   stories and larger stations on the parse side via its `CHILDREN_SIZES`).
 * - `maxFolders` stays at its default 0 (nested plain folders are covered by
 *   `tour-folders.property.test.ts`).
 */
const MANIFEST_CHILDREN_SIZE = {
  maxStories: 2,
  maxFreeBlocks: 6,
  maxStoryChildren: 2,
} as const;

const MANIFEST_RUNS = 150;

/** A generated tour with the tour's own fields and each station's
 *  description and card image. */
const manifest = tourManifestArbitrary(MANIFEST_CHILDREN_SIZE).chain(
  (record) => {
    const stations = record.stations as Record<string, unknown>[];
    return fc
      .record({
        extras: fc.array(stationExtraArbitrary, {
          minLength: stations.length,
          maxLength: stations.length,
        }),
        needsNoGps: needsNoGpsArbitrary,
        tourId: optionalTourIdArbitrary,
        saves: optionalSavesArbitrary,
        description: tourDescriptionArbitrary,
        cover: imagePick,
      })
      .map(({ extras, needsNoGps, tourId, saves, description, cover }) => {
        const firstBlock = (s: Record<string, unknown>) =>
          (s.children as { id: string }[])[0]?.id ?? 'no-block';
        const named = (pick: string, s: Record<string, unknown>) =>
          pick === 'block' ? firstBlock(s) : pick;
        return {
          ...record,
          stations: stations.map((s, i) => {
            const { description: d, image } = extras[i]!;
            return {
              ...s,
              ...(d === undefined ? {} : { description: d }),
              ...(image === undefined ? {} : { image: named(image, s) }),
            };
          }),
          ...(needsNoGps === undefined ? {} : { needsNoGps }),
          ...(tourId === undefined ? {} : { tourId }),
          ...(saves === undefined ? {} : { saves }),
          ...(description === undefined ? {} : { description }),
          ...(cover === undefined ? {} : { cover: named(cover, stations[0]!) }),
        };
      });
  }
);

/** The ids of the tour's image assets. */
function imageIds(m: ReturnType<typeof parseTourManifest>): Set<string> {
  return new Set(m.assets.filter((a) => a.kind === 'image').map((a) => a.id));
}

describe('tour manifest (properties)', () => {
  // One generation for every claim about a manifest the writer accepts: the
  // reader accepts it, serialize -> parse is the identity with poses bit for
  // bit, parsing is idempotent, a written file is a byte-for-byte fixed point,
  // stations, children and card images stay where they were written; and,
  // collected over the runs, the generator reaches every block kind, every
  // story child kind, free blocks, stations with two stories and every world
  // view (were it to miss one, every claim above would silently skip it).
  // Unseeded, so every run draws new manifests, and the world-view check can
  // fail by chance. By a union bound over the 29 distinct world views (the
  // rarest are the 6 picture-only views, 1/56 per free block of 7 kinds), one
  // run of `MANIFEST_RUNS` manifests misses a view with a chance between about
  // 1 in 90 million (uniform draws: 7.5 free blocks per manifest) and about
  // 1 in 3 million: fast-check's default bias draws fewer free blocks
  // (measured 6.5 per manifest) and spreads them unevenly, and at 75
  // manifests, where the model predicts 0.09 %, 1,000 seeded runs measured
  // 0.2 %. With `maxFreeBlocks: 3` the same measurement gave 8.5 % at 75
  // manifests, about 1 in 1,000 per run at 150. Re-measure this when a block
  // kind gains a world view or a cap changes. Each claim carries its own
  // failure message.
  it('every manifest the writer accepts: identity, idempotent parse, a byte fixed point, stations and card images kept; the generator reaches every kind and world view', () => {
    // The generator's free views must be exactly the format's (a long
    // text's lectern and reading sign once went untested because the
    // generator never wrote them).
    expect(TOUR_FREE_VIEWS).toEqual(TOUR_FREE_BLOCK_VIEWS);
    const kinds = new Set<string>();
    const storyKinds = new Set<string>();
    const views = new Set<string>();
    let free = 0;
    let multiStoryStations = 0;
    fc.assert(
      fc.property(manifest, (m) => {
        const dropped: string[] = [];
        const parsed = parseTourManifest(m, {
          onDropped: (drop) => {
            if ('station' in drop && drop.field === 'image') {
              dropped.push(drop.station);
            }
          },
        });
        for (const station of parsed.stations) {
          for (const block of tourStationBlocks(station)) kinds.add(block.kind);
          const stories = tourStories(station);
          if (stories.length >= 2) multiStoryStations++;
          for (const child of stories.flatMap((s) => s.children)) {
            storyKinds.add(isTourStoryBlock(child) ? 'block' : child.kind);
          }
        }
        const objects = tourObjects(parsed);
        for (const object of objects) views.add(object.view);
        free += objects.length;

        // Identity through the writer.
        const text = serializeTourManifest(parsed);
        const written = JSON.parse(text) as unknown;
        const again = parseTourManifest(written);
        expect(again).toEqual(parsed);
        expect(written).toMatchObject({ version: 5, minor: 0 });
        // The same numbers exactly, not merely close: JSON round trips a
        // double exactly, and nothing on the way may recompute a pose.
        const poses = (x: typeof parsed) =>
          JSON.stringify(
            x.stations.map((s) => tourStationBlocks(s).map((b) => b.pose))
          );
        expect(poses(again)).toBe(poses(parsed));
        expect(JSON.stringify(tourObjects(again))).toBe(
          JSON.stringify(objects)
        );

        // Idempotent: parsing a parsed manifest changes nothing.
        expect(
          parseTourManifest(JSON.parse(JSON.stringify(parsed))),
          'parsing is idempotent'
        ).toEqual(parsed);

        // A written file is a fixed point: read (`again`) and written again,
        // the same bytes.
        expect(
          serializeTourManifest(again),
          'a written file is a fixed point'
        ).toBe(text);

        // Every station and every child stays in the station it was
        // written in; a cover or card image only when it names an image
        // asset, and every card image dropped is reported.
        const stations = m.stations as {
          id: string;
          children: { id: string }[];
          image?: string;
        }[];
        expect(parsed.stations.map((s) => s.id)).toEqual(
          stations.map((s) => s.id)
        );
        expect(parsed.stations.map((s) => s.children.map((c) => c.id))).toEqual(
          stations.map((s) => s.children.map((c) => c.id))
        );
        const images = imageIds(parsed);
        expect(
          parsed.cover === undefined || images.has(parsed.cover),
          'the cover names an image asset'
        ).toBe(true);
        for (const s of parsed.stations) {
          expect(
            s.image === undefined || images.has(s.image),
            'a card image names an image asset'
          ).toBe(true);
        }
        expect(dropped, 'every dropped card image is reported').toEqual(
          stations
            .filter(
              (s, i) =>
                s.image !== undefined && parsed.stations[i]?.image === undefined
            )
            .map((s) => s.id)
        );
      }),
      { numRuns: MANIFEST_RUNS }
    );
    expect([...kinds].sort(), 'every block kind').toEqual(
      [
        'audio',
        'character',
        'longText',
        'model',
        'picture',
        'shortText',
        'video',
      ].sort()
    );
    expect([...storyKinds].sort(), 'every story child kind').toEqual([
      'block',
      'choice',
      'quiz',
    ]);
    expect(free, 'free blocks').toBeGreaterThan(0);
    expect(multiStoryStations, 'stations with two stories').toBeGreaterThan(0);
    expect(views, 'every free view').toEqual(
      new Set(Object.values(TOUR_FREE_BLOCK_VIEWS).flat())
    );
  });

  it('the writer refuses every tour of a newer minor: it was read without what this reader does not know', () => {
    fc.assert(
      fc.property(
        manifest,
        fc.integer({ min: TOUR_MANIFEST_MINOR + 1, max: 99 }),
        (m, minor) => {
          const parsed = parseTourManifest({ ...m, minor });
          expect(parsed.minor).toBe(minor);
          expect(() => serializeTourManifest(parsed)).toThrow(
            /made with a newer version of the app/
          );
        }
      ),
      { numRuns: 60 }
    );
  });
});
