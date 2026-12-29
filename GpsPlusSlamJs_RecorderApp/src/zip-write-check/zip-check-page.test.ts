// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { createZipCheckPage } from './zip-check-page';
import {
  createZipCheckStore,
  zipCheckActions as actions,
  type Round,
} from './zip-check-slice';
import {
  reportText,
  requestedMb,
  viewOf,
  type ZipCheckAction,
} from './zip-check-view';

/** Wired against the real markup: the element ids are the contract. */
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path: string) => readFileSync(resolve(appRoot, path), 'utf8');

beforeEach(() => {
  const body =
    /<body>([\s\S]*)<\/body>/.exec(read('zip-write-check.html'))?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, '');
});

const entry = { path: 'added/000001.bin', size: 1, crc: 1 };

function open(swapMs = 0) {
  const store = createZipCheckStore();
  const clicked: ZipCheckAction[] = [];
  const page = createZipCheckPage(document, (action) => clicked.push(action));
  const show = () => page.render(viewOf(store.getState(), 200));
  store.subscribe(show);
  show();
  const make = () => {
    store.dispatch(actions.makeStarted(200));
    store.dispatch(
      actions.makeFinished({ mb: 200, bytes: 1, entries: [], swapMs })
    );
  };
  return { store, page, clicked, make };
}
const text = (id: string) => document.getElementById(id)?.textContent ?? '';
const tone = () => document.getElementById('zc-main')?.dataset.tone;

describe('the zip write check page', () => {
  // Why this matters: the person at the phone follows the one large button.
  it('leads from making to adding to checking to the next round', () => {
    const { store, page, clicked, make } = open();
    expect(text('zc-primary')).toBe('Make the test file');
    page.primary.click();
    page.primary.click();
    expect(clicked).toEqual([{ do: 'make', mb: 200, where: 'pick' }]);

    make();
    expect(text('zc-primary')).toBe('Add to the file');
    store.dispatch(actions.writeStarted(entry));
    expect(text('zc-headline')).toBe(
      'Close Chrome now: open the app overview and swipe it away.'
    );
    expect(page.primary.hidden).toBe(true);

    store.dispatch(actions.restored(store.getState()));
    expect(text('zc-primary')).toBe('Check the file');
    store.dispatch(actions.checked({ kind: 'old-whole' }));
    expect(text('zc-headline')).toBe('Good: the old file is whole');
    expect(text('zc-round')).toBe('Round 1 of 5. Closed during the write: 1');
    expect(tone()).toBe('good');
    expect(text('zc-primary')).toBe('Next round');
  });

  // Why this matters: closing early in such a round misses the risky part.
  it('holds the person back until part 3 when that part is the target', () => {
    const { store, make } = open(4000);
    make();
    store.dispatch(actions.writeStarted(entry));
    store.dispatch(actions.checked({ kind: 'old-whole' }));
    store.dispatch(actions.nextRound());
    store.dispatch(actions.writeStarted(entry));
    expect(text('zc-headline')).toContain('Do not close Chrome yet');
    store.dispatch(actions.writeSeen({ part: 3, seenMs: 4000 }));
    expect(text('zc-headline')).toContain('Close Chrome now');
  });

  // Why this matters: a bad result must not look like a good one, and must
  // say what is wrong without filling the screen.
  it('shows broken and gone in the bad colour with the reason', () => {
    const { store, make } = open();
    make();
    store.dispatch(actions.writeStarted(entry));
    const problems = ['1', '2', '3', '4', '5', '6', '7'];
    store.dispatch(actions.checked({ kind: 'broken', problems }));
    expect(text('zc-headline')).toBe('BROKEN');
    expect(text('zc-lines')).toBe('12345and 2 more');
    expect(tone()).toBe('bad');

    make();
    store.dispatch(actions.writeStarted(entry));
    store.dispatch(actions.checked({ kind: 'gone', reason: 'NotFound' }));
    expect(text('zc-headline')).toBe('GONE');
    expect(text('zc-lines')).toContain('NotFound');
  });

  // Why this matters: the copied text is all that reaches the reader.
  it('sums up five rounds and says when part 3 was never hit', () => {
    const { store, make } = open();
    make();
    for (let i = 0; i < 5; i += 1) {
      store.dispatch(actions.nextRound());
      store.dispatch(actions.writeStarted(entry));
      store.dispatch(actions.writeSeen({ part: 1, seenMs: 1500 }));
      store.dispatch(actions.checked({ kind: 'old-whole' }));
    }
    expect(text('zc-primary')).toBe('Copy result');
    const state = store.getState();
    const report = reportText(state, { browser: 'B 1', build: 'abc' });
    expect(report).toContain('Browser: B 1');
    expect(report).toContain('5 rounds: old file whole 5, new file whole 0');
    expect(report).toContain('that part is not tested');
    expect(report).toContain('closed after about 1.5 s in part 1');
    expect(report).toContain('test file 200 MB');

    const swap: Round = { ...state.rounds[0]!, part: 3 };
    expect(
      reportText({ ...state, rounds: [swap] }, { browser: '', build: '' })
    ).not.toContain('not tested');
  });

  // Why this matters: a green last page over an earlier BROKEN round would be
  // read as a pass.
  it('ends in the bad colour when any round was bad', () => {
    const { store, make } = open();
    for (let i = 0; i < 5; i += 1) {
      make();
      store.dispatch(actions.writeStarted(entry));
      store.dispatch(
        actions.checked(
          i === 1 ? { kind: 'broken', problems: ['x'] } : { kind: 'old-whole' }
        )
      );
    }
    expect(text('zc-headline')).toBe('Good: the old file is whole');
    expect(tone()).toBe('bad');
  });

  // Why this matters: the address is typed by hand on a phone.
  it('reads the size from ?mb= and ignores nonsense', () => {
    expect(requestedMb('?mb=50')).toBe(50);
    for (const bad of ['', '?mb=', '?mb=0', '?mb=1.5', '?mb=x', '?mb=9999']) {
      expect(requestedMb(bad)).toBe(200);
    }
  });
});

describe('where the page is reachable', () => {
  // Why this matters: only a build entry is deployed, and a link would put a
  // test page one tap away in the app people record with.
  it('is built, and linked from no other page', () => {
    expect(read('config/vite.config.ts')).toContain('../zip-write-check.html');
    const others = readdirSync(appRoot).filter(
      (name) => name.endsWith('.html') && name !== 'zip-write-check.html'
    );
    expect(others).toContain('index.html');
    for (const page of others) {
      expect(read(page)).not.toContain('zip-write-check');
    }
  });
});
