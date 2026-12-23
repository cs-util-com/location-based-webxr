/**
 * Why these tests matter. This store is a safety net for work that cannot
 * be redone - a creator's walk around a site, placing pins and photos at
 * real places. Three things must hold, and all are about FAILURE rather
 * than success:
 *
 * 1. No write or removal throws into its caller. A store that throws turns
 *    "your work is also saved" into "your tap failed", which is worse than
 *    no net.
 * 2. A failed write leaves the PREVIOUS content intact rather than a
 *    truncated file. `close()` is what commits an OPFS writable, so a
 *    hand-rolled write that closes on the error path swaps a half-written
 *    file over a good one - and a draft that reads back corrupt is
 *    indistinguishable from lost work.
 * 3. A read or a listing that FAILS rejects; only a file that is not there
 *    reads as undefined. A caller that takes "could not read it" for "there
 *    is none" writes over the work it did not see.
 *
 * A fake directory handle keeps these in node, as the OSM tile store's own
 * tests do; the real OPFS path is exercised by the app's e2e.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  createDraftFileStore,
  openDraftNamespace,
} from './opfs-draft-store.js';
import { fileNameFor } from './opfs-file-names.js';

/** A directory handle backed by a Map, with injectable failures. */
function fakeDirectory(
  options: {
    failWrite?: boolean;
    failList?: boolean;
    /** The name of the error a file's read fails with. */
    failRead?: string;
  } = {}
) {
  const files = new Map<string, Blob>();
  const removed: string[] = [];
  const handle = {
    files,
    removed,
    getFileHandle(name: string, opts?: { create?: boolean }) {
      if (!files.has(name) && opts?.create !== true) {
        return Promise.reject(
          Object.assign(new Error('not found'), { name: 'NotFoundError' })
        );
      }
      return Promise.resolve({
        getFile() {
          const blob = files.get(name);
          return options.failRead !== undefined || blob === undefined
            ? Promise.reject(
                Object.assign(new Error('no file'), {
                  name: options.failRead ?? 'Error',
                })
              )
            : Promise.resolve(blob);
        },
        createWritable() {
          let staged: Blob | undefined;
          return Promise.resolve({
            write(data: Blob | string) {
              if (options.failWrite === true)
                return Promise.reject(new Error('quota'));
              staged = typeof data === 'string' ? new Blob([data]) : data;
              return Promise.resolve();
            },
            close() {
              // Only a successful close commits - the whole point.
              if (staged !== undefined) files.set(name, staged);
              return Promise.resolve();
            },
            abort() {
              staged = undefined;
              return Promise.resolve();
            },
          });
        },
      });
    },
    // A fake async iterator has nothing to await; the SHAPE is the point,
    // because that is what the store consumes.
    // eslint-disable-next-line @typescript-eslint/require-await
    async *keys() {
      if (options.failList === true) throw new Error('listing broke');
      // Index-based over the LIVE list, which is how a real directory
      // enumerator behaves: remove the entry just yielded and the next one
      // shifts into its place and is SKIPPED. A Map iterator tolerates
      // deletion and keeps going, so the friendlier version of this fake
      // could not show that emptying a directory while iterating it leaves
      // entries behind - a discarded draft kept its meta file and was
      // offered again. Only the e2e caught that; now this can.
      for (let i = 0; i < files.size; i++) {
        const name = [...files.keys()][i];
        if (name === undefined) return;
        yield name;
      }
    },
    removeEntry(name: string) {
      // REJECTS for a name that is not there, as OPFS does. Resolving
      // instead meant `remove`'s NotFoundError suppression was never
      // reached by any test (PR #454 review).
      if (!files.has(name)) {
        return Promise.reject(
          Object.assign(new Error('not found'), { name: 'NotFoundError' })
        );
      }
      removed.push(name);
      files.delete(name);
      return Promise.resolve();
    },
  };
  return handle as unknown as FileSystemDirectoryHandle & typeof handle;
}

describe('the draft file store', () => {
  it('round-trips text and bytes under a key', async () => {
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    expect(await store.put('meta', '{"a":1}')).toBe(true);
    expect(
      await store.put('photo/1', new Blob([new Uint8Array([1, 2, 3])]))
    ).toBe(true);
    expect(await store.getText('meta')).toBe('{"a":1}');
    const bytes = await (await store.getBlob('photo/1'))?.arrayBuffer();
    expect(Array.from(new Uint8Array(bytes ?? new ArrayBuffer(0)))).toEqual([
      1, 2, 3,
    ]);
  });

  it('keeps a key with a slash in ONE flat file, so a key cannot escape the directory', async () => {
    // A tour URL is a caller-supplied string full of slashes and dots. If
    // it became a path, `../` would become a traversal.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await store.put('../../etc/passwd', 'x');
    const names = [...dir.files.keys()];
    expect(names).toHaveLength(1);
    expect(names[0]).not.toContain('/');
    // ...and it still round-trips, which listing depends on.
    expect(await store.keys()).toEqual(['../../etc/passwd']);
  });

  it('reports a failed write instead of throwing, and leaves the previous content', async () => {
    // The invariant that makes this a safety net rather than a hazard: the
    // creator's placement already happened in memory, so a storage problem
    // must cost the NEWEST draft entry, never an older good one and never
    // the tap itself.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await store.put('obj', 'first');
    const failing = createDraftFileStore(fakeDirectory({ failWrite: true }));
    expect(await failing.put('obj', 'second')).toBe(false);
    // The original store is untouched, and a re-read gets the good value.
    expect(await store.getText('obj')).toBe('first');
  });

  it('reads a missing key as undefined rather than an error', async () => {
    // Most tours have no draft. That is the normal state, not a fault.
    const store = createDraftFileStore(fakeDirectory());
    expect(await store.getText('nothing')).toBeUndefined();
    expect(await store.getBlob('nothing')).toBeUndefined();
  });

  it('reads a file removed between its handle and its bytes as undefined', async () => {
    // Why this test matters: another tab may delete a draft while this one
    // reads it. The file is gone, which is "no file", not a failure.
    const options = { failRead: 'NotFoundError' };
    const store = createDraftFileStore(fakeDirectory(options));
    await store.put('meta', 'x');
    expect(await store.getText('meta')).toBeUndefined();
    expect(await store.getBlob('meta')).toBeUndefined();
  });

  it('rejects a read of a file that is there and cannot be read', async () => {
    // Why this test matters: read as undefined, a meta that could not be
    // opened looked like a tour without a draft. The caller then wrote a
    // fresh one over it, and with it lost what the creator had deleted, the
    // printed size and the older work beside it.
    for (const failRead of ['NotReadableError', 'NotAllowedError']) {
      const store = createDraftFileStore(fakeDirectory({ failRead }));
      await store.put('meta', 'x');
      await expect(store.getText('meta')).rejects.toThrow('no file');
      await expect(store.getBlob('meta')).rejects.toThrow('no file');
    }
  });

  it('rejects a listing that fails', async () => {
    // Why this test matters: an empty or cut-short listing reads as "nothing
    // else is here", so a restore would offer part of the work as all of it.
    const store = createDraftFileStore(fakeDirectory({ failList: true }));
    await expect(store.keys()).rejects.toThrow('listing broke');
  });

  // Why this test matters: a caller that replaces or deletes a file because
  // nothing is there must not do so because the disk did not answer. Only
  // the browser's own "no such file" says that nothing is there.
  it('read() tells a file that is not there from one it could not read', async () => {
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await store.put('here', 'x');
    const found = await store.read('here');
    expect(found instanceof Blob && (await found.text())).toBe('x');
    expect(await store.read('nothing')).toBe('absent');
    // The file is there, but opening it, or finding it at all, fails.
    dir.files.set(fileNameFor('broken'), undefined as unknown as Blob);
    expect(await store.read('broken')).toBe('failed');
    vi.spyOn(dir, 'getFileHandle').mockRejectedValue(
      new DOMException('busy', 'InvalidStateError')
    );
    expect(await store.read('nothing')).toBe('failed');
    expect(await store.read('here')).toBe('failed');
    // The plain calls reject instead.
    await expect(store.getText('here')).rejects.toThrow('busy');
    await expect(store.getBlob('here')).rejects.toThrow('busy');
  });

  // Why this test matters: an empty or a cut-short list reads like files
  // that are gone, and a caller would clean up after them.
  it('listKeys() gives the whole list or says that it has none', async () => {
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    expect(await store.listKeys()).toEqual([]);
    await store.put('a', 'x');
    await store.put('b', 'x');
    expect(await store.listKeys()).toEqual(['a', 'b']);
    // eslint-disable-next-line @typescript-eslint/require-await
    dir.keys = async function* () {
      yield fileNameFor('a');
      throw new Error('listing broke');
    };
    expect(await store.listKeys()).toBeUndefined();
    await expect(store.keys()).rejects.toThrow('listing broke');
  });

  it('ignores files it did not write', async () => {
    // OPFS directories are shared ground; anything without our escaping is
    // not ours to hand back as a key.
    const dir = fakeDirectory();
    dir.files.set('session.json', new Blob(['{}']));
    dir.files.set(fileNameFor('mine'), new Blob(['x']));
    expect(await createDraftFileStore(dir).keys()).toEqual(['mine']);
  });

  it('removes ONE key and leaves its neighbours', async () => {
    // Why this test matters: "discard the draft" and "empty the folder"
    // were the same operation, and they are not the same thing. Emptying
    // and then writing back what should not have gone leaves a window in
    // which the work exists only in memory - the failure this whole
    // feature keeps producing. A per-key delete lets a caller remove
    // exactly what was rejected and never touch anything else.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await store.put('keep', 'k');
    await store.put('drop', 'd');
    await store.remove('drop');
    expect(await store.getText('drop')).toBeUndefined();
    expect(await store.getText('keep')).toBe('k');
    expect(await store.keys()).toEqual(['keep']);
  });

  it('treats removing a key that is not there as done, not as an error', async () => {
    // Nothing in this module throws into its caller - a draft is a safety
    // net, and a net that throws turns "your work is saved too" into "your
    // tap failed". A caller deleting a list of ids must not have to know
    // which of them ever reached disk.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await expect(store.remove('never-written')).resolves.toBeUndefined();
  });

  it('swallows a delete refused for a reason that is NOT "already gone"', async () => {
    // Why this test matters: the not-found half of this catch is covered
    // by the test above, but the other half - a removal refused because a
    // writable is still open on the file, or by a quota or IO error - had
    // nothing, so a regression to a rethrow would pass. That is not
    // cosmetic: `removeDraftObject` awaits the two deletes in sequence, so
    // a throwing record delete would skip the photo delete AND reject the
    // promise the discard handler deliberately leaves un-awaited
    // (PR #455 review).
    const dir = fakeDirectory();
    dir.removeEntry = () =>
      Promise.reject(
        Object.assign(new Error('busy'), { name: 'InvalidStateError' })
      );
    await expect(
      createDraftFileStore(dir).remove('k')
    ).resolves.toBeUndefined();
  });

  it('empties EVERY entry, not every other one', async () => {
    // Why this test matters: `clear` walked the directory and removed as it
    // went, which mutates the collection the enumerator is walking - so
    // roughly half the entries survived, including the meta file that
    // decides whether a draft is offered. A creator who tapped Discard was
    // offered the same draft again on the next open.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    for (const key of ['a', 'b', 'c', 'd', 'e']) await store.put(key, 'x');
    await store.clear();
    expect(await store.keys()).toEqual([]);
    expect(dir.files.size).toBe(0);
  });

  it('empties its directory rather than removing it, so the store still works after', async () => {
    // Why this test matters: removing the namespace directory invalidates
    // the handle the store closed over, and it was doing exactly that.
    // Every later `put` then threw NotFoundError, was swallowed by the
    // store's own catch, and returned false - so a creator who tapped
    // Discard and kept walking had NOTHING saved for the rest of that
    // tour, and was never told, because the "no persistence" notice fires
    // only at open time. That is the precise loss the draft feature exists
    // to prevent, caused by the feature (PR #442 review).
    //
    // The cost of emptying in place is an empty directory left behind,
    // which the next open for that tour reuses.
    const dir = fakeDirectory();
    const store = createDraftFileStore(dir);
    await store.put('a', 'x');
    await store.put('b', 'y');
    await store.clear();
    expect(dir.files.size).toBe(0);
    // ...and the store is still usable, which is the whole point.
    expect(await store.put('c', 'z')).toBe(true);
    expect(await store.keys()).toEqual(['c']);
  });

  it('reports no store at all when OPFS refuses, instead of throwing', async () => {
    // A browser without OPFS, blocked site data, a quota wall at directory
    // creation: the app must boot and author normally with no draft.
    const refusing = {
      getDirectoryHandle: vi.fn().mockRejectedValue(new Error('denied')),
    } as unknown as FileSystemDirectoryHandle;
    expect(
      await openDraftNamespace(refusing, 'https://h/t.zip')
    ).toBeUndefined();
  });
});
