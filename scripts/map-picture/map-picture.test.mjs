// Why these tests matter: a wrong argument costs minutes of rendering before
// anyone sees it, or gives a picture under the wrong name. So everything that
// can be told from the command line alone is refused before a browser starts.
import { describe, expect, it } from 'vitest';

import { parseMapPictureArgs } from './map-picture.mjs';

describe('parseMapPictureArgs', () => {
  it('reads the folder, the entries and the defaults', () => {
    expect(parseMapPictureArgs(['out', 'river|?lat=1&lng=2', 'far|?cdist=9'])).toEqual({
      outDir: 'out',
      entries: [
        { name: 'river', query: '?lat=1&lng=2' },
        { name: 'far', query: '?cdist=9' },
      ],
      base: 'http://127.0.0.1:5186/',
      gpu: 'software',
      size: { width: 1100, height: 760 },
      mapFile: undefined,
      timeoutS: 300,
    });
  });

  it('reads every option, wherever it stands', () => {
    const args = parseMapPictureArgs([
      '--base=https://example.test/osm/',
      'out',
      '--gpu=card',
      'a|?x=1',
      '--size=800x600',
      '--map-file=city.json',
      '--timeout=90',
    ]);
    expect(args).toMatchObject({
      outDir: 'out',
      base: 'https://example.test/osm/',
      gpu: 'card',
      size: { width: 800, height: 600 },
      mapFile: 'city.json',
      timeoutS: 90,
    });
  });

  it('keeps a "|" inside the address: only the first one separates', () => {
    expect(parseMapPictureArgs(['out', 'a|?x=1|2']).entries).toEqual([
      { name: 'a', query: '?x=1|2' },
    ]);
  });

  // The name becomes a file name in the out folder, so it must not leave it,
  // and two entries of one name would overwrite each other's picture.
  it.each([
    ['no folder', [], /usage/i],
    ['no entry', ['out'], /usage/i],
    ['an entry without a query', ['out', 'a'], /name\|\?query/],
    ['an address without "?"', ['out', 'a|x=1'], /name\|\?query/],
    ['a name with a path', ['out', '../a|?x=1'], /name\|\?query/],
    ['a name used twice', ['out', 'a|?x=1', 'a|?x=2'], /twice/],
    ['an unknown renderer', ['out', 'a|?x=1', '--gpu=fast'], /--gpu/],
    ['a size that is none', ['out', 'a|?x=1', '--size=big'], /--size/],
    ['an empty size', ['out', 'a|?x=1', '--size=0x600'], /--size/],
    ['a time limit that is none', ['out', 'a|?x=1', '--timeout=soon'], /--timeout/],
    ['a base that is no web address', ['out', 'a|?x=1', '--base=osm'], /--base/],
    ['an unknown option', ['out', 'a|?x=1', '--headed'], /headed/],
  ])('refuses %s', (_what, argv, message) => {
    expect(() => parseMapPictureArgs(argv)).toThrow(message);
  });
});
