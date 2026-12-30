/**
 * The worker boundary's bookkeeping, driven through an in-process transport.
 *
 * WHY THESE TESTS MATTER. Every failure mode here is a HANG or a LEAK, not a
 * wrong answer — and neither shows up as a failing assertion anywhere else. A
 * reply that is not correlated leaves a promise pending forever; a worker error
 * that is not turned into a rejection does the same; an abort listener that is
 * not removed keeps a resolver (and everything it closes over) alive for the life
 * of the page. A demo that silently stops is indistinguishable from a slow fetch,
 * which is the single hardest thing to debug in this app.
 *
 * None of it needs a real worker, which is the point of `Transport`.
 */

import { describe, expect, it, vi } from "vitest";

import {
  createRpcClient,
  RpcAbortError,
  type Transport,
} from "./rpc-client.js";
import { failedBuildOf, type WorkerEnvelope } from "./protocol.js";

/** Any valid payload: the client passes it on unread. */
const INIT = { startAt: { lat: 0, lng: 0 } };

/** A transport that records what was posted and lets a test reply by hand. */
function fakeTransport() {
  const posted: WorkerEnvelope[] = [];
  let handler: ((data: unknown) => void) | undefined;
  let terminated = false;

  const transport: Transport = {
    post: (message) => {
      posted.push(message);
    },
    listen: (h) => {
      handler = h;
    },
    terminate: () => {
      terminated = true;
    },
  };

  return {
    transport,
    posted,
    get terminated() {
      return terminated;
    },
    reply: (data: unknown) => {
      if (handler === undefined) throw new Error("nothing is listening");
      handler(data);
    },
  };
}

describe("createRpcClient", () => {
  it("resolves a call with the value from the matching reply", async () => {
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);

    const promise = client.call("explain", {
      cell: "abc",
      category: "walkable",
    });
    const sent = fake.posted[0];
    expect(sent?.kind).toBe("explain");

    fake.reply({ id: sent?.id, ok: true, value: undefined });
    await expect(promise).resolves.toBeUndefined();
  });

  it("correlates replies by id, so out-of-order answers reach the right call", async () => {
    // WHY THIS TEST MATTERS. The worker finishes whatever it finishes first —
    // an `explain` resolves in microseconds while the `update` it was asked
    // during is still fetching. Without correlation the first reply to arrive
    // resolves the first promise made, so a cheap call would hand its answer to
    // an expensive one and the snapshot would be an explanation object.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);

    const first = client.call("init", INIT);
    const second = client.call("explain", {
      cell: "abc",
      category: "walkable",
    });
    const [a, b] = fake.posted;

    // Deliberately backwards.
    fake.reply({ id: b?.id, ok: true, value: "second" });
    fake.reply({ id: a?.id, ok: true, value: "first" });

    await expect(first).resolves.toBe("first");
    await expect(second).resolves.toBe("second");
  });

  it("hands steps to their own call before its reply, and none after an abort", async () => {
    // WHY: a step is a scored place. One that reached another call, or came
    // through after the abort, would paint a place the user has left; one
    // taken for the reply would settle the call without its houses.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const payload = { position: { lat: 0, lng: 0 }, category: "walkable" };
    const seen: unknown[] = [];
    const leave = new AbortController();
    const left = client.call("update", payload, {
      signal: leave.signal,
      onStep: (step) => seen.push(["left", step]),
    });
    const stays = client.call("update", payload, {
      onStep: (step) => seen.push(["stays", step]),
    });
    const [a, b] = fake.posted;
    fake.reply({ id: b?.id, step: { snapshot: 1 } });
    leave.abort();
    fake.reply({ id: a?.id, step: { snapshot: 2 } });
    fake.reply({ id: b?.id, step: { scene: 3 } });
    fake.reply({ id: b?.id, ok: true, value: "houses" });
    await expect(left).rejects.toBeInstanceOf(RpcAbortError);
    await expect(stays).resolves.toBe("houses");
    fake.reply({ id: b?.id, step: { scene: 4 } });
    expect(seen).toEqual([
      ["stays", { snapshot: 1 }],
      ["stays", { scene: 3 }],
    ]);
  });

  it("ends a call whose step could not be taken, and the worker's work on it", async () => {
    // WHY: an error that leaves the listener reaches nobody who waits. The
    // call stayed out, the worker went on for seconds, and its reply passed
    // for success although the areas had failed to draw.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const steps: unknown[] = [];
    const broken = new Error("no room for the areas");
    const call = client.call(
      "update",
      { position: { lat: 0, lng: 0 }, category: "walkable" },
      {
        onStep: (step) => {
          steps.push(step);
          throw broken;
        },
      },
    );
    const id = fake.posted[0]?.id;
    expect(() => fake.reply({ id, step: { snapshot: 1 } })).not.toThrow();
    // Neither a further step nor the reply may bring the call back.
    fake.reply({ id, step: { snapshot: 2 } });
    fake.reply({ id, ok: true, value: "houses" });
    await expect(call).rejects.toBe(broken);
    expect(steps).toHaveLength(1);
    // Nobody waits for the houses any more.
    expect(fake.posted[1]).toMatchObject({ kind: "abort", target: id });
  });

  it("rejects on a failure reply rather than leaving the call pending", async () => {
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);

    const promise = client.call("update", {
      position: { lat: 50.94, lng: 6.96 },
      category: "walkable",
    });
    fake.reply({ id: fake.posted[0]?.id, ok: false, message: "Overpass 429" });

    await expect(promise).rejects.toThrow("Overpass 429");
  });

  it("rejects with the worker's stack, where the fault is", async () => {
    // Why this test matters: a failure rebuilt on the page has a stack that
    // points into the RPC listener, so a logged error said nothing about
    // where the worker failed. The reply carries the worker's stack.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const promise = client.call("update", {
      position: { lat: 50.94, lng: 6.96 },
      category: "walkable",
    });
    const stack = "Error: boom\n    at buildCityPart (demo-worker.ts:1:1)";
    fake.reply({ id: fake.posted[0]?.id, ok: false, message: "boom", stack });
    const error = await promise.catch((caught: unknown) => caught);
    expect((error as Error).stack).toBe(stack);
  });

  it("keeps the page's own stack when the reply carries none", async () => {
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const promise = client.call("update", {
      position: { lat: 50.94, lng: 6.96 },
      category: "walkable",
    });
    fake.reply({
      id: fake.posted[0]?.id,
      ok: false,
      message: "boom",
      stack: 7,
    });
    const error = await promise.catch((caught: unknown) => caught);
    expect((error as Error).stack).toContain("boom");
  });

  it("carries a failed city build's choices as a field, not in the text", async () => {
    // Why this test matters: the colour-scheme switch reverts only when the
    // build it waits for failed. Reading that from the message text broke as
    // soon as the text changed; a field on the reply does not, and a failure
    // without it (an Overpass error) must stay an ordinary error.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const update = {
      position: { lat: 50.94, lng: 6.96 },
      category: "walkable",
    };

    const built = client.call("update", update);
    fake.reply({
      id: fake.posted[0]?.id,
      ok: false,
      message: "out of memory",
      failedBuild: {
        colourScheme: "night",
        inventedRoofs: false,
        markings: true,
      },
    });
    const error = await built.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(failedBuildOf(error)).toEqual({
      colourScheme: "night",
      inventedRoofs: false,
      markings: true,
    });

    const fetched = client.call("update", update);
    fake.reply({ id: fake.posted[1]?.id, ok: false, message: "Overpass 429" });
    expect(
      failedBuildOf(await fetched.catch((caught: unknown) => caught)),
    ).toBe(undefined);

    // A malformed field is dropped rather than trusted.
    const odd = client.call("update", update);
    fake.reply({
      id: fake.posted[2]?.id,
      ok: false,
      message: "odd",
      failedBuild: { colourScheme: 7 },
    });
    expect(failedBuildOf(await odd.catch((caught: unknown) => caught))).toBe(
      undefined,
    );

    // Both choices are carried, so the page reverts exactly the switch
    // whose build failed; a reply missing the roofs choice is malformed
    // too, rather than read as "roofs on".
    const partial = client.call("update", update);
    fake.reply({
      id: fake.posted[3]?.id,
      ok: false,
      message: "partial",
      failedBuild: { colourScheme: "night" },
    });
    expect(
      failedBuildOf(await partial.catch((caught: unknown) => caught)),
    ).toBe(undefined);
    // So is one missing the markings choice.
    const noMarkings = client.call("update", update);
    fake.reply({
      id: fake.posted[4]?.id,
      ok: false,
      message: "partial",
      failedBuild: { colourScheme: "night", inventedRoofs: true },
    });
    expect(
      failedBuildOf(await noMarkings.catch((caught: unknown) => caught)),
    ).toBe(undefined);
  });

  it("ignores foreign messages instead of crashing on them", async () => {
    // A worker's channel is shared with anything else that posts to it — a
    // bundler's HMR ping is the common one. A handler that assumes its own
    // shape throws inside an event listener, where nothing catches it.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const promise = client.call("init", INIT);

    expect(() => {
      fake.reply(undefined);
      fake.reply("hello");
      fake.reply({ type: "vite:hmr" });
    }).not.toThrow();

    fake.reply({ id: fake.posted[0]?.id, ok: true, value: "still works" });
    await expect(promise).resolves.toBe("still works");
  });

  it("tells the WORKER about an abort, not just the caller", async () => {
    // WHY THIS TEST MATTERS, and it is the reason abort exists at all. Dropping
    // the reply on this side is easy and useless: the worker would keep
    // fetching ~21 MB for a position the user has left. The observable
    // requirement is the outgoing `abort` message naming the superseded id.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const controller = new AbortController();

    const promise = client.call(
      "update",
      { position: { lat: 50.94, lng: 6.96 }, category: "walkable" },
      { signal: controller.signal },
    );
    const target = fake.posted[0]?.id;
    controller.abort();

    await expect(promise).rejects.toBeInstanceOf(RpcAbortError);
    const abort = fake.posted.find((m) => m.kind === "abort");
    expect(abort).toBeDefined();
    expect(abort).toMatchObject({ kind: "abort", target });
  });

  it("posts nothing at all for an already-aborted signal", async () => {
    // An aborted signal should cost no work. Posting and then cancelling still
    // hands the worker a job to start and stop — and for a fetch that can mean
    // a request already on the wire.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);

    await expect(
      client.call("init", INIT, { signal: AbortSignal.abort() }),
    ).rejects.toBeInstanceOf(RpcAbortError);
    expect(fake.posted).toHaveLength(0);
  });

  it("removes the abort listener once a call settles, so nothing leaks", async () => {
    // A listener left on a long-lived signal keeps the resolver — and the
    // payload it closed over — reachable for the life of the page. Asserted
    // through the signal's own bookkeeping rather than a heap probe.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");

    const promise = client.call("init", INIT, { signal: controller.signal });
    fake.reply({ id: fake.posted[0]?.id, ok: true, value: "done" });
    await promise;

    expect(remove).toHaveBeenCalled();

    // And a later abort of the same signal must not resolve or reject anything.
    expect(() => {
      controller.abort();
    }).not.toThrow();
    expect(fake.posted.some((m) => m.kind === "abort")).toBe(false);
  });

  it("rejects everything pending when disposed, and terminates the transport", async () => {
    // A disposed client with pending calls is a page tearing down. A promise
    // that never settles there keeps whatever awaited it alive with it.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const promise = client.call("init", INIT);

    client.dispose();

    await expect(promise).rejects.toThrow("disposed");
    expect(fake.terminated).toBe(true);
    await expect(client.call("init", INIT)).rejects.toThrow("disposed");
  });
});

describe("createRpcClient — a fatal worker failure", () => {
  it("rejects every pending call, so no caller waits forever", async () => {
    // WHY THIS MATTERS, and a PR review is what surfaced the consequence. A dead
    // worker replies to nothing, so without this every in-flight call stays
    // pending for the life of the page — and the cost is not merely silence.
    //
    // `latestOnly`'s `active` promise never settles, so `busy` stays true forever
    // and `main.ts`'s `loadTerrain(position).finally(() => refresh())` never fires
    // again. The demo ends up in a state whose `loading` phase says error while its
    // cycles still believe work is in flight — wedged, not merely broken.
    //
    // Rejecting loses no information: a worker that will never reply has nothing
    // left to tell any of them.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);

    const init = client.call("init", INIT);
    const update = client.call("update", {
      position: { lat: 50.94, lng: 6.96 },
      category: "walkable",
    });

    client.fail("the worker died");

    await expect(init).rejects.toThrow("the worker died");
    await expect(update).rejects.toThrow("the worker died");
  });

  it("does NOT terminate the transport, unlike dispose", async () => {
    // The distinction that makes `fail` worth having separately: `dispose()` is a
    // page tearing down and terminates the worker; `fail()` is the worker already
    // being gone. Terminating here would be redundant at best, and would discard
    // the `error` event's own diagnostics at worst.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    const pending = client.call("init", INIT);

    client.fail("boom");

    await expect(pending).rejects.toThrow("boom");
    expect(fake.terminated).toBe(false);
  });

  it("rejects a call that ARRIVES AFTER the fatal, rather than posting it to a dead worker", async () => {
    // WHY THIS TEST MATTERS, and why it calls `fail()` exactly ONCE. A worker
    // fires `error` a single time; after that `main.ts` never calls `fail()`
    // again. So the interesting call is the one the *user* triggers afterwards —
    // changing the category re-enters `refresh-cycle.ts`'s `worker.call("update",
    // …)` on a page that is still fully interactive. If that call is merely
    // posted, it never settles: `latestOnly.busy` stays true forever and every
    // cycle chained off it stops, with the status line frozen mid-fetch. That is
    // the same wedge `fail()` exists to prevent, deferred by one interaction.
    //
    // An earlier version of this test called `fail()` a second time and asserted
    // the rejection came from that — which could not fail for the reason its name
    // stated, because production has no second `fail()`.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport);
    client.fail("gone");

    const later = client.call("init", INIT);

    await expect(later).rejects.toThrow("gone");
    // And nothing was handed to a worker that will never answer it.
    expect(fake.posted).toHaveLength(0);
  });
});

describe("createRpcClient notices", () => {
  // WHY: the worker tells the page when a foreground download starts, so the
  // loading overlay can say "loading" only then. The notice has no id, so it
  // must reach the handler and leave every pending call untouched.
  it("hands a notice to onNotice and settles no call", async () => {
    const fake = fakeTransport();
    const onNotice = vi.fn();
    const client = createRpcClient(fake.transport, { onNotice });
    const promise = client.call("explain", {
      cell: "abc",
      category: "walkable",
    });
    fake.reply({ notice: "downloadStarted" });
    expect(onNotice).toHaveBeenCalledWith({ notice: "downloadStarted" });
    const sent = fake.posted[0];
    fake.reply({ id: sent?.id, ok: true, value: "done" });
    await expect(promise).resolves.toBe("done");
    expect(onNotice).toHaveBeenCalledTimes(1);
  });

  it("a throwing notice subscriber does not break replies", async () => {
    // WHY: the notice handler runs inside the transport listener. A throw
    // escaping it would abort that message's handling and surface as an
    // uncaught error in the page, for a purely cosmetic overlay text.
    const fake = fakeTransport();
    const client = createRpcClient(fake.transport, {
      onNotice: () => {
        throw new Error("subscriber broke");
      },
    });
    const promise = client.call("explain", {
      cell: "abc",
      category: "walkable",
    });
    expect(() => {
      fake.reply({ notice: "downloadStarted" });
    }).not.toThrow();
    const sent = fake.posted[0];
    fake.reply({ id: sent?.id, ok: true, value: "done" });
    await expect(promise).resolves.toBe("done");
  });
});
