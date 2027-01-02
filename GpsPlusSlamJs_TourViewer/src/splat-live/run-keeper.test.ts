/**
 * Why these tests matter: this is code that can lose a quarter of an hour of a
 * phone's work, or bring back something else than was there. Every test is
 * about one way to do so: a crash or a refusal after any single step, a second
 * tab, a disk that does not answer, a damaged or a newer record.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { keptBed } from "../test-support/kept-run-bed.js";
import { LINE } from "../test-support/measured-line.js";
import { readStart, startFile } from "./kept-run-format.js";
import {
  idle,
  keeperIn,
  LIVE_DIR,
  runSplat,
  runStart,
  told,
} from "../test-support/live-run-bed.js";

const RESULT = {
  ...{ step: 8000, splats: 9, heldOutDb: null, atCameraDb: 25, photosUsed: 2 },
  speed: { steps: 1, s: 1, restedS: 0 },
};

/** A browser in which a run with a splat of step 500 was left. */
async function left(name = "walk.zip") {
  const bed = keptBed(LIVE_DIR);
  const tab = bed.tab();
  const keeper = keeperIn(tab);
  keeper.begin(runStart(name));
  keeper.splat(runSplat(500));
  await idle();
  tab.die();
  return bed;
}
const foundIn = async (bed: ReturnType<typeof keptBed>) => {
  const tab = bed.tab();
  const found = await told(await keeperIn(tab).look());
  tab.die();
  return found;
};

describe("what an earlier visit left", () => {
  // Why this test matters: this is the promise. All that going on and saving
  // need must be there, as it was, without the recording.
  it("comes back whole", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    const start = runStart();
    const depth = [{ points: [1, 2, 3] }] as never;
    const photos = start.job.photos.map((p) => ({ ...p, depth }));
    keeper.begin({ ...start, job: { ...start.job, photos } });
    keeper.splat(runSplat(500));
    const carry = { radius: 2.5, lastRefine: 2503 };
    keeper.splat(runSplat(3000, { carry }), "now");
    await idle();
    tab.die();
    const found = await keeperIn(bed.tab()).look();
    if (found.kind !== "found") throw new Error(found.kind);
    const { run } = found;
    const [part] = run.parts;
    if (part === undefined) throw new Error("no piece");
    const { photos: blobs, ...rest } = part.start;
    const { photos: were, ...sent } = start;
    // Its text knows no -0.
    const was: unknown = JSON.parse(JSON.stringify(sent));
    // The depth readings only make start splats: they stay behind.
    expect(rest).toEqual(was);
    expect(await Promise.all(blobs.map((b) => b.text()))).toEqual(
      await Promise.all(were.map((b) => b.text())),
    );
    expect(part.splat).toMatchObject({ step: 3000, carry, over: null });
    expect(await part.splat.ply.text()).toBe("splat 3000");
    expect(run.log).toMatch(/stored 3 photos.*\n?.*/);
    expect(await bed.keys()).toHaveLength(3);
  });

  // Why this test matters: a run that goes on after a crash saves its file from
  // what is stored: lines left out here are lost. Damaged ones must not cost
  // the splat.
  it("keeps the measured lines, and the run where they are damaged", async () => {
    const back = async (measurements: unknown) => {
      const start = runStart();
      const source = { ...start.source, measurements } as typeof start.source;
      const { file, textBytes } = startFile({ ...start, source });
      return (await readStart(file, textBytes))?.source;
    };
    const { source } = runStart();
    expect(await back([LINE])).toEqual({ ...source, measurements: [LINE] });
    expect(await back([{ id: "m1" }])).toEqual(source);
    expect(await back(undefined)).toEqual(source);
  });

  // Why this test matters: a run that ended is not to be calculated again, and
  // its score belongs into the saved file.
  it("says that a run had ended, with its score", async () => {
    const bed = await left();
    const keeper = keeperIn(bed.tab());
    await keeper.look();
    keeper.splat(runSplat(8000, { over: "itself", result: RESULT }), "now");
    await idle();
    expect(await foundIn(bed)).toBe("held");
    const again = keptBed(LIVE_DIR);
    const tab = again.tab();
    const other = keeperIn(tab);
    other.begin(runStart());
    other.splat(runSplat(8000, { over: "itself", result: RESULT }), "now");
    await idle();
    tab.die();
    const found = await keeperIn(again.tab()).look();
    expect(found).toMatchObject({
      run: {
        parts: [{ splat: { over: "itself", result: RESULT } }],
        stopped: 0,
      },
    });
  }, 10_000);

  // Why this test matters: twice in a row at the same splat means that going on
  // is what kills the page. Counted wrongly, the page offers it for ever, or
  // warns of a run that only needed a second visit.
  it("counts how often it stopped since the newest splat", async () => {
    const bed = await left();
    const visit = async (then: (k: ReturnType<typeof keeperIn>) => unknown) => {
      const tab = bed.tab();
      const keeper = keeperIn(tab);
      const found = await told(await keeper.look());
      await then(keeper);
      await idle();
      tab.die();
      return found;
    };
    // Looked at and left again: nothing was calculated, nothing stopped.
    expect(await visit(() => {})).toBe("walk.zip splat 500 null 1");
    expect(await visit((k) => k.goOn())).toBe("walk.zip splat 500 null 1");
    expect(await visit((k) => k.goOn())).toBe("walk.zip splat 500 null 2");
    const newer = async (k: ReturnType<typeof keeperIn>) => {
      await k.goOn();
      k.splat(runSplat(1000));
    };
    expect(await visit(newer)).toBe("walk.zip splat 500 null 3");
    expect(await visit((k) => k.enough())).toBe("walk.zip splat 1000 null 1");
    expect(await visit(() => {})).toBe("walk.zip splat 1000 enough 0");
  });
});

/** Steps of the disk that storing one splat takes, and that a test's tab made
 *  before. */
async function eachStep(
  prepare: () => Promise<ReturnType<typeof keptBed>>,
  act: (keeper: ReturnType<typeof keeperIn>) => void,
  check: (bed: ReturnType<typeof keptBed>, at: number) => Promise<void>,
  fault: "dieAt" | "failAt",
): Promise<number> {
  for (let at = 0; ; at++) {
    const bed = await prepare();
    const tab = bed.tab();
    tab[fault] = at;
    const keeper = keeperIn(tab);
    await keeper.look();
    act(keeper);
    await idle();
    const took = tab.steps.length;
    tab.die();
    await check(bed, at);
    if (took < at) return took;
  }
}

describe.each(["dieAt", "failAt"] as const)(
  "a step that goes wrong (%s)",
  (fault) => {
    // Why this test matters: whatever the moment, one whole splat must be there,
    // the old or the new, and nothing of the other may stay for ever.
    it("leaves the splat before or the new one", async () => {
      const seen = new Set<unknown>();
      const steps = await eachStep(
        () => left(),
        (k) => k.splat(runSplat(1000), "now"),
        async (bed) => {
          const found = await foundIn(bed);
          expect([
            "walk.zip splat 500 null 1",
            "walk.zip splat 1000 null 1",
          ]).toContain(found);
          seen.add(found);
          expect(await bed.keys()).toHaveLength(3);
        },
        fault,
      );
      // Creating, writing and closing two files, and deleting one.
      expect(steps).toBeGreaterThanOrEqual(6);
      expect(seen.size).toBe(2);
    });

    // Why this test matters: before its first splat a run is worth nothing; the
    // run of another recording that lies there is.
    it("leaves the other recording's run until this one's splat is there", async () => {
      await eachStep(
        () => left("old.zip"),
        (k) => {
          k.begin(runStart("new.zip"));
          k.splat(runSplat(500));
        },
        async (bed) => {
          expect([
            "old.zip splat 500 null 1",
            "new.zip splat 500 null 1",
          ]).toContain(await foundIn(bed));
          expect(await bed.keys()).toHaveLength(3);
        },
        fault,
      );
    });

    // Why this test matters: the first run of a browser has nothing to fall back
    // on. A record that was never filled must not be told of as a damaged splat.
    it("leaves nothing or the first splat of the first run", async () => {
      await eachStep(
        () => Promise.resolve(keptBed(LIVE_DIR)),
        (k) => {
          k.begin(runStart());
          k.splat(runSplat(500));
        },
        async (bed) => {
          const found = await foundIn(bed);
          expect(["none", "walk.zip splat 500 null 1"]).toContain(found);
          expect(await bed.keys()).toHaveLength(found === "none" ? 0 : 3);
        },
        fault,
      );
    });

    // Why this test matters: a saved run must be gone; one whose deletion was cut
    // short may come back whole, but never as half a run.
    it("leaves the run or nothing when it is saved", async () => {
      await eachStep(
        () => left(),
        (k) => void k.saved(),
        async (bed) => {
          expect(["none", "walk.zip splat 500 null 1"]).toContain(
            await foundIn(bed),
          );
        },
        fault,
      );
    });
  },
);

describe("a disk that cannot be read", () => {
  // Why this test matters: "could not be read" taken for "not there" deletes or
  // replaces a splat that is fine. Every single look fails in turn.
  it.each([1, 1000])(
    "never costs the splat that lies there, for %i looks",
    async (failLooks) => {
      for (let at = 0; ; at++) {
        const bed = await left();
        const tab = bed.tab();
        Object.assign(tab, { failLookAt: at, failLooks });
        const keeper = keeperIn(tab);
        const found = await told(await keeper.look());
        expect(["unreadable", "walk.zip splat 500 null 1"]).toContain(found);
        keeper.splat(runSplat(1000), "now");
        await idle();
        const looks = tab.looks.length;
        tab.die();
        expect([
          "walk.zip splat 500 null 1",
          "walk.zip splat 1000 null 1",
        ]).toContain(await foundIn(bed));
        if (looks <= at) break;
      }
    },
  );

  // Why this test matters: a second recording's run would write over a record
  // nobody has seen, which may be a whole splat's or a newer page's.
  it("is not written over by another recording's run", async () => {
    const bed = await left("old.zip");
    const tab = bed.tab();
    tab.garbled = /^record$/;
    const keeper = keeperIn(tab);
    expect((await keeper.look()).kind).toBe("unreadable");
    keeper.begin(runStart("new.zip"));
    keeper.splat(runSplat(500));
    await idle();
    expect(keeper.kept).toEqual([false]);
    tab.die();
    expect(await foundIn(bed)).toBe("old.zip splat 500 null 1");
  });

  // Why this test matters: a write can land and report an error all the same.
  // Taking the new file back then would leave a record that names nothing.
  it("believes the disk, not the error of the record's write", async () => {
    const bed = await left();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab.tornOf = /^record$/;
    keeper.splat(runSplat(1000), "now");
    await idle();
    expect(keeper.kept).toEqual([true]);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip splat 1000 null 1");
  });

  // Why this test matters: the record landed, reported an error and then could
  // not be read back. Whoever tidied up now would delete the splat it names.
  it("deletes nothing when it cannot tell what the record says", async () => {
    const bed = await left();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab.tornOf = /^record$/;
    // The first look asks what lies there, the second what became of it.
    Object.assign(tab, { failLookAt: tab.looks.length + 1, failLooks: 1 });
    keeper.splat(runSplat(1000), "now");
    await idle();
    expect(keeper.kept).toEqual([false]);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip splat 1000 null 1");
  });
});

describe("what cannot be used", () => {
  const change = async (
    bed: ReturnType<typeof keptBed>,
    make: (record: Record<string, unknown>) => unknown,
  ) => {
    const text = (await bed.text("record")) ?? "";
    const record = JSON.parse(text) as Record<string, unknown>;
    await bed.write("record", JSON.stringify(make(record)));
  };

  // Why this test matters: a page kept open over an update must not destroy
  // what the newer page stores.
  it("leaves a newer page's record and all files alone", async () => {
    const bed = await left();
    await change(bed, () => ({ version: 4, what: "ever" }));
    await bed.write("something-new", "x");
    const keys = await bed.keys();
    const keeper = keeperIn(bed.tab());
    expect((await keeper.look()).kind).toBe("newer");
    keeper.begin(runStart("new.zip"));
    keeper.splat(runSplat(500));
    await idle();
    expect(keeper.kept).toEqual([false]);
    await keeper.saved();
    expect(await bed.keys()).toEqual(keys);
  });

  // Why this test matters: what comes back is untrusted. A torn or edited file
  // must be told of, not shown or trained on; and it may be replaced.
  it("tells a damaged run, and lets a new one take its place", async () => {
    type Part = Record<string, unknown>;
    const partOf = (r: Record<string, unknown>) =>
      (r["parts"] as Part[])[0] ?? {};
    const splatOf = (r: Record<string, unknown>) => String(partOf(r)["splat"]);
    const startOf = (r: Record<string, unknown>) => String(partOf(r)["start"]);
    const changePart = (bed: ReturnType<typeof keptBed>, over: Part) =>
      change(bed, (r) => ({ ...r, parts: [{ ...partOf(r), ...over }] }));
    const damages: ((bed: ReturnType<typeof keptBed>) => Promise<void>)[] = [
      (bed) => bed.write("record", "{ not json"),
      (bed) => changePart(bed, { step: "500" }),
      (bed) => changePart(bed, { splat: "gone.ply" }),
      (bed) => changePart(bed, { splatBytes: 3 }),
      (bed) => changePart(bed, { carry: { radius: 0, lastRefine: 0 } }),
      (bed) => changePart(bed, { carry: { radius: 1, lastRefine: 501 } }),
      (bed) => changePart(bed, { textBytes: 20 }),
      (bed) => changePart(bed, { number: 2 }),
      (bed) => change(bed, (r) => ({ ...r, parts: "none" })),
      async (bed) => {
        const r = JSON.parse((await bed.text("record")) ?? "") as Record<
          string,
          unknown
        >;
        expect(splatOf(r)).toMatch(/\.ply$/);
        const text = (await bed.text(startOf(r))) ?? "";
        // As long as before, with a camera that has no focal length.
        await bed.write(startOf(r), text.replace('"fx":50', '"fx":-5'));
      },
    ];
    for (const damage of damages) {
      const bed = await left();
      await damage(bed);
      const tab = bed.tab();
      const keeper = keeperIn(tab);
      expect((await keeper.look()).kind).toBe("damaged");
      keeper.begin(runStart("new.zip"));
      keeper.splat(runSplat(500));
      await idle();
      tab.die();
      expect(await foundIn(bed)).toBe("new.zip splat 500 null 1");
      expect(await bed.keys()).toHaveLength(3);
    }
  });
});

describe("two tabs", () => {
  // Why this test matters: a second tab that offered or replaced the run would
  // take the first one's splat while it still trains.
  it("leave a run to the one that works on it", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = bed.tab();
    const working = keeperIn(first);
    working.begin(runStart("first.zip"));
    working.splat(runSplat(500));
    await idle();
    const second = keeperIn(bed.tab());
    expect((await second.look()).kind).toBe("held");
    second.begin(runStart("second.zip"));
    second.splat(runSplat(500));
    await second.saved();
    await idle();
    expect(second.kept).toEqual([false]);
    expect(second.lines.join()).toMatch(/another tab/);
    working.splat(runSplat(1000), "now");
    await idle();
    first.die();
    expect(await foundIn(bed)).toBe("first.zip splat 1000 null 1");
  }, 10_000);

  // Why this test matters: the run of a tab that crashed is what this is for. A
  // tab that was open beside it, and never showed that run, gets the lock then.
  it.each([true, false])(
    "do not replace a run the other one never saw (looked while held: %s)",
    async (held) => {
      const bed = keptBed(LIVE_DIR);
      const second = keeperIn(bed.tab());
      const before = held ? null : await second.look();
      const first = bed.tab();
      const working = keeperIn(first);
      working.begin(runStart("first.zip"));
      working.splat(runSplat(500));
      await idle();
      const looked = before ?? (await second.look());
      expect(looked.kind).toBe(held ? "held" : "none");
      second.begin(runStart("second.zip"));
      second.splat(runSplat(500));
      await idle();
      first.die();
      second.splat(runSplat(1000), "now");
      await idle();
      expect(new Set(second.kept)).toEqual(new Set([false]));
      expect(second.lines.join()).toMatch(/another run/);
      await second.saved();
      expect(await foundIn(bed)).toBe("first.zip splat 500 null 1");
      expect(await bed.keys()).toHaveLength(3);
    },
    10_000,
  );

  // Why this test matters: a page that reloads can meet its own old lock. Given
  // up at once, the splat would seem to be gone.
  it("wait a moment for a lock that is just let go", async () => {
    const bed = keptBed(LIVE_DIR);
    const old = bed.tab();
    const working = keeperIn(old);
    working.begin(runStart());
    working.splat(runSplat(500));
    await idle();
    setTimeout(() => old.die(), 300);
    const found = await told(await keeperIn(bed.tab()).look());
    expect(found).toBe("walk.zip splat 500 null 1");
  });

  // Why this test matters: a page that found nothing must not keep the only
  // place from the tab in which somebody really opens a recording.
  it("do not hold the place while nothing is kept", async () => {
    const bed = keptBed(LIVE_DIR);
    expect((await keeperIn(bed.tab()).look()).kind).toBe("none");
    const second = keeperIn(bed.tab());
    second.begin(runStart());
    second.splat(runSplat(500));
    await idle();
    expect(second.kept).toEqual([true]);
  });
});

describe("when a splat is stored", () => {
  // Why this test matters: a splat is up to 60 MB. Stored at each renewal it
  // wears the storage and takes time from the phone; too seldom, work is lost.
  it("is at once for the first, then once a minute, and when it is asked for", async () => {
    const bed = keptBed(LIVE_DIR);
    const keeper = keeperIn(bed.tab());
    keeper.begin(runStart());
    const steps = () =>
      keeper.lines.flatMap((l) => /splat of step (\d+)/.exec(l)?.[1] ?? []);
    const at = async (ms: number, step: number) => {
      keeper.clock.ms = ms;
      keeper.splat(runSplat(step));
      await idle();
    };
    await at(0, 500);
    await at(30_000, 1000);
    expect(steps()).toEqual(["500"]);
    await at(61_000, 1500);
    await at(90_000, 2000);
    expect(steps()).toEqual(["500", "1500"]);
    keeper.flush();
    await idle();
    keeper.flush();
    await idle();
    expect(steps()).toEqual(["500", "1500", "2000"]);
    expect(keeper.lines.at(-1)).toMatch(/0\.0 MB in 0\.0 s/);
  });

  // Why this test matters: a slow disk must not pile up splats of 60 MB each,
  // and two writes at once could leave the older one as the newest.
  it("waits for a write that still runs, and then takes only the newest", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart());
    keeper.splat(runSplat(500));
    await idle();
    tab.holdOf = /^close .*ply$/;
    for (const step of [1000, 1500, 2000, 2500]) {
      keeper.splat(runSplat(step), "now");
      await idle();
    }
    const plys = () => tab.steps.filter((s) => /^create .*ply$/.test(s)).length;
    expect(plys()).toBe(2);
    tab.release();
    await idle();
    expect(plys()).toBe(3);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip splat 2500 null 1");
  });
});

describe("a storage that does not do it", () => {
  afterEach(() => void vi.useRealTimers());

  // Why this test matters: the run must go on as if nothing was, the log must
  // say why, and one sentence a minute would bury everything else in it.
  it("is told once, whether it is missing or full, and tried again", async () => {
    const none = keeperIn({ ...keptBed(LIVE_DIR).tab(), nav: {} });
    expect((await none.look()).kind).toBe("unavailable");
    none.begin(runStart());
    none.splat(runSplat(500));
    none.splat(runSplat(1000), "now");
    await idle();
    expect(none.lines).toHaveLength(1);
    expect(new Set(none.kept)).toEqual(new Set([false]));
    await none.saved();

    const tab = keptBed(LIVE_DIR).tab();
    const full = keeperIn(tab);
    tab.failOf = /^write/;
    full.begin(runStart());
    full.splat(runSplat(500));
    await idle();
    expect(full.lines).toEqual([
      "not stored: the browser's storage is full or refuses",
    ]);
    // Somebody made room: the photos and the splat are written after all.
    tab.failOf = null;
    full.splat(runSplat(1000), "now");
    await idle();
    expect(full.kept.at(-1)).toBe(true);
  });

  // Why this test matters: ten finished splats are 620 MB to read. Given up
  // after five seconds, an hour's work could never be reached, at any visit.
  it("is waited for longer once a run is known to lie there", async () => {
    const bed = await left();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let go: () => void = () => {};
    const slow = new Promise<void>((resolve) => (go = resolve));
    const real = Blob.prototype.arrayBuffer;
    const read = vi
      .spyOn(Blob.prototype, "arrayBuffer")
      .mockImplementation(async function (this: Blob) {
        await slow;
        return real.call(this);
      });
    try {
      const onRun = vi.fn();
      const looked = keeperIn(bed.tab()).look(onRun);
      await vi.waitFor(() => expect(read).toHaveBeenCalled());
      expect(onRun).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(60_000);
      go();
      expect((await looked).kind).toBe("found");
    } finally {
      read.mockRestore();
      vi.useRealTimers();
    }
  });

  // Why this test matters: a storage that never answers must not hold up the
  // page's opening, nor the tap on "Go on".
  it("is not waited for when it is silent", async () => {
    vi.useFakeTimers();
    const silent = new Promise<never>(() => {});
    const nav = {
      ...keptBed(LIVE_DIR).tab().nav,
      storage: { getDirectory: () => silent },
    };
    const keeper = keeperIn({ ...keptBed(LIVE_DIR).tab(), nav });
    const look = keeper.look();
    await vi.advanceTimersByTimeAsync(5500);
    expect((await look).kind).toBe("unreadable");
    const goes = keeper.goOn();
    await vi.advanceTimersByTimeAsync(5500);
    await goes;
    keeper.begin(runStart());
    keeper.splat(runSplat(500));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(keeper.kept).toEqual([false]);
    expect(keeper.lines).toEqual([
      "not stored: the browser's storage does not answer",
    ]);
  });
});

describe("a saved run", () => {
  // Why this test matters: whoever saved must not be asked about it again, and
  // a write that was still on its way must not bring it back.
  it("is gone, also when a splat was about to be stored", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart());
    keeper.splat(runSplat(500));
    keeper.splat(runSplat(1000), "now");
    await keeper.saved();
    keeper.splat(runSplat(1500), "now");
    keeper.flush();
    await idle();
    expect(await bed.keys()).toEqual([]);
    expect(await foundIn(bed)).toBe("none");
  });

  // Why this test matters: after a save the next run in the same tab looked kept
  // and was not: a crash lost it without a word.
  it("does not stop the next run from being kept", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("first.zip"));
    keeper.splat(runSplat(500));
    await idle();
    await keeper.saved();
    keeper.begin(runStart("second.zip"));
    keeper.splat(runSplat(500));
    await idle();
    tab.die();
    expect(await foundIn(bed)).toMatch(/^second\.zip splat 500/);
  });

  // Why this test matters: when the second run could not be stored, the first
  // one is still what lies there, and it was never saved.
  it("does not take another recording's run with it", async () => {
    const bed = await left("old.zip");
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    keeper.begin(runStart("new.zip"));
    await idle();
    await keeper.saved();
    tab.die();
    expect(await foundIn(bed)).toBe("old.zip splat 500 null 1");
    expect(await bed.keys()).toHaveLength(3);
  });
});

const ZIP = new Blob(["the zip"]);

describe("a run of several pieces", () => {
  const over = { over: "itself", result: RESULT } as const;
  /** A browser in which piece 1 of 3 is finished and piece 2 is on its way. */
  async function onItsWay() {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    keeper.splat(runSplat(8000, over), "now");
    keeper.next(runStart("walk.zip", 2, 3));
    await idle();
    keeper.splat(runSplat(1000));
    await idle();
    tab.die();
    return bed;
  }
  const ONE = "1: splat 8000 itself";

  // Why this test matters: this is the promise for a long walk. What is
  // finished is there, what was running goes on, and what was not begun can be.
  it("comes back with every piece, and the recording for the rest", async () => {
    const bed = await onItsWay();
    expect(await foundIn(bed)).toBe(
      `walk.zip ${ONE}, 2: splat 1000 null, the zip 1`,
    );
    // The record, the recording, and two files for each piece.
    expect(await bed.keys()).toHaveLength(6);
  });

  // Why this test matters: between two pieces there is no splat of the next.
  // The run must not pass for one that is over.
  it("still waits when it stopped before the next piece had a splat", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 2), ZIP);
    keeper.splat(runSplat(8000, over), "now");
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`walk.zip ${ONE}, the zip 1`);
  });

  // Why this test matters: the photos of a piece and the recording are most of
  // what is stored. Kept for nothing, they take the place of later splats.
  it("lets go of photos and recording once nothing needs them", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 2), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    expect((await bed.keys()).filter((k) => k.endsWith(".zip"))).toHaveLength(
      1,
    );
    keeper.splat(runSplat(8000, over), "now");
    keeper.next(runStart("walk.zip", 2, 2));
    keeper.splat(runSplat(1000));
    await idle();
    expect((await bed.keys()).filter((k) => k.endsWith(".zip"))).toEqual([]);
    keeper.splat(runSplat(9000, over), "now");
    await idle();
    tab.die();
    const look = await keeperIn(bed.tab()).look();
    expect(await told(look)).toBe(`walk.zip ${ONE}, 2: splat 9000 itself 0`);
    const photos =
      look.kind === "found" && look.run.parts.map((p) => p.start.photos.length);
    expect(photos).toEqual([1, 1]);
  });

  // Why this test matters: a piece that failed must not come back as one that
  // can go on, and must not take the others with it, not even as the first.
  it.each([1, 2])("goes on without piece %i", async (gone) => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3), ZIP);
    for (const number of [1, 2]) {
      if (number > 1) keeper.next(runStart("walk.zip", number, 3));
      keeper.splat(runSplat(500));
      if (number === gone) keeper.leaveOut({ number, why: "no memory" });
      else keeper.splat(runSplat(8000, over), "now");
      await idle();
    }
    tab.die();
    expect(await foundIn(bed)).toBe(
      `walk.zip ${String(3 - gone)}: splat 8000 itself, without ${String(gone)}, the zip 1`,
    );
  });

  // Why this test matters: a run whose only piece so far was left out has
  // nothing to show. It must neither stand in the way of another recording nor
  // leave its files behind.
  it("is nothing while no piece has a splat", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 2), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    keeper.leaveOut({ number: 1, why: "no memory" });
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe("none");
    expect(await bed.keys()).toEqual([]);
  });

  // Why this test matters: going on after a crash must take up the piece that
  // was running with its photos, and finish the walk as if nothing had been.
  it("goes on where it was, and is whole in the end", async () => {
    const bed = await onItsWay();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    const look = await keeper.look();
    if (look.kind !== "found") throw new Error(look.kind);
    await keeper.goOn();
    keeper.next(runStart("walk.zip", 2, 3));
    keeper.splat(runSplat(9000, over), "now");
    keeper.next(runStart("walk.zip", 3, 3));
    keeper.splat(runSplat(7000, over), "now");
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(
      `walk.zip ${ONE}, 2: splat 9000 itself, 3: splat 7000 itself 0`,
    );
    expect(await bed.keys()).toHaveLength(7);
  });

  // Why this test matters: "Good enough" on a piece that came back ends it for
  // good, and the next visit must begin with the next piece.
  it("notes that a piece that came back was good enough", async () => {
    const bed = await onItsWay();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    keeper.enough();
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(
      `walk.zip ${ONE}, 2: splat 1000 enough, the zip 1`,
    );
  });

  // Why this test matters: a splat is stored once a minute at most, so a piece
  // that ends because its trainer failed mostly has a newer one than the disk.
  // Told as over with the older one, it could never be made better again.
  it("stores the splat a piece ends with, not the one before", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 2), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    keeper.splat(runSplat(3000));
    keeper.enough();
    keeper.next(runStart("walk.zip", 2, 2));
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip 1: splat 3000 enough, the zip 1");
  });

  // Why this test matters: a torn file of one piece says nothing about the
  // others, which are three quarters of an hour of work.
  it("comes back without a piece that is damaged", async () => {
    const bed = await onItsWay();
    const text = (await bed.text("record")) ?? "";
    const record = JSON.parse(text) as { parts: { splat: string }[] };
    await bed.write(record.parts[0]?.splat ?? "", "torn");
    expect(await foundIn(bed)).toBe("walk.zip 2: splat 1000 null, the zip 1");
  });

  // Why this test matters: whatever the moment something goes wrong, no piece
  // that was finished before may be touched. Every single step fails in turn.
  it.each(["dieAt", "failAt"] as const)(
    "leaves the finished pieces whole at each step (%s)",
    async (fault) => {
      const acts: ((k: ReturnType<typeof keeperIn>) => void)[] = [
        (k) => k.splat(runSplat(2000), "now"),
        (k) => k.splat(runSplat(8000, over), "now"),
        (k) => k.enough(),
        (k) => k.leaveOut({ number: 2, why: "no memory" }),
        (k) => {
          k.splat(runSplat(8000, over), "now");
          k.next(runStart("walk.zip", 3, 3));
          k.splat(runSplat(500));
        },
      ];
      for (const act of acts)
        await eachStep(
          onItsWay,
          act,
          async (bed) => {
            const found = await foundIn(bed);
            expect(found).toContain(`walk.zip ${ONE}, `);
            expect(found).toMatch(/2: splat \d+|without 2/);
          },
          fault,
        );
    },
  );
});

describe("a storage too small for all pieces", () => {
  const over = { over: "itself", result: RESULT } as const;
  // Why this test matters: the pieces that fit must stay, the person must hear
  // that one does not, and it is stored after all once there is room.
  it("keeps those that fit, and says that one is missing until it is not", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3));
    keeper.splat(runSplat(8000, over), "now");
    await idle();
    tab.failOf = /^write .*ply$/;
    keeper.next(runStart("walk.zip", 2, 3));
    keeper.splat(runSplat(8000, over), "now");
    await idle();
    expect(keeper.kept.at(-1)).toBe(false);
    tab.failOf = null;
    keeper.next(runStart("walk.zip", 3, 3));
    keeper.splat(runSplat(500));
    await idle();
    expect(keeper.kept.at(-1)).toBe(true);
    tab.die();
    expect(await foundIn(bed)).toBe(
      "walk.zip 1: splat 8000 itself, 2: splat 8000 itself, 3: splat 500 null 1",
    );
  });

  // Why this test matters: a splat is a quarter of an hour of work, the
  // recording can be opened again. Where both do not fit, it has to give way.
  it("gives the recording's room to a splat", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    tab.failAt = tab.steps.length + 1;
    keeper.splat(runSplat(1000), "now");
    await idle();
    expect(keeper.kept.at(-1)).toBe(true);
    expect(keeper.lines.join()).toMatch(/recording made room/);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip 1: splat 1000 null 1");
  });

  // Why this test matters: one large piece that never fits must not keep the
  // smaller ones after it from being stored.
  it("stores the pieces after one that does not fit", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3));
    keeper.splat(runSplat(8000, over), "now");
    keeper.next(runStart("walk.zip", 2, 3));
    await idle();
    tab.failOf = /^write .*ply$/;
    keeper.splat(runSplat(8000, over), "now");
    await idle();
    tab.failOf = null;
    keeper.next(runStart("walk.zip", 3, 3));
    await idle();
    tab.failAt = tab.steps.length;
    keeper.splat(runSplat(500));
    await idle();
    expect(keeper.kept.at(-1)).toBe(false);
    tab.die();
    expect(await foundIn(bed)).toBe(
      "walk.zip 1: splat 8000 itself, 3: splat 500 null 1",
    );
  });

  // Why this test matters: after a crash the pieces that wait are read from
  // the stored recording. Deleted under them, the walk would end there.
  it("does not give up a recording that is read from the disk", async () => {
    const bed = keptBed(LIVE_DIR);
    const first = bed.tab();
    const before = keeperIn(first);
    before.begin(runStart("walk.zip", 1, 3), ZIP);
    before.splat(runSplat(500));
    await idle();
    first.die();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab.failAt = tab.steps.length + 1;
    keeper.splat(runSplat(1000), "now");
    await idle();
    expect(keeper.kept.at(-1)).toBe(false);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip 1: splat 500 null, the zip 1");
  });

  // Why this test matters: a recording that cannot be stored must cost no more
  // than going on by itself after a crash.
  it("goes on without the recording where that does not fit", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    tab.failOf = /zip$/;
    const keeper = keeperIn(tab);
    keeper.begin(runStart("walk.zip", 1, 3), ZIP);
    keeper.splat(runSplat(500));
    await idle();
    expect(keeper.kept).toEqual([true]);
    expect(keeper.lines.join()).toMatch(/recording is not stored/);
    tab.die();
    expect(await foundIn(bed)).toBe("walk.zip 1: splat 500 null 1");
  });
});

// Why this test matters: a page that is updated under a stored run would
// otherwise tell its owner that the splat is damaged, or never show it.
it("a run stored by the version before comes back, and goes on", async () => {
  const bed = keptBed(LIVE_DIR);
  const { plan: _, ...start } = runStart();
  const { file, textBytes } = startFile(start);
  await bed.write("a.start", await file.text());
  await bed.write("b.ply", "splat 3000");
  await bed.write(
    "record",
    JSON.stringify({
      ...{ version: 1, start: "a.start", startBytes: file.size, textBytes },
      ...{ splat: "b.ply", splatBytes: 10, step: 3000, tries: 1, log: "old" },
      ...{ carry: { radius: 3, lastRefine: 0 }, over: null, result: null },
    }),
  );
  const tab = bed.tab();
  const keeper = keeperIn(tab);
  const look = await keeper.look();
  expect(look).toMatchObject({
    run: { parts: [{ number: 1, splat: { step: 3000 } }], stopped: 2 },
  });
  await keeper.goOn();
  keeper.splat(runSplat(3500));
  await idle();
  tab.die();
  expect(await foundIn(bed)).toBe("walk.zip 1: splat 3500 null 1");
  expect(await bed.keys()).toHaveLength(3);
});
