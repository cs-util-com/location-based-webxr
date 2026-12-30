/**
 * The order of the calls when a page changes from an ordinary camera picture
 * to a WebXR AR session, with the times of each step. The browser arrives
 * through small interfaces, so both orders are tested with fakes.
 *
 * @see camera-to-ar-flow.ts.md
 */

import { checkActions, type CheckStore } from './camera-to-ar-slice';

export interface ArSession {
  readonly enabledFeatures?: readonly string[] | undefined;
  addEventListener(type: 'end', listener: () => void): void;
  end(): Promise<void>;
}

export interface CheckCamera {
  /** Whether the browser will put its question before the camera opens. */
  asks(): Promise<boolean>;
  /** Resolves when the picture is on screen. */
  open(): Promise<void>;
  isLive(): boolean;
  /** Keeps the current picture as a still one. */
  freeze(): void;
  /** Stops the camera tracks, synchronously. */
  stop(): void;
}

export interface ArScene<S> {
  /** Renders `session`. After each drawn frame `onDrawn` says whether the
   *  frame had a pose. */
  start(
    session: S,
    onDrawn: (hasPose: boolean) => void,
    onError: (error: unknown) => void
  ): Promise<void>;
}

export interface CheckDeps<S extends ArSession> {
  readonly store: CheckStore;
  readonly camera: CheckCamera;
  readonly requestSession: () => Promise<S>;
  readonly scene: ArScene<S>;
  readonly now: () => number;
}

/** "NotAllowedError: ...": the name first, it is what tells causes apart. */
export function errorName(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error);
  const { name, message } = error as { name?: unknown; message?: unknown };
  return [name, message].filter((part) => part).join(': ');
}

function isRefusal(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'NotAllowedError';
}

export function createCheckFlow<S extends ArSession>(deps: CheckDeps<S>) {
  const { store, camera, scene, now } = deps;
  let session: S | null = null;

  async function openCamera(): Promise<void> {
    store.dispatch(checkActions.cameraOpening({ asks: false }));
    if (await camera.asks()) {
      store.dispatch(checkActions.cameraOpening({ asks: true }));
    }
    try {
      await camera.open();
      store.dispatch(checkActions.cameraLive());
    } catch (error) {
      store.dispatch(
        checkActions.cameraFailed({
          refused: isRefusal(error),
          error: errorName(error),
        })
      );
    }
  }

  async function backToCamera(): Promise<void> {
    store.dispatch(checkActions.tryEnded());
    if (!camera.isLive()) await openCamera();
  }

  /** Call from the click handler: everything up to `requestSession` runs
   *  inside the tap, because an await before it could lose the permission
   *  to start AR that the tap gives. */
  async function start(): Promise<void> {
    const { way, step, camera: cameraState } = store.getState();
    if (step !== 'camera' || cameraState !== 'live') return;
    const tap = now();
    camera.freeze();
    if (way === 'stop-first') camera.stop();
    let arrived: S;
    try {
      const request = deps.requestSession();
      store.dispatch(checkActions.tryStarted());
      arrived = await request;
    } catch (error) {
      store.dispatch(checkActions.tryFailed(errorName(error)));
      await backToCamera();
      return;
    }
    const sessionMs = now() - tap;
    if (way === 'stop-after') camera.stop();
    await run(arrived, tap, sessionMs);
  }

  async function run(current: S, tap: number, sessionMs: number) {
    session = current;
    const onEnd = (): void => {
      if (session !== current) return;
      session = null;
      void backToCamera();
    };
    const fail = async (error: unknown): Promise<void> => {
      if (session !== current) return;
      store.dispatch(checkActions.tryFailed(errorName(error)));
      // A rejected end() may never fire 'end', so the page resets here.
      await current.end().catch(onEnd);
    };
    current.addEventListener('end', onEnd);
    store.dispatch(
      checkActions.sessionArrived({
        sessionMs,
        features: current.enabledFeatures ? [...current.enabledFeatures] : null,
      })
    );

    let framed = false;
    let posed = false;
    const onDrawn = (hasPose: boolean): void => {
      if (session !== current || posed) return;
      const ms = now() - tap;
      if (!framed) store.dispatch(checkActions.firstFrame(ms));
      framed = true;
      if (hasPose) store.dispatch(checkActions.firstPose(ms));
      posed = hasPose;
    };
    try {
      await scene.start(current, onDrawn, (error) => void fail(error));
    } catch (error) {
      await fail(error);
    }
  }

  return {
    openCamera,
    start,
    /** Ends AR; the page returns to the camera on the session's 'end'. */
    async end(): Promise<void> {
      const current = session;
      if (current === null) return;
      await current.end().catch((error: unknown) => {
        if (session !== current) return;
        store.dispatch(checkActions.tryFailed(errorName(error)));
        session = null;
        return backToCamera();
      });
    },
    answer(black: boolean): void {
      store.dispatch(checkActions.answered(black));
    },
  };
}

export type CheckFlow = ReturnType<typeof createCheckFlow>;
