import { describe, expect, it } from 'vitest';
import {
  LogLevel,
  subscribeToLogs,
} from 'gps-plus-slam-app-framework/utils/logger';
import {
  PENDING_EXPORTS_FILE,
  corruptCopyName,
  createPendingExportStore,
  parsePendingExports,
  readPendingExportsFile,
  withPendingExport,
  withReleasedExport,
  withoutPendingExport,
  type PendingExport,
} from './pending-exports';

/** A minimal in-memory OPFS directory: one level of files, real write semantics. */
function fakeDir(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  let failNextWrite = false;
  const dir = {
    getFileHandle(name: string, opts?: { create?: boolean }) {
      if (!files.has(name) && !opts?.create) {
        return Promise.reject(new DOMException('missing', 'NotFoundError'));
      }
      return Promise.resolve({
        getFile: () =>
          Promise.resolve({
            text: () => Promise.resolve(files.get(name) ?? ''),
          }),
        createWritable: () => {
          let buffer = '';
          return Promise.resolve({
            write: (data: string) => {
              if (failNextWrite) {
                failNextWrite = false;
                return Promise.reject(new Error('disk full'));
              }
              buffer += data;
              return Promise.resolve();
            },
            close: () => {
              files.set(name, buffer);
              return Promise.resolve();
            },
            abort: () => Promise.resolve(),
          });
        },
      });
    },
  };
  return {
    dir: dir as unknown as FileSystemDirectoryHandle,
    files,
    failNextWrite: () => {
      failNextWrite = true;
    },
  };
}

/** The warnings logged while `run` runs. */
function captureWarnings(run: () => void): string[] {
  const warnings: string[] = [];
  const off = subscribeToLogs((e) => {
    if (e.level === LogLevel.WARN && e.tag === 'PendingExports') {
      warnings.push(e.message);
    }
  });
  try {
    run();
  } finally {
    off();
  }
  return warnings;
}

const a: PendingExport = {
  sessionName: 'recording-1',
  scenarioName: 'Default Scenario',
  recordedAt: 1000,
};
const b: PendingExport = {
  sessionName: 'recording-2',
  scenarioName: 'Park',
  recordedAt: 2000,
};

describe('parsePendingExports', () => {
  // Why: the file is read at every start; a missing, corrupt or foreign file
  // must give an empty list, never a throw that breaks the setup screen.
  it.each([
    ['missing file', null],
    ['empty text', ''],
    ['not JSON', '{oops'],
    ['an array instead of the object', '[]'],
    ['entries not an array', '{"version":1,"entries":5}'],
  ])('returns [] for %s', (_label, text) => {
    expect(parsePendingExports(text)).toEqual([]);
  });

  // Why: entries are later used as OPFS path parts; one bad entry is dropped,
  // the good ones survive.
  it('keeps the valid entries and drops malformed ones', () => {
    const text = JSON.stringify({
      version: 1,
      entries: [
        a,
        { sessionName: '', scenarioName: 'x', recordedAt: 1 },
        { sessionName: '../up', scenarioName: 'x', recordedAt: 1 },
        { sessionName: 'r', scenarioName: 'x', recordedAt: Number.NaN },
        { sessionName: 'r', scenarioName: 7, recordedAt: 1 },
        'junk',
        b,
      ],
    });
    expect(parsePendingExports(text)).toEqual([a, b]);
  });

  // Why: a session noted twice keeps only its newest note, and that note
  // moves to the end (the newest last), exactly as withPendingExport does.
  it('keeps the last note of a session, at its position', () => {
    const later = { ...a, recordedAt: 3000 };
    const text = JSON.stringify({ version: 1, entries: [a, b, later] });
    expect(parsePendingExports(text)).toEqual([b, later]);
  });

  // Why: the file is read at every new recording; a file that grew huge (by a
  // bug or by hand) must read in linear time, not stall the setup screen
  // with a per-entry rescan, and must still come out capped.
  it('reads a very large file quickly and caps it', () => {
    const entries = Array.from({ length: 20_000 }, (_, i) => ({
      ...a,
      sessionName: `r-${i}`,
    }));
    const text = JSON.stringify({ version: 1, entries });
    let parsed: PendingExport[] = [];
    const warnings = captureWarnings(() => {
      const start = performance.now();
      parsed = parsePendingExports(text);
      expect(performance.now() - start).toBeLessThan(500);
    });
    expect(parsed).toHaveLength(200);
    expect(parsed[0]!.sessionName).toBe('r-19800');
    expect(parsed[199]!.sessionName).toBe('r-19999');
    // One warning of bounded length: it names the newest dropped (just
    // below the cut, the likeliest still wanted) and counts the older ones.
    // The count comes first, so it cannot be read as "older than the last
    // name": the unnamed ones are the oldest of all.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      '19790 older not named, then r-19790, r-19791'
    );
    expect(warnings[0]).toMatch(/r-19799$/);
    expect(warnings[0]).not.toContain('r-19789');
    expect(warnings[0]).not.toContain('r-0');
  });
});

describe('withPendingExport / withoutPendingExport', () => {
  // Why: Stop may note the same recording twice (a retry); it is listed once.
  it('replaces an entry of the same session instead of adding a second', () => {
    const later = { ...a, recordedAt: 3000 };
    expect(withPendingExport([a, b], later)).toEqual([b, later]);
  });

  // Why: the list is capped far above any real backlog, but a recording
  // dropped at the cap must leave a trace naming it, never vanish silently.
  it('keeps the newest 200 entries and warns naming the dropped ones', () => {
    const warnings = captureWarnings(() => {
      let list: PendingExport[] = [];
      for (let i = 0; i < 200; i++) {
        list = withPendingExport(list, { ...a, sessionName: `r-${i}` });
      }
      expect(list).toHaveLength(200);
      list = withPendingExport(list, { ...a, sessionName: 'r-200' });
      expect(list).toHaveLength(200);
      expect(list[0]!.sessionName).toBe('r-1');
      expect(list[199]!.sessionName).toBe('r-200');
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('r-0');
  });

  // Why: a file that somehow grew past the cap loses its oldest entries on
  // read; that must be one warning naming them all, not one per entry.
  it('warns once naming every entry an oversized file loses on read', () => {
    const entries = Array.from({ length: 203 }, (_, i) => ({
      ...a,
      sessionName: `r-${i}`,
    }));
    let parsed: PendingExport[] = [];
    const warnings = captureWarnings(() => {
      parsed = parsePendingExports(JSON.stringify({ version: 1, entries }));
    });
    expect(parsed).toHaveLength(200);
    expect(parsed[0]!.sessionName).toBe('r-3');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('r-0, r-1, r-2');
    // Three dropped, all named: no count of unnamed older ones at all.
    expect(warnings[0]).not.toContain('older');
  });

  // Why: the picked file's name is what the completion card names, and
  // Stop notes the recording again without it; losing it there would
  // leave the card unable to say which file to complete.
  it('keeps the picked file name across a note without one', () => {
    const named = withPendingExport([], { ...a, fileName: 'walk (1).zip' });
    expect(withPendingExport(named, { ...a, recordedAt: 9 })).toEqual([
      { ...a, recordedAt: 9, fileName: 'walk (1).zip' },
    ]);
    expect(withPendingExport([], { ...a, fileName: 'x'.repeat(256) })).toEqual([
      a,
    ]);
  });

  // Why: `released` is the first step of a delete; a recording noted again
  // is live and must lose it, and marking keeps the entry's fields (or
  // adds one for a recording that had none, the legacy flat layout).
  it('marks released and drops the mark on a new note', () => {
    const marked = withReleasedExport([{ ...a, fileName: 'w.zip' }], {
      ...a,
      recordedAt: 1,
    });
    expect(marked).toEqual([{ ...a, fileName: 'w.zip', released: true }]);
    expect(withPendingExport(marked, a)).toEqual([{ ...a, fileName: 'w.zip' }]);
    const flat = { sessionName: 'old', scenarioName: '', recordedAt: 3 };
    expect(withReleasedExport([], flat)).toEqual([{ ...flat, released: true }]);
    expect(
      parsePendingExports(JSON.stringify({ version: 1, entries: marked }))
    ).toEqual(marked);
  });

  it('removes by recording and leaves the others', () => {
    expect(withoutPendingExport([a, b], a)).toEqual([b]);
    expect(withoutPendingExport([a, b], { ...a, sessionName: 'nope' })).toEqual(
      [a, b]
    );
  });

  // Why this test matters: two scenarios may each hold a session of the
  // same name. Keyed by session name alone, noting, marking or removing
  // one would overwrite or drop the other's entry, and its card with it.
  it('keeps same-named sessions of two scenarios apart', () => {
    const twin: PendingExport = { ...a, scenarioName: 'Park', recordedAt: 9 };
    const both = withPendingExport([a], twin);
    expect(both).toEqual([a, twin]);
    expect(withReleasedExport(both, twin)).toEqual([
      a,
      { ...twin, released: true },
    ]);
    expect(withoutPendingExport(both, twin)).toEqual([a]);
    expect(
      parsePendingExports(JSON.stringify({ version: 1, entries: both }))
    ).toEqual(both);
  });
});

describe('createPendingExportStore', () => {
  // Why: the round trip through the real file format is what the next app
  // start reads; add and remove must both be durable.
  it('adds, lists and removes through the file', async () => {
    const fake = fakeDir();
    const store = createPendingExportStore(() => Promise.resolve(fake.dir));
    expect(await store.list()).toEqual([]);
    await store.add(a);
    await store.add(b);
    expect(parsePendingExports(fake.files.get(PENDING_EXPORTS_FILE)!)).toEqual([
      a,
      b,
    ]);
    expect(await store.remove(a)).toEqual([b]);
    expect(await store.list()).toEqual([b]);
  });

  // Why: Stop adds while a packaging success removes; unserialised
  // read-modify-writes would lose one of them (the last writer wins).
  it('serialises concurrent writes so none is lost', async () => {
    const fake = fakeDir();
    const store = createPendingExportStore(() => Promise.resolve(fake.dir));
    await Promise.all([
      store.add(a),
      store.add(b),
      store.remove({ ...a, sessionName: 'nope' }),
    ]);
    expect(await store.list()).toEqual([a, b]);
  });

  // Why: a failed write rejects (the caller shows it), keeps the previous
  // file whole, and does not block the next operation.
  it('rejects a failed write, keeps the old file and keeps working', async () => {
    const fake = fakeDir();
    const store = createPendingExportStore(() => Promise.resolve(fake.dir));
    await store.add(a);
    fake.failNextWrite();
    await expect(store.add(b)).rejects.toThrow('disk full');
    expect(await store.list()).toEqual([a]);
    await store.add(b);
    expect(await store.list()).toEqual([a, b]);
  });

  // Why: an entry that fails validation must never reach the file.
  it('refuses an invalid entry', async () => {
    const fake = fakeDir();
    const store = createPendingExportStore(() => Promise.resolve(fake.dir));
    await expect(
      store.add({ sessionName: 'a/b', scenarioName: 's', recordedAt: 1 })
    ).rejects.toThrow(/invalid/i);
    expect(fake.files.has(PENDING_EXPORTS_FILE)).toBe(false);
  });

  // Why: a corrupt file must not stop the next recording from being
  // noted, but the entries it may still hold must not be destroyed: the
  // file is copied aside, then the new list replaces it.
  it('keeps a corrupt file aside, then writes the new list', async () => {
    const fake = fakeDir({ [PENDING_EXPORTS_FILE]: '{corrupt' });
    const store = createPendingExportStore(
      () => Promise.resolve(fake.dir),
      () => 42
    );
    expect(await store.list()).toEqual([]);
    expect(await store.add(a)).toEqual([a]);
    expect(fake.files.get(corruptCopyName(42))).toBe('{corrupt');
    expect(parsePendingExports(fake.files.get(PENDING_EXPORTS_FILE)!)).toEqual([
      a,
    ]);
  });

  // Why: a file in another shape (valid JSON, no entries array) is just as
  // unreadable and is kept aside the same way; an intact file is not copied.
  it('copies only an unreadable file, not an intact one', async () => {
    const foreign = fakeDir({ [PENDING_EXPORTS_FILE]: '{"version":9}' });
    await createPendingExportStore(
      () => Promise.resolve(foreign.dir),
      () => 7
    ).add(a);
    expect(foreign.files.get(corruptCopyName(7))).toBe('{"version":9}');

    const intact = fakeDir();
    const store = createPendingExportStore(
      () => Promise.resolve(intact.dir),
      () => 7
    );
    await store.add(a);
    await store.add(b);
    expect([...intact.files.keys()]).toEqual([PENDING_EXPORTS_FILE]);
  });

  // Why: when the copy itself cannot be written, noting the recording still
  // wins (it is the one that would be lost otherwise).
  it('still writes the new list when the copy fails', async () => {
    const fake = fakeDir({ [PENDING_EXPORTS_FILE]: 'nope' });
    fake.failNextWrite();
    const store = createPendingExportStore(() => Promise.resolve(fake.dir));
    expect(await store.add(a)).toEqual([a]);
    expect(parsePendingExports(fake.files.get(PENDING_EXPORTS_FILE)!)).toEqual([
      a,
    ]);
  });

  // Why: the reader must tell "empty" from "unreadable"; only the latter is
  // copied aside.
  it('reports whether the text is a readable list', () => {
    expect(readPendingExportsFile(null)).toEqual({ entries: [], intact: true });
    expect(readPendingExportsFile('{x').intact).toBe(false);
    expect(readPendingExportsFile('[]').intact).toBe(false);
    expect(readPendingExportsFile('{"entries":[]}').intact).toBe(true);
  });
});
