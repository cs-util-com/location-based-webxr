import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  photoPosesLimitMs as lineUpLimitMs,
  requestPhotoPoses,
  type PhotoPosesJob,
  type PhotoPosesWorkerLike,
} from './photo-poses';

/**
 * Why these tests matter: a page that never made a store has no activated
 * license, and the library's request then throws instead of answering. The
 * worker needs the key too, since it cannot see the page.
 */

const JOB: PhotoPosesJob = {
  photos: [
    {
      index: 0,
      image: new Blob(['jpg']),
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
    },
  ],
  projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.02, 0],
};

class FakeWorker implements PhotoPosesWorkerLike {
  sent: unknown[] = [];
  terminated = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('requestPhotoPoses', () => {
  // Why: no store is made in this file, so nothing else activated the license.
  it('works on a page without a store and sends the worker the key', async () => {
    const worker = new FakeWorker();
    const asked = requestPhotoPoses(() => worker, JOB);
    expect(worker.sent).toMatchObject([
      { type: 'start', licenseKey: expect.stringMatching(/\S{20}/) as string },
    ]);
    worker.onmessage?.({
      data: {
        type: 'not-used',
        reason: 'no-movement',
        message: 'one place',
        report: null,
      },
    } as MessageEvent);
    expect(await asked).toMatchObject({
      used: false,
      reason: 'no-movement',
      photos: [{ index: 0, position: [1, 2, 3] }],
    });
    expect(worker.terminated).toBe(true);
  });

  // Why: a caller that waits for an answer must not meet a throw instead.
  it('rejects for a key that is not one, and makes no worker', async () => {
    let made = 0;
    await expect(
      requestPhotoPoses(
        () => {
          made++;
          return new FakeWorker();
        },
        JOB,
        { licenseKey: 'not a key' }
      )
    ).rejects.toThrow();
    expect(made).toBe(0);
  });

  // Why: the calculation is large; a page pays for it only in the worker.
  it('does not import the worker entry', () => {
    const source = readFileSync(
      new URL('./photo-poses.ts', import.meta.url),
      'utf8'
    );
    const imported = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.filter((m) => m?.includes('worker'))).toEqual([]);
  });
});

describe('photoPosesLimitMs', () => {
  // Why: every app must give a piece the same time, or one would refuse what
  // another one solved.
  it('is three minutes, or three seconds a photo when that is more', () => {
    expect(lineUpLimitMs(2)).toBe(180_000);
    expect(lineUpLimitMs(60)).toBe(180_000);
    expect(lineUpLimitMs(343)).toBe(1_029_000);
  });
});
