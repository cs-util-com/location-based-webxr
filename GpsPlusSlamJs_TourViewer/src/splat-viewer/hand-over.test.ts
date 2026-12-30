/**
 * Why these tests matter: two tabs that miss each other leave a person before
 * a viewer that waits, and an answer meant for another one would show them
 * another walk. Node's channel does not take a Blob, so a small one takes its
 * place; the browser's own is in `playwright-tests/splat-viewer.spec.js`.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  askForWalk,
  canHandOver,
  offerWalk,
  pageName,
  viewerLink,
} from "./hand-over.js";

/** Every other open channel of the same name hears a message, a little later
 *  and as a copy. */
class FakeChannel extends EventTarget {
  static readonly open = new Set<FakeChannel>();
  constructor(readonly name: string) {
    super();
    FakeChannel.open.add(this);
  }
  postMessage(data: unknown): void {
    const copy = structuredClone(data);
    queueMicrotask(() => {
      for (const other of FakeChannel.open) {
        if (other === this || other.name !== this.name) continue;
        other.dispatchEvent(new MessageEvent("message", { data: copy }));
      }
    });
  }
  close(): void {
    FakeChannel.open.delete(this);
  }
}
beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", FakeChannel);
});

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

const offer = (...args: Parameters<typeof offerWalk>): void => {
  stops.push(offerWalk(...args));
};
const walk = (name: string) => ({
  manifest: { name },
  splats: new Map([[2, new Blob([name])]]),
});

it("hands over the walk of the page that is asked, and the stretch asked for", async () => {
  offer("a", (stretch) => walk(`a${String(stretch)}`));
  offer("b", () => walk("b"));
  const got = await askForWalk({ from: "a", stretch: 2 });
  expect(got?.manifest).toEqual({ name: "a2" });
  expect(await got?.splats.get(2)?.text()).toBe("a2");
});

it("answers two viewers that ask at once each their own question", async () => {
  offer("a", (stretch) => walk(String(stretch)));
  const got = await Promise.all(
    [1, null].map((stretch) => askForWalk({ from: "a", stretch })),
  );
  expect(got.map((g) => g?.manifest)).toEqual([
    { name: "1" },
    { name: "null" },
  ]);
});

it("gives up when nobody answers, or has nothing to show", async () => {
  offer("a", () => null);
  expect(await askForWalk({ from: "a", stretch: null }, 50)).toBeNull();
  expect(await askForWalk({ from: "gone", stretch: null }, 50)).toBeNull();
});

it("does not take what is no answer", async () => {
  const other = new BroadcastChannel("splat-viewer.hand-over");
  stops.push(() => other.close());
  other.addEventListener("message", (event) => {
    const { nonce } = (event as MessageEvent<{ nonce: string }>).data;
    for (const parts of [null, {}, { splats: new Map([[1, "text"]]) }]) {
      other.postMessage({ kind: "answer", nonce, parts });
    }
  });
  expect(await askForWalk({ from: "a", stretch: null }, 100)).toBeNull();
});

it("leaves no channel open on either side", async () => {
  const stop = offerWalk("a", () => walk("a"));
  await askForWalk({ from: "a", stretch: null });
  await askForWalk({ from: "gone", stretch: null }, 20);
  stop();
  expect(FakeChannel.open.size).toBe(0);
});

// Why: a throw here would take the whole trainer page along, or leave the
// viewer before its cover for ever.
it("does nothing where the browser has no such channel", async () => {
  expect(canHandOver()).toBe(true);
  vi.stubGlobal("BroadcastChannel", undefined);
  expect(canHandOver()).toBe(false);
  expect(() => offerWalk("a", () => walk("a"))()).not.toThrow();
  expect(await askForWalk({ from: "a", stretch: null })).toBeNull();
});

it("names a page so that no two share a walk, and links to it", () => {
  expect(pageName()).toMatch(/^[0-9a-f]{16}$/);
  expect(pageName()).not.toBe(pageName());
  expect(viewerLink({ from: "ab", stretch: null })).toBe("../view/?from=ab");
  expect(viewerLink({ from: "ab", stretch: 3 })).toBe(
    "../view/?from=ab&stretch=3",
  );
  expect(viewerLink({ from: "ab", stretch: 3, version: "sharper" })).toBe(
    "../view/?from=ab&stretch=3&version=sharper",
  );
});

// Why: two links side by side open the two versions of one stretch; an ask
// that lost its version would show the same splat twice and call it a choice.
it("hands over the version of the stretch that is asked for", async () => {
  offer("a", (_stretch, version) => walk(String(version)));
  const of = async (version?: "first" | "sharper") =>
    (
      await askForWalk({
        from: "a",
        stretch: 2,
        ...(version === undefined ? {} : { version }),
      })
    )?.manifest;
  expect(await of("sharper")).toEqual({ name: "sharper" });
  expect(await of("first")).toEqual({ name: "first" });
  expect(await of()).toEqual({ name: "undefined" });
});
