/**
 * Tests for `createSlamAppStore` — the framework's composable Redux store
 * factory introduced in Iter 1 of the AppFramework/RecorderApp boundary
 * migration.
 *
 * The factory replaces `createRecorderStore` for non-recorder consumers.
 * It wires:
 * - The three library reducers (`gpsData`, `gpsElements`, `arElements`).
 * - The framework-owned recording lifecycle slice (`recorder`).
 * - The persistence middleware bridging Redux → `StorageBackend`.
 *
 * Recorder-only state (routing, ref-points, scenario name) is supplied
 * by the consumer via `extraReducers` / `extraMiddleware`. The factory
 * itself never references those concepts.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createSlice } from '@reduxjs/toolkit';
import {
  setZeroPos,
  setColdStartOverrideEnabled,
  resetGpsSessionData,
} from 'gps-plus-slam-js';
import {
  composeStateSanitizer,
  createSlamAppStore,
} from './create-slam-app-store';
import { startSession, endSession } from './recording-slice';
import { resetSlamAppState } from './slam-app-reset';
import type { StorageBackend } from '../storage/storage-backend';
import { NullStorageBackend } from '../storage/null-storage-backend';

function makeBackend(): StorageBackend {
  return new NullStorageBackend();
}

describe('createSlamAppStore', () => {
  let backend: StorageBackend;

  beforeEach(() => {
    backend = makeBackend();
  });

  describe('default state shape', () => {
    it('exposes the three library reducers', () => {
      // Why: any AR+GPS app needs the library's gpsData/gpsElements/arElements
      // state. The factory must wire them unconditionally.
      const store = createSlamAppStore({ storageBackend: backend });
      const state = store.getState();
      expect(state.gpsData).toBeDefined();
      expect(state.gpsElements).toBeDefined();
      expect(state.arElements).toBeDefined();
    });

    it('exposes the framework recording slice', () => {
      // Why: recording lifecycle (isRecording, counters, sessionMetadata) is
      // a framework-owned concern; every app built on it gets it for free.
      const store = createSlamAppStore({ storageBackend: backend });
      const state = store.getState();
      expect(state.recording).toBeDefined();
      expect(state.recording.isRecording).toBe(false);
      expect(state.recording.actionCount).toBe(0);
    });

    it('does NOT include routing, refPoints, or scenario reducers by default', () => {
      // Why: those are recorder-only concerns. A generic app composing the
      // factory must not pay for them. They land via `extraReducers` only.
      const store = createSlamAppStore({ storageBackend: backend });
      const state = store.getState() as Record<string, unknown>;
      expect(state.routing).toBeUndefined();
      expect(state.refPoints).toBeUndefined();
      expect(state.scenario).toBeUndefined();
    });
  });

  describe('extraReducers boundary validation (PR #17 review)', () => {
    it('throws a clear error when an extraReducers key collides with a framework-reserved slice', () => {
      // Why this test matters: extraReducers is spread AFTER the built-ins, so
      // a colliding key (mistake or name clash) silently REPLACED a framework
      // reducer — corrupting e.g. GPS state with no diagnostic. The factory is
      // a public boundary; bad input must fail loudly at construction.
      expect(() =>
        createSlamAppStore({
          storageBackend: backend,
          extraReducers: { gpsData: () => null },
        })
      ).toThrow(/gpsData/);
    });

    it('names every colliding key, not just the first', () => {
      expect(() =>
        createSlamAppStore({
          storageBackend: backend,
          extraReducers: {
            recording: () => ({}),
            trackingQuality: () => ({}),
          },
        })
      ).toThrow(/recording.*trackingQuality|trackingQuality.*recording/);
    });

    it('rejects a consumer slice named diagnostics, whose prefix is persisted unconditionally', () => {
      // Why this test matters: `diagnostics` has no reducer ON PURPOSE, so the
      // reducer-collision check alone cannot see it — but its prefix is on the
      // built-in persistence whitelist, so a consumer slice with that name
      // would have EVERY one of its actions silently written into recordings.
      // A silent WRITE, the inverse of the silent drop the whitelist guards
      // against. Found by claude[bot] review on PR #350.
      expect(() =>
        createSlamAppStore({
          storageBackend: backend,
          extraReducers: { diagnostics: () => ({}) },
        })
      ).toThrow(/diagnostics/);
    });

    it('still accepts non-colliding extraReducers unchanged', () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        extraReducers: { myAppSlice: () => 'ok' },
      });
      expect(
        (store.getState() as unknown as { myAppSlice: string }).myAppSlice
      ).toBe('ok');
    });
  });

  describe('enableCompassColdStartOverride (Stage-0, default-on feature)', () => {
    it('enables the override once gpsData exists (after the first setZeroPos)', async () => {
      // Why: the flag lives on the gpsData slice, which is null until the first
      // setZeroPos; the factory must defer the opt-in until that slice exists.
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassColdStartOverride: true,
      });
      // Before any GPS fix: gpsData is null, nothing to enable.
      expect(store.getState().gpsData).toBeNull();
      // First fix creates the slice; a prepended listener-middleware effect
      // flips the flag after setZeroPos's dispatch unwinds (so the opt-in
      // persists AFTER setZeroPos — replay fidelity). Effects are async, hence
      // the await. See slam-app-store-listener.ts.
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(true);
    });

    it('enables the override BY DEFAULT (Stage-0 ships on for every consumer)', async () => {
      // Stage 0 is a default-on production feature (field-validated): a consumer
      // that says nothing still gets the cold-start compass override. Since
      // gps-plus-slam-js 1.16.0 the LIBRARY default is on too, so this assertion
      // no longer distinguishes the two tiers on its own — what it still pins is
      // that the framework records the value as an explicit `gpsData` action
      // rather than leaving replay to infer it from whatever the library
      // currently defaults to.
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(true);
    });

    it('can be opted out via enableCompassColdStartOverride: false', async () => {
      // Why this asserts `false` and not `toBeFalsy()`: it used to assert
      // falsy, which `undefined` satisfies — so the test passed while the
      // opt-out did NOTHING. That was harmless only as long as the LIBRARY
      // default was also off, because "never dispatched" and "dispatched
      // false" then had the same effect. Since gps-plus-slam-js 1.16.0 the
      // library default is ON and `undefined` means "use the library
      // default", so the two differ: only an explicit `false` opts out.
      // `toBeFalsy()` cannot tell them apart, which is exactly why it kept
      // passing. See the replay-fidelity test below for the consequence.
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassColdStartOverride: false,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(false);
    });

    it('dispatches the opt-in value EXPLICITLY, so the library default cannot decide it', async () => {
      // Why this test matters: this is the regression that shipping
      // gps-plus-slam-js 1.16.0 would otherwise have introduced silently.
      //
      // The framework used to dispatch only when the option was TRUE
      // (`rows.filter(r => r.enabled)`), leaving `coldStartOverrideEnabled`
      // `undefined` on an explicit `false`. The library reads `undefined` as
      // "use DefaultAlignmentConfig", which flipped from `false` to `true` in
      // 1.16.0 — so `enableCompassColdStartOverride: false` silently started
      // meaning ON. RecorderApp replay passes exactly that `false` to keep a
      // recording captured WITHOUT the override from replaying WITH it
      // (see replay-mode.ts), so the failure landed on replay fidelity.
      //
      // The fix is to make the framework's intent explicit in state rather
      // than inferable from a library default: the cold-start row (the one
      // marked `recordWhenFalse`) dispatches its actual value. That removes the
      // class FOR THAT FLAG — a future library-default flip cannot reinterpret a
      // recording, because the recording now carries the value as an action. The
      // other four opt-ins are still dispatch-on-`true` and so still stay
      // `undefined` when disabled; their library defaults are `false`, so they
      // need the marker only if that changes (rule stated on the field).
      for (const value of [true, false]) {
        const store = createSlamAppStore({
          storageBackend: backend,
          enableCompassColdStartOverride: value,
        });
        store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
        await Promise.resolve();
        expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(value);
      }
    });

    it('does NOT overwrite a value the action stream already decided (replay contract)', async () => {
      // Why this test matters: this is the shape that distinguishes "supply an
      // initial value" from "enforce a value forever", and getting it wrong
      // inverts the very bug the explicit dispatch was added to fix.
      //
      // `replay-mode.ts` passes `enableCompassColdStartOverride: false` and then
      // replays a recorded action stream. A session recorded WITH the override
      // carries `setColdStartOverrideEnabled(true)`, which arrives AFTER the
      // framework's opt-in has fired (the opt-in fires on the first `setZeroPos`;
      // the recorded action comes later in the stream). If the listener treats
      // "flag !== my option" as "not applied yet", it re-dispatches `false` over
      // the recorded `true` — because its predicate is edge-triggered on the
      // `gpsData` OBJECT REFERENCE, and the recorded action creates a fresh one.
      // The session would then replay WITHOUT an override it was recorded WITH:
      // the same defect as before, in the opposite direction.
      //
      // So the framework's value is a DEFAULT that the stream overrides, and
      // `isSet` must ask "has this flag been decided at all?", not "does it equal
      // my option?".
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassColdStartOverride: false,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(false);

      // The recorded action from a session captured WITH the override.
      store.dispatch(setColdStartOverrideEnabled(true));
      await Promise.resolve();
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(true);
    });

    it('leaves the OTHER compass flags off by default (only Stage 0 ships on)', async () => {
      // Stage C (rotation prior) and the WebXR-consistency gate stay
      // field-gated; flipping Stage 0 on must not drag them on too.
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      const s = store.getState().gpsData;
      expect(s?.compassRotationPriorEnabled).toBeFalsy();
      expect(s?.compassWebXRConsistencyEnabled).toBeFalsy();
    });
  });

  describe('enableCompassRotationPrior (Stage-C debug opt-in)', () => {
    it('enables the rotation prior once gpsData exists (after the first setZeroPos)', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassRotationPrior: true,
      });
      expect(store.getState().gpsData).toBeNull();
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.compassRotationPriorEnabled).toBe(true);
    });

    it('leaves it off by default', () => {
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      expect(store.getState().gpsData?.compassRotationPriorEnabled).toBeFalsy();
    });
  });

  // Why these tests matter: the revisit alignment switch decides whether the
  // alignment is solved on the revisit-corrected odometry. The library keeps
  // it off; an app that opts in must reach the library through the store,
  // recorded after setZeroPos so a replay runs with the same switch.
  describe('enableRevisitAlignment (revisit alignment opt-in)', () => {
    it('turns the library switch on once gpsData exists', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableRevisitAlignment: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.revisitAlignmentEnabled).toBe(true);
    });

    it('leaves it to the library (off) by default and when false', async () => {
      for (const options of [{}, { enableRevisitAlignment: false }]) {
        const store = createSlamAppStore({
          storageBackend: backend,
          ...options,
        });
        store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
        await Promise.resolve();
        expect(
          store.getState().gpsData?.revisitAlignmentEnabled
        ).toBeUndefined();
      }
    });

    it('is read per recording through readCompassOptions', async () => {
      let on = false;
      const store = createSlamAppStore({
        storageBackend: backend,
        readCompassOptions: () => ({ enableRevisitAlignment: on }),
      });
      on = true;
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.revisitAlignmentEnabled).toBe(true);
    });
  });

  // Why these tests matter: the store factory exposes two on-device
  // field-test opt-ins. `enableCompassExperiment` must set the
  // library's `compassExperimentEnabled` flag (which threads the decided
  // combo: rotation prior + trust tolerance 15° + C′ pair selection — the
  // combo itself is pinned in the LIBRARY's gpsDataSlice tests, not here);
  // `enableConsensusSolverComparison` sets `consensusSolverComparisonEnabled` (the
  // alternative robust-solver A/B arm). Both follow the recorded-action
  // opt-in pattern: dispatched only once gpsData exists, default OFF ⇒
  // byte-identical.
  describe('enableCompassExperiment + enableConsensusSolverComparison (field-test opt-ins)', () => {
    it('enables the compass experiment once gpsData exists (after the first setZeroPos)', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassExperiment: true,
      });
      expect(store.getState().gpsData).toBeNull();
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.compassExperimentEnabled).toBe(true);
    });

    it('enables the Robust-solver comparison once gpsData exists', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableConsensusSolverComparison: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.consensusSolverComparisonEnabled).toBe(
        true
      );
    });

    it('leaves both off by default (byte-identical)', async () => {
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      const s = store.getState().gpsData;
      expect(s?.compassExperimentEnabled).toBeFalsy();
      expect(s?.consensusSolverComparisonEnabled).toBeFalsy();
    });

    // Why: the vote-weight slider rides this option - a number, not a flag, so
    // it is dispatched only when the caller provides one (absent ⇒ library
    // default, byte-identical).
    it('compassVoteWeight dispatches the weight once gpsData exists', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassExperiment: true,
        compassVoteWeight: 0.1,
      });
      expect(store.getState().gpsData).toBeNull();
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      const s = store.getState().gpsData;
      expect(s?.compassExperimentEnabled).toBe(true);
      expect(s?.compassVoteWeight).toBe(0.1);
    });

    it('compassVoteWeight stays absent when not provided', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassExperiment: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.compassVoteWeight).toBeUndefined();
    });

    it('both experiment opt-ins combine with the default Stage-0 override', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassExperiment: true,
        enableConsensusSolverComparison: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      const s = store.getState().gpsData;
      expect(s?.coldStartOverrideEnabled).toBe(true); // default-on Stage 0
      expect(s?.compassExperimentEnabled).toBe(true);
      expect(s?.consensusSolverComparisonEnabled).toBe(true);
    });
  });

  describe('enableCompassWebXRConsistency (GPS-free trust gate debug opt-in)', () => {
    it('enables the consistency gate once gpsData exists', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassWebXRConsistency: true,
      });
      expect(store.getState().gpsData).toBeNull();
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.compassWebXRConsistencyEnabled).toBe(
        true
      );
    });

    it('leaves it off by default', () => {
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      expect(
        store.getState().gpsData?.compassWebXRConsistencyEnabled
      ).toBeFalsy();
    });

    it('all three compass opt-ins can be enabled together', async () => {
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassColdStartOverride: true,
        enableCompassRotationPrior: true,
        enableCompassWebXRConsistency: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      const s = store.getState().gpsData;
      expect(s?.coldStartOverrideEnabled).toBe(true);
      expect(s?.compassRotationPriorEnabled).toBe(true);
      expect(s?.compassWebXRConsistencyEnabled).toBe(true);
    });

    it('does NOT fight an explicit later dispatch (the drop case moved to the listener test)', async () => {
      // This test used to assert the OPPOSITE, and the change is deliberate.
      //
      // Field bug (2026-06-27): the opt-in fired against a gpsData that was then
      // recreated (store swap / origin reset) and a one-shot subscription never
      // re-applied it, so the flag ended up dropped. It must be re-applied
      // whenever gpsData exists with the flag UNSET. That requirement still
      // holds — but this test modelled "unset" with an explicit
      // `setColdStartOverrideEnabled(false)`, which was only a valid stand-in
      // while `false` and `undefined` had the same effect. Since gps-plus-slam-js
      // 1.16.0 they do not: `undefined` means "use the library default" (now ON)
      // and `false` is a DECISION. Re-applying `true` over an explicit `false` is
      // exactly what breaks replay of a session recorded with the override off.
      //
      // Where the real coverage lives now: `slam-app-store-listener.test.ts`
      // "re-applies the opt-in when gpsData is recreated" resets gpsData to
      // `null` and dispatches a fresh `setZeroPos`, i.e. the actual field-bug
      // mechanism rather than a proxy for it. It can do that because it builds
      // its own store; a real store here has no way to reach an unset flag (a
      // second `setZeroPos`, even a large origin jump, PRESERVES it — verified).
      //
      // What this test pins instead is the other half of the contract: a value
      // the stream decides is left alone.
      const store = createSlamAppStore({
        storageBackend: backend,
        enableCompassColdStartOverride: true,
      });
      store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(true);
      store.dispatch(setColdStartOverrideEnabled(false));
      await Promise.resolve();
      await Promise.resolve();
      expect(store.getState().gpsData?.coldStartOverrideEnabled).toBe(false);
    });
  });

  describe('lifecycle dispatch', () => {
    it('handles startSession / endSession through the recording slice', () => {
      const store = createSlamAppStore({ storageBackend: backend });
      store.dispatch(
        startSession({
          scenarioName: 'Generic',
          sessionName: 's1',
          startTime: 1,
        })
      );
      expect(store.getState().recording.isRecording).toBe(true);
      store.dispatch(endSession());
      expect(store.getState().recording.isRecording).toBe(false);
    });
  });

  describe('extraReducers', () => {
    it('mounts caller-supplied reducers under their slice keys', () => {
      // Why: composable factory contract — recorder will plug routing /
      // refPoints / scenario through this seam without the framework knowing.
      const counter = createSlice({
        name: 'counter',
        initialState: { value: 0 },
        reducers: {
          inc(state) {
            state.value += 1;
          },
        },
      });
      const store = createSlamAppStore({
        storageBackend: backend,
        extraReducers: { counter: counter.reducer },
      });
      expect(
        (store.getState() as { counter: { value: number } }).counter.value
      ).toBe(0);
      store.dispatch(counter.actions.inc());
      expect(
        (store.getState() as { counter: { value: number } }).counter.value
      ).toBe(1);
    });
  });

  describe('extraMiddleware', () => {
    it('runs caller-supplied middleware in order with the persistence middleware', () => {
      // Why: lets consumers add app-specific middleware (logging, analytics,
      // recorder-specific side effects) without forking the factory.
      const seen: string[] = [];
      const trackingMiddleware =
        () => (next: (a: unknown) => unknown) => (action: unknown) => {
          if (
            typeof action === 'object' &&
            action !== null &&
            typeof (action as { type?: unknown }).type === 'string'
          ) {
            seen.push((action as { type: string }).type);
          }
          return next(action);
        };
      const store = createSlamAppStore({
        storageBackend: backend,
        extraMiddleware: [trackingMiddleware],
      });
      store.dispatch(endSession());
      expect(seen).toContain('recording/endSession');
    });
  });

  describe('storage backend wiring', () => {
    it('routes writeFrame / writeSessionMetadata through the supplied backend', async () => {
      // Why: A1 fix — abstraction boundary; tests must be able to substitute
      // a NullStorageBackend / spy backend in place of OPFS.
      const writeFrame = vi.fn().mockResolvedValue(undefined);
      const writeSessionMetadata = vi.fn().mockResolvedValue(undefined);
      const spy: StorageBackend = {
        createSession: vi.fn().mockResolvedValue({ sessionName: 's' }),
        listSessions: vi.fn().mockResolvedValue([]),
        writeAction: vi.fn().mockResolvedValue(undefined),
        writeFrame,
        writeSessionMetadata,
      };
      const store = createSlamAppStore({ storageBackend: spy });
      const blob = new Blob(['x']);
      await store.writeFrame(blob, 1);
      expect(writeFrame).toHaveBeenCalledWith(blob, 1);
      await store.writeSessionMetadata({
        version: 1,
        startedAt: '',
        endedAt: '',
        actionCount: 0,
        frameCount: 0,
        userAgent: '',
      });
      expect(writeSessionMetadata).toHaveBeenCalled();
    });

    // Why: the stop flow must be able to await every queued action write
    // before it reads `actions/` for the final sync / ZIP export (the
    // persistence WriteQueue is async — a mark dispatched moments before
    // Stop could otherwise miss the zip). This pins that the store exposes
    // the middleware's drain hook and that it actually waits for the
    // backend write to settle.
    it('flushPendingActionWrites resolves only after queued action writes settled', async () => {
      let releaseWrite!: () => void;
      const writeAction = vi.fn().mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            releaseWrite = resolve;
          })
      );
      const spy: StorageBackend = {
        createSession: vi.fn().mockResolvedValue({ sessionName: 's' }),
        listSessions: vi.fn().mockResolvedValue([]),
        writeAction,
        writeFrame: vi.fn().mockResolvedValue(undefined),
        writeSessionMetadata: vi.fn().mockResolvedValue(undefined),
      };
      const store = createSlamAppStore({ storageBackend: spy });
      store.dispatch(
        startSession({
          scenarioName: 'Test',
          sessionName: 'flush-session',
          startTime: Date.now(),
        })
      );

      let flushed = false;
      const flushPromise = store.flushPendingActionWrites().then(() => {
        flushed = true;
      });
      await new Promise((r) => setTimeout(r, 0));
      expect(writeAction).toHaveBeenCalled();
      expect(flushed).toBe(false);

      releaseWrite();
      await flushPromise;
      expect(flushed).toBe(true);
    });

    // Why: the Tour Viewer's troubleshooting recording spans several AR
    // entries, so the factory must hand `persistWhile` and
    // `continuousActionIndex` through to the middleware - the options are
    // useless to an app that can only reach them through this factory. The
    // library's REAL `resetGpsSessionData`, dispatched after `endSession` as
    // the shared teardown does, is the action the default rules drop.
    it('passes persistWhile and continuousActionIndex through to the persistence middleware', async () => {
      const writeAction = vi.fn().mockResolvedValue(undefined);
      const spy: StorageBackend = {
        createSession: vi.fn().mockResolvedValue({ sessionName: 's' }),
        listSessions: vi.fn().mockResolvedValue([]),
        writeAction,
        writeFrame: vi.fn().mockResolvedValue(undefined),
        writeSessionMetadata: vi.fn().mockResolvedValue(undefined),
      };
      const store = createSlamAppStore({
        storageBackend: spy,
        persistWhile: () => true,
        continuousActionIndex: true,
      });
      const visit = (startTime: number): void => {
        store.dispatch(
          startSession({ contextTag: 't', sessionName: 'v', startTime })
        );
        store.dispatch(endSession());
        store.dispatch(resetGpsSessionData());
      };

      visit(1);
      visit(2);
      // Past the middleware's 3-write concurrency cap.
      await store.flushPendingActionWrites();

      expect(
        writeAction.mock.calls.map(([action, index]): [string, number] => [
          (action as { type: string }).type,
          index as number,
        ])
      ).toEqual([
        [startSession.type, 1],
        [endSession.type, 2],
        [resetGpsSessionData.type, 3],
        [startSession.type, 4],
        [endSession.type, 5],
        [resetGpsSessionData.type, 6],
      ]);
    });
  });

  describe('license validation', () => {
    it('throws when an invalid license key is supplied', () => {
      // Why: the framework must never run without a valid license — including
      // the bundled community key path. Empty / bad keys are a hard fail.
      expect(() =>
        createSlamAppStore({ storageBackend: backend, licenseKey: '' })
      ).toThrow();
    });
  });
});

/**
 * Dev-check exemptions a consumer needs for its OWN slices.
 *
 * Why these tests matter: the factory's ignore lists were hardcoded to the
 * framework's `tracking` slice, so a consumer holding a large non-serialisable
 * value of its own had exactly two options — pay RTK's deep walk on every
 * dispatch, or turn `enableDevChecks` off and lose every check in the app.
 *
 * The OSM demo is that consumer. It exempts its scored snapshot on a MEASURED
 * 71 ms per dispatch ("SerializableStateInvariantMiddleware took 71ms"), and it
 * cannot adopt this factory — which AR mode requires, because the alignment
 * wiring reads framework GPS state — without carrying that exemption across.
 *
 * ADDITIVE AND DEFAULTED, so the five existing consumers are unaffected: with
 * the options absent the behaviour is exactly what it was.
 */
describe('consumer-supplied dev-check exemptions', () => {
  it('keeps the framework defaults when the caller passes nothing', () => {
    // The regression guard for the other five apps. The per-frame pose action
    // and the tracking slice must stay exempt whether or not a consumer adds
    // its own — a caller-supplied list that REPLACED the defaults would
    // reintroduce a deep walk at 60–90 Hz.
    const store = createSlamAppStore({
      storageBackend: new NullStorageBackend(),
    });

    expect(() => {
      store.dispatch({ type: 'tracking/poseReceived', payload: {} });
    }).not.toThrow();
  });

  it('accepts a consumer action without warning about its payload', () => {
    // The demo's case in miniature: an action whose payload is deliberately not
    // plain. Without the exemption RTK logs a serializability warning and walks
    // the whole payload on every dispatch.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const store = createSlamAppStore({
      storageBackend: new NullStorageBackend(),
      serializableIgnoredActions: ['demo/snapshotReady'],
      serializableIgnoredPaths: ['demo.snapshot'],
      immutableIgnoredPaths: ['demo.snapshot'],
    });
    store.dispatch({
      type: 'demo/snapshotReady',
      payload: { cells: new Float32Array(8) },
    });

    const complaints = [...warn.mock.calls, ...error.mock.calls]
      .flat()
      .filter((arg) => typeof arg === 'string' && arg.includes('serializable'));
    expect(complaints).toEqual([]);

    warn.mockRestore();
    error.mockRestore();
  });
});

describe('composeStateSanitizer', () => {
  it('runs the consumer summariser BEFORE the framework sanitizer', () => {
    // THE ORDER IS THE SAFETY PROPERTY. The consumer collapses its own large
    // slice; the framework then redacts pose and GPS data from what is left.
    // Reversed, a consumer summariser that dropped fields could drop the
    // redaction with them — and the framework's own walk would still have paid
    // the full cost the consumer was trying to avoid.
    const calls: string[] = [];
    const consumer = (<S>(state: S): S => {
      calls.push('consumer');
      return state;
    }) as <S>(state: S) => S;
    const framework = (<T>(value: T): T => {
      calls.push('framework');
      return value;
    }) as <T>(value: T) => T;

    composeStateSanitizer(consumer, framework)({ any: 'state' });

    expect(calls).toEqual(['consumer', 'framework']);
  });

  it("passes the consumer's OUTPUT to the framework, not the original", () => {
    // The composition that matters: if the framework saw the raw state, the
    // consumer's summary would be computed and thrown away — the deep walk it
    // exists to prevent would still happen.
    let frameworkSaw: unknown;
    const consumer = (<S>(): S => ({ demo: 'summary' }) as S) as <S>(
      state: S
    ) => S;
    const framework = (<T>(value: T): T => {
      frameworkSaw = value;
      return value;
    }) as <T>(value: T) => T;

    composeStateSanitizer(consumer, framework)({ demo: { huge: [1, 2, 3] } });

    expect(frameworkSaw).toEqual({ demo: 'summary' });
  });

  it('returns the framework sanitizer unchanged when no consumer is given', () => {
    // The regression guard for the other five consumers: adding the option must
    // not wrap, allocate or otherwise change a store that does not pass it.
    const framework = (<T>(value: T): T => value) as <T>(value: T) => T;
    expect(composeStateSanitizer(undefined, framework)).toBe(framework);
  });
});

describe('the devtools sanitizer is actually WIRED, not just composable', () => {
  it('routes the consumer option through composeStateSanitizer', () => {
    // `composeStateSanitizer` is tested as a pure function above, but nothing
    // asserted the FACTORY uses it — and deleting that one line leaves every
    // other test green. That is precisely how the demo's own sanitizer got
    // silently dropped in the migration this option repairs.
    //
    // A SOURCE-TEXT CHECK, because the only consumer of
    // `devTools.stateSanitizer` is the browser extension: RTK does not expose
    // the resolved value, and there is no extension in a node test run. The
    // repo has four existing guards of this shape for the same reason —
    // `ip-guardrail.test.ts`, `internal-subpath-guardrail.test.ts` and
    // friends.
    const source = readFileSync(
      new URL('./create-slam-app-store.ts', import.meta.url),
      'utf-8'
    );

    expect(source).toMatch(
      /stateSanitizer:\s*composeStateSanitizer\(\s*devToolsStateSanitizer,\s*sanitizeForDevTools,?\s*\)/
    );
  });
});

/** A backend that keeps every written action, to read what a recording saved. */
function capturingBackend(): {
  backend: StorageBackend;
  written: Array<{ index: number; type: string; payload: unknown }>;
} {
  const written: Array<{ index: number; type: string; payload: unknown }> = [];
  const backend: StorageBackend = {
    createSession: vi.fn().mockResolvedValue({ sessionName: 's' }),
    listSessions: vi.fn().mockResolvedValue([]),
    writeAction: (action: unknown, index: number) => {
      const { type, payload } = action as { type: string; payload?: unknown };
      written.push({ index, type, payload });
      return Promise.resolve();
    },
    writeFrame: vi.fn().mockResolvedValue(undefined),
    writeSessionMetadata: vi.fn().mockResolvedValue(undefined),
  };
  return { backend, written };
}

describe('resetSlamAppState', () => {
  // A counter slice the reset must leave alone when kept, and that sees the
  // reset action like any other.
  const counter = createSlice({
    name: 'counter',
    initialState: { value: 0, resets: 0 },
    reducers: {
      bump: (s) => {
        s.value += 1;
      },
    },
    extraReducers: (b) => {
      b.addCase(resetSlamAppState, (s) => {
        s.resets += 1;
      });
    },
  });
  const other = createSlice({
    name: 'other',
    initialState: { value: 0 },
    reducers: {
      bumpOther: (s) => {
        s.value += 1;
      },
    },
  });

  /** One recording: a session, a first fix, the opt-in effects, the end. */
  async function record(
    store: ReturnType<typeof createSlamAppStore>,
    startTime: number
  ): Promise<void> {
    store.dispatch(
      startSession({ contextTag: 't', sessionName: `s${startTime}`, startTime })
    );
    store.dispatch(setZeroPos({ lat: 0, lon: 0 }));
    await Promise.resolve();
    store.dispatch(endSession());
    await store.flushPendingActionWrites();
  }

  it('keeps the listed slices and returns every other slice to its initial state', () => {
    // Why this test matters: one store recording session after session must
    // start each one like a fresh store, except for the app state that
    // outlives a recording (the screen, the scenario, live AR tracking).
    const store = createSlamAppStore({
      storageBackend: makeBackend(),
      extraReducers: { counter: counter.reducer, other: other.reducer },
      keepOnReset: ['counter'],
    });
    const fresh = store.getState();
    store.dispatch(counter.actions.bump());
    store.dispatch(other.actions.bumpOther());
    store.dispatch(setZeroPos({ lat: 1, lon: 2 }));
    store.dispatch(
      startSession({ contextTag: 't', sessionName: 's', startTime: 1 })
    );

    store.dispatch(resetSlamAppState());

    const state = store.getState();
    expect(state.counter).toEqual({ value: 1, resets: 1 });
    expect(state.other).toEqual(fresh.other);
    expect(state.gpsData).toBeNull();
    expect(state.recording).toEqual(fresh.recording);
    expect(state.trackingQuality).toEqual(fresh.trackingQuality);
  });

  it('refuses to keep gpsData, and names an unknown key', () => {
    // Why this test matters: the compass opt-ins are applied again only when
    // gpsData goes back to null. A kept gpsData makes the next recording
    // carry no opt-in action, so its replay silently runs on the library
    // defaults; the store refuses that keep-list at build instead.
    expect(() =>
      createSlamAppStore({
        storageBackend: makeBackend(),
        keepOnReset: ['gpsData'],
      })
    ).toThrow(/gpsData/);
    expect(() =>
      createSlamAppStore({
        storageBackend: makeBackend(),
        keepOnReset: ['nope'],
      })
    ).toThrow(/nope/);
  });

  it('refuses an inherited name such as toString in the keep-list', () => {
    // Why this test matters: a name every object inherits is not a slice.
    // Kept, it would copy no state and still pass as known, so a typo that
    // happens to hit an Object method must be refused like any unknown key.
    expect(() =>
      createSlamAppStore({
        storageBackend: makeBackend(),
        keepOnReset: ['toString'] as never,
      })
    ).toThrow(/toString/);
  });

  it('records the compass opt-ins again in the recording after a reset', async () => {
    // Why this test matters: a replay applies the compass settings from the
    // recording's own opt-in actions. A second recording in the same store
    // that saved none would replay with whatever the library defaults to.
    const { backend, written } = capturingBackend();
    const store = createSlamAppStore({
      storageBackend: backend,
      enableCompassRotationPrior: true,
    });
    await record(store, 1);
    const first = written.splice(0);
    store.dispatch(resetSlamAppState());
    await record(store, 2);

    expect(written.map((w) => [w.index, w.type])).toEqual(
      first.map((w) => [w.index, w.type])
    );
    expect(written.map((w) => w.type)).toContain(
      setColdStartOverrideEnabled.type
    );
  });

  it('reads the compass options when it applies them, so a change reaches the next recording', async () => {
    // Why this test matters: the operator changes the compass settings
    // between two recordings. A store that read them once at build would
    // record the old settings into the second recording.
    const { backend, written } = capturingBackend();
    let coldStart = true;
    const store = createSlamAppStore({
      storageBackend: backend,
      readCompassOptions: () => ({
        enableCompassColdStartOverride: coldStart,
        enableCompassRotationPrior: coldStart,
      }),
    });
    await record(store, 1);
    const optIns = (): Array<[string, unknown]> =>
      written
        .filter(
          (w) => w.type.startsWith('gpsData/set') && w.type !== setZeroPos.type
        )
        .map((w) => [w.type, w.payload]);
    expect(optIns()).toEqual([
      [setColdStartOverrideEnabled.type, true],
      ['gpsData/setCompassRotationPriorEnabled', true],
    ]);
    written.splice(0);

    coldStart = false;
    store.dispatch(resetSlamAppState());
    await record(store, 2);

    expect(optIns()).toEqual([[setColdStartOverrideEnabled.type, false]]);
  });
});
