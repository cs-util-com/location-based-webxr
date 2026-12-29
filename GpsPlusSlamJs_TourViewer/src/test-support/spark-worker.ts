/**
 * The browser's `Worker` for Spark in a test that runs in Node: Spark starts
 * its reader from a script in a `blob:` or `data:` address, which Node's own
 * worker threads can run once they have the few names a browser's worker has.
 */
import { Worker as Thread } from "node:worker_threads";

import type { SpzDecoder } from "../splat-view/read-splat-package.js";
import { splatDecoder } from "../splat-view/splat-layer.js";

const NAMES = `
const { parentPort } = require("node:worker_threads");
globalThis.self = globalThis;
globalThis.postMessage = (m, o) => parentPort.postMessage(m, o?.transfer ?? o);
const ways = new Map();
globalThis.addEventListener = (type, heard) => {
  ways.set(heard, (data) => heard({ data }));
  parentPort.on(type, ways.get(heard));
};
globalThis.removeEventListener = (type, heard) =>
  parentPort.off(type, ways.get(heard));
parentPort.on("message", (data) => globalThis.onmessage?.({ data }));
`;

class SparkWorker {
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  private readonly thread: Promise<Thread>;

  constructor(address: string) {
    this.thread = this.start(address);
  }
  private async start(address: string): Promise<Thread> {
    const script = await (await fetch(address)).text();
    const thread = new Thread(NAMES + script, { eval: true });
    // Spark keeps its workers for good; the test run must end all the same.
    thread.unref();
    return thread.on("message", (data) => this.onmessage?.({ data }));
  }
  addEventListener(): void {}
  postMessage(
    message: unknown,
    options?: { readonly transfer?: ArrayBuffer[] },
  ): void {
    void this.thread.then((t) =>
      t.postMessage(message, options?.transfer ?? []),
    );
  }
  terminate(): void {
    void this.thread.then((t) => t.terminate());
  }
}

/** The page's own reader of SPZ files, for a test in Node. The zip library
 *  would take a global `Worker` too, so it is there only while Spark reads. */
export const sparkInNode: SpzDecoder = async () => {
  const decode = await splatDecoder();
  return async (spz) => {
    const names = globalThis as { Worker?: unknown };
    const before = names.Worker;
    names.Worker = SparkWorker;
    try {
      return await decode(spz);
    } finally {
      names.Worker = before;
    }
  };
};
