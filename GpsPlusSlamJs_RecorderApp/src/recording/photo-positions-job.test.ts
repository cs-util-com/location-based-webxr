import { configureStore } from '@reduxjs/toolkit';
import type { PhotoPosesWorkerLike } from 'gps-plus-slam-app-framework/ar/photo-poses';
import {
  PHOTO_POSITIONS_ENTRY,
  readPhotoPositions,
} from 'gps-plus-slam-app-framework/ar/photo-positions-file';
import type * as PositionsFile from 'gps-plus-slam-app-framework/ar/photo-positions-file';
import type * as Crc from 'gps-plus-slam-app-framework/utils/crc32';
import {
  DecompressionBudget,
  readZipEntryText,
} from 'gps-plus-slam-app-framework/storage';
import { packDepthAction } from 'gps-plus-slam-app-framework/storage/depth-sample-codec';
import { withCappedZipEntries } from 'gps-plus-slam-app-framework/storage/zip-reader';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { photoPositionsReducer } from '../state/photo-positions-slice';
import {
  keepZipOnlyEntries,
  keptZipOnlyEntries,
} from '../storage/zip-only-entries';
import {
  inChosenFile,
  WALK_PROJECTION,
  walkPhoto,
  walkZip,
  type WalkZipOptions,
} from '../test-utils/walk-zip';
import { comparedWhole, unchangedFile } from './add-photo-positions';
import type * as AddPositions from './add-photo-positions';
import { isFileEntry } from './complete-zip';
import {
  startPhotoPositionsJob,
  type PhotoPositionsRequest,
} from './photo-positions-job';
import type * as WalkPieces from './walk-pieces';

const failing = vi.hoisted((): { photo: string | null; text: boolean } => ({
  photo: null,
  text: false,
}));
/** Called with the number of actions of the walk whose text was read. */
const actionRead = vi.hoisted(
  (): { count: number; tell: ((count: number) => void) | null } => ({
    count: 0,
    tell: null,
  })
);
vi.mock('gps-plus-slam-app-framework/utils/crc32', async (importOriginal) => {
  const real = await importOriginal<typeof Crc>();
  const crc32: typeof real.crc32 = (...args) => {
    actionRead.count += 1;
    actionRead.tell?.(actionRead.count);
    return real.crc32(...args);
  };
  return { ...real, crc32 };
});
vi.mock(
  'gps-plus-slam-app-framework/ar/photo-positions-file',
  async (importOriginal) => {
    const real = await importOriginal<typeof PositionsFile>();
    const writePhotoPositions: typeof real.writePhotoPositions = (file) => {
      if (failing.text && file.pieces.length > 1) throw new Error('too long');
      return real.writePhotoPositions(file);
    };
    return { ...real, writePhotoPositions };
  }
);
vi.mock('./add-photo-positions', async (importOriginal) => {
  const real = await importOriginal<typeof AddPositions>();
  return { ...real, comparedWhole: vi.fn(real.comparedWhole) };
});
vi.mock('./walk-pieces', async (importOriginal) => {
  const real = await importOriginal<typeof WalkPieces>();
  const readPiecePhotos: typeof real.readPiecePhotos = (zip, files, signal) => {
    const { photo } = failing;
    if (photo === null || !files.includes(photo)) {
      return real.readPiecePhotos(zip, files, signal);
    }
    failing.photo = null;
    return Promise.reject(new Error(`cannot read ${photo}`));
  };
  return { ...real, readPiecePhotos };
});

/**
 * Why these tests matter: the browser copy of a walk goes on the word of this
 * job. It must go once and only when the zip is whole, never during the write,
 * and the calculation must end at once when the person wants to go on.
 */

const LENS = { fx: 40, fy: 40, cx: 31.5, cy: 23.5, k: 0, k2: 0 };

interface Sent {
  readonly photos: {
    readonly index: number;
    readonly position: number[];
    readonly rotation: number[];
    readonly heldOut: boolean;
  }[];
}

/** Two workers at a time would take a phone's memory twice. */
let alive = 0;
let mostAlive = 0;

class PoseWorker implements PhotoPosesWorkerLike {
  sent: Sent | null = null;
  ended = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  constructor() {
    alive += 1;
    mostAlive = Math.max(mostAlive, alive);
  }
  postMessage(message: unknown): void {
    this.sent = message as Sent;
  }
  terminate(): void {
    if (!this.ended) alive -= 1;
    this.ended = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
  /** Every photo 10 cm to the side. */
  finish(lens: object = LENS): void {
    this.reply({
      type: 'done',
      photos: (this.sent?.photos ?? []).map((p) => ({
        index: p.index,
        position: [(p.position[0] ?? 0) + 0.1, 1.5, 0],
        rotation: [...p.rotation],
        heldOut: p.heldOut,
        carried: false,
      })),
      lens,
      report: {},
    });
  }
  refuse(): void {
    this.reply({
      type: 'not-used',
      reason: 'no-movement',
      message: 'one place',
      report: null,
    });
  }
}

/** Three pieces. */
const LONG: WalkZipOptions = { photos: 150, stepM: 1.6 };

async function setup(
  o: WalkZipOptions = LONG,
  over: { room?: number; failSpawn?: boolean } = {}
) {
  alive = 0;
  mostAlive = 0;
  const file = await inChosenFile(
    new MockOPFSDirectoryHandle('downloads'),
    await walkZip(o)
  );
  const store = configureStore({
    reducer: { photoPositions: photoPositionsReducer },
  });
  const journal: string[] = [];
  store.subscribe(() => {
    const { phase } = store.getState().photoPositions;
    if (journal.at(-1) !== phase) journal.push(phase);
  });
  const workers: PoseWorker[] = [];
  const release = vi.fn(async (size: number) => {
    // The job is over only when the release is.
    await Promise.resolve();
    journal.push(`release ${size}`);
  });
  const onAdded = vi.fn();
  const keepZipOnly = vi.fn<PhotoPositionsRequest['keepZipOnly']>(() => {
    journal.push('kept what only the zip has');
    return Promise.resolve();
  });
  const awake = { end: vi.fn() };
  const warnOnLeave = vi.fn((on: boolean) => void journal.push(`warn ${on}`));
  const start = () =>
    startPhotoPositionsJob(
      {
        sessionName: 'walk',
        zip: file.zip,
        dispatch: store.dispatch,
        release,
        onAdded,
        keepZipOnly,
      },
      {
        calculation: {
          spawn: () => {
            if (over.failSpawn === true) throw new Error('no worker');
            const w = new PoseWorker();
            workers.push(w);
            return w;
          },
          photoSize: () => Promise.resolve({ width: 64, height: 48 }),
        },
        libraryVersion: () => '1.33.0',
        estimate: () => Promise.resolve({ quota: over.room ?? 1e9, usage: 0 }),
        keepAwake: () => awake,
        warnOnLeave,
      }
    );
  const nth = (n: number) =>
    vi.waitFor(() => {
      const w = workers[n - 1];
      if (w?.sent == null) throw new Error(`no worker ${n}`);
      return w;
    });
  const phase = () => store.getState().photoPositions.phase;
  return {
    ...file,
    store,
    journal,
    workers,
    release,
    onAdded,
    keepZipOnly,
    awake,
    start,
    nth,
    phase,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** One wrong byte in the zip on the disk, which keeps its size and time. */
async function damage(
  t: Setup,
  at: (bytes: Uint8Array, text: string) => number
): Promise<void> {
  const bytes = new Uint8Array(await t.zip.blob.arrayBuffer());
  const i = at(bytes, new TextDecoder('latin1').decode(bytes));
  bytes[i] = (bytes[i] ?? 0) ^ 1;
  t.put(bytes.buffer);
  const { lastModified } = await t.zip.handle.getFile();
  Object.assign(t.zip, { lastModified });
}

/** Holds every read of the zip that Stop built, which only a comparison
 *  reads, until `open`. */
function holdComparison(t: Setup) {
  let open = (): void => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const real = t.zip.blob.slice.bind(t.zip.blob);
  const reads = vi.spyOn(t.zip.blob, 'slice').mockImplementation((...range) => {
    const part = real(...range);
    const bytes = part.arrayBuffer.bind(part);
    part.arrayBuffer = () => gate.then(bytes);
    return part;
  });
  return { open, reads };
}

/** The first piece that asks for `photo` gets an error from the disk; the
 *  bytes themselves are right. */
function failReadsOf(photo: string): void {
  failing.photo = photo;
}

/** Resolves when the `n`th comparison of the job is over. */
async function comparison(n: number): Promise<void> {
  const { calls, results } = vi.mocked(comparedWhole).mock;
  await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(n));
  await results[n - 1]?.value;
}

async function storedPositions(zip: Blob) {
  const text = await withCappedZipEntries(zip, async (entries) => {
    const entry = entries
      .filter(isFileEntry)
      .find((e) => e.filename === PHOTO_POSITIONS_ENTRY);
    return entry === undefined
      ? null
      : readZipEntryText(entry, DecompressionBudget.forArchive(zip.size));
  });
  if (text === null) return null;
  const read = readPhotoPositions(text);
  if (read.kind !== 'read') throw new Error('not readable');
  return read.positions;
}

afterEach(() => {
  failing.photo = null;
  failing.text = false;
  actionRead.count = 0;
  actionRead.tell = null;
  vi.restoreAllMocks();
  vi.mocked(comparedWhole).mockClear();
});

describe('the photo positions job', () => {
  it('calculates piece after piece and adds them all in one write', async () => {
    const t = await setup();
    const writes = vi.spyOn(t.zip.handle, 'createWritable');
    const job = t.start();
    for (const n of [1, 2, 3]) (await t.nth(n)).finish();
    await job.settled;
    expect(mostAlive).toBe(1);
    expect(writes).toHaveBeenCalledOnce();
    const zip = t.stored();
    const stored = await storedPositions(zip);
    expect(stored).toMatchObject({ calculation: 1, library: '1.33.0' });
    expect(stored?.pieces).toHaveLength(3);
    expect(stored?.pieces[0]).toMatchObject({
      lens: LENS,
      photoSize: { width: 64, height: 48 },
    });
    expect(stored?.pieces[0]?.photos[4]).toEqual({
      file: walkPhoto(4),
      position: [6.5, 1.5, 0],
      rotation: [0, 0, 0, 1],
      heldOut: true,
      carried: false,
    });
    // The browser copy goes last, and only after the write was over.
    expect(t.journal).toEqual([
      'running',
      'saving',
      'warn true',
      'kept what only the zip has',
      'warn false',
      'done',
      `release ${zip.size}`,
    ]);
    const [shared, count] = t.onAdded.mock.calls[0] as [File, number];
    expect(shared.size).toBe(zip.size);
    expect(count).toBe(1 + 300 + 150 + 1);
    expect(t.awake.end).toHaveBeenCalledOnce();
  });

  it('shows which piece runs and how far all of it is', async () => {
    const t = await setup();
    const job = t.start();
    (await t.nth(1)).finish();
    const w = await t.nth(2);
    w.reply({
      type: 'progress',
      // The end of the last part: how the parts share a piece's bar is not
      // this job's.
      progress: { part: 'placing', done: 10, total: 10 },
    });
    expect(t.store.getState().photoPositions).toMatchObject({
      piece: 2,
      pieces: 3,
      fraction: 2 / 3,
    });
    job.end();
    await job.settled;
  });

  // Why: "Skip" must not throw away minutes of work that are done.
  it('writes the finished pieces on a skip', async () => {
    const t = await setup();
    const job = t.start();
    (await t.nth(1)).finish();
    const second = await t.nth(2);
    job.skip();
    expect(second.ended).toBe(true);
    await job.settled;
    expect((await storedPositions(t.stored()))?.pieces).toHaveLength(1);
    expect(t.phase()).toBe('done');
    expect(t.workers).toHaveLength(2);
  });

  // Why: a piece that is refused or cannot be stored costs only itself.
  it('leaves out the pieces that gave nothing usable', async () => {
    const t = await setup();
    const job = t.start();
    (await t.nth(1)).refuse();
    (await t.nth(2)).finish({ ...LENS, fx: -1 });
    (await t.nth(3)).finish();
    await job.settled;
    const pieces = (await storedPositions(t.stored()))?.pieces;
    expect(pieces).toHaveLength(1);
    expect(pieces?.[0]?.photos.at(-1)?.file).toBe(walkPhoto(149));
  });

  // Why: one photo the browser cannot read must not cost the minutes of work
  // that the later pieces are.
  it('goes on after a piece whose photo cannot be read', async () => {
    const t = await setup();
    failReadsOf(walkPhoto(75));
    const job = t.start();
    (await t.nth(1)).finish();
    (await t.nth(2)).finish();
    await job.settled;
    const pieces = (await storedPositions(t.stored()))?.pieces;
    expect(pieces).toHaveLength(2);
    expect(pieces?.[0]?.photos[0]?.file).toBe(walkPhoto(0));
    expect(pieces?.[1]?.photos.at(-1)?.file).toBe(walkPhoto(149));
    expect(t.phase()).toBe('done');
  });

  describe('releases the browser copy without a write', () => {
    /** How it ended, and what the page was told. */
    async function ending(
      t: Awaited<ReturnType<typeof setup>>,
      settled: Promise<void>
    ) {
      await settled;
      return {
        journal: t.journal.slice(-2),
        released: t.release.mock.calls,
        added: t.onAdded.mock.calls.length,
        size: t.stored().size,
        awake: t.awake.end.mock.calls.length === 0,
      };
    }
    const released = (t: Awaited<ReturnType<typeof setup>>) => ({
      journal: ['kept', `release ${t.zip.size}`],
      released: [[t.zip.size]],
      added: 0,
      size: t.zip.size,
      awake: false,
    });

    it('when it is ended, whatever is finished', async () => {
      const t = await setup();
      const writes = vi.spyOn(t.zip.handle, 'createWritable');
      const job = t.start();
      (await t.nth(1)).finish();
      const second = await t.nth(2);
      job.end();
      expect(second.ended).toBe(true);
      expect(await ending(t, job.settled)).toEqual(released(t));
      expect(writes).not.toHaveBeenCalled();
    });

    it('when it is ended before the walk is read', async () => {
      const t = await setup();
      const job = t.start();
      job.end();
      expect(await ending(t, job.settled)).toEqual(released(t));
      expect(t.workers).toHaveLength(0);
    });

    it('when it is skipped before a piece is finished', async () => {
      const t = await setup();
      const job = t.start();
      await t.nth(1);
      job.skip();
      expect(await ending(t, job.settled)).toEqual(released(t));
    });

    it('when there is no depth', async () => {
      const t = await setup({ depth: false });
      expect(await ending(t, t.start().settled)).toEqual(released(t));
      expect(t.workers).toHaveLength(0);
      // Why: compared for this alone, a whole recording would be asked about
      // each time a person goes on soon after Stop.
      expect(comparedWhole).not.toHaveBeenCalled();
      expect(t.keepZipOnly).not.toHaveBeenCalled();
    });

    it('when no worker starts', async () => {
      const t = await setup(LONG, { failSpawn: true });
      expect(await ending(t, t.start().settled)).toEqual(released(t));
    });

    // Why: a read that failed says nothing about the zip. All of it was
    // compared, so asking about this recording again would be wrong.
    it('when a photo could not be read, but every byte of the zip is right', async () => {
      const t = await setup({});
      failReadsOf(walkPhoto(3));
      expect(await ending(t, t.start().settled)).toEqual(released(t));
    });

    // Why: compared only at the end, a whole recording would still be in the
    // comparison when the person goes on, and be asked about for nothing.
    it('when it is ended after a doubt that was compared meanwhile', async () => {
      const t = await setup();
      const job = t.start();
      (await t.nth(1)).refuse();
      await t.nth(2);
      await comparison(1);
      job.end();
      expect(await ending(t, job.settled)).toEqual(released(t));
      expect(comparedWhole).toHaveBeenCalledOnce();
    });

    // Why: one look at the file that failed is no damage.
    it('when the file could not be opened once, but every byte is right', async () => {
      const t = await setup({});
      vi.spyOn(t.zip.handle, 'getFile').mockRejectedValueOnce(
        new Error('busy')
      );
      expect(await ending(t, t.start().settled)).toEqual(released(t));
      expect(comparedWhole).toHaveBeenCalledOnce();
    });

    // Why: only its end is about leaving. A skip still wants the pieces.
    it('when it is skipped in the comparison, which goes on', async () => {
      const t = await setup();
      const { open, reads } = holdComparison(t);
      const job = t.start();
      (await t.nth(1)).refuse();
      await t.nth(2);
      await vi.waitFor(() => expect(reads).toHaveBeenCalled());
      job.skip();
      open();
      expect(await ending(t, job.settled)).toEqual(released(t));
    });

    it('when what only the zip has cannot be kept', async () => {
      const t = await setup({});
      t.keepZipOnly.mockRejectedValue(new Error('full'));
      const job = t.start();
      (await t.nth(1)).finish();
      expect(await ending(t, job.settled)).toEqual(released(t));
    });

    it('when there is no room', async () => {
      const t = await setup({}, { room: 10 });
      const job = t.start();
      (await t.nth(1)).finish();
      expect(await ending(t, job.settled)).toEqual(released(t));
    });
  });

  describe('keeps the browser copy', () => {
    async function ending(
      t: Awaited<ReturnType<typeof setup>>,
      settled: Promise<void>
    ) {
      await settled;
      return [
        t.phase(),
        t.release.mock.calls.length,
        t.onAdded.mock.calls.length,
      ];
    }
    const KEPT = ['failed', 0, 0];

    it('when the zip is not whole after the write', async () => {
      const t = await setup({});
      const real = t.zip.handle.createWritable.bind(t.zip.handle);
      vi.spyOn(t.zip.handle, 'createWritable').mockImplementation(async () => {
        const w = await real({ keepExistingData: true });
        vi.spyOn(w, 'close').mockImplementation(async () => {
          t.put(await new Blob(['half a zip']).arrayBuffer());
        });
        return w;
      });
      const job = t.start();
      (await t.nth(1)).finish();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      // Before the write, and never again: a second try that failed would
      // take away what the first one kept.
      expect(t.keepZipOnly).toHaveBeenCalledOnce();
    });

    // Why: reading the actions of a long walk takes a phone seconds. A person
    // who goes on in them must not lose the copy to damage already met.
    it('when it is ended while the actions after a damaged one are read', async () => {
      const t = await setup();
      await damage(t, (_bytes, text) => text.indexOf('recordDepthSample'));
      actionRead.count = 0;
      const job = t.start();
      const ended = new Promise<void>((resolve) => {
        actionRead.tell = (count) => {
          if (count !== 20) return;
          job.end();
          resolve();
        };
      });
      await ended;
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(t.keepZipOnly).toHaveBeenCalledWith(t.zip.blob, { inDoubt: true });
      expect(t.workers).toHaveLength(0);
    });

    // Why: the size and the time say nothing about a byte that the disk got
    // wrong. Once the job has seen it, they must not release the copy.
    it('when a byte of the zip is wrong, though its size and time are right', async () => {
      const t = await setup({});
      const bytes = new Uint8Array(await t.zip.blob.arrayBuffer());
      bytes[100] = (bytes[100] ?? 0) ^ 1;
      t.put(bytes.buffer);
      const { lastModified } = await t.zip.handle.getFile();
      Object.assign(t.zip, { lastModified });
      vi.spyOn(t.zip.handle, 'createWritable').mockRejectedValue(
        new Error('not allowed')
      );
      const job = t.start();
      (await t.nth(1)).finish();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(await unchangedFile(t.zip)).not.toBeNull();
    });

    // Why: the job itself found the zip unreadable, and its size and time are
    // still right. Released then, the walk is gone.
    it('when the zip on the disk no longer opens', async () => {
      const t = await setup({});
      await damage(t, (bytes) => bytes.length - 22);
      expect(await ending(t, t.start().settled)).toEqual(KEPT);
      expect(await unchangedFile(t.zip)).not.toBeNull();
    });

    it.each(['an only piece', 'a middle piece'])(
      'when a photo of %s is damaged on the disk',
      async (what) => {
        const only = what === 'an only piece';
        const t = await setup(only ? {} : LONG);
        // The mark that begins the photo's entry, so that it does not open.
        const photo = walkPhoto(only ? 3 : 75);
        const entry = new RegExp(`PK\\x03\\x04[^]{26}${photo}`);
        await damage(t, (_, text) => text.search(entry));
        const writes = vi.spyOn(t.zip.handle, 'createWritable');
        const job = t.start();
        if (!only) {
          (await t.nth(1)).finish();
          (await t.nth(2)).finish();
        }
        expect(await ending(t, job.settled)).toEqual(KEPT);
        expect(writes).not.toHaveBeenCalled();
        expect(await unchangedFile(t.zip)).not.toBeNull();
      }
    );

    // Why: nothing checks a photo's bytes when it is read. A damaged one shows
    // only as a piece that gave nothing, as it does for many good reasons.
    it('when a piece gave nothing and a byte of a photo is wrong', async () => {
      const t = await setup({});
      await damage(t, (_, text) => text.indexOf('photo 3'));
      const job = t.start();
      (await t.nth(1)).refuse();
      expect(await ending(t, job.settled)).toEqual(KEPT);
    });

    // Why: a reader of actions skips one that is no JSON. With the only depth
    // sample of the walk gone so, the walk looks like one without depth, and
    // the damaged zip like a whole one.
    it('when a damaged action leaves the walk without pieces', async () => {
      const depth = packDepthAction({
        type: 'recording/recordDepthSample',
        payload: {
          timestamp: 1_000_000,
          cameraPos: [0, 1.5, 0],
          cameraRot: [0, 0, 0, 1],
          points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
          projectionMatrix: WALK_PROJECTION,
        },
      }) as object;
      const t = await setup({ depth: false, extra: [depth] });
      await damage(t, (_, text) =>
        text.indexOf('{"type":"recording/recordDepthSample"')
      );
      expect(await ending(t, t.start().settled)).toEqual(KEPT);
      expect(t.workers).toHaveLength(0);
    });

    // Why: the text of a very long walk can be refused. What is wrong with the
    // zip must be known by then, or its size and time release the copy.
    it('when the text cannot be built and a byte of the zip is wrong', async () => {
      const t = await setup();
      failing.text = true;
      await damage(t, (_, text) => text.indexOf('photo 3'));
      const job = t.start();
      (await t.nth(1)).refuse();
      (await t.nth(2)).finish();
      (await t.nth(3)).finish();
      expect(await ending(t, job.settled)).toEqual(KEPT);
    });

    // Why: a person who goes on must not wait for hundreds of megabytes, and
    // the old job must not hold the zip beside a new recording. What was not
    // compared to its end proves nothing.
    it('when it is ended in the comparison, which stops', async () => {
      const t = await setup({});
      const { open, reads } = holdComparison(t);
      const job = t.start();
      (await t.nth(1)).refuse();
      await vi.waitFor(() => expect(reads).toHaveBeenCalled());
      job.end();
      open();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(reads).toHaveBeenCalledOnce();
    });

    // Why: what was proven at Stop was proven about another file.
    it('when somebody changed the file during the calculation', async () => {
      const t = await setup({});
      const job = t.start();
      const w = await t.nth(1);
      t.put(await new Blob(['another file']).arrayBuffer());
      w.finish();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(await t.stored().text()).toBe('another file');
    });

    // Why: what was kept tells the next start that names and sizes prove
    // nothing about this zip. It also saves what only the zip has, while the
    // page still holds the one that Stop built.
    it('and what only the zip has, once the zip is in doubt', async () => {
      const t = await setup({});
      await damage(t, (_, text) => text.indexOf('photo 3'));
      const job = t.start();
      (await t.nth(1)).refuse();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(t.keepZipOnly).toHaveBeenCalledExactlyOnceWith(t.zip.blob, {
        inDoubt: true,
      });
    });

    // Why: a page can die, or a person go on, while later pieces are still
    // calculated. Damage that only the page knows of is forgotten then, and the
    // next start frees the only whole copy by names and sizes.
    it('and notes the doubt before it compares, not after the last piece', async () => {
      const t = await setup();
      let noted = (): void => {};
      t.keepZipOnly.mockReturnValue(
        new Promise<void>((resolve) => {
          noted = resolve;
        })
      );
      const job = t.start();
      (await t.nth(1)).refuse();
      await t.nth(2);
      expect(t.keepZipOnly).toHaveBeenCalledExactlyOnceWith(t.zip.blob, {
        inDoubt: true,
      });
      expect(comparedWhole).not.toHaveBeenCalled();
      noted();
      await comparison(1);
      job.end();
      await job.settled;
      expect(t.keepZipOnly).toHaveBeenCalledOnce();
    });

    // Why: a full storage takes the first try. The sign has to be tried again
    // for a zip in doubt, never as for one that is still whole, since a
    // failure of that kind takes the sign away.
    it('and tries the sign again when it could not be kept at first', async () => {
      const t = await setup({});
      t.keepZipOnly.mockRejectedValue(new Error('full'));
      await damage(t, (_, text) => text.indexOf('photo 3'));
      const job = t.start();
      (await t.nth(1)).refuse();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      const inDoubt = [t.zip.blob, { inDoubt: true }];
      expect(t.keepZipOnly.mock.calls).toEqual([inDoubt, inDoubt]);
    });

    // Why: the comparison said what the file was then. A read that fails later
    // is news about the file, and the old answer must not release the copy.
    it('when a read fails after a comparison that found nothing', async () => {
      const t = await setup();
      failReadsOf(walkPhoto(149));
      const job = t.start();
      (await t.nth(1)).refuse();
      const second = await t.nth(2);
      await comparison(1);
      await damage(t, (_, text) => text.indexOf('photo 3'));
      second.refuse();
      expect(await ending(t, job.settled)).toEqual(KEPT);
      expect(comparedWhole).toHaveBeenCalledTimes(2);
    });

    // Why: the same for the first look of all. Without a doubt the size and
    // the time would release the copy a moment later.
    it('when the file could not be opened once and a byte is wrong', async () => {
      const t = await setup({});
      await damage(t, (_, text) => text.indexOf('photo 3'));
      vi.spyOn(t.zip.handle, 'getFile').mockRejectedValueOnce(
        new Error('busy')
      );
      expect(await ending(t, t.start().settled)).toEqual(KEPT);
    });

    // Why: a damaged action beside good depth still gives pieces. A person who
    // goes on before the write must not lose the copy for that.
    it('when it is ended after a damaged action in a walk with pieces', async () => {
      const t = await setup({ extra: [{ type: 'other/action' }] });
      await damage(t, (_, text) => text.indexOf('other/action'));
      const job = t.start();
      await t.nth(1);
      job.end();
      expect(await ending(t, job.settled)).toEqual(KEPT);
    });

    it('when it is ended after somebody removed the file', async () => {
      const t = await setup({});
      const job = t.start();
      await t.nth(1);
      vi.spyOn(t.zip.handle, 'getFile').mockRejectedValue(new Error('gone'));
      job.end();
      expect(await ending(t, job.settled)).toEqual(KEPT);
    });
  });

  // Why: the sign is for the next start, which knows nothing of this page. It
  // has to be in the storage itself while a later piece is still calculated,
  // also when there is no room for more than an empty file.
  it.each([
    ['kept', false],
    ['unreadable', true],
  ])(
    'leaves what reads as %s to the next start when the page dies in a later piece',
    async (kind, full) => {
      const t = await setup();
      const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
      const make = { create: true };
      const sessions = await appDir.getDirectoryHandle('sessions', make);
      await sessions.getDirectoryHandle('walk', make);
      const ref = { scenarioName: '', sessionName: 'walk' };
      const open = sessions.getFileHandle.bind(sessions);
      vi.spyOn(sessions, 'getFileHandle').mockImplementation(async (...of) => {
        const file = await open(...of);
        if (full) file.createWritable = () => Promise.reject(new Error('full'));
        return file;
      });
      t.keepZipOnly.mockImplementation((zip, options) =>
        keepZipOnlyEntries(appDir, ref, zip, options)
      );
      await damage(t, (_, text) => text.indexOf('photo 3'));
      const job = t.start();
      (await t.nth(1)).refuse();
      await t.nth(2);
      await comparison(1);
      expect((await keptZipOnlyEntries(appDir, ref)).kind).toBe(kind);
      job.end();
      await job.settled;
      expect((await keptZipOnlyEntries(appDir, ref)).kind).toBe(kind);
      expect(t.release).not.toHaveBeenCalled();
    }
  );

  // Why: cutting a write short is the one thing that could harm the zip.
  it('is not ended once the write has begun', async () => {
    const t = await setup({});
    const job = t.start();
    t.store.subscribe(() => {
      if (t.phase() === 'saving') job.end();
    });
    (await t.nth(1)).finish();
    await job.settled;
    expect(t.phase()).toBe('done');
    expect((await storedPositions(t.stored()))?.pieces).toHaveLength(1);
  });

  // Why: a page that shows "Saving, a moment" for ever cannot be left.
  it('says it is over even when the page cannot take the new file', async () => {
    const t = await setup({});
    t.onAdded.mockImplementation(() => {
      throw new Error('odd');
    });
    const job = t.start();
    (await t.nth(1)).finish();
    await job.settled;
    expect(t.phase()).toBe('done');
  });
});
