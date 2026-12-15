/**
 * The neighbour ring's background fetches, and the second chance of a cell
 * whose fetch failed.
 *
 * Why these tests matter: a public map server refuses requests under load,
 * and a refused neighbour cell used to stay empty ground until the user moved
 * to another cell. Asking again must not break what the queue promises: one
 * background request at a time, never while the user's own update runs, and
 * an end to the asking, because the servers are donated. Nor may it reopen
 * the ring's "ready", or an orbit would wait minutes for a server that is
 * down.
 *
 * @see ring-prefetch.ts.md
 */

import { describe, expect, it } from "vitest";

import { FAR, HERE, ringPrefetchHarness } from "./ring-prefetch-fixture.js";
import { RING_RETRY_PAUSES_MS } from "./ring-prefetch.js";

const [FIRST, SECOND, THIRD] = RING_RETRY_PAUSES_MS as [number, number, number];

describe("a neighbour cell dropped by a move and wanted again before it settled", () => {
  it("is fetched again without a word to the page", async () => {
    // Why this test matters: the queue neither aborts nor queues a cell that
    // is still in flight, so once its aborted fetch rejects nothing would
    // ask for it again and the ring would stay `loading` for good. Nothing
    // drawn changed, so the page must not be made to refresh for it.
    const h = ringPrefetchHarness();
    h.follow(HERE);
    const cell = h.inFlight();
    h.follow(FAR);
    h.follow(HERE);
    expect(h.inFlight()).toBe(cell);
    await h.answer(false);
    await h.pass(0);
    expect(h.changed()).toBe(0);
    for (let other = 0; other < 6; other++) await h.answer(true);
    expect(h.requested.filter((tile) => tile === cell)).toHaveLength(2);
    expect(h.ring.status()).toMatchObject({ held: 6, settled: true });
  });
});

describe("a neighbour cell whose fetch failed", () => {
  it("is asked for again without a move, and drawn when the second fetch brings it", async () => {
    // Why this test matters: this is the feature. Without the second request a
    // server that refused once leaves empty ground until the user moves, and
    // without the notice the page would never draw the cell that came.
    const h = ringPrefetchHarness();
    const failed = await h.settleWithOneFailure();
    expect(h.requested).toHaveLength(6);
    const changedBefore = h.changed();

    await h.pass(FIRST - 1);
    expect(h.requested).toHaveLength(6);
    await h.pass(1);
    expect(h.requested.slice(6)).toEqual([failed]);

    await h.answer(true);
    expect(h.ring.holds(failed)).toBe(true);
    expect(h.ring.status()).toMatchObject({ held: 6, failed: 0 });
    expect(h.changed()).toBe(changedBefore + 1);
  });

  it("is given up after three more tries, each after a longer pause", async () => {
    // Why this test matters: the map servers are donated and a cell is tens of
    // megabytes. A page left open over a place whose server refuses must not
    // ask for ever.
    const h = ringPrefetchHarness();
    const failed = await h.settleWithOneFailure();
    const changedBefore = h.changed();
    for (const pause of [FIRST, SECOND, THIRD]) {
      const before = h.requested.length;
      await h.pass(pause - 1);
      expect(h.requested).toHaveLength(before);
      await h.pass(1);
      expect(h.requested.slice(before)).toEqual([failed]);
      await h.answer(false);
    }
    expect(FIRST).toBeLessThan(SECOND);
    expect(SECOND).toBeLessThan(THIRD);
    expect(RING_RETRY_PAUSES_MS).toHaveLength(3);
    expect(h.waiting()).toBe(0);
    await h.pass(10 * THIRD);
    expect(h.requested.filter((tile) => tile === failed)).toHaveLength(4);
    // A failure the page already knows of is no news to it.
    expect(h.changed()).toBe(changedBefore);
  });

  it("leaves the ring settled while it waits and while it is fetched again", async () => {
    // Why this test matters: `data-ring` and the orbit wait on `settled`.
    const h = ringPrefetchHarness();
    await h.settleWithOneFailure();
    expect(h.ring.status().settled).toBe(true);
    await h.pass(FIRST);
    expect(h.prefetch.queue.inFlight).toBeDefined();
    expect(h.ring.status()).toMatchObject({
      settled: true,
      held: 5,
      failed: 1,
    });
  });

  it("waits behind the cells never asked for, one request at a time", async () => {
    // Why this test matters: a public server allows a client about two
    // requests at once, and the user's own needs one. A cell never asked for
    // is also the likelier one to come, so the retry goes last.
    const h = ringPrefetchHarness();
    h.follow(HERE);
    const failed = await h.answer(false);
    const second = h.inFlight();
    await h.pass(FIRST);
    expect(h.inFlight()).toBe(second);
    expect(h.requested).toHaveLength(2);
    for (let cell = 0; cell < 5; cell++) await h.answer(true);
    expect(h.requested).toHaveLength(7);
    expect(h.inFlight()).toBe(failed);
  });

  it("is not fetched while the user's own update runs, but after it", async () => {
    // Why this test matters: a background request started during the user's
    // own update can take the slot that update needs, and its cells would then
    // be missing. The retry must not be lost either, only wait.
    const h = ringPrefetchHarness();
    const failed = await h.settleWithOneFailure();
    h.setUpdating(true);
    await h.pass(FIRST);
    expect(h.requested).toHaveLength(6);
    h.setUpdating(false);
    h.prefetch.updatesDone();
    expect(h.requested.slice(6)).toEqual([failed]);
  });

  it("stays left behind after a move, and starts afresh when the user comes back", async () => {
    // Why this test matters: a timer set before the move is still running
    // when the user is back. Were it obeyed, the cell would be asked for again
    // too early, and one of its three tries would be gone.
    const h = ringPrefetchHarness();
    const failed = await h.settleWithOneFailure();
    h.follow(FAR);
    for (let cell = 0; cell < 6; cell++) await h.answer(true);
    await h.pass(FIRST / 2);
    expect(h.requested).toHaveLength(12);

    h.follow(HERE);
    expect(h.inFlight()).toBe(failed);
    await h.answer(false);
    for (let cell = 0; cell < 5; cell++) await h.answer(true);
    const before = h.requested.length;
    // The first visit's timer fires now and must do nothing: this failure is
    // only half its pause old.
    await h.pass(FIRST / 2);
    expect(h.requested).toHaveLength(before);
    await h.pass(FIRST / 2);
    expect(h.requested.slice(before)).toEqual([failed]);
  });
});

describe("a centre cell the server refuses too", () => {
  it("leaves every neighbour cell its turn", async () => {
    // Why this test matters: the list then has seven cells. One cut off its
    // end is never asked for, so the ring never settles and the orbit that
    // waits for it never starts.
    const h = ringPrefetchHarness({ centreIndexed: false });
    h.follow(HERE);
    await h.answer(false);
    while (h.open() > 0) await h.answer(true);
    expect(h.requested).toHaveLength(7);
    expect(h.ring.status()).toMatchObject({ held: 6, settled: true });
  });

  it("is not asked for again by a neighbour's further try", async () => {
    // Why this test matters: the user's own update asks for the centre cell
    // and says so when it fails. A neighbour's try that names it as well asks
    // a donated server, which is refusing already, for tens of megabytes more
    // than the try is about, once per failed neighbour and pause.
    const h = ringPrefetchHarness({ centreIndexed: false });
    h.follow(HERE);
    const centre = await h.answer(false);
    const failed = await h.answer(false);
    for (let cell = 0; cell < 5; cell++) await h.answer(true);
    expect(h.requested).toHaveLength(7);
    expect(h.requested[0]).toBe(centre);

    await h.pass(FIRST);
    expect(h.requested.slice(7)).toEqual([failed]);
    await h.answer(true);
    expect(h.prefetch.queue.inFlight).toBeUndefined();
    expect(h.requested).toHaveLength(8);
  });

  it("is not dropped by a neighbour's try while its own fetch runs", async () => {
    // Why this test matters: the queue aborts a running fetch whose cell the
    // new list leaves out. A try that only named neighbours would throw away
    // the centre's download, the one cell the user stands in.
    const h = ringPrefetchHarness({ centreIndexed: false });
    h.follow(HERE);
    await h.answer(false);
    h.follow(FAR);
    h.follow(HERE);
    // The dropped neighbour settles; the queue goes on with the centre, and
    // the neighbour is stated anew while the centre is being fetched.
    await h.answer(false);
    const centre = h.requested[0]!;
    expect(h.inFlight()).toBe(centre);
    const abortedBefore = h.aborted.length;

    await h.pass(0);
    expect(h.inFlight()).toBe(centre);
    expect(h.aborted).toHaveLength(abortedBefore);
  });
});
