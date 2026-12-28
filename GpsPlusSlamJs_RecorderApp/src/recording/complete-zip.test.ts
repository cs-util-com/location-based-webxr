import { describe, expect, it, vi } from 'vitest';
import {
  BlobReader,
  BlobWriter,
  TextReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  completeZip,
  PICKED_ZIP_LIMITS,
  zipIdentity,
  type CompleteZipRequest,
} from './complete-zip';

const OWN_FIRST = '{"type":"gpsData/recordGpsEvent","n":1}';

async function sessionFolder(
  first = OWN_FIRST
): Promise<MockOPFSDirectoryHandle> {
  const session = new MockOPFSDirectoryHandle('recording-x');
  const actions = (await session.getDirectoryHandle('actions', {
    create: true,
  })) as MockOPFSDirectoryHandle;
  actions.setStoredContent('000001.json', first);
  actions.setStoredContent('000002.json', '{"type":"b"}');
  return session;
}

async function zipOf(
  entries: Record<string, string>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  for (const [path, text] of Object.entries(entries)) {
    await writer.add(path, new TextReader(text));
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

async function entriesOf(bytes: ArrayBuffer): Promise<Map<string, string>> {
  const reader = new ZipReader(new BlobReader(new Blob([bytes])));
  const out = new Map<string, string>();
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    const data = await entry.getData(new Uint8ArrayWriter());
    out.set(entry.filename, new TextDecoder().decode(data));
  }
  await reader.close();
  return out;
}

/** File names (folders excluded) as zip.js lists them, duplicates kept. */
async function namesOf(bytes: ArrayBuffer): Promise<string[]> {
  const reader = new ZipReader(new BlobReader(new Blob([bytes])));
  const names = (await reader.getEntries())
    .filter((entry) => !entry.directory)
    .map((entry) => entry.filename);
  await reader.close();
  return names;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * A stored zip in which an entry may carry a raw name that zip.js replaces
 * with `path` through an Info-ZIP Unicode Path extra field (0x7075), or the
 * DOS directory attribute on a file record.
 */
async function zipWithRawNames(
  entries: readonly {
    readonly path: string;
    readonly text: string;
    readonly raw?: string;
    readonly dosDirectory?: boolean;
    readonly rename?: string;
  }[]
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const writer = new ZipWriter(new BlobWriter('application/zip'), {
    level: 0,
  });
  for (const entry of entries) {
    if (entry.raw === undefined) {
      await writer.add(entry.path, new TextReader(entry.text));
      continue;
    }
    const rawName = encoder.encode(entry.raw);
    const unicodeName = encoder.encode(entry.path);
    const field = new Uint8Array(5 + unicodeName.byteLength);
    field[0] = 1;
    new DataView(field.buffer).setUint32(1, crc32(rawName), true);
    field.set(unicodeName, 5);
    await writer.add(entry.raw, new TextReader(entry.text), {
      useUnicodeFileNames: false,
      extraField: new Map([[0x7075, field]]),
    });
  }
  const bytes = new Uint8Array(await (await writer.close()).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const central: number[] = [];
  for (let i = 0; i + 46 <= bytes.byteLength; i += 1) {
    if (view.getUint32(i, true) === 0x02014b50) central.push(i);
  }
  entries.forEach((entry, index) => {
    const at = central[index]!;
    if (entry.dosDirectory === true) {
      // zip.js reads the DOS attributes only from a record made by MS-DOS.
      view.setUint16(at + 4, 20, true);
      view.setUint32(at + 38, 0x10, true);
    }
    if (entry.rename === undefined) return;
    // The writer refuses a name twice, so a duplicate is written under a
    // name of the same length and renamed in both headers afterwards.
    const from = encoder.encode(entry.path);
    const to = encoder.encode(entry.rename);
    for (let i = 0; i + from.byteLength <= bytes.byteLength; i += 1) {
      if (from.every((b, k) => bytes[i + k] === b)) bytes.set(to, i);
    }
  });
  return bytes;
}

/** A picked file holding `content`, its write permission granted. */
function pickedFile(content: Uint8Array | string | null) {
  const parent = new MockOPFSDirectoryHandle('downloads');
  if (content !== null) {
    parent.setStoredContent(
      'rec.zip',
      typeof content === 'string' ? content : content.slice().buffer
    );
  }
  const handle = new MockOPFSFileHandle('rec.zip', parent, 'rec.zip');
  const granted = Object.assign(handle, {
    requestPermission: vi.fn(() => Promise.resolve('granted' as const)),
  });
  return { parent, handle: granted };
}

function request(
  session: MockOPFSDirectoryHandle,
  overrides: Partial<CompleteZipRequest> = {}
): CompleteZipRequest {
  return {
    sessionHandle: session,
    storedHandle: null,
    suggestedName: 'recording-x.zip',
    contributors: [],
    win: {},
    ...overrides,
  };
}

describe('zipIdentity', () => {
  // Why this test matters: the guard is what keeps a completion from
  // overwriting another recording's zip; only an empty file or a zip whose
  // first action equals the session's own may be replaced.
  it('tells an empty file, the own zip and anything else apart', async () => {
    const session = await sessionFolder();
    const own = await zipOf({ 'actions/000001.json': OWN_FIRST });
    const other = await zipOf({ 'actions/000001.json': '{"type":"other"}' });
    const noActions = await zipOf({ 'qr/a.png': 'x' });

    expect(await zipIdentity(new Blob([]), session)).toBe('empty');
    expect(await zipIdentity(new Blob([own]), session)).toBe('same');
    expect(await zipIdentity(new Blob([other]), session)).toBe('other');
    expect(await zipIdentity(new Blob([noActions]), session)).toBe('other');
    expect(await zipIdentity(new Blob(['not a zip']), session)).toBe(
      'unreadable'
    );
  });

  // Why this test matters: a session whose first action is missing or empty
  // cannot prove any zip its own, so zipIdentity must return 'unknown'
  // rather than calling the picked zip another recording's file.
  it('returns unknown when the session has no readable first action', async () => {
    const missing = new MockOPFSDirectoryHandle('recording-y');
    const zip = await zipOf({ 'actions/000001.json': OWN_FIRST });
    expect(await zipIdentity(new Blob([zip]), missing)).toBe('unknown');
    expect(await zipIdentity(new Blob([]), missing)).toBe('empty');
    expect(await zipIdentity(new Blob(['not a zip']), missing)).toBe(
      'unreadable'
    );

    const emptyFirst = await sessionFolder('');
    expect(await zipIdentity(new Blob([zip]), emptyFirst)).toBe('unknown');
  });
});

describe('completeZip', () => {
  // Why this test matters: a user who picks a different recording's zip
  // by mistake must lose nothing; the file stays byte-identical and the
  // outcome tells the caller not to release anything.
  it("refuses another recording's zip and leaves it unchanged", async () => {
    const session = await sessionFolder();
    const other = await zipOf({ 'actions/000001.json': '{"type":"other"}' });
    const { parent, handle } = pickedFile(other);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toEqual({ kind: 'wrong-file', fileName: 'rec.zip' });
    expect(
      new Uint8Array(parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0))
    ).toEqual(other);
  });

  // Why this test matters: when the session has no first action to compare
  // against, completeZip must refuse to overwrite a non-empty zip and report
  // unknown-identity so the sheet points to saving a new file or accepting
  // the loss instead of blaming the user for picking the wrong file.
  it('reports unknown-identity unchanged when the session lacks a first action', async () => {
    const session = new MockOPFSDirectoryHandle('recording-y');
    const existing = await zipOf({ 'actions/000001.json': OWN_FIRST });
    const { parent, handle } = pickedFile(existing);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toEqual({ kind: 'unknown-identity', fileName: 'rec.zip' });
    expect(
      new Uint8Array(parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0))
    ).toEqual(existing);
  });

  // Why this test matters: the old zip holds sections the rebuild cannot
  // produce (the COLMAP export, QR images, the session log of the page
  // that recorded); completing must never make the zip poorer, and the
  // proof the caller deletes on must be the size read back from the file.
  it('carries over sparse/, qr/ and diagnostics/ and reads the size back', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'sparse/0/cameras.txt': 'cams',
      'qr/code-1.png': 'qr',
      'diagnostics/session-log.txt': 'log',
    });
    const { parent, handle } = pickedFile(old);
    const progress = vi.fn();

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle, onProgress: progress })
    );

    expect(outcome.kind).toBe('written');
    if (outcome.kind !== 'written') return;
    const stored = parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0);
    expect(outcome.verified).toBe(true);
    expect(outcome.sizeReadBack).toBe(stored.byteLength);
    expect(outcome.bytes).toBe(stored.byteLength);
    const entries = await entriesOf(stored);
    expect(entries.get('actions/000001.json')).toBe(OWN_FIRST);
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
    expect(entries.get('sparse/0/cameras.txt')).toBe('cams');
    expect(entries.get('qr/code-1.png')).toBe('qr');
    expect(entries.get('diagnostics/session-log.txt')).toBe('log');
    expect(progress).toHaveBeenCalled();
  });

  // Why this test matters: the kept handle is the "same file" the user
  // picked at Start; asking its permission again must come before any
  // dialog, so the common case is one tap.
  it('uses the kept handle before any picker', async () => {
    const session = await sessionFolder();
    const { handle } = pickedFile(null);
    const showOpenFilePicker = vi.fn();

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle, win: { showOpenFilePicker } })
    );

    expect(outcome.kind).toBe('written');
    expect(handle.requestPermission).toHaveBeenCalledWith({
      mode: 'readwrite',
    });
    expect(showOpenFilePicker).not.toHaveBeenCalled();
  });

  // Why this test matters: when the kept permission is refused the user
  // must still reach the file, by the open dialog, or by the save dialog
  // where the browser has no open dialog.
  it('falls back to the open dialog, then the save dialog', async () => {
    const session = await sessionFolder();
    const refused = pickedFile(null).handle;
    refused.requestPermission.mockResolvedValue('denied' as never);
    const viaOpen = pickedFile(null);
    const showOpenFilePicker = vi.fn(() => Promise.resolve([viaOpen.handle]));

    const opened = await completeZip(
      'same-file',
      request(session, { storedHandle: refused, win: { showOpenFilePicker } })
    );
    expect(opened.kind).toBe('written');
    expect(showOpenFilePicker).toHaveBeenCalledTimes(1);

    const viaSave = pickedFile(null);
    const showSaveFilePicker = vi.fn(() => Promise.resolve(viaSave.handle));
    const saved = await completeZip(
      'same-file',
      request(session, { storedHandle: refused, win: { showSaveFilePicker } })
    );
    expect(saved.kind).toBe('written');
    expect(showSaveFilePicker).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: "Save as a new file" must not make the
  // recording poorer than its old zip: when the kept zip can be read, its
  // qr/, sparse/ and diagnostics/ go into the new file too; when it
  // cannot, the outcome says nothing was carried, so the old zip is kept.
  it('carries the kept zip into a new file when it can be read', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'qr/code-1.png': 'qr',
      'diagnostics/session-log.txt': 'log',
    });
    const kept = pickedFile(old);
    const fresh = pickedFile(null);
    const showSaveFilePicker = vi.fn(() => Promise.resolve(fresh.handle));

    const outcome = await completeZip(
      'new-file',
      request(session, {
        storedHandle: kept.handle,
        win: { showSaveFilePicker },
      })
    );

    if (outcome.kind !== 'written') throw new Error(outcome.kind);
    expect(outcome.carriedOver).toBe(true);
    const entries = await entriesOf(
      fresh.parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0)
    );
    expect(entries.get('qr/code-1.png')).toBe('qr');
    expect(entries.get('diagnostics/session-log.txt')).toBe('log');

    const unreadable = pickedFile(old);
    vi.spyOn(unreadable.handle, 'getFile').mockRejectedValue(
      new DOMException('no permission', 'NotAllowedError')
    );
    const alone = await completeZip(
      'new-file',
      request(session, {
        storedHandle: unreadable.handle,
        win: {
          showSaveFilePicker: () => Promise.resolve(pickedFile(null).handle),
        },
      })
    );
    expect(alone).toMatchObject({ kind: 'written', carriedOver: false });
  });

  // Why this test matters: a page that died while it wrote into the finished
  // zip can leave one that no longer opens, or an empty one. The browser copy
  // alone would then give a zip without the places of the printed codes and
  // the log, and the copy is deleted right after.
  it.each<[string, Uint8Array | null]>([
    ['broken', new Uint8Array([80, 75, 3, 4])],
    ['empty', null],
  ])(
    'takes over what was kept of the zip when that one is %s',
    async (_what, left) => {
      const session = await sessionFolder();
      const part = (subdir: string, text: string) => ({
        subdir,
        contribute: async (
          addFile: (path: string, blob: Blob) => Promise<void>
        ) => {
          await addFile('a.txt', new Blob([text]));
          return 1;
        },
      });
      const fresh = pickedFile(null);
      const outcome = await completeZip(
        'new-file',
        request(session, {
          storedHandle: pickedFile(left).handle,
          contributors: [part('refPoints', 'p'), part('sparse', 'rebuilt')],
          zipOnly: [part('qr', 'code'), part('sparse', 'of the live scan')],
          win: { showSaveFilePicker: () => Promise.resolve(fresh.handle) },
        })
      );
      expect(outcome).toMatchObject({
        kind: 'written',
        verified: true,
        carriedOver: true,
      });
      const entries = await entriesOf(
        fresh.parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0)
      );
      expect(Object.fromEntries(entries)).toMatchObject({
        'actions/000001.json': OWN_FIRST,
        'refPoints/a.txt': 'p',
        'qr/a.txt': 'code',
        'sparse/a.txt': 'of the live scan',
      });
    }
  );

  // Why this test matters: the damaged byte can lie in the point model. Taken
  // from the old zip each time, the new file is refused as different each
  // time, and the browser copy could never go.
  it('takes the point model that was kept, not the one of the old zip', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'sparse/a.txt': 'damaged',
    });
    const fresh = pickedFile(null);
    const kept = {
      subdir: 'sparse',
      contribute: async (
        addFile: (path: string, blob: Blob) => Promise<void>
      ) => {
        await addFile('a.txt', new Blob(['correct']));
        return 1;
      },
    };
    const outcome = await completeZip(
      'new-file',
      request(session, {
        storedHandle: pickedFile(old).handle,
        zipOnly: [kept],
        win: { showSaveFilePicker: () => Promise.resolve(fresh.handle) },
      })
    );
    expect(outcome).toMatchObject({ kind: 'written', verified: true });
    const entries = await entriesOf(
      fresh.parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0)
    );
    expect(entries.get('sparse/a.txt')).toBe('correct');
  });

  // Why this test matters: a zip copied off the phone and deleted leaves a
  // kept handle that fails with NotFoundError on every try; the user must
  // reach the picker instead of a failure that repeats forever.
  it('opens the picker when the kept file is gone', async () => {
    const session = await sessionFolder();
    const gone = pickedFile(null).handle;
    vi.spyOn(gone, 'getFile').mockRejectedValue(
      new DOMException('gone', 'NotFoundError')
    );
    const viaOpen = pickedFile(null);
    const showOpenFilePicker = vi.fn(() => Promise.resolve([viaOpen.handle]));

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: gone, win: { showOpenFilePicker } })
    );

    expect(outcome.kind).toBe('written');
    expect(showOpenFilePicker).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a dismissed dialog writes nothing and must not
  // read as a failure the caller would surface as an error.
  it('reports a dismissed dialog as cancelled', async () => {
    const session = await sessionFolder();
    const showSaveFilePicker = vi.fn(() =>
      Promise.reject(new DOMException('dismissed', 'AbortError'))
    );
    const outcome = await completeZip(
      'new-file',
      request(session, { win: { showSaveFilePicker } })
    );
    expect(outcome).toEqual({ kind: 'cancelled' });
  });

  // Why this test matters: a write that fails half-way leaves the old zip
  // in place, and the outcome must never be `written`, so no delete
  // follows.
  it('reports a failed write and keeps the old zip', async () => {
    const session = await sessionFolder();
    const old = await zipOf({ 'actions/000001.json': OWN_FIRST });
    const { parent, handle } = pickedFile(old);
    const writable = await handle.createWritable();
    (writable.write as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('QuotaExceededError')
    );
    vi.spyOn(handle, 'createWritable').mockResolvedValue(writable);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toEqual({ kind: 'failed', message: 'QuotaExceededError' });
    expect(
      new Uint8Array(parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0))
    ).toEqual(old);
  });

  // Why this test matters: a damaged zip may be this recording's own, so
  // the card must not claim it belongs to another recording; it is still
  // never overwritten, since nothing proves it is this recording's.
  it('refuses a file that does not read as a zip, unchanged', async () => {
    const session = await sessionFolder();
    const { parent, handle } = pickedFile('PK damaged');

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toEqual({ kind: 'unreadable-file', fileName: 'rec.zip' });
    expect(parent.getStoredContentAsString('rec.zip')).toBe('PK damaged');
  });

  // Why this test matters: a killed recording gets its session.json in
  // `prepare`, inside the completion; a file count taken before would be
  // short by that file and every such release would be refused as grown.
  it('counts the folder after prepare, for the release proof', async () => {
    const session = await sessionFolder();
    const { handle } = pickedFile(null);
    const prepare = vi.fn(() => {
      session.setStoredContent('session.json', '{"rebuilt":true}');
      return Promise.resolve();
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle, prepare })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      filesInZip: 3,
      verified: true,
    });
  });

  // Why this test matters: the bytes counted at the sink equal the file
  // size by construction, so size alone proves little; a file the
  // provider gives back with the right size but no readable zip directory
  // must not count as proof.
  it('is not verified when the file read back lists no zip', async () => {
    const session = await sessionFolder();
    const { handle } = pickedFile(null);
    const realGetFile = handle.getFile.bind(handle);
    let calls = 0;
    vi.spyOn(handle, 'getFile').mockImplementation(async () => {
      calls += 1;
      const real = await realGetFile();
      // The existence check, the identity read, the carry-over read and the
      // check before the write see the real file; the read-back after the
      // write sees zeros.
      return calls <= 4
        ? real
        : new File([new Uint8Array(real.size)], 'rec.zip');
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'written', verified: false });
    const written = outcome as Extract<typeof outcome, { kind: 'written' }>;
    expect(written.sizeReadBack).toBe(written.bytes);
  });

  // Why this test matters: a file whose size read back differs from what
  // was streamed (a provider that truncated it) must not count as proof.
  it('is not verified when the size read back differs', async () => {
    const session = await sessionFolder();
    const { handle } = pickedFile(null);
    const realGetFile = handle.getFile.bind(handle);
    let calls = 0;
    vi.spyOn(handle, 'getFile').mockImplementation(async () => {
      calls += 1;
      // The existence check, the identity read, the carry-over read and the
      // check before the write see the real file; the read-back after the
      // write sees a short one.
      return calls <= 4 ? realGetFile() : new File(['short'], 'rec.zip');
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      sizeReadBack: 5,
      verified: false,
    });
  });

  // Why this test matters: when the picked zip already holds matching entries
  // with identical sizes, completeZip must append only the missing entries in
  // place so old local headers and compressed bytes stay byte-identical and
  // the write stays fast and verified.
  it('appends only missing entries in place when existing entries match in size', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'qr/level.json': '{"qr":true}',
    });
    const { inspectZipDirectory } =
      await import('gps-plus-slam-app-framework/storage/zip-append');
    const oldDir = await inspectZipDirectory(new Blob([old]));
    if (oldDir.kind !== 'ok') throw new Error('expected ok');

    const { handle } = pickedFile(old);
    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    const afterBytes = new Uint8Array(
      await (await handle.getFile()).arrayBuffer()
    );
    expect(afterBytes.slice(0, oldDir.cdOffset)).toEqual(
      old.slice(0, oldDir.cdOffset)
    );
    const entries = await entriesOf(afterBytes.slice().buffer);
    expect(entries.get('qr/level.json')).toBe('{"qr":true}');
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
  });

  // Why this test matters: if an entry already present in the old zip has a
  // different uncompressed size than the browser copy, in-place append cannot
  // replace it and must fall back to a full rebuild with carry-over.
  it('falls back to full rebuild when an existing entry differs in size', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'actions/000002.json': 'short',
      'qr/level.json': '{"qr":true}',
    });
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    const entries = await entriesOf(
      await (await handle.getFile()).arrayBuffer()
    );
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
    expect(entries.get('qr/level.json')).toBe('{"qr":true}');
  });

  // Why this test matters: Chrome for Android may refuse keepExistingData on a
  // picked zip; completeZip must fall back to the full rebuild harmlessly.
  it('falls back to full rebuild when keepExistingData is refused by the browser', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'qr/level.json': '{"qr":true}',
    });
    const { handle } = pickedFile(old);
    const origCreate = handle.createWritable.bind(handle);
    vi.spyOn(handle, 'createWritable').mockImplementation((opts) => {
      if (opts?.keepExistingData) {
        return Promise.reject(
          new DOMException('keepExistingData unsupported', 'NotSupportedError')
        );
      }
      return origCreate(opts);
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    const entries = await entriesOf(
      await (await handle.getFile()).arrayBuffer()
    );
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
    expect(entries.get('qr/level.json')).toBe('{"qr":true}');
  });

  // Why this test matters: when the file changes between the identity check
  // and the write, it may now be another recording's zip. A rebuild would
  // write this recording over it from the old snapshot, so a changed file
  // must fail the completion and stay as it is.
  it('fails without writing when the file changes after the identity check', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'qr/level.json': '{"qr":true}',
    });
    const other = await zipOf({ 'actions/000001.json': '{"type":"other"}' });
    const { parent, handle } = pickedFile(old);
    const origCreate = handle.createWritable.bind(handle);
    vi.spyOn(handle, 'createWritable').mockImplementation((opts) => {
      if (opts?.keepExistingData) {
        parent.setStoredContent('rec.zip', other.slice().buffer);
      }
      return origCreate(opts);
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'failed' });
    expect(
      new Uint8Array(parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0))
    ).toEqual(other);
  });

  // Why this test matters: the rebuild writes this recording into the file
  // from the snapshot taken at the identity check. When the file was
  // replaced after that check (here while the append was refused), it may
  // be another recording's zip now; the rebuild must fail and leave it.
  it('fails without writing when the file changes before the rebuild', async () => {
    const session = await sessionFolder();
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'qr/level.json': '{"qr":true}',
    });
    const other = await zipOf({ 'actions/000001.json': '{"type":"other"}' });
    const { parent, handle } = pickedFile(old);
    const origCreate = handle.createWritable.bind(handle);
    vi.spyOn(handle, 'createWritable').mockImplementation((opts) => {
      if (opts?.keepExistingData) {
        parent.setStoredContent('rec.zip', other.slice().buffer);
        return Promise.reject(
          new DOMException('keepExistingData unsupported', 'NotSupportedError')
        );
      }
      return origCreate(opts);
    });

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'failed' });
    expect(
      new Uint8Array(parent.getStoredContent('rec.zip') ?? new ArrayBuffer(0))
    ).toEqual(other);
  });

  // Why this test matters: an existing zip's sparse/ model was built from the
  // live recording; completing the zip must carry it over unchanged and take
  // the in-place append path instead of deriving a different sparse/ model
  // that causes a size mismatch and overwrites the recorded one.
  it('keeps an existing zip sparse/ byte-identical and appends in place without calling the sparse contributor', async () => {
    const session = await sessionFolder();
    const recordedPoints = '# recorded sparse points\n1 0 0 0 1 2 3 1\n';
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'sparse/0/points3D.txt': recordedPoints,
    });
    const { inspectZipDirectory } =
      await import('gps-plus-slam-app-framework/storage/zip-append');
    const oldDir = await inspectZipDirectory(new Blob([old]));
    if (oldDir.kind !== 'ok') throw new Error('expected ok');

    const contribute = vi.fn(
      async (addFile: (path: string, blob: Blob) => Promise<void>) => {
        await addFile(
          '0/points3D.txt',
          new Blob(['# different derived points with another size'])
        );
        return 1;
      }
    );
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, {
        storedHandle: handle,
        contributors: [{ subdir: 'sparse', contribute }],
      })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    expect(contribute).not.toHaveBeenCalled();
    const afterBytes = new Uint8Array(
      await (await handle.getFile()).arrayBuffer()
    );
    // In-place append kept the prefix before the old central directory intact.
    expect(afterBytes.slice(0, oldDir.cdOffset)).toEqual(
      old.slice(0, oldDir.cdOffset)
    );
    const entries = await entriesOf(afterBytes.slice().buffer);
    expect(entries.get('sparse/0/points3D.txt')).toBe(recordedPoints);
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
  });

  // Why this test matters: when the append falls back to the rebuild (here
  // an action whose size differs from the browser copy), the rebuild must
  // still carry the zip's recorded sparse/ over unchanged and never derive
  // a replayed one in its place; the zip's model came from the live grid.
  it('keeps an existing zip sparse/ byte-identical when the append falls back to the rebuild', async () => {
    const session = await sessionFolder();
    const recordedPoints = '# recorded sparse points\n1 0 0 0 1 2 3 1\n';
    const old = await zipOf({
      'actions/000001.json': OWN_FIRST,
      'actions/000002.json': 'short',
      'sparse/0/points3D.txt': recordedPoints,
    });
    const contribute = vi.fn(
      async (addFile: (path: string, blob: Blob) => Promise<void>) => {
        await addFile(
          '0/points3D.txt',
          new Blob(['# different derived points with another size'])
        );
        return 1;
      }
    );
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, {
        storedHandle: handle,
        contributors: [{ subdir: 'sparse', contribute }],
      })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    const entries = await entriesOf(
      await (await handle.getFile()).arrayBuffer()
    );
    // The rebuilt action proves the rebuild ran, not the append.
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
    expect(entries.get('sparse/0/points3D.txt')).toBe(recordedPoints);
    expect(contribute).not.toHaveBeenCalled();
  });

  // Why this test matters: a zip whose archive comment embeds a fake empty
  // EOCD record could trick an append into overwriting from offset 0 and
  // dropping existing entries; completeZip must fall back to a full rebuild
  // and preserve every entry.
  it('falls back to rebuild when the picked zip comment contains a fake EOCD record', async () => {
    const session = await sessionFolder();
    const fakeEocd = new Uint8Array(22);
    new DataView(fakeEocd.buffer).setUint32(0, 0x06054b50, true);
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('actions/000001.json', new TextReader(OWN_FIRST));
    await writer.add('qr/code-1.png', new TextReader('qr-bytes'));
    const old = new Uint8Array(
      await (await writer.close(fakeEocd)).arrayBuffer()
    );
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({
      kind: 'written',
      verified: true,
      carriedOver: true,
    });
    const entries = await entriesOf(
      await (await handle.getFile()).arrayBuffer()
    );
    expect(entries.get('actions/000001.json')).toBe(OWN_FIRST);
    expect(entries.get('actions/000002.json')).toBe('{"type":"b"}');
    expect(entries.get('qr/code-1.png')).toBe('qr-bytes');
  });

  // Why this test matters: zip.js names an entry from a valid Info-ZIP
  // Unicode Path extra field, while the in-place append indexes the raw name.
  // A recording's `actions/000002.json` stored under another raw name would
  // look missing to the append, which would then write a second record with
  // the same name; the two parsers must agree on every name before appending.
  it('falls back to rebuild when a Unicode Path field renames an existing entry', async () => {
    const session = await sessionFolder();
    const old = await zipWithRawNames([
      { path: 'actions/000001.json', text: OWN_FIRST },
      { path: 'actions/000002.json', text: '{"type":"b"}', raw: 'a/tmp' },
    ]);
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'written', verified: true });
    const names = await namesOf(await (await handle.getFile()).arrayBuffer());
    expect(names.sort()).toEqual([
      'actions/000001.json',
      'actions/000002.json',
    ]);
  });

  // Why this test matters: the same rename on the first action leaves the
  // append parser without `actions/000001.json`, the entry the identity check
  // read through zip.js; appending would add a second first action.
  it('falls back to rebuild when a Unicode Path field renames the first action', async () => {
    const session = await sessionFolder();
    const old = await zipWithRawNames([
      { path: 'actions/000001.json', text: OWN_FIRST, raw: 'a/first' },
    ]);
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'written', verified: true });
    const names = await namesOf(await (await handle.getFile()).arrayBuffer());
    expect(names.sort()).toEqual([
      'actions/000001.json',
      'actions/000002.json',
    ]);
  });

  // Why this test matters: zip.js counts a record with the DOS directory
  // attribute as a folder, the append parser only a name ending in `/`. With
  // a second record of the same name both see the same names but count them
  // differently; an append would write a file count the read-back does not
  // confirm, so the write is reported unverified and the browser copy kept.
  it('falls back to rebuild when the parsers count a different number of files', async () => {
    const session = await sessionFolder();
    const old = await zipWithRawNames([
      { path: 'actions/000001.json', text: OWN_FIRST },
      { path: 'qr/level.json', text: '{"qr":true}' },
      {
        path: 'qr/level.jsoX',
        text: '{"qr":true}',
        rename: 'qr/level.json',
        dosDirectory: true,
      },
    ]);
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'written', verified: true });
  });

  // Why this test matters: when zip.js reads `actions/000002.json` under a
  // Unicode Path name that duplicates another entry, both parsers count the
  // same records but the append parser alone sees `actions/000002.json`. The
  // append would skip it as present, the read-back count would match, and
  // the browser copy would be freed although zip.js finds no such file.
  it('falls back to rebuild when the parsers list different names for the same count', async () => {
    const session = await sessionFolder();
    const old = await zipWithRawNames([
      { path: 'actions/000001.json', text: OWN_FIRST },
      {
        path: 'qr/level.json',
        text: '{"type":"b"}',
        raw: 'actions/000002.json',
      },
      { path: 'qr/level.json', text: '{"qr":true}' },
    ]);
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    const names = await namesOf(await (await handle.getFile()).arrayBuffer());
    expect({ outcome, names }).toMatchObject({
      outcome: { kind: 'written', verified: true },
      names: expect.arrayContaining(['actions/000002.json']) as unknown,
    });
  });

  // Why this test matters: two Unicode Path fields that swap two names keep
  // the name sets and counts of both parsers equal, but each name has
  // another size in each parser. The append compares sizes through its own
  // parser, would find both images present, and the browser copy would be
  // freed while zip.js reads each name with the other image's bytes.
  it('falls back to rebuild when the parsers give a name different sizes', async () => {
    const session = await sessionFolder();
    const images = (await session.getDirectoryHandle('images', {
      create: true,
    })) as MockOPFSDirectoryHandle;
    images.setStoredContent('a.jpg', 'aaaaaaaa');
    images.setStoredContent('b.jpg', 'bbbb');
    const old = await zipWithRawNames([
      { path: 'actions/000001.json', text: OWN_FIRST },
      { path: 'images/a.jpg', text: 'AAAA', raw: 'images/b.jpg' },
      { path: 'images/b.jpg', text: 'BBBBBBBB', raw: 'images/a.jpg' },
    ]);
    const { handle } = pickedFile(old);

    const outcome = await completeZip(
      'same-file',
      request(session, { storedHandle: handle })
    );

    expect(outcome).toMatchObject({ kind: 'written', verified: true });
    const entries = await entriesOf(
      await (await handle.getFile()).arrayBuffer()
    );
    expect(entries.get('images/a.jpg')).toBe('aaaaaaaa');
    expect(entries.get('images/b.jpg')).toBe('bbbb');
  });

  // Why this test matters: the matcher and the in-place append read the same
  // picked file under directory caps; the recorder's caps must come from the
  // framework's, so raising one cannot make the append fall back on a zip the
  // recorder accepted.
  it('uses the framework append caps as the picked-zip limits', async () => {
    const { ZIP_APPEND_DIRECTORY_LIMITS } =
      await import('gps-plus-slam-app-framework/storage/archive-limits');
    expect(PICKED_ZIP_LIMITS).toBe(ZIP_APPEND_DIRECTORY_LIMITS);
  });
});
