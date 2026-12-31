import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { PermissionCheckResult } from 'gps-plus-slam-app-framework/sensors/permission-checker';
import { DEFAULT_RECORDING_OPTIONS } from '../state/recording-options';
import {
  initialStartScreenState,
  type StartScreenState,
} from '../state/start-screen-slice';
import {
  selectStartBlock,
  unfinishedLoaded,
  unfinishedLoadFailed,
  unfinishedLoadStarted,
  unfinishedSheetReducer,
} from '../state/unfinished-sheet-slice';
import { startView } from './start-screen-model';

// Mostly granted, or hardly any state would get as far as AR.
const permission = fc.oneof(
  { weight: 5, arbitrary: fc.constant({ supported: true, granted: true }) },
  {
    weight: 1,
    arbitrary: fc.record({
      supported: fc.boolean(),
      granted: fc.constantFrom(true, false, null),
    }),
  }
);
const permissions = fc.record({
  webxr: permission,
  camera: permission,
  geolocation: permission,
  orientation: permission,
  fileSystem: permission,
  allMandatoryReady: fc.boolean(),
}) as fc.Arbitrary<PermissionCheckResult>;

const start: fc.Arbitrary<StartScreenState> = fc
  .record({
    mode: fc.constantFrom('record' as const, 'splat' as const),
    firstVisit: fc.boolean(),
    begun: fc.boolean(),
    unfolded: fc.boolean(),
    storage: fc.constantFrom('opening', 'ready', 'failed' as const),
    permissions: fc.option(permissions, { nil: null }),
    asking: fc.boolean(),
    asked: fc.boolean(),
    stillRefused: fc.boolean(),
    arProbeFailed: fc.boolean(),
    saveFile: fc.constantFrom(
      { status: 'open' } as const,
      { status: 'cancelled' } as const,
      { status: 'chosen', name: 'a.zip' } as const,
      { status: 'failed', reason: 'full' } as const
    ),
    ar: fc.constantFrom('closed', 'opening', 'failed' as const),
    replay: fc.constantFrom('none', 'loading' as const),
    problem: fc.constantFrom(null, 'It broke.'),
  })
  .map((some) => ({ ...initialStartScreenState, ...some }));

const found = (count: number) =>
  unfinishedLoaded({
    entries: Array.from({ length: count }, (_, i) => ({
      scenarioName: 'park',
      sessionName: `recording-${i}`,
      recordedAt: i,
      fileName: `${i}.zip`,
    })),
    unlisted: [],
  });
const unfinished = fc
  .array(
    fc.constantFrom(
      found(0),
      found(1),
      found(2),
      unfinishedLoadStarted(),
      unfinishedLoadFailed(),
      { type: 'slamApp/resetState' }
    ),
    { maxLength: 5 }
  )
  .map((actions) =>
    actions.reduce(
      unfinishedSheetReducer,
      unfinishedSheetReducer(undefined, { type: 'x' })
    )
  );

const input = fc.record({
  start,
  unfinished,
  scenario: fc.constant('default'),
  refPoints: fc.nat(3),
  options: fc.constant(DEFAULT_RECORDING_OPTIONS),
});

describe('startView, over every state', () => {
  // Why this test matters: this is the rule that keeps the only copy of a
  // recording: whatever else is settled, AR can be opened only when no
  // incomplete zip is open and the list of them is known.
  it('never offers AR while the incomplete recordings hold the next one', () => {
    fc.assert(
      fc.property(input, (some) => {
        const view = startView(some);
        const offersAr = view.goAct === 'enter' && !view.goDisabled;
        const held = selectStartBlock(some.unfinished) !== null;
        expect(offersAr && held).toBe(false);
      }),
      { numRuns: 500 }
    );
  });

  // Why this test matters: AR without a permission, a file or the browser
  // storage ends in a recording that is lost or never starts.
  it('offers AR only when every need of its list is settled', () => {
    fc.assert(
      fc.property(input, (some) => {
        const view = startView(some);
        if (view.goAct !== 'enter' || view.goDisabled) return;
        const { permissions: p, saveFile, storage, mode, replay } = some.start;
        expect([
          saveFile.status,
          storage,
          replay,
          p?.webxr.granted,
          p?.camera.granted,
          mode === 'splat' || p?.geolocation.granted,
        ]).toEqual(['chosen', 'ready', 'none', true, true, true]);
      }),
      { numRuns: 500 }
    );
  });

  // Why this test matters: a button that is off without a word looks broken,
  // and a screen without a way on is a dead end.
  it('always has words for its button and its hint, and a stable list', () => {
    const keys = new Map<string, string>();
    fc.assert(
      fc.property(input, (some) => {
        const view = startView(some);
        expect(view.go).not.toBe('');
        expect(view.hint).not.toBe('');
        expect(view.head).not.toBe('');
        // Rows fold in and out, so every state of a mode lists the same ones.
        const listed = view.rows.map((row) => row.key).join();
        expect(keys.get(view.mode) ?? listed).toBe(listed);
        keys.set(view.mode, listed);
        const nameless = view.rows.filter((row) => !row.gone && !row.name);
        expect(nameless).toEqual([]);
      }),
      { numRuns: 500 }
    );
  });
});
