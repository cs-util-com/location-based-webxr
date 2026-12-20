/**
 * Why these tests matter: outdoors there is no second chance to load a
 * missing file. The host forwards one spelling of the address to the other,
 * so both have to be kept, whichever was opened.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { keepOffline, loadedFiles, pageAddresses } from "./offline-copy";

const BOTH = [
  "https://example.org/tour/two-phones-check",
  "https://example.org/tour/two-phones-check.html",
];

describe("pageAddresses", () => {
  it.each(["", ".html", ".html?from=mail#top"])(
    "names both spellings for an address ending in %j",
    (end) => {
      expect(
        pageAddresses(`https://example.org/tour/two-phones-check${end}`),
      ).toEqual(BOTH);
    },
  );
});

describe("loadedFiles", () => {
  it("takes the site's own files once, without the page itself", () => {
    const names = [
      "https://example.org/tour/assets/a.js",
      "https://example.org/tour/assets/zxing.wasm",
      "https://example.org/tour/assets/a.js",
      "https://example.org.evil.test/b.js",
      BOTH[0]!,
    ].map((name) => ({ name }));
    expect(loadedFiles(names, BOTH[1]!)).toEqual([
      "https://example.org/tour/assets/a.js",
      "https://example.org/tour/assets/zxing.wasm",
    ]);
  });

  // Why this test matters: the live host puts its own measuring script into
  // the page, and that script's address refuses to be read. With it in the
  // list no copy was ever complete on the live site, while every test host
  // passed.
  it("leaves out what the host itself adds to the page", () => {
    const names = [
      "https://example.org/cdn-cgi/rum?",
      "https://example.org/cdn-cgi/speculation",
      "https://example.org/tour/assets/a.js",
    ].map((name) => ({ name }));
    expect(loadedFiles(names, BOTH[1]!)).toEqual([
      "https://example.org/tour/assets/a.js",
    ]);
  });
});

describe("keepOffline", () => {
  afterEach(() => void vi.unstubAllGlobals());

  const SITE = "https://example.org/tour";
  const pageWith = (file: string): string =>
    `<link rel="icon" href="data:," /><script src="/tour/assets/${file}"></script>`;

  /** A browser that loaded `old.js` and keeps the page of that build. */
  function browser(html: string, refused: string | null = null) {
    const kept = new Map(
      [...BOTH, `${SITE}/assets/old.js`].map((url) => [url, "old"]),
    );
    const register = vi.fn(() => Promise.resolve());
    vi.stubGlobal("location", { href: BOTH[0]! });
    vi.stubGlobal("performance", {
      getEntriesByType: () => [{ name: `${SITE}/assets/old.js` }],
    });
    vi.stubGlobal("fetch", (url: string) =>
      Promise.resolve(new Response(BOTH.includes(url) ? html : "new")),
    );
    vi.stubGlobal("navigator", {
      serviceWorker: { register, ready: Promise.resolve() },
    });
    const cache = {
      async put(url: string, response: Response) {
        if (url === refused) throw new Error("The phone is full.");
        kept.set(url, await response.text());
      },
      keys: () => Promise.resolve([...kept.keys()].map((url) => ({ url }))),
      delete: (url: string) => Promise.resolve(kept.delete(url)),
    };
    vi.stubGlobal("caches", { open: () => Promise.resolve(cache) });
    return { kept, register };
  }

  // Why this test matters: outdoors the page opens by either address, and
  // only with every file it asks for.
  it("keeps the page and its files", async () => {
    const html = pageWith("old.js");
    const { kept, register } = browser(html);
    await keepOffline();
    expect([...kept.values()]).toEqual([html, html, "new"]);
    expect(register).toHaveBeenCalledOnce();
  });

  // Why this test matters: a version published while the page is open asks
  // for files this visit never loaded. The page would say "Ready" and stay
  // white outdoors.
  it("refuses a page of a newer version than its files", async () => {
    const { kept } = browser(pageWith("new.js"));
    await expect(keepOffline()).rejects.toThrow("newer version");
    expect([...kept.values()]).toEqual(["old", "old", "old"]);
  });

  // Why this test matters: a new page without its files is blank outdoors;
  // the old one still works.
  it("leaves the old page when a file cannot be kept", async () => {
    const { kept } = browser(pageWith("old.js"), `${SITE}/assets/old.js`);
    await expect(keepOffline()).rejects.toThrow("The phone is full.");
    expect(BOTH.map((url) => kept.get(url))).toEqual(["old", "old"]);
  });
});
