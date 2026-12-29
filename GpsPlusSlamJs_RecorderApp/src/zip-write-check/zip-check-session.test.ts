import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import type { KeyValueStore } from 'gps-plus-slam-app-framework/storage/key-value-db';
import { createZipCheckSession } from './zip-check-session';
import { createZipCheckStore, selectStep } from './zip-check-slice';
import { readBytes, writeBytes } from '../test-utils/zip-check-test-file';

/**
 * A page that dies is a session nobody talks to any more: a second session
 * over the same kept values and the same file is the page opened again.
 */
type Part = 1 | 2 | 3;

function setUp() {
  const values = new Map<string, unknown>();
  const kept: KeyValueStore = {
    get: (key) => Promise.resolve(values.get(key)),
    put: (key, value) => Promise.resolve(void values.set(key, value)),
    delete: (key) => Promise.resolve(void values.delete(key)),
    keys: () => Promise.resolve([...values.keys()]),
  };
  const folder = new MockOPFSDirectoryHandle('');
  const cut: { at: Part | null } = { at: null };
  const never = () => new Promise<never>(() => {});
  const wait = vi.fn(() => Promise.resolve());

  const openPage = () => {
    const store = createZipCheckStore();
    const session = createZipCheckSession({
      store,
      kept,
      now: () => performance.now(),
      wait,
      pickFile: async () => {
        const handle = await folder.getFileHandle('t.zip', { create: true });
        const open = handle.createWritable.bind(handle);
        handle.createWritable = async (
          options?: FileSystemCreateWritableOptions
        ) => {
          if (cut.at === 1) return never();
          const writable = await open(options);
          if (cut.at === 2) writable.write = never;
          if (cut.at === 3) writable.close = never;
          return writable;
        };
        return { kind: 'picked', handle };
      },
    });
    return { store, session };
  };
  const file = () => folder.getFileHandle('t.zip');
  return { openPage, cut, values, kept, file, wait };
}

describe('the zip write check session', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval'] }));
  afterEach(() => void vi.useRealTimers());

  // Why this matters: the whole purpose. In each part of the write the note
  // must already be on disk, or the cut would not be known and not count.
  it.each([1, 2, 3] as const)(
    'knows after a death in part %i, and finds the old file whole',
    async (part) => {
      const { openPage, cut, values } = setUp();
      const first = openPage();
      await first.session.make(2, 'pick');
      expect(selectStep(first.store.getState())).toBe('add');
      cut.at = part;
      void first.session.add();
      await vi.waitFor(() =>
        expect(values.get('state')).toMatchObject({ write: { part } })
      );

      const second = openPage();
      await second.session.restore();
      expect(second.store.getState().busy).toBeNull();
      expect(selectStep(second.store.getState())).toBe('check');
      await second.session.check();
      expect(second.store.getState().rounds).toMatchObject([
        { verdict: { kind: 'old-whole' }, part, mb: 2 },
      ]);
    }
  );

  // Why this matters: a write that ended must not count, and its entry must
  // be expected from then on, in this page and in the next one.
  it('goes on after a write that finished', async () => {
    const { openPage, cut, values } = setUp();
    const first = openPage();
    await first.session.make(1, 'pick');
    await first.session.add();
    expect(first.store.getState().rounds).toEqual([]);
    expect(first.store.getState().message).toContain('does not count');

    cut.at = 3;
    void first.session.add();
    await vi.waitFor(() =>
      expect(values.get('state')).toMatchObject({ write: { part: 3 } })
    );
    const second = openPage();
    await second.session.restore();
    await second.session.check();
    expect(second.store.getState().shown?.verdict).toEqual({
      kind: 'old-whole',
    });
    expect(second.store.getState().file?.entries).toHaveLength(2);
  });

  // Why this matters: a note still on its way when the file changes is lost
  // with the page. The slow store makes a missing wait visible.
  it('has each part noted before the file is touched in it', async () => {
    const { openPage, kept, values, file } = setUp();
    const { session } = openPage();
    await session.make(1, 'pick');
    const put = kept.put.bind(kept);
    kept.put = async (key, value) => {
      await new Promise((done) => setTimeout(done, 20));
      await put(key, value);
    };
    const handle = await file();
    const open = handle.createWritable.bind(handle);
    const noted: unknown[] = [];
    const note = () =>
      noted.push(
        (values.get('state') as { write: { part: number } | null }).write?.part
      );
    handle.createWritable = async (
      options?: FileSystemCreateWritableOptions
    ) => {
      note();
      const writable = await open(options);
      const close = writable.close.bind(writable);
      writable.close = () => {
        note();
        return close();
      };
      return writable;
    };
    await session.add();
    expect(noted).toEqual([1, 3]);
  });

  // Why this matters: if the start cannot be noted, a cut write would be
  // lost; the page must not touch the file then, and the untouched file must
  // not count as a write that was survived.
  it('does not write when the start cannot be noted', async () => {
    const { openPage, kept, file } = setUp();
    const { store, session } = openPage();
    await session.make(1, 'pick');
    const before = await readBytes(await file());
    const put = kept.put.bind(kept);
    kept.put = () => Promise.reject(new Error('storage full'));
    await session.add();
    expect(store.getState().message).toContain('storage full');
    // Compared as one block: `toEqual` takes seconds for a megabyte.
    const same = Buffer.compare(await readBytes(await file()), before) === 0;
    expect(same).toBe(true);
    kept.put = put;
    await session.check();
    expect(store.getState().shown?.counted).toBe(false);
    expect(store.getState().rounds).toEqual([]);
  });

  // Why this matters: the browser can still copy after the page died. A file
  // caught half-way is not a broken one, and a false "broken" ends the check
  // with the wrong answer.
  it('waits for a file that is still being written', async () => {
    const { openPage, cut, values, file, wait } = setUp();
    const first = openPage();
    await first.session.make(1, 'pick');
    cut.at = 3;
    void first.session.add();
    await vi.waitFor(() =>
      expect(values.get('state')).toMatchObject({ write: { part: 3 } })
    );
    cut.at = null;
    const whole = await readBytes(await file());
    await writeBytes(await file(), whole.slice(0, 5000));
    wait
      .mockImplementationOnce(async () =>
        writeBytes(await file(), whole.slice(0, 9000))
      )
      .mockImplementationOnce(async () => writeBytes(await file(), whole));
    const second = openPage();
    await second.session.restore();
    await second.session.check();
    // Twice for the copy, and once more for the whole file it left.
    expect(wait).toHaveBeenCalledTimes(3);
    expect(second.store.getState().rounds).toMatchObject([
      { verdict: { kind: 'old-whole' }, part: 3 },
    ]);
  });

  // Why this matters: the browser can begin to copy over the old file only
  // after the page is gone. An old file found whole before that has survived
  // nothing yet, and the round would say it did.
  it('waits for an old file that is written over after it was read', async () => {
    const { openPage, cut, values, file, wait } = setUp();
    const first = openPage();
    await first.session.make(1, 'pick');
    cut.at = 3;
    void first.session.add();
    await vi.waitFor(() =>
      expect(values.get('state')).toMatchObject({ write: { part: 3 } })
    );
    cut.at = null;
    const whole = await readBytes(await file());
    wait.mockImplementationOnce(async () =>
      writeBytes(await file(), whole.slice(0, 5000))
    );
    const second = openPage();
    await second.session.restore();
    await second.session.check();
    expect(wait).toHaveBeenCalledTimes(2);
    expect(second.store.getState().rounds).toMatchObject([
      { verdict: { kind: 'broken' }, part: 3 },
    ]);
  });

  // Why this matters: the feared result must still come out.
  it('calls a file broken that stays as it is', async () => {
    const { openPage, cut, values, file } = setUp();
    const first = openPage();
    await first.session.make(1, 'pick');
    cut.at = 3;
    void first.session.add();
    await vi.waitFor(() =>
      expect(values.get('state')).toMatchObject({ write: { part: 3 } })
    );
    cut.at = null;
    await writeBytes(
      await file(),
      (await readBytes(await file())).slice(0, 5000)
    );
    const second = openPage();
    await second.session.restore();
    await second.session.check();
    expect(second.store.getState().rounds).toMatchObject([
      { verdict: { kind: 'broken' }, part: 3 },
    ]);
  });

  // Why this matters: a full phone is likely; the page must say so, count no
  // round, and still let the person check the file.
  it('reports a write that failed and offers the check', async () => {
    const { openPage, file } = setUp();
    const { store, session } = openPage();
    await session.make(1, 'pick');
    const handle = await file();
    vi.spyOn(handle, 'createWritable').mockRejectedValue(new Error('no room'));
    await session.add();
    expect(store.getState().message).toContain('no room');
    expect(selectStep(store.getState())).toBe('check');
    await session.check();
    expect(store.getState().shown).toEqual({
      verdict: { kind: 'old-whole' },
      counted: false,
    });
  });

  // Why this matters: a refused permission after the restart must leave the
  // round open instead of calling the file gone.
  it('asks again when permission is refused', async () => {
    const { openPage, cut, values, file } = setUp();
    const first = openPage();
    await first.session.make(1, 'pick');
    cut.at = 1;
    void first.session.add();
    await vi.waitFor(() =>
      expect(values.get('state')).toMatchObject({ write: { part: 1 } })
    );
    const second = openPage();
    await second.session.restore();
    Object.assign(await file(), {
      requestPermission: () => Promise.resolve('denied'),
    });
    await second.session.check();
    expect(selectStep(second.store.getState())).toBe('check');
    expect(second.store.getState().message).toContain('permission');
  });

  // Why this matters: kept values of another version must not stop the page.
  it('starts fresh when the kept state is not readable', async () => {
    const { openPage, values } = setUp();
    values.set('state', { rounds: 'x' });
    const { store, session } = openPage();
    await session.restore();
    expect(selectStep(store.getState())).toBe('make');
  });
});
