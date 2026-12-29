import { SEGMENTING_ACTION_TYPES } from 'gps-plus-slam-app-framework/state/segmenting-actions';
import { describe, expect, it } from 'vitest';

import {
  WALK_PROJECTION,
  walkPhoto,
  walkZip,
  type WalkZipOptions,
} from '../test-utils/walk-zip';
import { readPiecePhotos, readWalkPieces } from './walk-pieces';

/**
 * Why these tests matter: the splat page uses a stored piece only when its
 * photos and its held-out photos are exactly those of its own piece. And a
 * recording it refuses must not cost a phone minutes of full load.
 */

const running = () => new AbortController().signal;

/** What `zip` gives, and every fault that was told. */
async function readWith(zip: Blob) {
  const faults: string[] = [];
  const read = await readWalkPieces(zip, running(), (f) => faults.push(f));
  return { read, faults };
}

async function piecesOf(o: WalkZipOptions) {
  const { read } = await readWith(await walkZip(o));
  if (read.kind === 'none') throw new Error(read.why);
  return read;
}

describe('readWalkPieces', () => {
  it('gives every photo with its pose, every eighth held out, and the lens', async () => {
    const { pieces, projection } = await piecesOf({ photos: 30 });
    expect(projection).toEqual(WALK_PROJECTION);
    expect(pieces).toHaveLength(1);
    const [piece] = pieces;
    expect(piece?.files).toEqual(
      Array.from({ length: 30 }, (_, i) => walkPhoto(i))
    );
    expect(piece?.shots.flatMap((s, i) => (s.train ? [] : [i]))).toEqual([
      4, 12, 20, 28,
    ]);
    expect(piece?.shots[3]?.pose.position).toEqual([1.5, 1.5, 0]);
  });

  // Why: neighbours share the photos at their seam; the rule is the
  // framework's, and this holds that it is the one used here.
  it('cuts a long walk into pieces that share photos at the seam', async () => {
    const { pieces } = await piecesOf({ photos: 100, stepM: 1.5 });
    expect(pieces).toHaveLength(2);
    const [a, b] = pieces.map((p) => new Set(p.files));
    expect([...(a ?? [])].filter((f) => b?.has(f)).length).toBeGreaterThan(5);
  });

  it('leaves out a photo the zip does not have', async () => {
    const { pieces } = await piecesOf({ photos: 30, missing: [3] });
    expect(pieces[0]?.files).toHaveLength(29);
    expect(pieces[0]?.files).not.toContain(walkPhoto(3));
  });

  const depth = (m: readonly number[]) => ({
    type: 'recording/recordDepthSample',
    payload: {
      timestamp: 1,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      points: [],
      projectionMatrix: m,
    },
  });
  it.each<[string, WalkZipOptions, RegExp]>([
    ['no depth', { depth: false }, /no lens/],
    ['no photo', { photos: 0, extra: [depth(WALK_PROJECTION)] }, /no camera/],
    [
      'another lens on the way',
      { extra: [depth([2, ...WALK_PROJECTION.slice(1)])] },
      /lens changed/,
    ],
    [
      'a projection that is no lens',
      { projection: [-1.25, ...WALK_PROJECTION.slice(1)] },
      /no-lens/,
    ],
    [
      'a lens for photos of another shape',
      { projection: [1.25 * 1.03, ...WALK_PROJECTION.slice(1)] },
      /stretched/,
    ],
    ...SEGMENTING_ACTION_TYPES.map((type): [string, WalkZipOptions, RegExp] => [
      type,
      { extra: [{ type, payload: {} }] },
      /coordinates/,
    ]),
  ])('gives none for a walk with %s', async (_what, o, why) => {
    expect(await readWith(await walkZip(o))).toEqual({
      read: { kind: 'none', why: expect.stringMatching(why) as string },
      faults: [],
    });
  });

  // Why: a walk without pieces is common and no sign of damage. The zip is in
  // doubt only when something in it was not read as it was written.
  it.each<[string, boolean]>([
    ['with pieces', true],
    ['without depth', false],
  ])('names no fault in a whole walk %s', async (_what, depth) => {
    expect(await readWith(await walkZip({ depth }))).toMatchObject({
      read: { kind: depth ? 'pieces' : 'none' },
      faults: [],
    });
  });

  it.each<[string, (text: string) => number]>([
    ['is no JSON any more', (text) => text.indexOf('{"type":"gpsData')],
    // The type is then one that nobody knows, so nothing skips the action.
    ['is another action now', (text) => text.indexOf('recordDepthSample')],
  ])('names an action that %s', async (_what, at) => {
    const o: WalkZipOptions = { photos: 1, picture: new Uint8Array(4) };
    const bytes = new Uint8Array(await (await walkZip(o)).arrayBuffer());
    const i = at(new TextDecoder('latin1').decode(bytes));
    expect(i).toBeGreaterThan(0);
    bytes[i] = (bytes[i] ?? 0) ^ 1;
    const { faults } = await readWith(new Blob([bytes]));
    expect(faults).toEqual([expect.stringMatching(/actions\/00000[12]\.json/)]);
  });

  it('names a photo that the zip does not have, with and without pieces', async () => {
    for (const depth of [true, false]) {
      const zip = await walkZip({ depth, missing: [3, 5] });
      // Once: each telling can start a comparison of the whole zip.
      expect((await readWith(zip)).faults).toEqual([
        expect.stringContaining(walkPhoto(3)),
      ]);
    }
  });

  it('rejects for a file that is no zip, and on a stop', async () => {
    await expect(readWith(new Blob(['x']))).rejects.toThrow();
    const stop = new AbortController();
    stop.abort();
    await expect(
      readWalkPieces(await walkZip(), stop.signal, () => {})
    ).rejects.toThrow(/abort/i);
  });
});

describe('readPiecePhotos', () => {
  it('reads the named photos in that order, and no others', async () => {
    const zip = await walkZip({ photos: 5 });
    const photos = await readPiecePhotos(
      zip,
      [walkPhoto(3), walkPhoto(1)],
      running()
    );
    expect(await Promise.all(photos.map((p) => p.text()))).toEqual([
      'photo 3',
      'photo 1',
    ]);
    await expect(
      readPiecePhotos(zip, [walkPhoto(9)], running())
    ).rejects.toThrow(walkPhoto(9));
  });
});
