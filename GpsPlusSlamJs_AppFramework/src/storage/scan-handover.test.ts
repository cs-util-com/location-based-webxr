/**
 * Why these tests matter: a person walked round something for minutes, and
 * this copy is what brings the walk to the page that makes the splat. A page
 * can die, and a phone's storage can refuse, at every single step.
 */
import { describe, expect, it } from 'vitest';
import { steppedStorage } from '../test-utils/stepped-storage';
import { packFilesAsZip } from './pack-files-as-zip';
import {
  askedScan,
  clearBrokenHandOvers,
  findScan,
  handOverScan,
  newScanId,
  noteReplacedTold,
  removeScan,
  SCAN_HANDOVER,
  scanAddress,
  takeScan,
  withoutAskedScan,
} from './scan-handover';

const zipOf = (...names: string[]): Promise<Blob> =>
  packFilesAsZip(
    names.map((path) => ({ path, data: new Blob([`the bytes of ${path}`]) }))
  );
const clockAt = (at: number) => ({ now: () => at, timer: () => 0 });
const bed = () => steppedStorage(SCAN_HANDOVER);
type Bed = ReturnType<typeof bed>;

/** Hands a scan over in a page of its own. */
async function scanned(b: Bed, id: string, at = 1000, fileName = `${id}.zip`) {
  const zip = await zipOf(`images/${id}.jpg`, 'session.json');
  return handOverScan(b.tab().nav, { id, fileName, zip }, clockAt(at));
}
const both = (id: string) => [`${id}.json`, `${id}.zip`];

describe('handing a scan over', () => {
  // Why: the record makes the copy exist, so it must come after the zip.
  it('writes the zip, then the record, and the other page finds it', async () => {
    const b = bed();
    const page = b.tab();
    const zip = await zipOf('images/1.jpg', 'session.json');
    const done = await handOverScan(
      page.nav,
      { id: 'a', fileName: 'walk.zip', zip },
      clockAt(1000)
    );
    expect(done).toMatchObject({ kind: 'kept', scan: { id: 'a', tries: 0 } });
    const closes = page.steps.filter((s) => s.startsWith('close'));
    expect(closes).toEqual(['close a.zip', 'close a.json']);
    expect(await findScan(b.tab().nav, 'a')).toMatchObject({
      kind: 'found',
      scan: { fileName: 'walk.zip', sizeBytes: zip.size, entries: 2 },
    });
    const got = await takeScan(b.tab().nav, 'a');
    if (got.kind !== 'taken') throw new Error(got.kind);
    expect(got.file.name).toBe('walk.zip');
    expect(await got.file.arrayBuffer()).toEqual(await zip.arrayBuffer());
  });

  // Why: whatever step the page dies at, the next page must find either a
  // whole scan or none, and nothing half written may stay on the disk.
  it('leaves a whole copy or none, wherever the page dies', async () => {
    let kept = false;
    let dieAt = -1;
    while (!kept) {
      dieAt++;
      const b = bed();
      const page = b.tab();
      page.dieAt = dieAt;
      const zip = await zipOf('images/1.jpg');
      const done = await handOverScan(page.nav, {
        ...{ id: 'a', fileName: 'walk.zip', zip },
      });
      kept = done.kind === 'kept';
      page.die();
      const found = await findScan(b.tab().nav, 'a');
      expect(found.kind, `died at ${String(dieAt)}`).toBe(
        kept ? 'found' : 'gone'
      );
      expect(await b.keys()).toEqual(kept ? both('a') : []);
    }
    expect(dieAt).toBe(6);
  });

  // Why: a full disk is the likeliest trouble on a phone. The scan before must
  // not go for one that did not arrive.
  it('says so where a step fails, and keeps the copy that was there', async () => {
    let steps = 1;
    for (let failAt = 0; failAt < steps; failAt++) {
      const b = bed();
      await scanned(b, 'old');
      const page = b.tab();
      page.failAt = failAt;
      const zip = await zipOf('images/1.jpg');
      const done = await handOverScan(
        page.nav,
        { id: 'a', fileName: 'walk.zip', zip },
        clockAt(2000)
      );
      steps = Math.max(steps, page.steps.length);
      const step = page.steps[failAt];
      const keys = await b.keys();
      // Only the clearing up after the record may fail and leave the copy.
      const complete = step?.startsWith('remove') === true;
      expect(done.kind, step).toBe(complete ? 'kept' : 'failed');
      expect(
        keys.filter((k) => !complete || k.startsWith('a')),
        step
      ).toEqual(both(complete ? 'a' : 'old'));
    }
    expect(steps).toBeGreaterThan(5);
  });

  // Why: a write can land and still report an error. What lies there decides.
  it('trusts what it reads back, not what the write said', async () => {
    const b = bed();
    const page = b.tab();
    page.tornOf = /json$/;
    const zip = await zipOf('images/1.jpg');
    const done = await handOverScan(page.nav, {
      ...{ id: 'a', fileName: 'walk.zip', zip },
    });
    expect(done.kind).toBe('kept');
    expect(await b.keys()).toEqual(both('a'));
  });

  // Why: when the record cannot be read back it may well be there, and then
  // its zip must be too.
  it('leaves the zip where the record cannot be read back', async () => {
    const b = bed();
    const page = b.tab();
    page.unreadable = /json$/;
    const zip = await zipOf('images/1.jpg');
    const done = await handOverScan(page.nav, {
      ...{ id: 'a', fileName: 'walk.zip', zip },
    });
    expect(done).toEqual({ kind: 'failed', why: 'no-record' });
    expect((await findScan(b.tab().nav, 'a')).kind).toBe('found');
  });

  // Why: a zip that arrived with other bytes would be a scan that is refused
  // only once the person waits for the splat.
  it('refuses a copy whose list is another one', async () => {
    const b = bed();
    const page = b.tab();
    const zip = await zipOf('images/1.jpg', 'images/2.jpg');
    const other = await zipOf('images/1.jpg', 'images/3.jpg');
    expect(other.size).toBe(zip.size);
    const store = page.nav.storage.getDirectory;
    // The disk gives other bytes of the same length.
    const nav = {
      locks: page.nav.locks,
      storage: {
        getDirectory: async () => swapped(await store(), other),
      },
    };
    const done = await handOverScan(nav, { id: 'a', fileName: 'w.zip', zip });
    expect(done).toEqual({ kind: 'failed', why: 'not-the-same' });
    expect(await b.keys()).toEqual([]);
  });

  it('hands over nothing that is no zip, nor without storage or locks', async () => {
    const b = bed();
    const zip = new Blob(['no zip']);
    const scan = { id: 'a', fileName: 'w.zip', zip };
    expect((await handOverScan(b.tab().nav, scan)).kind).toBe('failed');
    expect(await b.keys()).toEqual([]);
    const good = { ...scan, zip: await zipOf('images/1.jpg') };
    for (const nav of [
      {},
      { storage: b.tab().nav.storage },
      { locks: b.tab().nav.locks },
    ]) {
      expect(await handOverScan(nav, good)).toEqual({
        ...{ kind: 'failed', why: 'no-storage' },
      });
    }
    expect(await b.keys()).toEqual([]);
  });
});

/** `dir` whose zips read as `other`. */
function swapped(
  dir: FileSystemDirectoryHandle,
  other: Blob
): FileSystemDirectoryHandle {
  return {
    ...dir,
    getDirectoryHandle: async (name: string, o?: { create?: boolean }) =>
      swapped(await dir.getDirectoryHandle(name, o), other),
    getFileHandle: async (name: string, o?: { create?: boolean }) => {
      const handle = await dir.getFileHandle(name, o);
      return name.includes('.zip')
        ? { ...handle, getFile: () => Promise.resolve(new File([other], name)) }
        : handle;
    },
  };
}

describe('a newer scan', () => {
  // Why: one scan waits at a time, and an unused one must not vanish unsaid.
  it('takes the place of the one before, and names it when it was unused', async () => {
    const b = bed();
    await scanned(b, 'old', 1000, 'garden.zip');
    const done = await scanned(b, 'new', 2000);
    expect(done).toMatchObject({ scan: { replaced: 'garden.zip' } });
    expect(await b.keys()).toEqual(both('new'));

    await noteReplacedTold(b.tab().nav, 'new');
    expect(await findScan(b.tab().nav, null)).toMatchObject({
      scan: { id: 'new', replaced: null },
    });
  });

  it('does not name one that a splat was begun of', async () => {
    const b = bed();
    await scanned(b, 'old');
    const got = await takeScan(b.tab().nav, 'old');
    if (got.kind !== 'taken') throw new Error(got.kind);
    expect(await got.noteTry()).toBe(true);
    await got.letGo();
    expect(await scanned(b, 'new', 2000)).toMatchObject({
      scan: { replaced: null },
    });
  });

  // Why: another tab may read its photos from that very file.
  it('leaves one that is in use, which goes with the next look', async () => {
    const b = bed();
    await scanned(b, 'old');
    const got = await takeScan(b.tab().nav, 'old');
    if (got.kind !== 'taken') throw new Error(got.kind);
    await scanned(b, 'new', 2000);
    expect(await b.keys()).toEqual([...both('new'), ...both('old')]);
    await got.letGo();
    expect(await findScan(b.tab().nav, null)).toMatchObject({
      scan: { id: 'new' },
    });
    expect(await b.keys()).toEqual(both('new'));
  });

  // Why: with a clock that went back, the older scan would pass for the newer
  // one and take its place.
  it('is the newer one also when the clock went back', async () => {
    const b = bed();
    await scanned(b, 'old', 5000);
    await scanned(b, 'new', 1000);
    expect(await b.keys()).toEqual(both('new'));
  });
});

describe('finding a scan', () => {
  it('finds none in an empty browser, and says when the asked one is gone', async () => {
    const b = bed();
    expect(await findScan(b.tab().nav, null)).toEqual({ kind: 'none' });
    expect(await findScan(b.tab().nav, 'a')).toEqual({ kind: 'gone' });
    expect(await findScan({}, null)).toEqual({ kind: 'none' });
    expect(await findScan({}, 'a')).toEqual({ kind: 'gone' });
  });

  it('gives the newest where the asked one is not there', async () => {
    const b = bed();
    await scanned(b, 'b');
    expect(await findScan(b.tab().nav, 'a')).toMatchObject({
      ...{ kind: 'found', scan: { id: 'b' } },
    });
  });

  // Why: the page can then ask for the file by its name.
  it('names the file of a damaged copy and leaves it', async () => {
    for (const harm of ['cut', 'missing'] as const) {
      const b = bed();
      await scanned(b, 'a', 1000, 'walk.zip');
      if (harm === 'cut') await b.write('a.zip', 'PK');
      else {
        const drafts = await b.root.getDirectoryHandle('drafts');
        const dir = await drafts.getDirectoryHandle(SCAN_HANDOVER);
        await dir.removeEntry('a.zip.blob');
      }
      const found = await findScan(b.tab().nav, 'a');
      expect(found).toEqual({ kind: 'damaged', id: 'a', fileName: 'walk.zip' });
      expect((await takeScan(b.tab().nav, 'a')).kind).toBe('damaged');
      expect(await b.keys()).toContain('a.json');
    }
  });

  // Why: "could not read it" taken for "there is none" would delete the zip.
  it('deletes nothing where the storage does not answer', async () => {
    const b = bed();
    await scanned(b, 'a');
    const total = async () => {
      const page = b.tab();
      await findScan(page.nav, 'a');
      return page.looks.length;
    };
    const looks = await total();
    expect(looks).toBeGreaterThan(3);
    for (let at = 0; at < looks; at++) {
      const page = b.tab();
      page.failLookAt = at;
      await findScan(page.nav, 'a');
      expect(await b.keys(), `look ${String(at)}`).toEqual(both('a'));
    }
    const page = b.tab();
    page.garbled = /json$/;
    expect((await findScan(page.nav, 'a')).kind).toBe('unreadable');
    expect(await b.keys()).toEqual(both('a'));
  });

  it('leaves a record it does not understand, and its zip', async () => {
    const b = bed();
    await scanned(b, 'a');
    await b.write('a.json', '{"version":2,"id":"a"}');
    expect(await findScan(b.tab().nav, 'a')).toEqual({
      ...{ kind: 'damaged', id: 'a', fileName: null },
    });
    expect(await findScan(b.tab().nav, null)).toEqual({ kind: 'none' });
    expect(await b.keys()).toEqual(both('a'));
  });

  // Why: the splat page may be opened while the recorder still writes in
  // another tab; what it writes looks like what a crash left.
  it('clears a zip without a record, but not one that is being written', async () => {
    const b = bed();
    const page = b.tab();
    page.holdOf = /^create a\.json/;
    const writes = zipOf('images/1.jpg').then((zip) =>
      handOverScan(page.nav, { id: 'a', fileName: 'w.zip', zip })
    );
    await expect.poll(() => page.steps).toContain('create a.json');
    await b.write('dead.zip', 'half');
    await clearBrokenHandOvers(b.tab().nav);
    expect(await b.keys()).toEqual(['a.zip']);
    expect(await findScan(b.tab().nav, null)).toEqual({ kind: 'none' });
    page.release();
    expect((await writes).kind).toBe('kept');
    expect(await b.keys()).toEqual(both('a'));
  });
});

describe('a scan in use', () => {
  // Why: two tabs that make the same splat would end in a page without memory.
  it('is refused to a second page until it is let go or its page dies', async () => {
    const b = bed();
    await scanned(b, 'a');
    const first = b.tab();
    const got = await takeScan(first.nav, 'a');
    expect(got.kind).toBe('taken');
    expect(await takeScan(b.tab().nav, 'a')).toEqual({ kind: 'held' });
    expect(await removeScan(b.tab().nav, 'a')).toBe(false);
    expect(await b.keys()).toEqual(both('a'));
    first.die();
    expect((await takeScan(b.tab().nav, 'a')).kind).toBe('taken');
  });

  // Why: the count is what keeps a phone that crashes at this scan from
  // crashing at every visit; one that is not on the disk counts nothing.
  it('counts each try on the disk, and says when it could not', async () => {
    const b = bed();
    await scanned(b, 'a');
    const page = b.tab();
    const got = await takeScan(page.nav, 'a');
    if (got.kind !== 'taken') throw new Error(got.kind);
    expect(await got.noteTry()).toBe(true);
    page.failOf = /^write/;
    expect(await got.noteTry()).toBe(false);
    page.failOf = null;
    expect(await got.noteTry()).toBe(true);
    page.die();
    expect(await findScan(b.tab().nav, 'a')).toMatchObject({
      scan: { tries: 2 },
    });
  });

  // Why: a zip without its record is cleared later; a record without its zip
  // would offer a scan that is not there.
  it('is removed record first, whatever step the page dies at', async () => {
    for (let dieAt = 0; dieAt < 3; dieAt++) {
      const b = bed();
      await scanned(b, 'a');
      const page = b.tab();
      page.dieAt = dieAt;
      expect(await removeScan(page.nav, 'a')).toBe(dieAt === 2);
      page.die();
      const found = await findScan(b.tab().nav, null);
      expect(found.kind).toBe(dieAt === 0 ? 'found' : 'none');
      expect(await b.keys()).toEqual(dieAt === 0 ? both('a') : []);
    }
  });
});

describe('the address', () => {
  it('carries the id there and back, and refuses anything else', () => {
    const id = newScanId();
    const { search } = new URL(scanAddress(id), 'https://example.org');
    expect(askedScan(search)).toBe(id);
    expect(withoutAskedScan(`${search}&steps=9`)).toBe('?steps=9');
    expect(withoutAskedScan(search)).toBe('');
    expect(askedScan('')).toBeNull();
    expect(askedScan('?scan=../../x')).toBeNull();
    expect(askedScan('?scan=')).toBeNull();
  });
});
