import { describe, expect, it } from 'vitest';
import { MockOPFSDirectoryHandle } from '../test-utils/browser-mocks';
import {
  buildOrphanSessionMetadata,
  recordedFixes,
  recordingStartOf,
  type RecordingTagEvidence,
} from './orphan-session-metadata';

const T0 = Date.UTC(2026, 8, 28, 10, 0, 0);
const ENV = { userAgent: 'test-agent', pageUrl: undefined };

function gpsAction(latitude: number, longitude: number): string {
  return JSON.stringify({
    type: 'gpsData/recordGpsEvent',
    payload: { rawGpsPoint: { latitude, longitude } },
  });
}

async function folderWith(
  actions: Record<string, string>,
  sessionJson?: string
): Promise<MockOPFSDirectoryHandle> {
  const folder = new MockOPFSDirectoryHandle(
    'recording-2026-09-28_10-00-00utc'
  );
  const dir = (await folder.getDirectoryHandle('actions', {
    create: true,
  })) as MockOPFSDirectoryHandle;
  for (const [name, text] of Object.entries(actions)) {
    dir.setStoredContent(name, text);
  }
  if (sessionJson !== undefined) {
    folder.setStoredContent('session.json', sessionJson);
  }
  return folder;
}

describe('recordingStartOf', () => {
  // Why this test matters: both apps decide from the name alone which
  // folders are recordings; a name they did not write must never be
  // listed, and a collision suffix must not hide a recording.
  it('reads the start of a recording name and refuses any other name', () => {
    expect(recordingStartOf('recording-2026-09-28_10-00-00utc')).toBe(T0);
    expect(recordingStartOf('recording-2026-09-28_10-00-00utc-2')).toBe(T0);
    expect(recordingStartOf('recording-2026-02-30_10-00-00utc')).toBeNull();
    expect(recordingStartOf('refPoints')).toBeNull();
  });
});

describe('buildOrphanSessionMetadata', () => {
  // Why this test matters: a killed recording has no session.json, and the
  // loaders need one; the rebuilt record must carry the folder's own GPS
  // coverage, the caller's tag and image count, and survive a truncated
  // last write instead of failing the whole rebuild.
  it('builds the record from the folder, skipping a truncated action', async () => {
    const folder = await folderWith({
      '000001.json': gpsAction(47.5, 8.7),
      '000002.json': '{"type":"gpsData/recordGpsEvent","payl',
      '000003.json': JSON.stringify({ type: 'tourViewing/lock' }),
    });
    const seen: RecordingTagEvidence[] = [];
    const record = await buildOrphanSessionMetadata(
      folder,
      T0,
      ENV,
      (evidence) => {
        seen.push(evidence);
        return 'my-tag';
      },
      12
    );
    expect(record.contextTag).toBe('my-tag');
    expect(record.startedAt).toBe(new Date(T0).toISOString());
    expect(Date.parse(record.endedAt)).toBeGreaterThanOrEqual(T0);
    expect(record.frameCount).toBe(12);
    expect(record.actionCount).toBe(1);
    expect(seen).toHaveLength(1);
    expect([...(seen[0]?.actionTypes ?? [])].sort()).toEqual([
      'gpsData/recordGpsEvent',
      'tourViewing/lock',
    ]);
    expect(seen[0]?.earlierTag).toBeUndefined();
  });

  // Why this test matters: an earlier save already decided the tag; the
  // rebuild must hand it to the caller rather than guess again.
  it('hands an earlier session.json tag to the caller, and works without actions', async () => {
    const folder = new MockOPFSDirectoryHandle('r');
    folder.setStoredContent('session.json', '{"contextTag":"walk"}');
    let earlier: unknown;
    const record = await buildOrphanSessionMetadata(folder, T0, ENV, (e) => {
      earlier = e.earlierTag;
      return String(e.earlierTag);
    });
    expect(earlier).toBe('walk');
    expect(record.contextTag).toBe('walk');
    expect(record.endedAt).toBe(new Date(T0).toISOString());
    expect(record.frameCount).toBe(0);
  });
});

describe('recordedFixes', () => {
  // Why this test matters: the session record's coverage comes only from
  // these fixes; a fix without coordinates must be skipped alone and a
  // source stamp must survive, or code votes would count as walked ground.
  it('keeps finite fixes with their source stamp', () => {
    expect(
      recordedFixes({
        type: 'gpsData/recordGpsEvent',
        payload: { rawGpsPoint: { latitude: 1, longitude: 2, source: 7 } },
      })
    ).toEqual([{ latitude: 1, longitude: 2, source: 'unknown' }]);
    expect(
      recordedFixes({
        type: 'gpsData/recordGpsEvent',
        payload: { rawGpsPoint: { latitude: 'x', longitude: 2 } },
      })
    ).toEqual([]);
  });
});
