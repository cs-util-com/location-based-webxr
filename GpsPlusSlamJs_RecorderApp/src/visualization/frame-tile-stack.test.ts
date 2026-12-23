/**
 * Why these tests matter: the live and replay scenes used to wire the frame
 * tiles in two copies. Both share one cap on the tiles; they differ in which
 * tiles stay under it. These pin the cap reaching the visualizer, that
 * choice, the divisor reaching the decoder, the decode-failure log, and the teardown
 * order.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, mockCtor, mockDecode, mockWarn } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    mockCtor: vi.fn(function (
      this: { dispose: () => void },
      ..._args: unknown[]
    ) {
      this.dispose = vi.fn(() => {
        calls.push('visualizer.dispose');
      });
    }),
    mockDecode: vi.fn(() => Promise.resolve(null)),
    mockWarn: vi.fn(),
  };
});

vi.mock('./frame-tile-visualizer', () => ({ FrameTileVisualizer: mockCtor }));
vi.mock('./wire-frame-tile-subscribers', () => ({
  wireFrameTileSubscribers: vi.fn(() =>
    vi.fn(() => {
      calls.push('unsubscribe');
    })
  ),
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/frame-texture-decoder',
  () => ({ decodeFrameTexture: mockDecode })
);
vi.mock('gps-plus-slam-app-framework/utils/logger', () => ({
  createLogger: () => ({
    warn: mockWarn,
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
}));

import { wireFrameTileSubscribers } from './wire-frame-tile-subscribers';
import {
  wireFrameTileStack,
  type FrameTileStackDeps,
} from './frame-tile-stack';

const arWorldGroup = { name: 'arWorldGroup' } as unknown as never;
const store = {
  getState: () => null,
} as unknown as FrameTileStackDeps['store'];
const blobSource = (): Promise<Blob | null> => Promise.resolve(null);

const replayDeps: FrameTileStackDeps = {
  arWorldGroup,
  store,
  blobSource,
  divisor: 2,
  maxTiles: 100,
  keep: 'nearest',
};

function wirerOptions() {
  return vi.mocked(wireFrameTileSubscribers).mock.calls.at(-1)?.[0] as {
    visualizer: unknown;
    blobSource: unknown;
    nearestFirst: boolean;
    decodeTexture: (blob: Blob) => Promise<unknown>;
    onError: (err: unknown, imageFile: string) => void;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

describe('wireFrameTileStack', () => {
  // Why: the cap is the only bound on the pictures' memory, and `newest`
  // must not start to read old images again during a recording.
  it('live: constructs the visualizer on arWorldGroup with the cap and feeds it the newest', () => {
    wireFrameTileStack({
      arWorldGroup,
      store,
      blobSource,
      divisor: 2,
      maxTiles: 50,
      keep: 'newest',
    });
    expect(mockCtor).toHaveBeenCalledWith(arWorldGroup, { maxTiles: 50 });
    const opts = wirerOptions();
    expect(opts.visualizer).toBe(mockCtor.mock.instances[0]);
    expect(opts.blobSource).toBe(blobSource);
    expect(opts.nearestFirst).toBe(false);
  });

  // Why: a replay has the same cap. Without one (0) every tile stays, and
  // choosing the nearest would only cost a sort per picture.
  it.each([
    [50, true],
    [0, false],
  ])('replay: with the cap at %i, nearest first is %s', (maxTiles, nearest) => {
    wireFrameTileStack({ ...replayDeps, maxTiles });
    expect(mockCtor).toHaveBeenCalledWith(arWorldGroup, { maxTiles });
    expect(wirerOptions().nearestFirst).toBe(nearest);
  });

  it('decodes with the display divisor and logs a decode failure by file name', async () => {
    wireFrameTileStack({ ...replayDeps, divisor: 4 });
    const blob = new Blob(['x']);
    await wirerOptions().decodeTexture(blob);
    expect(mockDecode).toHaveBeenCalledWith(blob, 4);

    const err = new Error('bad jpeg');
    wirerOptions().onError(err, 'frame-000007.jpg');
    expect(mockWarn).toHaveBeenCalledWith(
      'Frame tile decode failed for "frame-000007.jpg"',
      err
    );
  });

  it('disposes the visualizer and rethrows when the subscriber wiring throws', () => {
    // Why this matters: both call sites wrap the wiring in a best-effort
    // try/catch that only logs, and the disposer is only returned on success.
    // Unless the stack disposes it here, a throw from the wiring step leaves
    // the already-constructed visualizer (and its GPU resources) unreachable.
    vi.mocked(wireFrameTileSubscribers).mockImplementationOnce(() => {
      throw new Error('wiring failed');
    });
    expect(() => wireFrameTileStack(replayDeps)).toThrow('wiring failed');
    expect(calls).toEqual(['visualizer.dispose']);
  });

  it('teardown unsubscribes before disposing the visualizer', () => {
    const dispose = wireFrameTileStack(replayDeps);
    dispose();
    expect(calls).toEqual(['unsubscribe', 'visualizer.dispose']);
  });
});
