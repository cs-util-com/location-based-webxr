import { describe, expect, it } from "vitest";

import { SHIM_IMPORT_KEY } from "./splat-js.js";
import {
  keepScript,
  startAddress,
  workerShimSource,
} from "./trainer-worker-spawn.js";

describe("workerShimSource", () => {
  // Why: the shim is the module the worker starts from; an address with a
  // quote in it must stay one string, never become code.
  it("imports exactly the given address", () => {
    expect(workerShimSource("https://a.test/w.js?x=1")).toContain(
      'import "https://a.test/w.js?x=1";\n',
    );
    expect(workerShimSource('https://a.test/"x".js')).toContain(
      'import "https://a.test/\\"x\\".js";\n',
    );
  });

  // Why: the worker loads Splat.js only through this importer, and an
  // import() takes its referrer policy from the module it is written in.
  // Written in the blob: module, the request names no page; written in a
  // module this site serves, it sent this page's address to the CDN as the Referer (seen in
  // the browser test of the GPU trainer).
  it("leaves an import() written in the shim itself under the shared key", () => {
    const src = workerShimSource("https://a.test/w.js");
    expect(
      src.startsWith(
        `globalThis[${JSON.stringify(SHIM_IMPORT_KEY)}] = (u) => import(u);\n`,
      ),
    ).toBe(true);
  });
});

describe("keepScript", () => {
  const url = "https://a.test/w.js";
  const answer = (body: string, status: number, type: string) => () =>
    Promise.resolve(
      new Response(body, { status, headers: { "content-type": type } }),
    );

  // Why: an update of the site removes the worker script. A page that was
  // open before could train once and then failed at every further start.
  it("gives an address for a copy that needs the site no more", async () => {
    let kept: Blob | null = null;
    const address = await keepScript(
      url,
      answer("work()", 200, "text/javascript; charset=utf-8"),
      (b) => {
        kept = b;
        return "blob:kept";
      },
    );
    expect(address).toBe("blob:kept");
    expect(await (kept as Blob | null)?.text()).toBe("work()");
    expect((kept as Blob | null)?.type).toBe("text/javascript");
  });

  // Why: anything but the script must leave the page as it works today, with
  // the script's own address, never start a worker from an error page.
  it.each([
    ["a missing file", answer("", 404, "text/javascript")],
    ["a page in its place", answer("<html>", 200, "text/html")],
    ["no connection", () => Promise.reject(new TypeError("offline"))],
  ])("gives none for %s", async (_what, fetchIt) => {
    const address = await keepScript(url, fetchIt, () => "blob:wrong");
    expect(address).toBeNull();
  });
});

// Why: keeping a copy helps nobody when the next worker still starts from the
// site's address, and a copy that failed must not stop one from starting.
describe("startAddress", () => {
  it("is the script's own until there is a copy, then the copy's", async () => {
    const kept = Promise.resolve("blob:kept");
    const address = startAddress("https://a.test/w.js", kept);
    expect(address()).toBe("https://a.test/w.js");
    await kept;
    expect(address()).toBe("blob:kept");
  });

  it("stays the script's own without a copy", async () => {
    const kept = Promise.resolve(null);
    const address = startAddress("https://a.test/w.js", kept);
    await kept;
    expect(address()).toBe("https://a.test/w.js");
  });
});
