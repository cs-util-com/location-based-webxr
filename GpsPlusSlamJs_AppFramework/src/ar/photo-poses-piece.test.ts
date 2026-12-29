import { describe, expect, it, vi } from 'vitest';

import type { PhotoPosesWorkerLike } from './photo-poses';
import {
  calculatePiece,
  HANDHELD_PIXELS,
  type WalkPiece,
} from './photo-poses-piece';

/**
 * Why these tests matter: two apps calculate the same piece of a walk, and one
 * keeps the result for the other. A photo more, another order or another
 * held-out photo gives positions the other cannot use, and nothing reports it.
 */

const PROJECTION = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.02, 0];
const LENS = { fx: 40, fy: 40, cx: 31.5, cy: 23.5, k: 0, k2: 0 };

class FakeWorker implements PhotoPosesWorkerLike {
  sent: { photos: object[]; projection: number[] }[] = [];
  ended = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: unknown): void {
    this.sent.push(message as FakeWorker['sent'][number]);
  }
  terminate(): void {
    this.ended = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

const pieceOf = (count: number): WalkPiece => ({
  shots: Array.from({ length: count }, (_, i) => ({
    pose: { position: [i, 1, 0], rotation: [0, 0, 0, 1] },
    train: i !== 1,
  })),
  photos: Array.from({ length: count }, (_, i) => new Blob([String(i)])),
  projection: PROJECTION,
});

function calculation(piece: WalkPiece, maxPixels?: number) {
  const worker = new FakeWorker();
  const spawn = vi.fn(() => worker);
  const stop = new AbortController();
  const fractions: number[] = [];
  const result = calculatePiece(
    piece,
    {
      spawn,
      photoSize: () => Promise.resolve({ width: 64, height: 48 }),
      ...(maxPixels === undefined ? {} : { maxPixels }),
    },
    { signal: stop.signal, onFraction: (f) => fractions.push(f) }
  );
  return { worker, spawn, stop, fractions, result };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('calculatePiece', () => {
  it('sends every photo with its pose and part, and gives back the size the lens is in', async () => {
    const c = calculation(pieceOf(3));
    await settle();
    expect(c.worker.sent[0]).toMatchObject({
      projection: PROJECTION,
      photos: [
        { index: 0, position: [0, 1, 0], heldOut: false },
        { index: 1, position: [1, 1, 0], heldOut: true },
        { index: 2, position: [2, 1, 0], heldOut: false },
      ],
    });
    const photos = [0, 1, 2].map((index) => ({
      index,
      position: [index, 1, 0.1],
      rotation: [0, 0, 0, 1],
      heldOut: index === 1,
      carried: false,
    }));
    c.worker.reply({ type: 'done', photos, lens: LENS, report: {} });
    expect(await c.result).toMatchObject({
      used: true,
      photos,
      lens: LENS,
      photoSize: { width: 64, height: 48 },
    });
    expect(c.worker.ended).toBe(true);
  });

  // Why: the cap keeps a phone from running out of memory, which takes the
  // page along; at the cap itself the piece still runs.
  it('starts no worker past the most pixels, and does at it', async () => {
    const pixels = 3 * 64 * 48;
    const over = calculation(pieceOf(3), pixels - 1);
    expect(await over.result).toEqual({
      used: false,
      why: 'the photos have too many pixels for this device',
      report: null,
    });
    expect(over.spawn).not.toHaveBeenCalled();
    const at = calculation(pieceOf(3), pixels);
    await settle();
    expect(at.spawn).toHaveBeenCalledOnce();
    at.stop.abort();
    await at.result;
    // A full piece of the usual photos has to fit.
    expect(HANDHELD_PIXELS).toBeGreaterThan(300 * 432 * 960);
  });

  // Why: a second solve begins its part again, and a bar that goes back
  // reads as a fault.
  it('says how far it is and never goes back', async () => {
    const c = calculation(pieceOf(3));
    await settle();
    for (const [part, done] of [
      ['reading', 10],
      ['solving', 10],
      ['matching', 1],
      ['placing', 10],
    ] as const)
      c.worker.reply({ type: 'progress', progress: { part, done, total: 10 } });
    expect(c.fractions).toEqual([0.02, 0.9, 0.9, 1]);
    c.stop.abort();
    await c.result;
  });

  // Why: a page reads the minutes left off this bar. Where its first parts
  // filled it far ahead of the time, the minutes grew while one waited.
  it('keeps to the time each part took on a measured walk', async () => {
    const c = calculation(pieceOf(3));
    await settle();
    const took = 143;
    const ends = { reading: 3, points: 39, matching: 107, solving: 121 };
    for (const [part, second] of Object.entries(ends)) {
      c.worker.reply({
        type: 'progress',
        progress: { part, done: 10, total: 10 },
      });
      const off = Math.abs((c.fractions.at(-1) ?? 0) - second / took);
      expect(off, part).toBeLessThan(0.06);
    }
    c.stop.abort();
    await c.result;
  });

  it('ends the worker on a stop, and answers', async () => {
    const c = calculation(pieceOf(3));
    await settle();
    c.stop.abort();
    expect(c.worker.ended).toBe(true);
    expect(await c.result).toMatchObject({
      used: false,
      why: expect.stringMatching(/^stopped/) as string,
    });
  });

  // Why: the caller goes on to the next piece; a rejection would end them all.
  it('never rejects', async () => {
    const signal = new AbortController().signal;
    const hooks = { signal, onFraction: () => {} };
    expect(
      await calculatePiece(
        pieceOf(2),
        {
          spawn: () => new FakeWorker(),
          photoSize: () => Promise.reject(new Error('no picture')),
        },
        hooks
      )
    ).toEqual({ used: false, why: 'no picture', report: null });
    expect(
      await calculatePiece(
        pieceOf(2),
        {
          spawn: () => {
            throw new Error('no workers here');
          },
          photoSize: () => Promise.resolve({ width: 1, height: 1 }),
        },
        hooks
      )
    ).toMatchObject({
      used: false,
      why: expect.stringMatching(/no workers here/) as string,
    });
  });
});
