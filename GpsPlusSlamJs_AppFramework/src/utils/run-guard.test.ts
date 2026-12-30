import { afterEach, describe, expect, it, vi } from 'vitest';

import { ASK_AGAIN_MS, guardRun, HIDDEN_DURING_RUNS } from './run-guard';
import { fakeGuardEnv as env } from '../test-utils/fake-guard-env';

const settle = () => new Promise((r) => setTimeout(r, 0));

// Why these tests matter: a timing run on a phone whose screen turns off,
// or whose page goes to the background, measures a throttled page; the
// report must say so instead of passing those numbers as real ones.
describe('guardRun', () => {
  it('holds the screen wake lock for the run and releases it at the end', async () => {
    const t = env();
    const g = guardRun(t.e);
    await settle();
    expect(t.held()).toBe(1);
    g.end();
    await settle();
    expect(t.held()).toBe(0);
    expect(t.listeners.size).toBe(0);
    expect(g.wasHidden()).toBe(false);
  });

  it('records a hidden page and takes the lock again when it is visible', async () => {
    const t = env();
    const g = guardRun(t.e);
    await settle();
    t.flip('hidden');
    expect(g.wasHidden()).toBe(true);
    expect(t.held()).toBe(0);
    t.flip('visible');
    await settle();
    expect(t.requests()).toBe(2);
    expect(t.held()).toBe(1);
    g.end();
    expect(g.wasHidden()).toBe(true);
    expect(HIDDEN_DURING_RUNS).toBe('page was hidden during runs');
  });

  it('counts a page that is hidden already when the run starts', () => {
    const t = env();
    t.flip('hidden');
    const g = guardRun(t.e);
    expect(g.wasHidden()).toBe(true);
    expect(t.requests()).toBe(0);
    g.end();
  });

  it('logs a refused lock and lets the run go on', async () => {
    const t = env({ refuse: true });
    const g = guardRun(t.e);
    await settle();
    expect(t.lines).toEqual(['screen wake lock refused: NotAllowedError']);
    g.end();
  });

  it('releases a lock granted only after the run ended', async () => {
    const t = env({ slow: true });
    const g = guardRun(t.e);
    g.end();
    t.grant();
    await settle();
    expect(t.held()).toBe(0);
  });

  it('works without the wake lock API', () => {
    const t = env({ noApi: true });
    const g = guardRun(t.e);
    t.flip('hidden');
    expect(g.wasHidden()).toBe(true);
    g.end();
    expect(t.lines).toEqual([]);
  });

  // Why: a report that says whether the lock held needs every change of
  // it, the browser's own release included, in the order they happened.
  it('tells what happened to the lock and the page', async () => {
    const t = env();
    const notes: string[] = [];
    const g = guardRun({ ...t.e, note: (n) => notes.push(n) });
    await settle();
    t.flip('hidden');
    t.flip('visible');
    await settle();
    g.end();
    await settle();
    expect(notes).toEqual(['held', 'released', 'hidden', 'visible', 'held']);
  });

  // Why: a phone laid down for a run of minutes goes dark, and the run with
  // it, when the lock is lost once and never asked for again.
  describe('a lock lost while the page is in front', () => {
    afterEach(() => vi.useRealTimers());

    it('is taken again', async () => {
      vi.useFakeTimers();
      const t = env();
      const g = guardRun(t.e);
      await vi.advanceTimersByTimeAsync(0);
      t.takeAway();
      expect(t.held()).toBe(0);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS);
      expect(t.held()).toBe(1);
      g.end();
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS * 3);
      expect(t.held()).toBe(0);
      expect(t.requests()).toBe(2);
    });

    it('is asked for until the browser grants it, and refused in the log once', async () => {
      vi.useFakeTimers();
      const t = env({ refuse: true });
      const g = guardRun(t.e);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS * 3);
      expect(t.requests()).toBe(4);
      expect(t.lines).toEqual(['screen wake lock refused: NotAllowedError']);
      t.refuse(false);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS);
      expect(t.held()).toBe(1);
      g.end();
    });

    it('is not asked for while the page is hidden', async () => {
      vi.useFakeTimers();
      const t = env();
      const g = guardRun(t.e);
      await vi.advanceTimersByTimeAsync(0);
      t.flip('hidden');
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS * 3);
      expect(t.requests()).toBe(1);
      g.end();
    });

    // Choosing a file hides the page while the first request may still be
    // on its way: that one can be lost, and must not stand in for a new one.
    it('is asked for anew when the page comes back with a request unanswered', async () => {
      const t = env({ slow: true });
      const g = guardRun(t.e);
      t.flip('hidden');
      t.flip('visible');
      expect(t.requests()).toBe(2);
      t.grant();
      await settle();
      expect(t.held()).toBe(1);
      g.end();
      await settle();
      expect(t.held()).toBe(0);
    });
  });
});
