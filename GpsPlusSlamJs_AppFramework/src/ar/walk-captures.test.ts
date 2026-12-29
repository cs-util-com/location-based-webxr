import { describe, expect, it } from 'vitest';

import {
  CAPTURE_ACTION,
  DOMINANT_SIZE_SHARE,
  selectWalkCaptures,
  type RecordedAction,
  type WalkCaptures,
} from './walk-captures.js';

/**
 * Why these tests matter: the pieces of a walk and its held-out photos follow
 * from this list alone. An app that kept one photo more, or another order,
 * would cut other pieces and none of its results would fit another app's.
 */

function capture(n: number, payload: object = {}): RecordedAction {
  return {
    type: CAPTURE_ACTION,
    payload: {
      imageFile: `images/${String(n)}.jpg`,
      position: [n, 0, 0],
      rotation: [0, 0, 0, 1],
      capturedAt: 1000 * n,
      width: 640,
      height: 480,
      ...payload,
    },
  };
}

const zipOf = (count: number, folder = ''): Set<string> =>
  new Set(
    Array.from({ length: count }, (_, n) => `${folder}images/${String(n)}.jpg`)
  );

function selected(read: WalkCaptures) {
  if (read.kind !== 'selected') throw new Error(read.reason);
  return read;
}

const entriesOf = (read: WalkCaptures): string[] =>
  selected(read).captures.map((c) => c.entry);

describe('selectWalkCaptures', () => {
  // Why: photos are encoded side by side, so the recorded order can differ
  // from the walk's, and every length along the walk depends on it.
  it('orders by capture time, and keeps the recorded order when one has none', () => {
    const [a, b] = [capture(0), capture(1)];
    expect(entriesOf(selectWalkCaptures([b, a], '', zipOf(2)))).toEqual([
      'images/0.jpg',
      'images/1.jpg',
    ]);
    const untimed = capture(0, { capturedAt: undefined });
    expect(entriesOf(selectWalkCaptures([b, untimed], '', zipOf(2)))).toEqual([
      'images/1.jpg',
      'images/0.jpg',
    ]);
  });

  // Why: the file can come from anywhere, and the callers show the refusal's
  // sentence; a throw would end the page's work without a word.
  it.each([null, undefined, 7, 'walk'])(
    'refuses in words an action that is no object: %s',
    (broken) => {
      const actions = [capture(0), broken] as unknown as RecordedAction[];
      expect(selectWalkCaptures(actions, '', zipOf(1))).toEqual({
        kind: 'refused',
        reason: 'The recording holds an action that cannot be read.',
      });
    }
  );

  // Why: a photo that never reached the zip cannot be read later, and one
  // captured again is in the zip with its last write only.
  it('skips what the zip lacks and keeps the last capture of a file', () => {
    const read = selected(
      selectWalkCaptures(
        [capture(0), capture(7), capture(0, { position: [5, 0, 0] })],
        'walk/',
        zipOf(2, 'walk/')
      )
    );
    expect(read.skipped).toBe(1);
    expect(read.captures).toEqual([
      {
        entry: 'walk/images/0.jpg',
        position: [5, 0, 0],
        rotation: [0, 0, 0, 1],
        screenRotation: 0,
        capturedAt: 0,
      },
    ]);
  });

  // Why: one lens fits one photo size, so the odd ones must go, and below
  // the share there is no size to call the walk's.
  it('leaves out photos of another size, down to the share one size needs', () => {
    const walk = (odd: number) =>
      selectWalkCaptures(
        Array.from({ length: 20 }, (_, n) =>
          capture(n, n < odd ? { width: 480, height: 640 } : {})
        ),
        '',
        zipOf(20)
      );
    const most = Math.round(20 * (1 - DOMINANT_SIZE_SHARE));
    const read = selected(walk(most));
    expect(read.otherSize).toBe(most);
    expect(read.captures).toHaveLength(20 - most);
    expect(read.frame).toEqual({ width: 640, height: 480 });
    expect(walk(most + 1)).toEqual({
      kind: 'refused',
      reason: "The recording's photos are not all the same size.",
    });
  });

  // Why: the actions come from a file. A broken one must end in words an app
  // can show, never in a throw or a guessed pose.
  it.each<[string, readonly RecordedAction[], RegExp]>([
    ['no capture', [{ type: 'x/y' }], /no camera captures/],
    ['no photo in the zip', [capture(9)], /has its photo in the zip/],
    ['no payload', [{ type: CAPTURE_ACTION }], /has its photo in the zip/],
    [
      'a broken pose',
      [capture(0, { rotation: [0, 0, null, 1] })],
      /images\/0\.jpg carries no valid pose/,
    ],
    ['no size', [capture(0, { width: 0 })], /does not say how large/],
  ])('refuses in words: %s', (_, actions, words) => {
    const read = selectWalkCaptures(actions, '', zipOf(1));
    expect(read.kind === 'refused' ? read.reason : '').toMatch(words);
  });
});
