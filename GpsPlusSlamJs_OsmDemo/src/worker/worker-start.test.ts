/**
 * The worker's start, and the failure that must not be silent.
 *
 * WHY THESE TESTS MATTER. A worker whose file hangs, and one that dies, never
 * reply: every pending call waits for ever, and an `error` event names no call
 * that could be rejected. The page would stand still like on a slow line, with
 * no way to tell the two apart. `rpc-client.test.ts` runs on a made-up
 * transport and cannot see any of this.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASK_AGAIN_MS,
  startWorker,
  WORKER_STARTED,
  type StartingWorker,
} from "./worker-start.js";

/** A `Worker` that does only what the test says. */
function fakeWorker(again: boolean) {
  const target = new EventTarget();
  const posted: unknown[] = [];
  const fake = {
    again,
    posted,
    terminated: false,
    says(data: unknown) {
      target.dispatchEvent(new MessageEvent("message", { data }));
    },
    starts: () => {
      fake.says(WORKER_STARTED);
    },
    fails(message?: string) {
      const event = new Event("error");
      target.dispatchEvent(
        message === undefined ? event : Object.assign(event, { message }),
      );
    },
    worker: {
      postMessage: (message: unknown) => posted.push(message),
      addEventListener: target.addEventListener.bind(target),
      terminate: () => {
        fake.terminated = true;
      },
    } as unknown as StartingWorker,
  };
  return fake;
}

const INIT = { id: 1, kind: "init", payload: {} } as const;

function start() {
  const workers: ReturnType<typeof fakeWorker>[] = [];
  const onFatal = vi.fn();
  const received: unknown[] = [];
  const transport = startWorker((again) => {
    const fake = fakeWorker(again);
    workers.push(fake);
    return fake.worker;
  }, onFatal);
  transport.listen((data) => received.push(data));
  transport.post(INIT);
  return { workers, onFatal, received, transport };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a worker that starts", () => {
  it("gets what was posted before and after, and its replies come through", () => {
    const { workers, received, transport } = start();
    const [first] = workers;
    expect(first!.posted).toEqual([]);
    first!.starts();
    transport.post({ ...INIT, id: 2 });
    expect(first!.posted).toEqual([INIT, { ...INIT, id: 2 }]);
    first!.says({ id: 1, ok: true });
    // The word that it started is no message of the page's.
    expect(received).toEqual([{ id: 1, ok: true }]);
    vi.advanceTimersByTime(10 * ASK_AGAIN_MS);
    expect(workers).toHaveLength(1);
  });

  it("is reported when it dies later", () => {
    const { workers, onFatal, received } = start();
    workers[0]!.starts();
    workers[0]!.fails("out of memory");
    expect(onFatal).toHaveBeenCalledExactlyOnceWith("out of memory");
    expect(workers).toHaveLength(1);
    expect(received).toEqual([]);
  });
});

describe("a worker whose file does not arrive", () => {
  it("is asked for once more, and the second one is used", () => {
    const { workers, received } = start();
    vi.advanceTimersByTime(ASK_AGAIN_MS - 1);
    expect(workers).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(workers.map(({ again }) => again)).toEqual([false, true]);
    // The first may be nearly there: it is not stopped for the second.
    expect(workers[0]!.terminated).toBe(false);
    workers[1]!.starts();
    expect(workers[1]!.posted).toEqual([INIT]);
    expect(workers[0]!.terminated).toBe(true);
    // Its last word, already on its way, starts nothing.
    workers[0]!.starts();
    expect(workers[0]!.posted).toEqual([]);
    workers[1]!.says({ id: 1, ok: true });
    expect(received).toEqual([{ id: 1, ok: true }]);
    vi.advanceTimersByTime(10 * ASK_AGAIN_MS);
    expect(workers).toHaveLength(2);
  });

  it("is still used when it comes before the second one", () => {
    const { workers } = start();
    vi.advanceTimersByTime(ASK_AGAIN_MS);
    workers[0]!.starts();
    expect(workers[0]!.posted).toEqual([INIT]);
    expect(workers[1]!.terminated).toBe(true);
  });

  it("is asked for again at once when it failed, and reported when both did", () => {
    const { workers, onFatal } = start();
    workers[0]!.fails();
    expect(workers).toHaveLength(2);
    expect(onFatal).not.toHaveBeenCalled();
    workers[1]!.fails();
    expect(onFatal).toHaveBeenCalledExactlyOnceWith("its file did not load");
    vi.advanceTimersByTime(10 * ASK_AGAIN_MS);
    expect(workers).toHaveLength(2);
  });

  it("is not reported while the other request goes on", () => {
    const { workers, onFatal } = start();
    vi.advanceTimersByTime(ASK_AGAIN_MS);
    workers[1]!.fails();
    expect(onFatal).not.toHaveBeenCalled();
    workers[0]!.starts();
    expect(workers[0]!.posted).toEqual([INIT]);
  });
});

it("ends every worker with the page, and asks for none after that", () => {
  const { workers, transport } = start();
  transport.terminate();
  vi.advanceTimersByTime(10 * ASK_AGAIN_MS);
  expect(workers.map(({ terminated }) => terminated)).toEqual([true]);
});
