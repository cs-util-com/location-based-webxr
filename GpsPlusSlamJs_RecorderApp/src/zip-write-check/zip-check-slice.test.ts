import { describe, expect, it } from 'vitest';
import {
  createZipCheckStore,
  MAX_MB,
  selectLargerMb,
  selectStep,
  selectWaitForSwap,
  zipCheckActions as actions,
} from './zip-check-slice';

const entry = { path: 'added/000001.bin', size: 1, crc: 1 };

function withFile(swapMs = 0, mb = 200) {
  const store = createZipCheckStore();
  store.dispatch(actions.makeStarted(mb));
  store.dispatch(actions.makeFinished({ mb, bytes: 100, entries: [], swapMs }));
  return store;
}

function cutRound(store: ReturnType<typeof withFile>) {
  store.dispatch(actions.writeStarted(entry));
  store.dispatch(actions.checked({ kind: 'old-whole' }));
  store.dispatch(actions.nextRound());
}

describe('the rounds of the zip write check', () => {
  // Why this matters: "5 of 5" is the proof the page gives, so only a write
  // that was really cut may count.
  it('counts a cut write, not a finished or failed one', () => {
    const store = withFile();
    cutRound(store);
    expect(store.getState().rounds).toHaveLength(1);

    store.dispatch(actions.writeStarted(entry));
    store.dispatch(
      actions.writeFinished({ bytes: 200, writeMs: 9000, swapMs: 0 })
    );
    expect(store.getState().rounds).toHaveLength(1);
    expect(selectStep(store.getState())).toBe('add');

    store.dispatch(actions.writeStarted(entry));
    store.dispatch(actions.writeFailed('full'));
    expect(selectStep(store.getState())).toBe('check');
    store.dispatch(actions.checked({ kind: 'old-whole' }));
    expect(store.getState().rounds).toHaveLength(1);
    expect(store.getState().shown?.counted).toBe(false);
  });

  // Why this matters: the next round is judged against the file as it is
  // now; a new entry forgotten here would make a good file look broken.
  it('takes the new entry over into the file it expects', () => {
    const store = withFile();
    store.dispatch(actions.writeStarted(entry));
    store.dispatch(actions.checked({ kind: 'new-whole', bytes: 150 }));
    expect(store.getState().file).toMatchObject({
      bytes: 150,
      entries: [entry],
    });
  });

  // Why this matters: rounds on a file that is already damaged prove nothing.
  it('asks for a new file after a broken or lost one', () => {
    for (const verdict of [
      { kind: 'broken', problems: ['x'] },
      { kind: 'gone', reason: 'x' },
    ] as const) {
      const store = withFile();
      store.dispatch(actions.writeStarted(entry));
      store.dispatch(actions.checked(verdict));
      store.dispatch(actions.nextRound());
      expect(selectStep(store.getState())).toBe('make');
      expect(store.getState().rounds).toHaveLength(1);
    }
  });

  // Why this matters: the summary stays on screen until it was copied.
  it('stays at the result after the fifth round', () => {
    const store = withFile();
    for (let i = 0; i < 5; i += 1) cutRound(store);
    expect(selectStep(store.getState())).toBe('result');
    store.dispatch(actions.startedAgain());
    expect(selectStep(store.getState())).toBe('make');
  });
});

describe('when to close the browser', () => {
  // Why this matters: part 3 replaces the old file and is the risky one. A
  // cue at the start of the write would never hit it; a part 3 that is over
  // at once cannot be waited for.
  it('waits for part 3 in rounds 2, 4 and 5 when it is long enough', () => {
    const waits = (swapMs: number) => {
      const store = withFile(swapMs);
      return Array.from({ length: 5 }, () => {
        const wait = selectWaitForSwap(store.getState());
        cutRound(store);
        return wait;
      });
    };
    expect(waits(3000)).toEqual([false, true, false, true, true]);
    expect(waits(2999)).toEqual([false, false, false, false, false]);
  });
});

describe('the offer of a larger file', () => {
  const finished = (writeMs: number, swapMs: number, mb = 200) => {
    const store = withFile(0, mb);
    store.dispatch(actions.writeStarted(entry));
    store.dispatch(actions.writeFinished({ bytes: 1, writeMs, swapMs }));
    return selectLargerMb(store.getState());
  };

  // Why this matters: a write over in under 5 seconds cannot be hit by hand.
  it('comes after a write under 5 s, sized for about 8 s', () => {
    expect(finished(4999, 0)).toBe(400);
    expect(finished(2000, 0)).toBe(800);
    expect(finished(5000, 0)).toBeNull();
  });

  // Why this matters: the making already shows how long part 3 takes. A
  // rename stays short at any size, so more megabytes would be for nothing.
  it('comes when part 3 is a copy that is too short, not for a rename', () => {
    expect(selectLargerMb(withFile(1500).getState())).toBe(700);
    expect(selectLargerMb(withFile(100).getState())).toBeNull();
    expect(selectLargerMb(withFile(3000).getState())).toBeNull();
  });

  // Why this matters: a phone has no room for more, and an offer that cannot
  // grow the file would come back for ever.
  it('ends at the largest size and once the person went on', () => {
    expect(finished(1, 0)).toBe(MAX_MB);
    expect(finished(1, 0, MAX_MB)).toBeNull();
    const store = withFile(1500);
    cutRound(store);
    expect(selectLargerMb(store.getState())).toBeNull();
  });
});
