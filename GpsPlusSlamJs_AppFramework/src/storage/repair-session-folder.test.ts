import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from '../test-utils/browser-mocks';
import { earlierTagOr, repairSessionFolder } from './repair-session-folder';

const NAME = 'recording-2026-09-28_10-00-00utc';
const T0 = Date.UTC(2026, 8, 28, 10, 0, 0);
const ENV = { userAgent: 'test-agent', pageUrl: undefined };
const GPS =
  '{"type":"gpsData/recordGpsEvent","payload":{"latitude":1,"longitude":2,"timestamp":1790000000000}}';

async function sub(
  folder: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await folder.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

/** A killed recording: two actions with content, one empty action, one
 *  frame with content and one empty frame. */
async function killedFolder(name = NAME): Promise<MockOPFSDirectoryHandle> {
  const folder = new MockOPFSDirectoryHandle(name);
  const actions = await sub(folder, 'actions');
  actions.setStoredContent('000001.json', GPS);
  actions.setStoredContent('000002.json', GPS);
  actions.setStoredContent('000003.json', '');
  const images = await sub(folder, 'images');
  images.setStoredContent('000001.jpg', 'jpeg');
  images.setStoredContent('000002.jpg', '');
  return folder;
}

async function names(folder: FileSystemDirectoryHandle): Promise<string[]> {
  const out: string[] = [];
  for await (const name of folder.keys()) out.push(name);
  return out.sort();
}

function metaOf(folder: MockOPFSDirectoryHandle) {
  return JSON.parse(
    folder.getStoredContentAsString('session.json') ?? 'null'
  ) as {
    contextTag: string;
    startedAt: string;
    frameCount: number;
  } | null;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('repairSessionFolder', () => {
  // Why this test matters: a zip without session.json is refused by the
  // Tour Viewer, and the empty files a killed tab left would ride into the
  // zip as broken entries. The repair drops them and rebuilds the file from
  // the name's start time, the frames left and the tag rule.
  it('drops the empty files and rebuilds a missing session.json', async () => {
    const folder = await killedFolder();
    folder.setStoredContent('session.json', '');
    await repairSessionFolder(folder, {
      sessionName: NAME,
      environment: ENV,
      chooseTag: earlierTagOr('park'),
      rebuild: 'when-missing',
    });
    expect(await names(await folder.getDirectoryHandle('actions'))).toEqual([
      '000001.json',
      '000002.json',
    ]);
    expect(await names(await folder.getDirectoryHandle('images'))).toEqual([
      '000001.jpg',
    ]);
    expect(metaOf(folder)).toMatchObject({
      contextTag: 'park',
      startedAt: new Date(T0).toISOString(),
      frameCount: 1,
    });
  });

  // Why this test matters: the two apps differ on a session.json with
  // content. The Recorder's Stop wrote it and it must survive; a Tour
  // Viewer orphan's is from an earlier save and must be rebuilt, keeping
  // that save's tag.
  it('keeps or rebuilds an existing session.json as the caller says', async () => {
    const earlier = '{"contextTag":"walk","frameCount":99}';
    const repaired = async (rebuild: 'when-missing' | 'always') => {
      const folder = await killedFolder();
      folder.setStoredContent('session.json', earlier);
      await repairSessionFolder(folder, {
        sessionName: NAME,
        environment: ENV,
        chooseTag: earlierTagOr('park'),
        rebuild,
      });
      return folder;
    };
    const kept = await repaired('when-missing');
    expect(kept.getStoredContentAsString('session.json')).toBe(earlier);
    expect(metaOf(await repaired('always'))).toMatchObject({
      contextTag: 'walk',
      frameCount: 1,
    });
  });

  // Why this test matters: without a start time in the name there is no
  // honest session.json to write; the folder must stay without one (the
  // Recorder's release then refuses it) rather than get a made-up start.
  it('writes no session.json for a name without a start time', async () => {
    const folder = await killedFolder('recording-1000');
    await repairSessionFolder(folder, {
      sessionName: 'recording-1000',
      environment: ENV,
      chooseTag: earlierTagOr('park'),
      rebuild: 'always',
    });
    expect(await names(folder)).toEqual(['actions', 'images']);
  });

  // Why this test matters: a refused write leaves an empty session.json
  // behind, which a later zip would carry as a broken file. The repair
  // drops it and still rejects, so the caller can say the save failed.
  it('rejects a refused write without leaving an empty session.json', async () => {
    const folder = await killedFolder();
    vi.spyOn(MockOPFSFileHandle.prototype, 'createWritable').mockRejectedValue(
      new Error('QuotaExceededError')
    );
    await expect(
      repairSessionFolder(folder, {
        sessionName: NAME,
        environment: ENV,
        chooseTag: earlierTagOr('park'),
        rebuild: 'when-missing',
      })
    ).rejects.toThrow('QuotaExceededError');
    expect(await names(folder)).toEqual(['actions', 'images']);
  });

  // Why this test matters: the Recorder's tag rule; an empty or non-string
  // earlier tag must not become the recording's tag.
  it('keeps an earlier tag, else the fallback', () => {
    const rule = earlierTagOr('park');
    expect(rule({ earlierTag: 'walk', actionTypes: new Set() })).toBe('walk');
    expect(rule({ earlierTag: '', actionTypes: new Set() })).toBe('park');
    expect(rule({ earlierTag: 3, actionTypes: new Set() })).toBe('park');
  });
});
