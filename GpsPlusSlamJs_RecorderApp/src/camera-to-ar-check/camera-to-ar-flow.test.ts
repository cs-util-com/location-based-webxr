import { describe, it, expect } from 'vitest';
import { createCheckFlow, type ArSession } from './camera-to-ar-flow';
import {
  createCheckStore,
  selectLastTry,
  type Way,
} from './camera-to-ar-slice';

/** A browser of fakes that writes down the order of its calls. */
function setup(
  way: Way,
  options: {
    openError?: Error;
    requestError?: Error;
    startError?: Error;
    endError?: Error;
  } = {}
) {
  const calls: string[] = [];
  const store = createCheckStore(way);
  let live = false;
  let time = 1000;
  let onEnd = (): void => undefined;
  let drawn: (hasPose: boolean) => void = () => undefined;
  const session: ArSession = {
    enabledFeatures: ['camera-access'],
    addEventListener: (_type, listener) => {
      onEnd = listener;
    },
    end: () => {
      calls.push('end');
      if (options.endError) return Promise.reject(options.endError);
      onEnd();
      return Promise.resolve();
    },
  };
  const flow = createCheckFlow({
    store,
    camera: {
      asks: () => Promise.resolve(false),
      open: () => {
        calls.push('open');
        if (options.openError) return Promise.reject(options.openError);
        live = true;
        return Promise.resolve();
      },
      isLive: () => live,
      freeze: () => calls.push('freeze'),
      stop: () => {
        calls.push('stop');
        live = false;
      },
    },
    requestSession: () => {
      calls.push('request');
      return options.requestError
        ? Promise.reject(options.requestError)
        : Promise.resolve().then(() => {
            calls.push('session');
            time += 300;
            return session;
          });
    },
    scene: {
      start: (_session, onDrawn) => {
        calls.push('scene');
        drawn = onDrawn;
        return options.startError
          ? Promise.reject(options.startError)
          : Promise.resolve();
      },
    },
    now: () => time,
  });
  return {
    calls,
    store,
    flow,
    lastTry: () => selectLastTry(store.getState()),
    draw: (ms: number, hasPose: boolean) => {
      time += ms;
      drawn(hasPose);
    },
  };
}

const named = (name: string, message: string): Error =>
  Object.assign(new Error(message), { name });
/** Lets the promises behind a fired 'end' event settle. */
const settle = () => new Promise((done) => setTimeout(done, 0));

describe('camera to AR flow', () => {
  // Why this matters: a tap allows AR only until it is used up. A camera stop
  // or a request that waits for a promise would measure a refused start. The
  // calls are read right after start() returns, before any promise settles.
  it('stop-first: freezes, stops and requests inside the tap', async () => {
    const { calls, flow } = setup('stop-first');
    await flow.openCamera();
    const started = flow.start();
    expect(calls).toEqual(['open', 'freeze', 'stop', 'request']);
    await started;
    expect(calls.slice(4)).toEqual(['session', 'scene']);
  });

  // Why this matters: the other way must keep the camera in use while AR is
  // requested, or both ways would measure the same thing.
  it('stop-after: requests inside the tap and stops once AR is there', async () => {
    const { calls, flow } = setup('stop-after');
    await flow.openCamera();
    const started = flow.start();
    expect(calls).toEqual(['open', 'freeze', 'request']);
    await started;
    expect(calls.slice(3)).toEqual(['session', 'stop', 'scene']);
  });

  // Why this matters: the three times are the result of the check; all count
  // from the tap, and later frames must not overwrite the first ones.
  it('records tap to session, first frame and first pose once', async () => {
    const { flow, draw, lastTry } = setup('stop-first');
    await flow.openCamera();
    await flow.start();
    draw(100, false);
    draw(50, false);
    draw(50, true);
    draw(500, true);
    expect(lastTry()).toMatchObject({
      sessionMs: 300,
      frameMs: 400,
      poseMs: 500,
      features: ['camera-access'],
    });
  });

  // Why this matters: the check is repeated three times in a row, so End must
  // lead back to a live camera, and the answer must reach the right try.
  it('returns to the camera after End, asks, and can start again', async () => {
    const { calls, store, flow, draw } = setup('stop-first');
    await flow.openCamera();
    for (const black of [true, false]) {
      await flow.start();
      draw(10, true);
      await flow.end();
      await settle();
      expect(store.getState()).toMatchObject({
        step: 'question',
        camera: 'live',
      });
      flow.answer(black);
      expect(store.getState().step).toBe('camera');
    }
    expect(store.getState().entries).toMatchObject([
      { black: true },
      { black: false },
    ]);
    expect(calls.filter((c) => c === 'open')).toHaveLength(3);
  });

  // Why this matters: the person must read how to allow the camera again,
  // which differs from a camera that failed for another reason.
  it.each([
    ['NotAllowedError', 'refused'],
    ['NotReadableError', 'failed'],
  ])('lists a camera %s by name as %s', async (name, camera) => {
    const { calls, store, flow } = setup('stop-first', {
      openError: named(name, 'no'),
    });
    await flow.openCamera();
    expect(store.getState()).toMatchObject({
      camera,
      entries: [{ kind: 'camera-error', error: `${name}: no` }],
    });
    await flow.start();
    expect(calls).toEqual(['open']);
  });

  // Why this matters: "AR does not start while the camera is in use" is a
  // possible answer of the check. It must be listed, the camera must be back,
  // and there was no AR to ask about.
  it.each([
    ['stop-first', 2],
    ['stop-after', 1],
  ] as const)(
    '%s: a refused session is listed and the camera is back',
    async (way, opens) => {
      const { calls, store, flow, lastTry } = setup(way, {
        requestError: named('InvalidStateError', 'busy'),
      });
      await flow.openCamera();
      await flow.start();
      expect(lastTry()).toMatchObject({
        error: 'InvalidStateError: busy',
        sessionMs: null,
      });
      expect(store.getState()).toMatchObject({
        step: 'camera',
        camera: 'live',
      });
      expect(calls.filter((c) => c === 'open')).toHaveLength(opens);
    }
  );

  // Why this matters: a session that cannot be drawn would leave the person
  // in an empty AR view, also when ending it fails as well.
  it.each([undefined, new Error('end failed')])(
    'leaves AR when the scene fails to start (end error: %s)',
    async (endError) => {
      const { store, flow, lastTry } = setup('stop-first', {
        startError: named('SecurityError', 'gl'),
        endError,
      });
      await flow.openCamera();
      await flow.start();
      await settle();
      expect(lastTry()?.error).toBe('SecurityError: gl');
      expect(store.getState()).toMatchObject({
        step: 'camera',
        camera: 'live',
      });
    }
  );
});
