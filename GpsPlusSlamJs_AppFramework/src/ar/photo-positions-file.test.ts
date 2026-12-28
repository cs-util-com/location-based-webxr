import { describe, expect, it } from 'vitest';

import {
  PHOTO_POSITIONS_CALCULATION,
  PHOTO_POSITIONS_LIMITS,
  readPhotoPositions,
  writePhotoPositions,
  type PhotoPositions,
} from './photo-positions-file.js';

/**
 * Why these tests matter: the file lies in a zip that can come from anywhere,
 * and a splat is trained on what it says. A broken value that passes gives a
 * smeared splat with no hint why; a throw takes the page along, although the
 * recording is fine without this file.
 */

const POSITIONS: PhotoPositions = {
  calculation: PHOTO_POSITIONS_CALCULATION,
  library: '1.33.0',
  pieces: [
    {
      lens: { fx: 500, fy: 501, cx: 319.5, cy: 239.5, k: 0.02, k2: -0.01 },
      photoSize: { width: 640, height: 480 },
      photos: [
        {
          file: 'images/frame-000001.jpg',
          position: [1, 1.5, -2],
          rotation: [0, 0.6, 0, 0.8],
          heldOut: false,
          carried: false,
        },
        {
          file: 'images/frame-000002.jpg',
          position: [1.5, 1.5, -2],
          rotation: [0, 0, 0, 1],
          heldOut: true,
          carried: true,
        },
      ],
    },
  ],
};

/** The written file as JSON with the value at `path` replaced; undefined
 *  removes it. */
function changed(path: readonly (string | number)[], value: unknown): string {
  const file = JSON.parse(writePhotoPositions(POSITIONS)) as unknown;
  let at = file as Record<string | number, unknown>;
  for (const key of path.slice(0, -1)) {
    at = at[key] as Record<string | number, unknown>;
  }
  at[path.at(-1)!] = value;
  return JSON.stringify(file);
}

const PIECE = ['pieces', 0] as const;
const PHOTO = [...PIECE, 'photos', 1] as const;

describe('readPhotoPositions', () => {
  // Why: other apps, and this one a year from now, read these exact names.
  // The property test would pass if both sides were renamed.
  it('writes the documented file', () => {
    expect(JSON.parse(writePhotoPositions(POSITIONS))).toEqual({
      format: 1,
      ...POSITIONS,
    });
  });

  // Why: neighbouring pieces share the photos at their seam, each with the
  // position of its own calculation, so only within a piece is twice a fault.
  it('takes the same photo in two pieces', () => {
    const [piece] = POSITIONS.pieces;
    const both = { ...POSITIONS, pieces: [piece!, piece!] };
    expect(readPhotoPositions(writePhotoPositions(both))).toEqual({
      kind: 'read',
      positions: both,
    });
  });

  // Why: a newer app may add a field. That must not cost the positions, and
  // it must not travel on unchecked either.
  it('drops fields it does not know', () => {
    expect(readPhotoPositions(changed([...PHOTO, 'extra'], 1))).toEqual({
      kind: 'read',
      positions: POSITIONS,
    });
  });

  // Why: another format is no damage. The app calculates anew and must not
  // call the file broken, whatever else it holds.
  it.each([0, 2, 1.5])('names format %s as another format', (format) => {
    expect(readPhotoPositions(JSON.stringify({ format, pieces: 7 }))).toEqual({
      kind: 'other-format',
      format,
    });
  });

  it.each<[string, string]>([
    ['no JSON', '{"format":1'],
    ['nothing', ''],
    ['null', 'null'],
    ['a list', '[]'],
    ['no format', changed(['format'], undefined)],
    ['a format in words', changed(['format'], '1')],
    ['no calculation', changed(['calculation'], undefined)],
    ['calculation 0', changed(['calculation'], 0)],
    ['a broken calculation', changed(['calculation'], 1.5)],
    ['no library', changed(['library'], undefined)],
    ['an endless library', changed(['library'], 'x'.repeat(101))],
    ['no pieces', changed(['pieces'], undefined)],
    ['a piece that is null', changed([...PIECE], null)],
    ['no lens', changed([...PIECE, 'lens'], undefined)],
    ['a lens of no length', changed([...PIECE, 'lens', 'fx'], 0)],
    ['a mirrored lens', changed([...PIECE, 'lens', 'fy'], -500)],
    ['a lens without a centre', changed([...PIECE, 'lens', 'cx'], null)],
    ['a bend in words', changed([...PIECE, 'lens', 'k2'], '0')],
    // Without the size nobody can tell that a copy's photos are smaller than
    // those the lens belongs to, and the splat comes out wrong with no hint.
    ['no photo size', changed([...PIECE, 'photoSize'], undefined)],
    ['photos of no width', changed([...PIECE, 'photoSize', 'width'], 0)],
    ['half a pixel', changed([...PIECE, 'photoSize', 'height'], 479.5)],
    ['no photos', changed([...PIECE, 'photos'], undefined)],
    ['an empty piece', changed([...PIECE, 'photos'], [])],
    ['a photo that is null', changed([...PHOTO], null)],
    ['no file name', changed([...PHOTO, 'file'], '')],
    ['an endless file name', changed([...PHOTO, 'file'], 'x'.repeat(1001))],
    [
      'a photo twice in a piece',
      changed([...PHOTO, 'file'], 'images/frame-000001.jpg'),
    ],
    ['a position short of one', changed([...PHOTO, 'position'], [1, 2])],
    ['a position of null', changed([...PHOTO, 'position', 1], null)],
    ['a rotation of zeros', changed([...PHOTO, 'rotation'], [0, 0, 0, 0])],
    ['a rotation too long', changed([...PHOTO, 'rotation'], [0, 0, 0, 1.001])],
    ['no heldOut', changed([...PHOTO, 'heldOut'], undefined)],
    ['a carried of 1', changed([...PHOTO, 'carried'], 1)],
    // JSON has no infinity, but a number past the largest one reads as it.
    [
      'an infinite position',
      writePhotoPositions(POSITIONS).replace('-2', '-1e999'),
    ],
  ])('refuses in words: %s', (_, text) => {
    const read = readPhotoPositions(text);
    expect(read).toEqual({
      kind: 'refused',
      reason: expect.stringMatching(/^The photo positions .+\.$/) as string,
    });
  });

  // Why: a float32 rotation is off by about 1e-7, and must not be refused.
  it('takes a rotation that is one up to rounding', () => {
    const text = changed([...PHOTO, 'rotation'], [0, 0, 0, 1 + 5e-5]);
    expect(readPhotoPositions(text).kind).toBe('read');
  });

  // Why: a crafted file must cost no more than reading it. Each limit is
  // reached exactly once, so none of them can be off by one.
  it('holds each limit, and takes a file at it', () => {
    const { maxChars, maxPieces, maxPhotosPerPiece } = PHOTO_POSITIONS_LIMITS;
    const text = writePhotoPositions(POSITIONS);
    expect(readPhotoPositions(text.padEnd(maxChars)).kind).toBe('read');
    expect(readPhotoPositions(text.padEnd(maxChars + 1)).kind).toBe('refused');

    const [piece] = POSITIONS.pieces;
    const pieces = (n: number) =>
      changed(['pieces'], Array<unknown>(n).fill(piece));
    expect(readPhotoPositions(pieces(maxPieces)).kind).toBe('read');
    expect(readPhotoPositions(pieces(maxPieces + 1)).kind).toBe('refused');

    const photos = (n: number) =>
      changed(
        [...PIECE, 'photos'],
        Array.from({ length: n }, (_, i) => ({
          ...piece!.photos[0],
          file: String(i),
        }))
      );
    expect(readPhotoPositions(photos(maxPhotosPerPiece)).kind).toBe('read');
    expect(readPhotoPositions(photos(maxPhotosPerPiece + 1)).kind).toBe(
      'refused'
    );
  });
});

describe('writePhotoPositions', () => {
  // Why: JSON turns NaN into null without a word. The mistake must show when
  // the file is made, not on the device that opens the recording.
  it('throws for what could not be read back', () => {
    const [piece] = POSITIONS.pieces;
    const broken = { ...piece!, lens: { ...piece!.lens, cx: Number.NaN } };
    expect(() =>
      writePhotoPositions({ ...POSITIONS, pieces: [broken] })
    ).toThrow(RangeError);
  });
});
