import { describe, expect, it } from "vitest";

import {
  isWorkerEnvelope,
  isWorkerNotice,
  isWorkerReply,
  isWorkerStep,
  type WorkerCallKind,
} from "./protocol.js";

/**
 * Every call kind, as a `Record` over the union: a kind added to
 * `WorkerCalls` and missing here is a type error in `typecheck:tests`, so
 * this list cannot fall behind the protocol the way the guard's own set did.
 */
const EVERY_KIND = {
  init: true,
  update: true,
  cityPart: true,
  cellMesh: true,
  explain: true,
  geoEvent: true,
  planRoute: true,
  terrain: true,
  terrainUpgrade: true,
  forestTile: true,
} satisfies Record<WorkerCallKind, true>;

describe("isWorkerEnvelope", () => {
  // WHY: the worker's `message` handler drops anything this guard rejects,
  // and a dropped request is a promise that never settles. `terrainUpgrade`
  // was missing from the guard's set, so OsmDemo's DEM upgrade waited forever
  // and never reached the page; nothing failed, because every test used a
  // fake worker.
  it.each(Object.keys(EVERY_KIND))("accepts a %s request", (kind) => {
    expect(isWorkerEnvelope({ id: 1, kind, payload: {} })).toBe(true);
  });

  // WHY: the guard is also what keeps foreign messages (devtools, other
  // libraries posting to the worker) from being dispatched as calls.
  it("rejects an unknown kind, a missing id and a malformed abort", () => {
    expect(isWorkerEnvelope({ id: 1, kind: "nope", payload: {} })).toBe(false);
    expect(isWorkerEnvelope({ kind: "init", payload: {} })).toBe(false);
    expect(isWorkerEnvelope({ id: 1, kind: "abort" })).toBe(false);
    expect(isWorkerEnvelope({ id: 1, kind: "abort", target: 3 })).toBe(true);
    expect(isWorkerEnvelope(null)).toBe(false);
  });
});

describe("isWorkerNotice", () => {
  // WHY: a notice is the worker's one unsolicited message (a foreground tile
  // download started). It must never be mistaken for a reply, or it would
  // settle some pending call, and a reply must never be mistaken for a notice.
  it("accepts a download notice and nothing a reply could be", () => {
    const notice = { notice: "downloadStarted" };
    expect(isWorkerNotice(notice)).toBe(true);
    expect(isWorkerReply(notice)).toBe(false);
    expect(isWorkerNotice({ id: 1, ok: true, value: undefined })).toBe(false);
    expect(isWorkerNotice({ notice: "somethingElse" })).toBe(false);
    expect(isWorkerNotice(null)).toBe(false);
    // A reply that carries a stray `notice` field is still a reply: the
    // client checks notices first, so accepting it here would swallow the
    // reply and leave its call pending forever.
    const replyWithNotice = {
      id: 1,
      ok: true,
      value: undefined,
      notice: "downloadStarted",
    };
    expect(isWorkerReply(replyWithNotice)).toBe(true);
    expect(isWorkerNotice(replyWithNotice)).toBe(false);
  });

  // WHY: both come under the call's id. A step taken for the reply would end
  // the call without its houses; a reply taken for a step would never end it.
  it("tells a step from a reply", () => {
    const step = { id: 1, step: { snapshot: {} } };
    expect(isWorkerStep(step)).toBe(true);
    expect(isWorkerReply(step)).toBe(false);
    const reply = { id: 1, ok: true, value: undefined, step: {} };
    expect(isWorkerStep(reply)).toBe(false);
    expect(isWorkerReply(reply)).toBe(true);
    for (const other of [null, 1, { step: {} }, { id: 1 }]) {
      expect(isWorkerStep(other)).toBe(false);
    }
  });

  // WHY: this notice is all that makes the page draw a missing own cell that
  // came on a later try. A guard that refused it would download the cell and
  // leave the city empty.
  it("accepts the notice that the user's own cell arrived", () => {
    expect(isWorkerNotice({ notice: "ownCellArrived" })).toBe(true);
  });

  // WHY: the worker tells the page a neighbour
  // cell arrived, and the page redraws on it. A guard that refused the new
  // kind would drop every arrival and the ring would never be drawn.
  it("accepts a ring notice with the ring's state, and never on a reply", () => {
    const ring = { wanted: 6, held: 1, failed: 0, settled: false, version: 1 };
    const notice = { notice: "ringChanged", ring };
    expect(isWorkerNotice(notice)).toBe(true);
    expect(isWorkerReply(notice)).toBe(false);
    expect(isWorkerNotice({ id: 2, ok: true, value: 1, ...notice })).toBe(
      false,
    );
    // Without the state the page could not tell an arrival from a failure.
    expect(isWorkerNotice({ notice: "ringChanged" })).toBe(false);
  });
});
