import { describe, expect, it } from 'vitest';

import { MockOPFSDirectoryHandle } from '../test-utils/browser-mocks.js';
import { hasUnfinishedScan, SPLAT_SCAN_SCENARIO } from './unfinished-scans.js';

const LOCK = `gps-plus-slam/scenarios/${SPLAT_SCAN_SCENARIO}/`;
const scan = (over: object = {}) => ({
  ...{ sessionName: 'recording-1', scenarioName: SPLAT_SCAN_SCENARIO },
  ...{ recordedAt: 1, ...over },
});

/** The browser with this text as the recorder's list; null for none. */
async function browser(text: string | null, held: string[] = []) {
  const root = new MockOPFSDirectoryHandle('');
  if (text !== null) {
    const folder = (await root.getDirectoryHandle('gps-plus-slam', {
      create: true,
    })) as unknown as MockOPFSDirectoryHandle;
    folder.setStoredContent('pending-exports.json', text);
  }
  const nav = {
    storage: {
      getDirectory: () =>
        Promise.resolve(root as unknown as FileSystemDirectoryHandle),
    },
    locks: {
      query: () => Promise.resolve({ held: held.map((name) => ({ name })) }),
    } as unknown as LockManager,
  };
  return { root, nav };
}
const tells = async (entries: unknown, held?: string[]) =>
  hasUnfinishedScan(
    (await browser(JSON.stringify({ version: 1, entries }), held)).nav
  );

describe('hasUnfinishedScan', () => {
  // Why this test matters: the hint must appear for a scan that can still be
  // saved, and must not send anybody after a normal recording, one that is
  // being deleted, or one that another tab is recording right now.
  it('tells only of a scan that waits in the recorder', async () => {
    expect(await tells([scan()])).toBe(true);
    expect(await tells([scan({ scenarioName: 'Default' })])).toBe(false);
    expect(await tells([scan({ released: true })])).toBe(false);
    expect(await tells([scan()], [`${LOCK}recording-1`])).toBe(false);
    const two = [scan(), scan({ sessionName: 'recording-2' })];
    expect(await tells(two, [`${LOCK}recording-1`])).toBe(true);
    expect(await tells([])).toBe(false);
  });

  // Why this test matters: a list of another form must not break the page.
  it.each(['', '{', 'null', '[]', '{"entries":3}', '{"entries":[null,7]}'])(
    'is false for the list %o',
    async (text) => {
      expect(await hasUnfinishedScan((await browser(text)).nav)).toBe(false);
    }
  );

  // Why this test matters: a folder that appears by looking would make the
  // recorder believe it had run here.
  it('creates nothing', async () => {
    const { root, nav } = await browser(null);
    expect(await hasUnfinishedScan(nav)).toBe(false);
    const names: string[] = [];
    for await (const name of root.keys()) names.push(name);
    expect(names).toEqual([]);
    expect(await hasUnfinishedScan({})).toBe(false);
  });
});
