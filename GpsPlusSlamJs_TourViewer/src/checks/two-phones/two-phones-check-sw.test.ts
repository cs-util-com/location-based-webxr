/**
 * Why these tests matter: the worker stands between the person and every
 * later version of the page. Answering with the copy too often keeps an old
 * page for ever; too seldom, and nothing opens outdoors.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WORKER = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../public/two-phones-check-sw.js",
  ),
  "utf8",
);
const PAGE = "https://example.org/tour/two-phones-check.html";
const FILE = "https://example.org/tour/assets/page-abc.js";
const KEPT = [PAGE, FILE];
const COPY = { name: "copy" };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** What the worker answers when the network does `fetched`. */
async function answerTo(
  url: string,
  fetched: () => Promise<unknown>,
  mode = "navigate",
): Promise<unknown> {
  const listeners = new Map<string, (event: unknown) => void>();
  const worker = {
    addEventListener: (type: string, on: (event: unknown) => void) =>
      void listeners.set(type, on),
    location: new URL(PAGE),
  };
  const caches = {
    open: () =>
      Promise.resolve({
        match: (key: string | { url: string }) =>
          Promise.resolve(
            KEPT.includes(typeof key === "string" ? key : key.url)
              ? COPY
              : undefined,
          ),
      }),
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the worker is a plain script and exports nothing.
  const run = new Function("self", "caches", "fetch", WORKER) as (
    ...parts: unknown[]
  ) => void;
  run(worker, caches, fetched);
  let answer: Promise<unknown> = Promise.resolve(null);
  listeners.get("fetch")!({
    request: { method: "GET", mode, url },
    respondWith: (given: Promise<unknown>) => void (answer = given),
  });
  await vi.advanceTimersByTimeAsync(5000);
  return answer;
}

describe("the worker of the offline copy", () => {
  // The host sends the address with ".html" on to the one without. A worker
  // gets that as an answer that is not "ok", and must hand it on.
  it("hands on the host's way to the other spelling", async () => {
    const redirect = { ok: false, type: "opaqueredirect" };
    expect(await answerTo(PAGE, () => Promise.resolve(redirect))).toBe(
      redirect,
    );
  });

  // Why this test matters: the copy first would show an old version for
  // ever, also to a phone with internet.
  it("gives the page of the network when there is one", async () => {
    const page = { ok: true, type: "basic" };
    expect(await answerTo(PAGE, () => Promise.resolve(page))).toBe(page);
  });

  it.each([
    ["fails", () => Promise.reject(new TypeError("offline"))],
    [
      "answers with an error",
      () => Promise.resolve({ ok: false, type: "basic" }),
    ],
    ["hangs", () => new Promise(() => undefined)],
  ])("gives the copy when the network %s", async (_name, fetched) => {
    expect(await answerTo(PAGE, fetched)).toBe(COPY);
  });

  // Why this test matters: a file's name changes with its content, so the
  // copy is right, and outdoors a question to the network only costs time.
  it("gives built files from the copy without asking", async () => {
    const fetched = vi.fn(() => Promise.resolve({ ok: true }));
    expect(await answerTo(FILE, fetched, "no-cors")).toBe(COPY);
    expect(fetched).not.toHaveBeenCalled();
  });

  // A link that was shared carries a query; the page is kept without one.
  it("opens the copy for an address with a query", async () => {
    const offline = (): Promise<never> => Promise.reject(new TypeError());
    expect(await answerTo(`${PAGE}?from=chat`, offline)).toBe(COPY);
  });
});
