import { it, expect, describe } from 'vitest';
import {
  type RgbaImage,
  CutError,
  cutBackground,
  cutPicture,
  cutImage,
  BACKGROUND_SETTINGS,
} from './cut-background.js';

function filled(
  w: number,
  h: number,
  colour: (x: number, y: number) => number[]
): RgbaImage {
  const img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      img.data.set(colour(x, y), (y * w + x) * 4);
    }
  }
  return img;
}

// Why these tests matter: a global colour key would erase the enclosed light
// area. A cut must keep it on both a white and a coloured background.
for (const bg of [
  [255, 255, 255],
  [10, 180, 90],
]) {
  it(
    'joins the cut on ' + bg.join(',') + ' without changing the source',
    () => {
      const img = filled(20, 18, (x, y) =>
        x >= 3 && x < 15 && y >= 4 && y < 14
          ? x === 7 && y === 8
            ? [255, 255, 255, 255]
            : [12, 20, 45, 255]
          : [...bg, 255]
      );
      const before = img.data.slice();
      const out = cutPicture(img);
      expect(out.width).toBe(20);
      expect(out.height).toBe(18);
      expect(out.data[3]).toBe(0);
      expect(out.data[(8 * 20 + 7) * 4 + 3]).toBe(255);
      expect(out.data.slice((4 * 20 + 3) * 4, (4 * 20 + 4) * 4)).toEqual(
        new Uint8ClampedArray([12, 20, 45, 255])
      );
      expect(img.data).toEqual(before);
    }
  );
}

// Why this test matters: a crop must keep soft extremities, snap near-opaque
// pixels and leave intermediate alpha alone, even across a row boundary.
it('crops real transparency to every visible pixel', () => {
  const img = filled(10, 8, (x, y) => [
    x,
    y,
    9,
    x === 3 && y === 2 ? 32 : x === 5 && y === 3 ? 253 : 0,
  ]);
  expect(cutPicture(img, { crop: true })).toEqual(
    filled(3, 2, (x, y) => [
      x + 3,
      y + 2,
      9,
      x === 0 && y === 0 ? 32 : x === 2 && y === 1 ? 255 : 0,
    ])
  );
});

// Why this test matters: a plain rim can surround a photo that cannot be separated.
it('refuses almost all figure despite a flat border', () => {
  const img = filled(100, 100, (x, y) =>
    x * y === 0 || x === 99 || y === 99 ? [255, 255, 255, 255] : [0, 0, 0, 255]
  );
  expect(() => cutBackground(img)).toThrow(
    expect.objectContaining({ phase: 'background', code: 'busy' })
  );
});

// Why this test matters: invalid dimensions, channels or settings can silently
// turn missing bytes into background.
it('rejects malformed inputs before cutting', () => {
  const img = filled(20, 20, (x) => [0, 0, 0, x < 10 ? 0 : 255]);
  expect(() => cutBackground({ ...img, width: 0 })).toThrow(RangeError);
  expect(() => cutBackground({ ...img, height: 15 })).toThrow(RangeError);
  expect(() =>
    cutBackground(img, { ...BACKGROUND_SETTINGS, edgeSoft: 0 })
  ).toThrow(RangeError);
  expect(() => cutBackground(img, BACKGROUND_SETTINGS, [0, 256, 1])).toThrow(
    RangeError
  );
  expect(() => cutImage(cutBackground(img), 20, 19)).toThrow(RangeError);
});

// Why this test matters: a known wall can be visible through a translucent
// figure. Its original alpha must be applied once, after edge softening.
it('combines a known colour cut with source alpha', () => {
  const img = filled(20, 20, (x, y) =>
    x >= 5 && x < 15 && y >= 5 && y < 15
      ? [204, 204, 204, 128]
      : [254, 254, 254, 255]
  );
  const out = cutPicture(img, {
    known: [254, 254, 254],
    settings: { ...BACKGROUND_SETTINGS, shadowOn: false },
    crop: true,
  });
  expect(out.width).toBe(10);
  expect(out.data.slice(0, 4)).toEqual(
    new Uint8ClampedArray([121, 121, 121, 48])
  );
  expect(out.data[11 * 4 + 3]).toBe(128);
});

const S = BACKGROUND_SETTINGS;
function isBackgroundError(err: unknown): err is CutError {
  return (
    err instanceof CutError &&
    err.phase === 'background' &&
    (err.code === 'checkerboard' || err.code === 'busy' || err.code === 'empty')
  );
}

function refusal(run: () => unknown): CutError {
  try {
    run();
  } catch (err) {
    if (isBackgroundError(err)) {
      return err;
    }
    throw err;
  }
  throw new Error('expected a CutError');
}

// Why these tests matter: edge colour and alpha must agree to avoid halos,
// and callers need a distinct refusal for each kind of unsuitable picture.
describe('cutBackground on a flat background', () => {
  it('softens the edge and takes the background colour out of it', () => {
    // A dark block with a one-pixel grey ring, as an anti-aliased outline.
    const img = filled(300, 200, (x, y) => {
      const inBlock = x >= 100 && x < 200 && y >= 50 && y < 150;
      const inRing = x >= 99 && x < 201 && y >= 49 && y < 151;
      return inBlock
        ? [20, 20, 20, 255]
        : inRing
          ? [204, 204, 204, 255]
          : [254, 254, 254, 255];
    });
    const ring = 49 * 300 + 150;
    // The ramp alone: tolerance 28, no shadow pass (which would take this
    // colourless light grey as background, see the next test).
    const c = cutBackground(img, { ...S, whiteTol: 28, shadowOn: false });
    // Alpha (50 - 28 / 2) / 96 of 255; the white taken out of the grey.
    expect(c.alpha[ring]).toBe(96);
    expect(c.rgb[ring * 4]).toBe(121);
    expect(c.alpha[50 * 300 + 150]).toBe(255);
    // A wider ramp (edgeSoft) makes the same pixel more transparent.
    const wide = cutBackground(img, {
      ...S,
      whiteTol: 28,
      shadowOn: false,
      edgeSoft: 160,
    });
    expect(wide.alpha[ring]).toBe(57);
  });

  it('takes a light grey edge ring as background under the shadow pass', () => {
    // The price of the shadow pass: a colourless anti-aliasing pixel lighter
    // than the shadow floor goes with the background, so the outline keeps
    // only its darker edge pixels.
    const img = filled(300, 200, (x, y) => {
      const inBlock = x >= 100 && x < 200 && y >= 50 && y < 150;
      const inRing = x >= 99 && x < 201 && y >= 49 && y < 151;
      return inBlock
        ? [20, 20, 20, 255]
        : inRing
          ? [204, 204, 204, 255]
          : [254, 254, 254, 255];
    });
    const c = cutBackground(img, S);
    expect(c.alpha[49 * 300 + 150]).toBe(0);
    expect(c.alpha[50 * 300 + 150]).toBe(255);
  });
});

describe('cutBackground with real transparency', () => {
  it('drops alpha under the threshold', () => {
    const img = filled(300, 200, (x) => [0, 0, 0, x < 150 ? 20 : 200]);
    const cut = cutBackground(img, S);
    expect(cut.alpha[0]).toBe(0);
    expect(cut.alpha[299]).toBe(200);
  });
});

describe('cutBackground where the caller knows the colour', () => {
  // Why this test matters: who found one even colour behind a figure has
  // judged the picture. A second rule here would refuse what was promised.
  it('asks neither the lower edge nor the alpha', () => {
    const img = filled(300, 200, (x, y) =>
      y >= 100 ? [20, 20, 20, 255] : [250, 250, 250, x < 30 ? 90 : 255]
    );
    expect(refusal(() => cutBackground(img, S)).code).toBe('busy');
    const cut = cutBackground(img, S, [250, 250, 250]);
    expect(cut.mode).toBe('white');
    expect(cut.bg).toEqual([250, 250, 250]);
    expect(cut.alpha[50 * 300 + 150]).toBe(0);
    expect(cut.alpha[50 * 300 + 5]).toBe(0);
    expect(cut.alpha[199 * 300 + 150]).toBe(255);
  });
});

describe('cutBackground refusals', () => {
  it('names a painted checkerboard', () => {
    const img = filled(300, 200, (x, y) =>
      ((x >> 4) + (y >> 4)) % 2 === 0
        ? [255, 255, 255, 255]
        : [204, 204, 204, 255]
    );
    const err = refusal(() => cutBackground(img, S));
    expect(err.code).toBe('checkerboard');
    expect(err.phase).toBe('background');
  });

  it('refuses a busy background', () => {
    const img = filled(300, 200, (x, y) => [
      (x * 7) % 256,
      (y * 13) % 256,
      90,
      255,
    ]);
    expect(refusal(() => cutBackground(img, S)).code).toBe('busy');
  });

  it('refuses a picture with no figure', () => {
    const img = filled(300, 200, () => [250, 250, 250, 255]);
    expect(refusal(() => cutBackground(img, S)).code).toBe('empty');
  });
});

// Why this test matters: with a low alpha threshold, every softened pixel
// can round down to zero. There is then no rectangle to crop.
it('refuses an empty crop after combining alpha', () => {
  const img = filled(20, 20, (x) =>
    x === 10 ? [204, 204, 204, 1] : [254, 254, 254, 255]
  );
  expect(() =>
    cutPicture(img, {
      known: [254, 254, 254],
      settings: { ...S, shadowOn: false, islandMin: 0, alphaThr: 1 },
      crop: true,
    })
  ).toThrow(expect.objectContaining({ code: 'empty' }));
});
