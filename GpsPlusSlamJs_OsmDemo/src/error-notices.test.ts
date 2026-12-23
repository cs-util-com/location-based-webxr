import { describe, expect, it } from "vitest";

import { createErrorNotices } from "./error-notices.js";

describe("createErrorNotices", () => {
  // Why this test matters: a widening run draws the city once per pass. A 3D
  // view that throws would raise the same toast at each of them, and each one
  // replaces whatever other notice is on the screen.
  it("knows an identical message once per run", () => {
    const notices = createErrorNotices();
    notices.startOver();
    const passes = [2, 3, 4, 5, 6].map(() =>
      notices.isNew("3D view: context lost"),
    );
    expect(passes).toEqual([true, false, false, false, false]);
    // Another failure of the same run is news.
    expect(notices.isNew("map: no canvas")).toBe(true);
  });

  // Why this test matters: a view that is still broken after the next click
  // must say so again, or the user takes the silence for a repaired view.
  it("tells it again in the next run", () => {
    const notices = createErrorNotices();
    notices.startOver();
    notices.isNew("3D view: context lost");
    notices.startOver();
    expect(notices.isNew("3D view: context lost")).toBe(true);
  });

  // Why this test matters: a dead worker rejects every open call, so the
  // terrain, the grid and the refresh report their own failures right after
  // it. The toast holds one text: the last of them would hide the only
  // message that says why nothing works any more. A refused location has its
  // own cause, but no location helps a page that can draw no map.
  it("shows the dead worker's message in place of any later one", () => {
    const notices = createErrorNotices();
    expect(notices.toShow("terrain failed: offline")).toBe(
      "terrain failed: offline",
    );
    notices.workerDied("the worker failed: out of memory");
    expect(notices.toShow("the worker failed: out of memory")).toBe(
      "the worker failed: out of memory",
    );
    expect(notices.toShow("terrain failed: worker died")).toBe(
      "the worker failed: out of memory",
    );
    expect(notices.toShow("location denied")).toBe(
      "the worker failed: out of memory",
    );
    // A new run asks the dead worker again and changes nothing.
    notices.startOver();
    expect(notices.toShow("grid failed: worker died")).toBe(
      "the worker failed: out of memory",
    );
    // The first cause stays: a second one is its consequence.
    notices.workerDied("the worker failed: again");
    expect(notices.toShow("x")).toBe("the worker failed: out of memory");
  });
});
