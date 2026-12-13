import { describe, expect, it } from 'vitest';
import type { LabGrab } from './burst-lab-burst';
import { createLabScene, type LabRenderer } from './burst-lab-scene';
import type { XrSessionLike } from './burst-lab-session';

function fakes() {
  let resolveSession: () => void = () => undefined;
  let loop: ((time: number, frame?: XRFrame) => void) | null = null;
  const style = { display: 'none' };
  const renderer: LabRenderer = {
    xr: {
      setSession: () =>
        new Promise<void>((resolve) => {
          resolveSession = resolve;
        }),
      getReferenceSpace: () => ({}) as XRReferenceSpace,
    },
    domElement: { style },
    setAnimationLoop: (cb) => {
      loop = cb;
    },
    render: () => undefined,
  };
  let released = 0;
  const grabbed: number[] = [];
  const readback = {
    grab: (_f: XRFrame, _s: XRReferenceSpace, t: number) => {
      grabbed.push(t);
      return null as LabGrab | null;
    },
    release: () => {
      released++;
    },
  };
  const listeners: Array<() => void> = [];
  const session: XrSessionLike = {
    end: () => Promise.resolve(),
    addEventListener: (_type, l) => listeners.push(l),
  };
  return {
    scene: createLabScene(renderer, readback),
    session,
    style,
    loop: () => loop,
    released: () => released,
    grabbed,
    resolveSession: () => resolveSession(),
    fireEnd: () => listeners.forEach((l) => l()),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the burst lab scene', () => {
  // Why this test matters: the scene shows the renderer canvas and runs
  // the frame loop only while a session runs, and frees the readback when
  // it ends.
  it('runs the frame loop during the session and cleans up at its end', async () => {
    const f = fakes();
    const frames: Array<number | undefined> = [];
    const started = f.scene.start(f.session, (grab, timeMs) => {
      grab();
      frames.push(timeMs);
    });
    f.resolveSession();
    await started;
    expect(f.style.display).toBe('');
    f.loop()?.(16, {} as XRFrame);
    expect(f.grabbed).toEqual([16]);
    expect(frames).toEqual([16]);
    f.fireEnd();
    expect(f.loop()).toBeNull();
    expect(f.style.display).toBe('none');
    expect(f.released()).toBe(1);
  });

  // Why this test matters: setSession spans a browser round trip. An AR
  // end inside it was missed when the scene listened only after the
  // await: the frame loop kept rendering and the canvas showed as an
  // empty block with no session behind it.
  it('shows nothing and runs no loop when AR ends while the session is set', async () => {
    const f = fakes();
    const started = f.scene.start(f.session, () => undefined);
    await settle();
    f.fireEnd();
    f.resolveSession();
    await started;
    expect(f.loop()).toBeNull();
    expect(f.style.display).toBe('none');
    expect(f.released()).toBe(1);
  });

  // Why this test matters: the renderer is shared by every session. When
  // session A's setSession rejects, the page goes idle and ends A; the
  // user may start B before A's end event arrives. A's end must not stop
  // B's loop, or the page says running while a Capture waits forever for
  // frames that never come.
  it('ignores the end of an earlier session once a newer one started', async () => {
    let loop: ((time: number, frame?: XRFrame) => void) | null = null;
    const style = { display: 'none' };
    let released = 0;
    const outcomes = [
      Promise.reject(new Error('setSession refused')),
      Promise.resolve(),
    ];
    outcomes[0].catch(() => undefined);
    const renderer: LabRenderer = {
      xr: {
        setSession: () => outcomes.shift() ?? Promise.resolve(),
        getReferenceSpace: () => ({}) as XRReferenceSpace,
      },
      domElement: { style },
      setAnimationLoop: (cb) => {
        loop = cb;
      },
      render: () => undefined,
    };
    const scene = createLabScene(renderer, {
      grab: () => null,
      release: () => {
        released++;
      },
    });
    const endsOfA: Array<() => void> = [];
    const sessionA: XrSessionLike = {
      end: () => Promise.resolve(),
      addEventListener: (_type, l) => endsOfA.push(l),
    };
    const sessionB: XrSessionLike = {
      end: () => Promise.resolve(),
      addEventListener: () => undefined,
    };
    await expect(scene.start(sessionA, () => undefined)).rejects.toThrow(
      'setSession refused'
    );
    await scene.start(sessionB, () => undefined);
    endsOfA.forEach((l) => l());
    expect(loop).not.toBeNull();
    expect(style.display).toBe('');
    expect(released).toBe(0);
  });

  // Why this test matters: starts are not serialised, and the newest one
  // owns the renderer. When an older start's setSession resolves after a
  // newer start began, the older start must not install its loop over the
  // newer one's, or the frames go to a session the page no longer runs.
  it('keeps the newer loop when an older setSession resolves late', async () => {
    const loops: Array<((time: number, frame?: XRFrame) => void) | null> = [];
    const pending: Array<() => void> = [];
    const renderer: LabRenderer = {
      xr: {
        setSession: () =>
          new Promise<void>((resolve) => {
            pending.push(resolve);
          }),
        getReferenceSpace: () => ({}) as XRReferenceSpace,
      },
      domElement: { style: { display: 'none' } },
      setAnimationLoop: (cb) => {
        loops.push(cb);
      },
      render: () => undefined,
    };
    const scene = createLabScene(renderer, {
      grab: () => null,
      release: () => undefined,
    });
    const quietSession = (): XrSessionLike => ({
      end: () => Promise.resolve(),
      addEventListener: () => undefined,
    });
    const framesOf = { a: 0, b: 0 };
    const startedA = scene.start(quietSession(), () => {
      framesOf.a++;
    });
    const startedB = scene.start(quietSession(), () => {
      framesOf.b++;
    });
    pending[1]!();
    await startedB;
    pending[0]!();
    await startedA;
    expect(loops).toHaveLength(1);
    loops[0]?.(16, {} as XRFrame);
    expect(framesOf).toEqual({ a: 0, b: 1 });
  });
});
