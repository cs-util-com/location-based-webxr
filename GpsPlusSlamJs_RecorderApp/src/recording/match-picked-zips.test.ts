import { describe, expect, it, vi } from 'vitest';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import type { WritableFileHandle } from 'gps-plus-slam-app-framework/storage/save-target';
import { exportSessionHandleAsZip } from 'gps-plus-slam-app-framework/storage/zip-export';
import {
  collectZipSourcesFromDirectory,
  matchPickedZips,
  zipSourcesFromPickedFiles,
  type MatchCandidateSession,
  type PickedZipSource,
} from './match-picked-zips';

async function sub(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await parent.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

async function makeZip(
  entries: Record<string, string | Uint8Array>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (const [path, data] of Object.entries(entries)) {
    if (typeof data === 'string') {
      await writer.add(path, new TextReader(data));
    } else {
      const bytes = new Uint8Array(data);
      await writer.add(
        path,
        new Blob([bytes]).stream() as ReadableStream<Uint8Array>
      );
    }
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

async function makeSession(
  name: string,
  files: Record<string, string>
): Promise<MockOPFSDirectoryHandle> {
  const session = new MockOPFSDirectoryHandle(name);
  for (const [relPath, text] of Object.entries(files)) {
    const parts = relPath.split('/');
    let dir = session;
    for (let i = 0; i < parts.length - 1; i += 1) {
      dir = await sub(dir, parts[i]!);
    }
    dir.setStoredContent(parts[parts.length - 1]!, text);
  }
  return session;
}

function zipSource(
  name: string,
  bytes: Uint8Array | string,
  writableHandle: WritableFileHandle | null = null
): PickedZipSource {
  const payload =
    typeof bytes === 'string'
      ? new TextEncoder().encode(bytes)
      : new Uint8Array(bytes);
  return {
    name,
    getFile: () => Promise.resolve(new File([payload], name)),
    writableHandle,
  };
}

describe('matchPickedZips', () => {
  // Why this test matters: the sheet places cards into three groups (zip
  // complete, zip misses N images/files, no zip found) by content identity
  // and exact uncompressed size per session file, regardless of zip filename.
  it('classifies complete, missing-images, missing-files, and unmatched sessions', async () => {
    const completeSession = await makeSession('recording-a', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"a"}',
      'images/frame-000001.jpg': 'img-a-1',
    });
    const missImagesSession = await makeSession('recording-b', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"b"}',
      'images/frame-000001.jpg': 'img-b-1',
      'images/frame-000002.jpg': 'img-b-2',
      'images/frame-000003.jpg': 'img-b-3',
    });
    const missOtherSession = await makeSession('recording-c', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"c"}',
      'actions/000002.json': '{"id":"c2"}',
      'images/frame-000001.jpg': 'img-c-1',
    });
    const unmatchedSession = await makeSession('recording-d', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"d"}',
    });
    const noFirstActionSession = await makeSession('recording-e', {
      'session.json': '{"contextTag":"park"}',
    });

    const renamedComplete = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"a"}',
      'images/frame-000001.jpg': 'img-a-1',
      'refPoints/p1.json': '{"ref":1}',
    });
    const partialImages = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"b"}',
      'images/frame-000001.jpg': 'img-b-1',
    });
    const wrongSizeAction = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"c"}',
      // Same path, different uncompressed size: must count as missing!
      'actions/000002.json': '{"id":"c2-truncated"}',
      'images/frame-000001.jpg': 'img-c-1',
    });
    const foreignZip = await makeZip({
      'actions/000001.json': '{"id":"someone-else"}',
    });
    const noActionZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
    });

    const sessions: MatchCandidateSession[] = [
      { key: 'a', openSession: () => Promise.resolve(completeSession) },
      { key: 'b', openSession: () => Promise.resolve(missImagesSession) },
      { key: 'c', openSession: () => Promise.resolve(missOtherSession) },
      { key: 'd', openSession: () => Promise.resolve(unmatchedSession) },
      { key: 'e', openSession: () => Promise.resolve(noFirstActionSession) },
    ];
    const pickedHandle = {
      name: 'picked-b.zip',
      requestPermission: vi.fn(),
    } as unknown as WritableFileHandle;

    const result = await matchPickedZips(sessions, [
      zipSource('renamed-walk.zip', renamedComplete),
      zipSource('picked-b.zip', partialImages, pickedHandle),
      zipSource('c.zip', wrongSizeAction),
      zipSource('foreign.zip', foreignZip),
      zipSource('no-action.zip', noActionZip),
      zipSource('damaged.zip', 'not a zip'),
    ]);

    expect(result.cancelled).toBe(false);
    expect(result.checked).toBe(6);
    expect(result.total).toBe(6);
    expect(result.unreadable).toBe(1);
    expect(result.matches.get('a')).toEqual({
      status: 'complete',
      identity: 'same',
      fileName: 'renamed-walk.zip',
      zipBytes: renamedComplete.byteLength,
      filesChecked: 3,
      filesFound: 3,
      writableHandle: null,
      source: expect.objectContaining({ name: 'renamed-walk.zip' }),
    });
    expect(result.matches.get('b')).toEqual({
      status: 'incomplete',
      identity: 'same',
      fileName: 'picked-b.zip',
      zipBytes: partialImages.byteLength,
      filesChecked: 5,
      filesFound: 3,
      missingImages: 2,
      missingOther: 0,
      allExistingSizesMatch: true,
      writableHandle: pickedHandle,
      source: expect.objectContaining({ name: 'picked-b.zip' }),
    });
    expect(result.matches.get('c')).toEqual({
      status: 'incomplete',
      identity: 'same',
      fileName: 'c.zip',
      zipBytes: wrongSizeAction.byteLength,
      filesChecked: 4,
      filesFound: 3,
      missingImages: 0,
      missingOther: 1,
      allExistingSizesMatch: false,
      writableHandle: null,
      source: expect.objectContaining({ name: 'c.zip' }),
    });
    expect(result.matches.has('d')).toBe(false);
    expect(result.matches.has('e')).toBe(false);
    expect([...result.comparedKeys].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(result.uncomparable.get('e')).toBe('no-first-action');
  });

  // Why this test matters: older recorder zips used frames/ instead of
  // images/, scenarioName instead of contextTag, or lacked session.json, and
  // re-zipped archives may wrap everything in a folder. Matching must neither
  // break nor produce a false complete match on older layouts.
  it('handles older recorder zip layouts without breaking or false-matching', async () => {
    const newSession = await makeSession('recording-new', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"old-vs-new"}',
      'images/frame-000001.jpg': 'frame-bytes',
    });
    const oldOpfsSession = await makeSession('recording-old', {
      'session.json': '{"scenarioName":"park"}',
      'actions/000001.json': '{"type":"legacy-frames"}',
      'frames/frame-000001.jpg': 'legacy-frame',
    });

    // Older writer wrote frames/ instead of images/ and scenarioName in session.json.
    const oldFramesLayoutZip = await makeZip({
      'session.json': '{"scenarioName":"park"}',
      'actions/000001.json': '{"type":"old-vs-new"}',
      'frames/frame-000001.jpg': 'frame-bytes',
      'refPoints/p1.json': '{"id":"p1"}',
    });
    // Matching legacy OPFS folder whose zip also uses frames/.
    const matchingOldFramesZip = await makeZip({
      'session.json': '{"scenarioName":"park"}',
      'actions/000001.json': '{"type":"legacy-frames"}',
      'frames/frame-000001.jpg': 'legacy-frame',
    });
    // Wrapped older archive (no root actions/000001.json) and actions.jsonl archive.
    const wrappedOldZip = await makeZip({
      'recording-2026-01-02_10-00-00utc/actions/000001.json':
        '{"type":"old-vs-new"}',
      'recording-2026-01-02_10-00-00utc/frames/frame-000001.jpg': 'frame-bytes',
    });
    const legacyJsonlZip = await makeZip({
      'actions.jsonl': '{"type":"old-vs-new"}\n',
    });

    const result = await matchPickedZips(
      [
        { key: 'new', openSession: () => Promise.resolve(newSession) },
        { key: 'old', openSession: () => Promise.resolve(oldOpfsSession) },
      ],
      [
        zipSource(
          'park-session-2026-02-06_03-52-13utc.zip',
          oldFramesLayoutZip
        ),
        zipSource(
          'park-recording-2026-01-27_14-30-11utc.zip',
          matchingOldFramesZip
        ),
        zipSource('wrapped.zip', wrappedOldZip),
        zipSource('very-old.zip', legacyJsonlZip),
      ]
    );

    expect(result.unreadable).toBe(0);
    // New images/ session matched against an older frames/ zip must NOT report
    // complete: images/frame-000001.jpg and session.json differ/are missing.
    expect(result.matches.get('new')).toMatchObject({
      status: 'incomplete',
      missingImages: 1,
      missingOther: 1,
    });
    // Legacy frames/ OPFS folder matched against its frames/ zip is complete.
    expect(result.matches.get('old')).toMatchObject({
      status: 'complete',
      filesChecked: 3,
      filesFound: 3,
    });
  });

  // Why this test matters: when both an incomplete copy and a complete copy of
  // the same recording exist in the picked folder, matching must keep the
  // complete one regardless of file order.
  it('keeps the complete match when multiple zips share a session identity', async () => {
    const session = await makeSession('recording-a', {
      'session.json': '{}',
      'actions/000001.json': '{"id":"dup"}',
      'images/frame-000001.jpg': 'pixels',
    });
    const partial = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"id":"dup"}',
    });
    const full = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"id":"dup"}',
      'images/frame-000001.jpg': 'pixels',
    });

    const forward = await matchPickedZips(
      [{ key: 'a', openSession: () => Promise.resolve(session) }],
      [zipSource('partial.zip', partial), zipSource('full.zip', full)]
    );
    const reverse = await matchPickedZips(
      [{ key: 'a', openSession: () => Promise.resolve(session) }],
      [zipSource('full.zip', full), zipSource('partial.zip', partial)]
    );

    expect(forward.matches.get('a')).toMatchObject({
      status: 'complete',
      fileName: 'full.zip',
    });
    expect(reverse.matches.get('a')).toMatchObject({
      status: 'complete',
      fileName: 'full.zip',
    });
  });

  // Why this test matters: with ~200 zips the user must see progress and be
  // able to cancel mid-scan while keeping matches already found.
  it('reports progress per zip and stops cleanly on cancel', async () => {
    const s1 = await makeSession('r1', {
      'session.json': '{}',
      'actions/000001.json': '{"n":1}',
    });
    const z1 = await makeZip({
      'session.json': '{}',
      'actions/000001.json': '{"n":1}',
    });
    const other = await makeZip({ 'actions/000001.json': '{"n":999}' });
    const zips = [
      zipSource('z1.zip', z1),
      ...Array.from({ length: 19 }, (_, i) => zipSource(`o-${i}.zip`, other)),
    ];
    const controller = new AbortController();
    const seen: Array<{ phase: string; checked: number; total: number }> = [];

    const result = await matchPickedZips(
      [{ key: 'r1', openSession: () => Promise.resolve(s1) }],
      zips,
      {
        signal: controller.signal,
        onProgress: (p) => {
          seen.push(p);
          if (p.phase === 'zips' && p.checked === 5) controller.abort();
        },
      }
    );

    const zipSeen = seen.filter((p) => p.phase === 'zips');
    expect(result.cancelled).toBe(true);
    expect(result.checked).toBe(5);
    expect(result.total).toBe(20);
    expect(zipSeen).toHaveLength(5);
    expect(zipSeen[0]).toMatchObject({ checked: 1, total: 20 });
    expect(zipSeen[4]).toMatchObject({ checked: 5, total: 20 });
    expect(result.matches.get('r1')?.status).toBe('complete');
  });

  // Why this test matters: writes through a picked directory on Android are
  // unreliable, so zips collected from showDirectoryPicker must never carry a
  // writableHandle, whereas zips from showOpenFilePicker({ multiple: true })
  // must preserve their file handles for the per-file Complete path.
  it('keeps directory-picked zips read-only and preserves handles from multi-file picks', async () => {
    const root = new MockOPFSDirectoryHandle('Download');
    root.setStoredContent('a.zip', 'zip-a');
    root.setStoredContent('notes.txt', 'ignore');
    const scenario = await sub(root, 'park');
    scenario.setStoredContent('b.ZIP', 'zip-b');

    const fromDir = await collectZipSourcesFromDirectory(root);
    expect(fromDir.map((z) => z.name).sort()).toEqual(['a.zip', 'b.ZIP']);
    expect(fromDir.every((z) => z.writableHandle === null)).toBe(true);

    const h1 = new MockOPFSFileHandle(
      'a.zip',
      root,
      'a.zip'
    ) as unknown as WritableFileHandle;
    const fromFiles = zipSourcesFromPickedFiles([h1]);
    expect(fromFiles).toHaveLength(1);
    expect(fromFiles[0]?.writableHandle).toBe(h1);
  });

  // Why this test matters: real phone zips are 10 to 100 MB; matching must
  // read only the central directory and actions/000001.json via ranged slices
  // without loading or inflating the image payloads into memory.
  it('reads only central directory and first action slices from a multi-megabyte zip', async () => {
    const bigImage = new Uint8Array(4 * 1024 * 1024);
    const zipBytes = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"big"}',
      'images/frame-000001.jpg': bigImage,
    });
    const session = await makeSession('recording-big', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"id":"big"}',
    });
    const imagesDir = await sub(session, 'images');
    imagesDir.setStoredContent('frame-000001.jpg', bigImage.slice().buffer);

    const backing = new File([zipBytes], 'big.zip');
    const origSlice = backing.slice.bind(backing);
    let bytesSliced = 0;
    vi.spyOn(backing, 'slice').mockImplementation((start, end, contentType) => {
      const s = start ?? 0;
      const e = end ?? backing.size;
      bytesSliced += Math.max(0, e - s);
      return origSlice(start, end, contentType);
    });

    const result = await matchPickedZips(
      [{ key: 'big', openSession: () => Promise.resolve(session) }],
      [
        {
          name: 'big.zip',
          getFile: () => Promise.resolve(backing),
          writableHandle: null,
        },
      ]
    );

    expect(result.matches.get('big')?.status).toBe('complete');
    expect(zipBytes.byteLength).toBeGreaterThan(4 * 1024 * 1024);
    expect(bytesSliced).toBeGreaterThan(0);
    // zip.js probes up to ~64 KiB at the archive tail for EOCD + central
    // directory, plus the small actions/000001.json entry; the 4 MiB image
    // payload must never be sliced or read.
    expect(bytesSliced).toBeLessThan(128 * 1024);
  });

  // Why this test matters: an OPFS folder read failure in listSessionFiles is
  // a problem with that browser copy (e.g. deleted by another tab mid-scan),
  // not a corrupt zip; it must neither inflate unreadable nor drop the zip for
  // other candidate sessions sharing the same index bucket prefix.
  it('isolates listSessionFiles OPFS failures without counting the zip unreadable', async () => {
    const sharedPrefix = `{"pad":"${'x'.repeat(260)}","id":`;
    const brokenFirst = `${sharedPrefix}"broken"}`;
    const goodFirst = `${sharedPrefix}"good__"}`;
    const goodSession = await makeSession('recording-good', {
      'session.json': '{}',
      'actions/000001.json': goodFirst,
    });
    const brokenSession = await makeSession('recording-broken', {
      'session.json': '{}',
      'actions/000001.json': brokenFirst,
    });
    // Simulate OPFS failing when walking the folder after first-action indexing.
    vi.spyOn(brokenSession, 'values').mockImplementation(async function* () {
      await Promise.resolve();
      throw new DOMException('gone', 'NotFoundError');
      yield* [];
    });

    const brokenZipBytes = await makeZip({
      'session.json': '{}',
      'actions/000001.json': brokenFirst,
    });
    const goodZipBytes = await makeZip({
      'session.json': '{}',
      'actions/000001.json': goodFirst,
    });

    const result = await matchPickedZips(
      [
        { key: 'broken', openSession: () => Promise.resolve(brokenSession) },
        { key: 'good', openSession: () => Promise.resolve(goodSession) },
      ],
      [
        zipSource('broken.zip', brokenZipBytes),
        zipSource('valid.zip', goodZipBytes),
      ]
    );

    expect(result.unreadable).toBe(0);
    expect(result.matches.has('broken')).toBe(false);
    expect(result.uncomparable.get('broken')).toBe('folder-unreadable');
    expect(result.matches.get('good')).toMatchObject({
      status: 'complete',
      fileName: 'valid.zip',
    });
  });

  // Why this test matters: a folder read that fails once (a busy OPFS) is
  // retried for the session's next zip. When the retry reads the folder,
  // the session was compared after all; leaving it marked
  // `folder-unreadable` would count it twice in the summary and keep it out
  // of the compared recordings whose matches a finished scan settles.
  it('restores a session to compared when a later folder read succeeds', async () => {
    const first = '{"type":"recording/startSession","s":"retry"}';
    const session = await makeSession('recording-retry', {
      'session.json': '{}',
      'actions/000001.json': first,
    });
    const realValues = session.values.bind(session);
    let reads = 0;
    vi.spyOn(session, 'values').mockImplementation(() => {
      reads += 1;
      if (reads === 1) {
        return (async function* () {
          await Promise.resolve();
          throw new DOMException('busy', 'NoModificationAllowedError');
          yield* [];
        })();
      }
      return realValues();
    });
    const zip = await makeZip({
      'session.json': '{}',
      'actions/000001.json': first,
    });

    const result = await matchPickedZips(
      [{ key: 'retry', openSession: () => Promise.resolve(session) }],
      [zipSource('one.zip', zip), zipSource('two.zip', zip)]
    );

    expect(result.matches.get('retry')).toMatchObject({ status: 'complete' });
    expect(result.comparedKeys.has('retry')).toBe(true);
    expect(result.uncomparable.has('retry')).toBe(false);
  });

  // Why this test matters: a complete zip skipped because the folder read
  // failed was never compared. If a later, incomplete zip of the same
  // recording read the folder and marked it compared, the finished scan
  // would report the incomplete zip as this scan's best and replace the
  // card's match with it, although a complete zip was picked.
  it('keeps a session uncompared when a complete zip was skipped and a later zip is incomplete', async () => {
    const first = '{"type":"recording/startSession","s":"skip"}';
    const session = await makeSession('recording-skip', {
      'session.json': '{}',
      'actions/000001.json': first,
      'actions/000002.json': '{"type":"gps/recordGpsEvent"}',
    });
    const realValues = session.values.bind(session);
    let reads = 0;
    vi.spyOn(session, 'values').mockImplementation(() => {
      reads += 1;
      if (reads === 1) {
        return (async function* () {
          await Promise.resolve();
          throw new DOMException('busy', 'NoModificationAllowedError');
          yield* [];
        })();
      }
      return realValues();
    });
    const complete = await makeZip({
      'session.json': '{}',
      'actions/000001.json': first,
      'actions/000002.json': '{"type":"gps/recordGpsEvent"}',
    });
    const partial = await makeZip({
      'session.json': '{}',
      'actions/000001.json': first,
    });

    const result = await matchPickedZips(
      [{ key: 'skip', openSession: () => Promise.resolve(session) }],
      [zipSource('complete.zip', complete), zipSource('partial.zip', partial)]
    );

    expect(result.matches.get('skip')).toMatchObject({
      status: 'incomplete',
      fileName: 'partial.zip',
    });
    expect(result.comparedKeys.has('skip')).toBe(false);
    expect(result.uncomparable.get('skip')).toBe('folder-unreadable');
  });

  // Why this test matters: a zip that lacks only the end marker counts as
  // complete, but a full zip is stronger evidence. When the full zip of a
  // recording was skipped (its folder read failed) and a later zip misses
  // only the end marker, this scan never saw its best match; counting the
  // session compared would settle the card to the end-marker-only match and
  // drop a full match an earlier scan found. It stays uncompared, so the
  // card keeps the full one.
  it('keeps a session uncompared when a full zip was skipped and a later zip misses only the end marker', async () => {
    const first = '{"type":"recording/startSession","s":"marker"}';
    const session = await makeSession('recording-marker', {
      'session.json': '{}',
      'actions/000001.json': first,
      'actions/000002.json': '{"type":"recording/endSession"}',
    });
    const realValues = session.values.bind(session);
    let reads = 0;
    vi.spyOn(session, 'values').mockImplementation(() => {
      reads += 1;
      if (reads === 1) {
        return (async function* () {
          await Promise.resolve();
          throw new DOMException('busy', 'NoModificationAllowedError');
          yield* [];
        })();
      }
      return realValues();
    });
    const full = await makeZip({
      'session.json': '{}',
      'actions/000001.json': first,
      'actions/000002.json': '{"type":"recording/endSession"}',
    });
    const markerOnly = await makeZip({
      'session.json': '{}',
      'actions/000001.json': first,
    });

    const result = await matchPickedZips(
      [{ key: 'marker', openSession: () => Promise.resolve(session) }],
      [zipSource('full.zip', full), zipSource('marker-only.zip', markerOnly)]
    );

    expect(result.matches.get('marker')).toMatchObject({
      status: 'complete',
      endMarkerOnly: true,
      fileName: 'marker-only.zip',
    });
    expect(result.comparedKeys.has('marker')).toBe(false);
    expect(result.uncomparable.get('marker')).toBe('folder-unreadable');
  });

  // Why this test matters: if the matcher's path walk ever drifted from the
  // real zip writer's path layout, every real phone zip would report missing
  // files; round-tripping through exportSessionHandleAsZip pins agreement.
  it('reports complete for a zip written by the real exportSessionHandleAsZip writer', async () => {
    const session = await makeSession('recording-real-writer', {
      'session.json': '{"contextTag":"park","version":1}',
      'actions/000001.json': '{"type":"recording/startSession"}',
      'actions/000002.json': '{"type":"gps/recordGpsEvent"}',
      'images/frame-000001.jpg': 'jpeg-bytes-1',
      'images/frame-000002.jpg': 'jpeg-bytes-2',
    });

    const exported = await exportSessionHandleAsZip(session, {
      contributors: [
        {
          subdir: 'refPoints',
          async contribute(addFile) {
            await addFile('point-a.json', new Blob(['{"id":"a"}']));
            return 1;
          },
        },
      ],
    });
    const zipBytes = new Uint8Array(await exported.blob.arrayBuffer());

    const result = await matchPickedZips(
      [{ key: 'real', openSession: () => Promise.resolve(session) }],
      [zipSource('real-export.zip', zipBytes)]
    );

    expect(result.unreadable).toBe(0);
    expect(result.matches.get('real')).toEqual({
      status: 'complete',
      identity: 'same',
      fileName: 'real-export.zip',
      zipBytes: zipBytes.byteLength,
      filesChecked: 5,
      filesFound: 5,
      writableHandle: null,
      source: expect.objectContaining({ name: 'real-export.zip' }),
    });
  });

  // Why this test matters: if two browser copies share byte-equal first
  // actions, a picked zip cannot be tied unambiguously to one of them; both
  // must be marked uncomparable ('ambiguous') and never matched or freed.
  it('treats sessions with byte-equal first actions as ambiguous and uncomparable', async () => {
    const sharedFirst = '{"type":"recording/startSession","same":true}';
    const s1 = await makeSession('recording-dup-1', {
      'session.json': '{}',
      'actions/000001.json': sharedFirst,
      'images/frame-000001.jpg': 'img-1',
    });
    const s2 = await makeSession('recording-dup-2', {
      'session.json': '{}',
      'actions/000001.json': sharedFirst,
      'images/frame-000001.jpg': 'img-1',
    });
    const zipBytes = await makeZip({
      'session.json': '{}',
      'actions/000001.json': sharedFirst,
      'images/frame-000001.jpg': 'img-1',
    });

    const result = await matchPickedZips(
      [
        { key: 'dup-1', openSession: () => Promise.resolve(s1) },
        { key: 'dup-2', openSession: () => Promise.resolve(s2) },
      ],
      [zipSource('dup.zip', zipBytes)]
    );

    expect(result.matches.size).toBe(0);
    expect(result.comparedKeys.size).toBe(0);
    expect(result.uncomparable.get('dup-1')).toBe('ambiguous');
    expect(result.uncomparable.get('dup-2')).toBe('ambiguous');
  });

  // Why this test matters: reading ~200 OPFS sessions of hundreds of files
  // each can take tens of seconds on a phone; progress must advance during
  // session indexing and while reading session files so the sheet never looks
  // stalled.
  it('reports progress while indexing sessions and while reading session files', async () => {
    const files: Record<string, string> = {
      'session.json': '{}',
      'actions/000001.json': '{"id":"many-files"}',
    };
    for (let i = 1; i <= 30; i += 1) {
      files[`images/frame-${String(i).padStart(6, '0')}.jpg`] = `img-${i}`;
    }
    const s1 = await makeSession('recording-many', files);
    const s2 = await makeSession('recording-other', {
      'session.json': '{}',
      'actions/000001.json': '{"id":"other"}',
    });
    const z1 = await makeZip(files);

    const events: Array<{
      phase?: string;
      checked: number;
      total: number;
      sessionFilesRead?: number;
    }> = [];
    await matchPickedZips(
      [
        { key: 'many', openSession: () => Promise.resolve(s1) },
        { key: 'other', openSession: () => Promise.resolve(s2) },
      ],
      [zipSource('z1.zip', z1)],
      { onProgress: (p) => events.push(p) }
    );

    const indexing = events.filter((e) => e.phase === 'indexing');
    expect(indexing.map((e) => [e.checked, e.total])).toEqual([
      [1, 2],
      [2, 2],
    ]);
    const zipEvents = events.filter((e) => e.phase === 'zips');
    expect(zipEvents.length).toBeGreaterThanOrEqual(2);
    expect(
      zipEvents.some((e) => (e.sessionFilesRead ?? 0) >= 25 && e.checked === 0)
    ).toBe(true);
    expect(zipEvents.at(-1)).toMatchObject({
      phase: 'zips',
      checked: 1,
      total: 1,
      sessionFilesRead: 32,
    });
  });

  // Why this test matters: the periodic zip sync often runs just before Stop
  // writes the bare recording/endSession marker, leaving a zip that holds the
  // entire recording minus that one dataless final action; only that exact
  // case may count as complete, never an extra key, non-final marker, or
  // second missing file.
  it('treats a zip missing only the bare highest-numbered endSession marker as complete, and rejects all near-misses', async () => {
    const okSession = await makeSession('recording-end-ok', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":1}',
      'actions/000002.json': '{"type":"recording/endSession"}',
      'images/frame-000001.jpg': 'img-1',
    });
    const okZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":1}',
      'images/frame-000001.jpg': 'img-1',
    });

    const extraKeySession = await makeSession('recording-end-extra', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":2}',
      'actions/000002.json': '{"type":"recording/endSession","extra":true}',
    });
    const extraKeyZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":2}',
    });

    const nonFinalSession = await makeSession('recording-end-nonfinal', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":3}',
      'actions/000002.json': '{"type":"recording/endSession"}',
      'actions/000003.json': '{"type":"gps/recordGpsEvent"}',
    });
    const nonFinalZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":3}',
      'actions/000003.json': '{"type":"gps/recordGpsEvent"}',
    });

    const twoMissingSession = await makeSession('recording-end-two', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":4}',
      'actions/000002.json': '{"type":"recording/endSession"}',
      'images/frame-000001.jpg': 'img-4',
    });
    const twoMissingZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":4}',
    });

    const result = await matchPickedZips(
      [
        { key: 'ok', openSession: () => Promise.resolve(okSession) },
        { key: 'extra', openSession: () => Promise.resolve(extraKeySession) },
        {
          key: 'nonfinal',
          openSession: () => Promise.resolve(nonFinalSession),
        },
        { key: 'two', openSession: () => Promise.resolve(twoMissingSession) },
      ],
      [
        zipSource('ok.zip', okZip),
        zipSource('extra.zip', extraKeyZip),
        zipSource('nonfinal.zip', nonFinalZip),
        zipSource('two.zip', twoMissingZip),
      ]
    );

    expect(result.matches.get('ok')).toEqual({
      status: 'complete',
      identity: 'same',
      endMarkerOnly: true,
      fileName: 'ok.zip',
      zipBytes: okZip.byteLength,
      filesChecked: 4,
      filesFound: 3,
      writableHandle: null,
      source: expect.objectContaining({ name: 'ok.zip' }),
    });
    expect(result.matches.get('extra')?.status).toBe('incomplete');
    expect(result.matches.get('nonfinal')?.status).toBe('incomplete');
    expect(result.matches.get('two')?.status).toBe('incomplete');
  });
  // Why this test matters: "misses only the end marker" must mean the zip
  // lacks that entry. A zip holding the last action with other bytes is not
  // that zip, and counting it complete would free the browser copy while the
  // zip keeps a different last action.
  it('does not count a zip complete when it holds the last action with different bytes', async () => {
    const session = await makeSession('recording-end-differs', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":5}',
      'actions/000002.json': '{"type":"recording/endSession"}',
    });
    const zip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":5}',
      'actions/000002.json': '{"type":"gps/recordGpsEvent","lat":50}',
    });

    const result = await matchPickedZips(
      [{ key: 'differs', openSession: () => Promise.resolve(session) }],
      [zipSource('differs.zip', zip)]
    );

    expect(result.matches.get('differs')?.status).toBe('incomplete');
  });

  // Why this test matters: the end-marker exception applies only when the
  // missing path itself is the highest-numbered action. If an earlier action
  // (000002) is missing while the highest action (000003) is a bare end marker
  // already present in the zip, the zip misses a recorded action and must
  // stay incomplete. The missing action is a bare end marker itself, so only
  // the check that it is the highest action keeps the zip incomplete.
  it('does not count a zip complete when an earlier action is missing while the highest action is a bare end marker', async () => {
    const session = await makeSession('recording-missing-earlier', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":6}',
      'actions/000002.json': '{"type":"recording/endSession"}',
      'actions/000003.json': '{"type":"recording/endSession"}',
    });
    const zip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":6}',
      'actions/000003.json': '{"type":"recording/endSession"}',
    });

    const result = await matchPickedZips(
      [{ key: 'earlier', openSession: () => Promise.resolve(session) }],
      [zipSource('earlier.zip', zip)]
    );

    expect(result.matches.get('earlier')?.status).toBe('incomplete');
  });

  // Why this test matters: the space estimator chooses between the ~2x append
  // figure and the ~3x rebuild figure based on whether every existing entry in
  // the matched zip kept its size.
  it('sets allExistingSizesMatch true when only entries are missing and false on a size mismatch', async () => {
    const missingSession = await makeSession('recording-space-append', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":7}',
      'actions/000002.json': '{"type":"gps/recordGpsEvent","lat":50}',
    });
    const missingZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":7}',
    });

    const mismatchSession = await makeSession('recording-space-rebuild', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":8}',
      'actions/000002.json': '{"type":"gps/recordGpsEvent","lat":50}',
    });
    const mismatchZip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":8}',
      'actions/000002.json': 'shorter',
    });

    const result = await matchPickedZips(
      [
        { key: 'append', openSession: () => Promise.resolve(missingSession) },
        { key: 'rebuild', openSession: () => Promise.resolve(mismatchSession) },
      ],
      [
        zipSource('append.zip', missingZip),
        zipSource('rebuild.zip', mismatchZip),
      ]
    );

    expect(result.matches.get('append')).toMatchObject({
      status: 'incomplete',
      allExistingSizesMatch: true,
    });
    expect(result.matches.get('rebuild')).toMatchObject({
      status: 'incomplete',
      allExistingSizesMatch: false,
    });
  });

  // Why this test matters: when two action filenames share the same numeric
  // value (e.g. 000002.json and 0000002.json), scanning actions/ in directory
  // order can inspect a different file than the missing path itself; the
  // end-marker check must read the exact missing path's content.
  it('checks the content of the missing path itself when two action names share the highest number', async () => {
    const session = await makeSession('recording-same-num', {
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":9}',
      'actions/0000002.json': '{"type":"gps/recordGpsEvent","lat":50}',
      'actions/000002.json': '{"type":"recording/endSession"}',
    });
    const actionsDir = await session.getDirectoryHandle('actions');
    const origEntries = actionsDir.entries.bind(actionsDir);
    vi.spyOn(actionsDir, 'entries').mockImplementation(async function* () {
      const all: [string, FileSystemHandle][] = [];
      for await (const pair of origEntries()) all.push(pair);
      // Real filesystems do not guarantee identical iteration order across calls.
      all.reverse();
      for (const pair of all) yield pair;
    });
    const zip = await makeZip({
      'session.json': '{"contextTag":"park"}',
      'actions/000001.json': '{"type":"recording/startSession","s":9}',
      'actions/000002.json': '{"type":"recording/endSession"}',
    });

    const result = await matchPickedZips(
      [{ key: 'same-num', openSession: () => Promise.resolve(session) }],
      [zipSource('same-num.zip', zip)]
    );

    expect(result.matches.get('same-num')?.status).toBe('incomplete');
  });
});

describe('matchPickedZips cancel', () => {
  /** The run's result, or 'hung' when it has not settled within 1 s. */
  const settledOrHung = <T>(run: Promise<T>) =>
    Promise.race([
      run,
      new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 1000)),
    ]);

  // Why this test matters: an OPFS open that never answers must not keep a
  // cancelled scan running; the sheet keeps "Free" disabled while it runs.
  it('settles at once when cancelled while a session open never answers', async () => {
    const controller = new AbortController();
    const openSession = vi.fn(() => new Promise<never>(() => {}));
    const run = matchPickedZips(
      [{ key: 'stuck', openSession }],
      [zipSource('a.zip', await makeZip({ 'actions/000001.json': '{}' }))],
      { signal: controller.signal }
    );
    await vi.waitFor(() => expect(openSession).toHaveBeenCalled());

    controller.abort();

    expect(await settledOrHung(run)).toMatchObject({
      cancelled: true,
      checked: 0,
    });
  });

  // Why this test matters: a picked zip whose read never answers (a cloud
  // file, a removed card) must not keep a cancelled scan running either, and
  // a result that comes after Cancel must change no card.
  it('settles at once when cancelled while a zip read never answers', async () => {
    const session = await makeSession('recording-s', {
      'actions/000001.json': '{"id":"s"}',
    });
    const controller = new AbortController();
    const onMatch = vi.fn();
    const getFile = vi.fn(() => new Promise<File>(() => {}));
    const run = matchPickedZips(
      [{ key: 's', openSession: () => Promise.resolve(session) }],
      [{ name: 'stuck.zip', getFile, writableHandle: null }],
      { signal: controller.signal, onMatch }
    );
    await vi.waitFor(() => expect(getFile).toHaveBeenCalled());

    controller.abort();

    expect(await settledOrHung(run)).toMatchObject({
      cancelled: true,
      checked: 0,
    });
    expect(onMatch).not.toHaveBeenCalled();
  });

  // Why this test matters: a zip read that answers after Cancel is a late
  // result; reporting it would change a card after the scan was settled.
  it('drops a match whose zip read answers after Cancel', async () => {
    const files = { 'actions/000001.json': '{"id":"late"}' };
    const session = await makeSession('recording-late', files);
    const bytes = await makeZip(files);
    const controller = new AbortController();
    const onMatch = vi.fn();
    let answer = (_file: File): void => undefined;
    const getFile = vi.fn(
      () =>
        new Promise<File>((resolve) => {
          answer = resolve;
        })
    );
    const run = matchPickedZips(
      [{ key: 'late', openSession: () => Promise.resolve(session) }],
      [{ name: 'late.zip', getFile, writableHandle: null }],
      { signal: controller.signal, onMatch }
    );
    await vi.waitFor(() => expect(getFile).toHaveBeenCalled());

    controller.abort();
    const result = await settledOrHung(run);
    expect(result).toMatchObject({ cancelled: true });
    answer(new File([bytes], 'late.zip'));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onMatch).not.toHaveBeenCalled();
    // The result the caller holds does not take the late match either.
    expect(result !== 'hung' && result.matches.size).toBe(0);
  });
});
