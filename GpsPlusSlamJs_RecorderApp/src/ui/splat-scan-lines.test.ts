/**
 * Why these tests matter: the lines are all a person scanning for a splat is
 * told. A line that stays, comes twice or blames the speed for something else
 * is noise over the camera picture, and a scan ended without cause is lost
 * work.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createSplatScanLines,
  HOLD_STILL_LINE,
  NO_DEPTH_LINE,
  SLOWER_LINE,
  START_LINE,
} from './splat-scan-lines';

const TICK_MS = 250;

/** A scan with a photo at every tick, unless a test holds them back. */
function scan() {
  const now = { ms: 5000 };
  const state = { phase: 'tracking', depthSamples: 1, photos: true };
  const endScan = vi.fn();
  const lines = createSplatScanLines({
    phase: () => state.phase as 'tracking',
    depthSamples: () => state.depthSamples,
    endScan,
  });
  lines.start(now.ms);
  const run = (ms: number): (string | null)[] => {
    const seen: (string | null)[] = [];
    for (let t = 0; t < ms; t += TICK_MS) {
      now.ms += TICK_MS;
      if (state.photos) lines.photoDone(now.ms);
      seen.push(lines.tick(now.ms));
    }
    return seen;
  };
  return { lines, state, endScan, run, now };
}

/** The lines in the order they came, without repeats. */
const changes = (seen: (string | null)[]) =>
  seen.filter((line, i) => i === 0 || line !== seen[i - 1]);

describe('createSplatScanLines', () => {
  it('shows the start line for about 12 s, once', () => {
    const s = scan();
    const seen = s.run(60_000);
    expect(changes(seen)).toEqual([START_LINE, null]);
    const shownMs = seen.filter((l) => l === START_LINE).length * TICK_MS;
    expect(shownMs).toBeGreaterThanOrEqual(11_000);
    expect(shownMs).toBeLessThanOrEqual(13_000);
  });

  it('asks to hold still while tracking is lost, over every other line', () => {
    const s = scan();
    s.run(1000);
    s.state.phase = 'lost';
    s.state.photos = false;
    expect(changes(s.run(5000))).toEqual([HOLD_STILL_LINE]);
    s.state.phase = 'tracking';
    s.state.photos = true;
    // Back to the start line, and no word about speed: the photos were held
    // back by the loss.
    expect(changes(s.run(20_000))).toEqual([START_LINE, null]);
  });

  it('asks to go slower once no photo came for 2 s, until one comes', () => {
    const s = scan();
    s.run(20_000);
    s.state.photos = false;
    const held = s.run(4000);
    expect(changes(held)).toEqual([null, SLOWER_LINE]);
    expect(held.indexOf(SLOWER_LINE) * TICK_MS).toBeGreaterThanOrEqual(1500);
    expect(held.indexOf(SLOWER_LINE) * TICK_MS).toBeLessThanOrEqual(2250);
    // Read by now: the next photo takes it away.
    s.state.photos = true;
    expect(changes(s.run(5000))).toEqual([null]);
  });

  // Why: a photo right after the line came must not make it flash.
  it('keeps the slower line long enough to read it', () => {
    const s = scan();
    s.run(20_000);
    s.state.photos = false;
    expect(s.run(2000).at(-1)).toBe(SLOWER_LINE);
    s.state.photos = true;
    const after = s.run(5000);
    expect(changes(after)).toEqual([SLOWER_LINE, null]);
    const stayedMs = after.filter((l) => l === SLOWER_LINE).length * TICK_MS;
    expect(stayedMs).toBeGreaterThanOrEqual(500);
    expect(stayedMs).toBeLessThanOrEqual(1500);
  });

  // Why: a black picture is held back for the light, not for the speed.
  it('does not blame the speed for photos lost for another reason', () => {
    const s = scan();
    s.run(20_000);
    s.state.photos = false;
    for (let i = 0; i < 40; i += 1) {
      s.lines.photoLost(s.now.ms);
      expect(s.run(250)).toEqual([null]);
    }
  });

  // Why: without a first photo the camera is the problem, not the speed.
  it('says nothing about speed before the first photo', () => {
    const s = scan();
    s.state.photos = false;
    expect(changes(s.run(20_000))).toEqual([START_LINE, null]);
  });

  describe('a phone without 3D sensing', () => {
    it('ends the scan once, with the reason', () => {
      const s = scan();
      s.state.depthSamples = 0;
      s.run(14_000);
      s.lines.depthUnavailable();
      expect(s.endScan).not.toHaveBeenCalled();
      expect(s.run(3000).at(-1)).toBe(NO_DEPTH_LINE);
      expect(s.endScan).toHaveBeenCalledExactlyOnceWith(NO_DEPTH_LINE);
    });

    // Why: held still after the start, a phone with 3D sensing may give its
    // first depth only after the sampler has already given up.
    it('goes on when the first depth comes late', () => {
      const s = scan();
      s.state.depthSamples = 0;
      s.run(5000);
      s.lines.depthUnavailable();
      s.run(7000);
      s.state.depthSamples = 1;
      s.run(20_000);
      expect(s.endScan).not.toHaveBeenCalled();
    });

    // Why: without a pose there is no depth either. A phone that needs a
    // moment to find its place must not be told that it cannot scan.
    it.each(['initializing', 'lost'])(
      'waits while tracking is %s, and goes on when depth comes',
      (phase) => {
        const s = scan();
        s.state.depthSamples = 0;
        s.state.phase = phase;
        s.run(8000);
        s.lines.depthUnavailable();
        s.run(8000);
        expect(s.endScan).not.toHaveBeenCalled();
        s.state.phase = 'tracking';
        s.run(2000);
        s.state.depthSamples = 1;
        s.run(20_000);
        expect(s.endScan).not.toHaveBeenCalled();
      }
    );

    it('ends after a late start of tracking too, when no depth comes', () => {
      const s = scan();
      s.state.depthSamples = 0;
      s.state.phase = 'initializing';
      s.run(8000);
      s.lines.depthUnavailable();
      s.state.phase = 'tracking';
      s.run(16_000);
      expect(s.endScan).toHaveBeenCalledOnce();
    });
  });

  // Why: recordings share one page; nothing of the last may show in the next.
  it('starts anew with the next scan', () => {
    const s = scan();
    s.state.depthSamples = 0;
    s.lines.depthUnavailable();
    s.run(16_000);
    s.state.depthSamples = 1;
    s.lines.start(s.now.ms);
    expect(changes(s.run(20_000))).toEqual([START_LINE, null]);
    expect(s.endScan).toHaveBeenCalledOnce();
  });
});
