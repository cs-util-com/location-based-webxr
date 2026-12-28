/**
 * Property test over fake OPFS sessions and fake picked zips: for random sets
 * of sessions and picked zips (complete, missing-end-marker with bare-end /
 * extra-keys / non-final-end / gps, missing-end-marker-and-image, missing
 * files, wrong file sizes, another session's, older layout, unreadable,
 * without actions/000001.json), a browser copy is released ONLY when its
 * matched zip holds every file of that session with equal uncompressed size
 * (or misses only the bare highest-numbered recording/endSession marker) AND
 * the scan finished (a cancelled one frees nothing).
 */

import { describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import fc from 'fast-check';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import {
  MockOPFSDirectoryHandle,
  MockOPFSFileHandle,
} from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import { recordingCounterReducer } from '../state/recording-counter';
import { unfinishedSheetReducer } from '../state/unfinished-sheet-slice';
import { createPendingExportStore } from '../storage/pending-exports';
import { createUnfinishedSheetActions } from './unfinished-sheet-actions';
import {
  loadUnfinished,
  releaseUnfinished,
  type UnfinishedDeps,
} from './unfinished-recordings';

type ZipVariant =
  | 'complete'
  | 'missing-end-marker'
  | 'missing-end-marker-and-image'
  | 'missing-image'
  | 'missing-action'
  | 'wrong-size'
  | 'other-session'
  | 'older-layout'
  | 'unreadable'
  | 'no-first-action';

type EndActionKind = 'bare-end' | 'extra-keys' | 'non-final-end' | 'gps';

interface SessionSpec {
  readonly hasFirstAction: boolean;
  readonly hasMetadata: boolean;
  readonly extraImages: number;
  readonly endActionKind: EndActionKind;
  readonly zipVariants: readonly ZipVariant[];
}

const variantArb: fc.Arbitrary<ZipVariant> = fc.constantFrom(
  'complete',
  'missing-end-marker',
  'missing-end-marker-and-image',
  'missing-image',
  'missing-action',
  'wrong-size',
  'other-session',
  'older-layout',
  'unreadable',
  'no-first-action'
);

const endActionKindArb: fc.Arbitrary<EndActionKind> = fc.constantFrom(
  'bare-end',
  'extra-keys',
  'non-final-end',
  'gps'
);

const sessionSpecArb: fc.Arbitrary<SessionSpec> = fc.record({
  hasFirstAction: fc.boolean(),
  hasMetadata: fc.boolean(),
  extraImages: fc.integer({ min: 1, max: 3 }),
  endActionKind: endActionKindArb,
  zipVariants: fc.array(variantArb, { minLength: 0, maxLength: 3 }),
});

async function sub(
  parent: MockOPFSDirectoryHandle,
  name: string
): Promise<MockOPFSDirectoryHandle> {
  return (await parent.getDirectoryHandle(name, {
    create: true,
  })) as MockOPFSDirectoryHandle;
}

async function makeZip(
  entries: Record<string, string>
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (const [path, text] of Object.entries(entries)) {
    await writer.add(path, new TextReader(text));
  }
  const blob = await writer.close();
  return new Uint8Array(await blob.arrayBuffer());
}

function without(
  entries: Record<string, string>,
  ...paths: string[]
): Record<string, string> {
  const out = { ...entries };
  for (const path of paths) delete out[path];
  return out;
}

/** The zip entries each variant holds, built from the session's files. */
const VARIANT_ENTRIES: Record<
  Exclude<ZipVariant, 'unreadable'>,
  (files: Record<string, string>, sessionId: string) => Record<string, string>
> = {
  complete: (files) => files,
  'no-first-action': (files) => without(files, 'actions/000001.json'),
  'other-session': (files, sessionId) => ({
    ...files,
    'actions/000001.json': `{"session":"foreign-${sessionId}"}`,
  }),
  // Older zip writer stored frames/ instead of images/.
  'older-layout': (files) =>
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [
        path.replace(/^images\//, 'frames/'),
        text,
      ])
    ),
  'missing-end-marker': (files) => without(files, 'actions/000003.json'),
  'missing-end-marker-and-image': (files) =>
    without(files, 'actions/000003.json', 'images/frame-000001.jpg'),
  'missing-image': (files) => without(files, 'images/frame-000001.jpg'),
  'missing-action': (files) => without(files, 'actions/000002.json'),
  // Same path, different uncompressed byte length.
  'wrong-size': (files) => ({
    ...files,
    'images/frame-000001.jpg': `${files['images/frame-000001.jpg'] ?? ''}-extra`,
  }),
};

async function buildZipForVariant(
  variant: ZipVariant,
  sessionFiles: Record<string, string>,
  sessionId: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (variant === 'unreadable') {
    return new TextEncoder().encode('PK corrupt');
  }
  return makeZip(VARIANT_ENTRIES[variant](sessionFiles, sessionId));
}

async function seedSession(
  scenario: MockOPFSDirectoryHandle,
  spec: SessionSpec,
  index: number
): Promise<{
  session: MockOPFSDirectoryHandle;
  sessionName: string;
  files: Record<string, string>;
}> {
  const sessionName = `recording-2026-01-02_10-00-${String(index).padStart(2, '0')}utc`;
  const session = await sub(scenario, sessionName);
  const files: Record<string, string> = {};

  if (spec.hasMetadata) {
    files['session.json'] = `{"contextTag":"park","i":${index}}`;
    session.setStoredContent('session.json', files['session.json']);
  }
  const actionsDir = await sub(session, 'actions');
  if (spec.hasFirstAction) {
    files['actions/000001.json'] = `{"type":"start","session":${index}}`;
    actionsDir.setStoredContent('000001.json', files['actions/000001.json']);
  }
  files['actions/000002.json'] = `{"type":"gps","session":${index}}`;
  actionsDir.setStoredContent('000002.json', files['actions/000002.json']);
  if (spec.endActionKind === 'bare-end') {
    files['actions/000003.json'] = '{"type":"recording/endSession"}';
    actionsDir.setStoredContent('000003.json', files['actions/000003.json']);
  } else if (spec.endActionKind === 'extra-keys') {
    files['actions/000003.json'] =
      '{"type":"recording/endSession","extra":true}';
    actionsDir.setStoredContent('000003.json', files['actions/000003.json']);
  } else if (spec.endActionKind === 'non-final-end') {
    files['actions/000003.json'] = '{"type":"recording/endSession"}';
    actionsDir.setStoredContent('000003.json', files['actions/000003.json']);
    files['actions/000004.json'] = `{"type":"gps-after","session":${index}}`;
    actionsDir.setStoredContent('000004.json', files['actions/000004.json']);
  } else {
    files['actions/000003.json'] = `{"type":"gps-last","session":${index}}`;
    actionsDir.setStoredContent('000003.json', files['actions/000003.json']);
  }

  const imagesDir = await sub(session, 'images');
  for (let img = 1; img <= spec.extraImages; img += 1) {
    const fileName = `frame-${String(img).padStart(6, '0')}.jpg`;
    const content = `img-${index}-${img}`;
    files[`images/${fileName}`] = content;
    imagesDir.setStoredContent(fileName, content);
  }
  return { session, sessionName, files };
}

function releaseDeps(appDir: MockOPFSDirectoryHandle): UnfinishedDeps {
  return {
    appDir: () => Promise.resolve(appDir),
    list: createPendingExportStore(() => Promise.resolve(appDir)),
    locks: {
      query: () => Promise.resolve({ held: [], pending: [] }),
      request: vi.fn(),
    },
    ownLockKeys: () => new Set(),
    handles: {
      remember: () => Promise.resolve(),
      recall: () => Promise.resolve(null),
      forget: () => Promise.resolve(),
    },
    isCurrentSession: () => false,
    resetSessionHandles: () => {},
    isRecordingActive: () => false,
  };
}

/** Whether `spec`'s picked zips include one the matcher must report complete. */
function expectsCompleteMatch(spec: SessionSpec): boolean {
  const endMarkerComplete =
    spec.endActionKind === 'bare-end' &&
    spec.zipVariants.includes('missing-end-marker');
  return (
    spec.hasFirstAction &&
    (spec.zipVariants.includes('complete') || endMarkerComplete)
  );
}

/** Put `spec`'s picked zips of session `i` into `pickedFolder`. */
async function pickZips(
  pickedFolder: MockOPFSDirectoryHandle,
  spec: SessionSpec,
  files: Record<string, string>,
  i: number
): Promise<void> {
  for (let z = 0; z < spec.zipVariants.length; z += 1) {
    const variant = spec.zipVariants[z]!;
    const bytes = await buildZipForVariant(variant, files, `${i}-${z}`);
    pickedFolder.setStoredContent(
      `zip-${i}-${z}-${variant}.zip`,
      bytes.slice().buffer
    );
  }
}

/** Runs `scan`, cancelling it while it reads the last picked zip, after
 *  it may have matched the others. */
async function cancelAtLastZip(
  zipCount: number,
  cancel: () => void,
  scan: () => Promise<void>
): Promise<void> {
  const read = MockOPFSFileHandle.prototype.getFile;
  let zipsRead = 0;
  const spy = vi
    .spyOn(MockOPFSFileHandle.prototype, 'getFile')
    .mockImplementation(function (
      this: InstanceType<typeof MockOPFSFileHandle>
    ) {
      if (this.name.endsWith('.zip')) {
        zipsRead += 1;
        if (zipsRead === zipCount) cancel();
      }
      return read.call(this);
    });
  try {
    await scan();
  } finally {
    spy.mockRestore();
  }
}

function sorted(keys: Iterable<string> | undefined): string[] {
  return [...(keys ?? [])].sort();
}

async function checkScenario(
  specs: readonly SessionSpec[],
  scanFinishes: boolean
): Promise<void> {
  const appDir = new MockOPFSDirectoryHandle('gps-plus-slam');
  const scenario = await sub(await sub(appDir, 'scenarios'), 'park');
  const deps = releaseDeps(appDir);

  const pickedFolder = new MockOPFSDirectoryHandle('PickedZips');
  const sessionHandles = new Map<string, MockOPFSDirectoryHandle>();
  const expectedComplete = new Set<string>();
  const expectedReleasable = new Set<string>();

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i]!;
    const { session, sessionName, files } = await seedSession(
      scenario,
      spec,
      i
    );
    const key = `scenarios/park/${sessionName}`;
    sessionHandles.set(key, session);

    await pickZips(pickedFolder, spec, files, i);
    if (expectsCompleteMatch(spec)) {
      expectedComplete.add(key);
      if (spec.hasMetadata && scanFinishes) expectedReleasable.add(key);
    }
  }

  const store = configureStore({
    reducer: {
      unfinishedSheet: unfinishedSheetReducer,
      recordingCounter: recordingCounterReducer,
    },
  });
  const actions = createUnfinishedSheetActions({
    getStore: () => store,
    load: () => loadUnfinished(deps),
    release: (ref, proof) => releaseUnfinished(ref, proof, deps),
    complete: vi.fn(() => Promise.resolve({ kind: 'cancelled' as const })),
    openRecording: (ref) => {
      const session = sessionHandles.get(
        `scenarios/${ref.scenarioName}/${ref.sessionName}`
      );
      return Promise.resolve(session ? { session, scenario } : null);
    },
    prepare: () => Promise.resolve(),
    countFolder: () => Promise.resolve({ images: 1, bytes: 100 }),
    contributors: () => [],
    recallZipOnly: () => Promise.resolve([]),
    recallHandle: () => Promise.resolve(null),
    // Also runs on load and after the free; only the first call once the
    // scan settled is the one between the scan and its free.
    estimate: async () => {
      const scan = store.getState().unfinishedSheet.matchScan;
      if (afterScan === null && scan?.running === false) {
        afterScan = await observe();
      }
      return undefined;
    },
    win: {
      showDirectoryPicker: () => Promise.resolve(pickedFolder),
    },
  });

  // What the settled scan left, captured in the estimate seam and asserted
  // below: an assertion thrown inside the seam would be caught by the
  // action and never reach the test runner.
  interface ScanObservation {
    readonly existing: readonly string[];
    readonly complete: readonly string[];
  }
  let afterScan: ScanObservation | null = null;
  async function observe(): Promise<ScanObservation> {
    const existing: string[] = [];
    for (const key of sessionHandles.keys()) {
      const sessionName = key.split('/').at(-1)!;
      const exists = await scenario.getDirectoryHandle(sessionName).then(
        () => true,
        () => false
      );
      if (exists) existing.push(key);
    }
    const complete = store
      .getState()
      .unfinishedSheet.cards.filter((c) => c.zipMatch?.status === 'complete')
      .map((c) => c.key);
    return { existing, complete };
  }

  await actions.refresh();
  const zipCount = specs.reduce((n, spec) => n + spec.zipVariants.length, 0);
  if (scanFinishes) {
    await actions.matchFolder();
  } else {
    await cancelAtLastZip(
      zipCount,
      () => actions.cancelMatch(),
      () => actions.matchFolder()
    );
  }
  const observed = afterScan as ScanObservation | null;
  expect(observed).not.toBeNull();
  // Matching itself must be read-only: every folder still exists after it.
  expect(sorted(observed?.existing)).toEqual(sorted(sessionHandles.keys()));
  if (scanFinishes) {
    expect(sorted(observed?.complete)).toEqual(sorted(expectedComplete));
  }

  for (const key of sessionHandles.keys()) {
    const sessionName = key.split('/').at(-1)!;
    const exists = await scenario.getDirectoryHandle(sessionName).then(
      () => true,
      () => false
    );
    expect(exists).toBe(!expectedReleasable.has(key));
  }
}

describe('matched-zip release property over fake OPFS and fake zips', () => {
  // Why this test matters: deleting a browser copy based on a picked zip is
  // irreversible and now needs no tap; this drives the full matchFolder
  // path, scan and the free after it, across random combinations of
  // sessions and zips (wrong-size entries, missing files, older layouts,
  // unreadable files, and a scan that finishes or is cancelled) so a folder
  // is deleted only when its matched zip holds every file with equal size,
  // session.json exists, and the scan finished.
  it('releases a browser copy only for an exact-size complete match after a finished scan', async () => {
    await expect(
      fc.assert(
        fc.asyncProperty(
          fc.array(sessionSpecArb, { minLength: 1, maxLength: 5 }),
          fc.boolean(),
          checkScenario
        ),
        {
          numRuns: 60,
          seed: 20261202,
          // Explicit counterexamples, including wrong-size and cancelled.
          examples: [
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'gps',
                  zipVariants: ['wrong-size'],
                },
              ],
              true,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'bare-end',
                  zipVariants: ['complete'],
                },
              ],
              false,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'bare-end',
                  zipVariants: ['missing-end-marker'],
                },
              ],
              true,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'extra-keys',
                  zipVariants: ['missing-end-marker'],
                },
              ],
              true,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'non-final-end',
                  zipVariants: ['missing-end-marker'],
                },
              ],
              true,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'bare-end',
                  zipVariants: ['missing-end-marker-and-image'],
                },
              ],
              true,
            ],
            [
              [
                {
                  hasFirstAction: true,
                  hasMetadata: true,
                  extraImages: 1,
                  endActionKind: 'gps',
                  zipVariants: ['older-layout'],
                },
              ],
              true,
            ],
          ],
        }
      )
    ).resolves.toBeUndefined();
  }, 120_000);
});
