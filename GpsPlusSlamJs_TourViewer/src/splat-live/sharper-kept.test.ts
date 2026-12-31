/**
 * Why these tests matter: a splat that is finished is made sharper for many
 * more minutes, on a phone that may die at any of them. Whatever happens, the
 * first splat must still be there: each test is one way to lose it.
 */
import { describe, expect, it } from "vitest";

import { keptBed } from "../test-support/kept-run-bed.js";
import {
  idle,
  keeperIn,
  LIVE_DIR,
  runSplat,
  runStart,
  told,
} from "../test-support/live-run-bed.js";
import { startFile, withoutPhotos } from "./kept-run-format.js";

type Bed = ReturnType<typeof keptBed>;
type Keeper = ReturnType<typeof keeperIn>;

const FIRST = runSplat(15_000, { over: "itself" });
const ONE = "walk.zip splat 15000 itself";

/** A browser in which a finished run was left, after `then`. */
async function left(then: (k: Keeper) => unknown = () => {}): Promise<Bed> {
  const bed = keptBed(LIVE_DIR);
  const tab = bed.tab();
  const keeper = keeperIn(tab);
  keeper.begin(runStart());
  keeper.splat(FIRST, "now");
  await idle();
  await then(keeper);
  await idle();
  tab.die();
  return bed;
}
/** The same, on its way to a sharper one. */
const onItsWay = (): Promise<Bed> =>
  left((k) => {
    k.sharpen(runStart(), FIRST);
    k.splat(runSplat(15_500));
  });
const foundIn = async (bed: Bed): Promise<string> => {
  const tab = bed.tab();
  const found = await told(await keeperIn(tab).look());
  tab.die();
  return found;
};

// Why this test matters: a page that comes back can only go on where the
// photos are, and they are a third of an hour's scan that is asked for again.
it("keeps the photos of a finished run of one piece", async () => {
  const look = await keeperIn((await left()).tab()).look();
  if (look.kind !== "found") throw new Error(look.kind);
  expect(look.run.parts[0]?.start.photos).toHaveLength(3);
  expect(look.run.stopped).toBe(0);
});

// Why this test matters: this is the promise after a reload in the middle: the
// first splat and the newest of the longer run, each whole.
it("comes back with both, and says that the longer one can go on", async () => {
  const bed = await onItsWay();
  expect(await foundIn(bed)).toBe(`${ONE}, then splat 15500 null 1`);
  // The record, the start, and two splats.
  expect(await bed.keys()).toHaveLength(4);
});

/** Lets each step of `act` go wrong in turn, and gives all that was found. */
async function eachStep(
  fault: "dieAt" | "failAt",
  prepare: () => Promise<Bed>,
  act: (k: Keeper) => unknown,
  files = 4,
): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let at = 0; ; at++) {
    const bed = await prepare();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab[fault] = tab.steps.length + at;
    const before = tab.steps.length;
    await act(keeper);
    await idle();
    const took = tab.steps.length - before;
    tab.die();
    seen.add(await foundIn(bed));
    // What no record names is gone after the look.
    expect((await bed.keys()).length).toBeLessThanOrEqual(files);
    if (took < at) return seen;
  }
}

describe.each(["dieAt", "failAt"] as const)("a step that fails (%s)", (f) => {
  // Why this test matters: the first splat of the longer run is written beside
  // the finished one, never over it.
  it("leaves the first splat, alone or with the new one", async () => {
    const seen = await eachStep(
      f,
      () => left(),
      (k) => {
        k.sharpen(runStart(), FIRST);
        k.splat(runSplat(15_500));
      },
    );
    expect([...seen].sort()).toEqual([
      `${ONE} 0`,
      `${ONE}, then splat 15500 null 1`,
    ]);
  });

  // Why this test matters: from then on every minute writes a newer one.
  it("leaves the first and one whole newer splat", async () => {
    const seen = await eachStep(f, onItsWay, (k) =>
      k.splat(runSplat(17_000), "now"),
    );
    expect([...seen].sort()).toEqual([
      `${ONE}, then splat 15500 null 1`,
      `${ONE}, then splat 17000 null 1`,
    ]);
  });

  // Why this test matters: both are offered at the end, and neither is chosen
  // for the person.
  it("leaves both when the longer run ends", async () => {
    const seen = await eachStep(f, onItsWay, (k) =>
      k.splat(runSplat(30_000, { over: "itself" }), "now"),
    );
    expect([...seen].sort()).toEqual([
      `${ONE}, then splat 15500 null 1`,
      `${ONE}, then splat 30000 itself 0`,
    ]);
  });

  // Why this test matters: whoever comes back and takes the first splat must
  // not be asked to go on at every visit, and must lose neither.
  it("leaves both when the longer run is ended as it came back", async () => {
    const seen = await eachStep(f, onItsWay, (k) => k.enough());
    expect([...seen].sort()).toEqual([
      `${ONE}, then splat 15500 enough 0`,
      `${ONE}, then splat 15500 null 1`,
    ]);
  });

  // Why this test matters: a deletion cut short may leave the run, never a part
  // of it.
  it("leaves the run or nothing when both are saved", async () => {
    const seen = await eachStep(f, onItsWay, (k) => k.saved());
    for (const found of seen)
      expect(["none", `${ONE}, then splat 15500 null 1`]).toContain(found);
  });

  // Why this test matters: a file of one splat is no file of the other. The
  // other one, and the photos it may still be made sharper with, must stay.
  it.each(["first", "sharper"] as const)(
    "leaves both when only the %s one is saved",
    async (which) => {
      const seen = await eachStep(
        f,
        () =>
          left((k) => {
            k.sharpen(runStart(), FIRST);
            k.splat(runSplat(30_000, { over: "itself" }), "now");
          }),
        (k) => k.savedOne(which),
      );
      expect([...seen].sort()).toEqual(
        [
          which === "first"
            ? `${ONE} saved, then splat 30000 itself 0`
            : `${ONE}, then splat 30000 itself 0`,
          which === "first"
            ? `${ONE}, then splat 30000 itself 0`
            : `${ONE}, then splat 30000 itself saved 0`,
        ].sort(),
      );
    },
  );

  // Why this test matters: once it is saved nothing is stored any more, and the
  // run can still be made sharper: then both must be stored anew.
  it("stores the first splat anew after it was saved", async () => {
    const seen = await eachStep(
      f,
      () => left(),
      async (k) => {
        await k.saved();
        k.sharpen(runStart(), FIRST);
        k.splat(runSplat(15_500));
      },
    );
    for (const found of seen)
      expect([
        ...["none", `${ONE} 0`],
        `${ONE}, then splat 15500 null 1`,
      ]).toContain(found);
    expect(seen).toContain(`${ONE}, then splat 15500 null 1`);
  });
});

describe("a splat that is in a file", () => {
  // Why this test matters: the longer run's newer splat is in no file, whatever
  // the one before it was.
  it("counts as saved until a newer one takes its place", async () => {
    const bed = await onItsWay();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    keeper.savedOne("sharper");
    keeper.savedOne("first");
    keeper.splat(runSplat(17_000), "now");
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE} saved, then splat 17000 null 1`);
  });

  // Why this test matters: a save can come before the splat is on the disk.
  it("is noted with the splat where that was not stored yet", async () => {
    const bed = await left();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab.failOf = /^write .*ply$/;
    keeper.sharpen(runStart(), FIRST);
    keeper.splat(runSplat(30_000, { over: "itself" }), "now");
    await idle();
    tab.failOf = null;
    keeper.savedOne("sharper");
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 30000 itself saved 0`);
  });
});

describe("a storage that is full", () => {
  // Why this test matters: two splats need twice the room. The new one stays
  // out then, and the page says so; the first one is not given for it.
  it("keeps the first splat and says that the newest is not stored", async () => {
    const bed = await left();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    tab.failOf = /^write .*ply$/;
    keeper.sharpen(runStart(), FIRST);
    keeper.splat(runSplat(15_500));
    await idle();
    expect(keeper.kept).toEqual([false]);
    // A later one is tried again.
    tab.failOf = null;
    keeper.splat(runSplat(16_000), "now");
    await idle();
    expect(keeper.kept).toEqual([false, true]);
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 16000 null 1`);
  });

  // Why this test matters: a longer splat without its first one could not be
  // told from a first one.
  it("stores no longer splat before the first is there", async () => {
    const bed = keptBed(LIVE_DIR);
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    tab.failOf = /^write .*ply$/;
    keeper.begin(runStart());
    keeper.splat(FIRST, "now");
    await idle();
    keeper.sharpen(runStart(), FIRST);
    keeper.splat(runSplat(15_500));
    await idle();
    expect(await bed.keys()).not.toContain("record");
    tab.failOf = null;
    keeper.flush();
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 15500 null 1`);
  });
});

describe("a second tab", () => {
  // Why this test matters: it must neither offer nor replace what the first one
  // works on.
  it("takes nothing while the first one goes on", async () => {
    const bed = await onItsWay();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    const second = keeperIn(bed.tab());
    expect((await second.look()).kind).toBe("held");
    second.begin(runStart("second.zip"));
    second.splat(runSplat(500));
    await idle();
    expect(second.kept).not.toContain(true);
    keeper.splat(runSplat(17_000), "now");
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 17000 null 1`);
  }, 10_000);

  // Why this test matters: after a save the lock is free. A run that another tab
  // left meanwhile is in no file, and must not give way to this one.
  it("keeps what it stored after the first one saved", async () => {
    const bed = await left();
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    await keeper.saved();
    const other = bed.tab();
    const its = keeperIn(other);
    its.begin(runStart("second.zip"));
    its.splat(runSplat(500));
    await idle();
    keeper.sharpen(runStart(), FIRST);
    keeper.splat(runSplat(15_500));
    await idle();
    other.die();
    keeper.splat(runSplat(17_000), "now");
    await idle();
    expect(keeper.kept).not.toContain(true);
    tab.die();
    expect(await foundIn(bed)).toBe("second.zip splat 500 null 1");
  });
});

describe("a longer splat that cannot be used", () => {
  /** The key of the longer run's splat on the disk. */
  const longer = async (bed: Bed): Promise<string> => {
    const { parts } = JSON.parse((await bed.text("record")) ?? "") as {
      parts: { sharper: { splat: string } }[];
    };
    return parts[0]?.sharper.splat ?? "";
  };

  // Why this test matters: a damaged second file must not take the first splat
  // with it, which is whole.
  it("is left out, and the first one comes back", async () => {
    const bed = await onItsWay();
    await bed.write(await longer(bed), "cut");
    expect(await foundIn(bed)).toBe(`${ONE} 0`);
    const look = await keeperIn(bed.tab()).look();
    expect(look.kind === "found" && look.run.parts[0]?.unread).toBe(true);
  });

  // Why this test matters: a file that cannot be read just now is no reason to
  // show nothing at all.
  it("does not hide the first one when it cannot be read", async () => {
    const bed = await onItsWay();
    const tab = bed.tab();
    tab.unreadable = new RegExp(await longer(bed));
    expect(await told(await keeperIn(tab).look())).toBe(`${ONE} 0`);
    tab.die();
    // It is still there for the next visit.
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 15500 null 1`);
  });
});

describe("a run stored by the version before", () => {
  /** What that version left: a run with a splat of `step`. */
  async function was(step: number, over: string | null, photos: "all" | "one") {
    const bed = keptBed(LIVE_DIR);
    const start = runStart();
    const { file, textBytes } = startFile(
      photos === "all" ? start : withoutPhotos(start),
    );
    const text = `splat ${String(step)}`;
    await bed.write("a.start", await file.text());
    await bed.write("b.ply", text);
    const part = {
      ...{ number: 1, start: "a.start", startBytes: file.size, textBytes },
      ...{ splat: "b.ply", splatBytes: text.length, step, over, result: null },
      carry: { radius: 3, lastRefine: 0 },
    };
    await bed.write(
      "record",
      JSON.stringify({
        ...{ version: 2, run: "r", parts: [part], leftOut: [] },
        ...{ recording: null, tries: 0, log: "old" },
      }),
    );
    return bed;
  }

  // Why this test matters: a page that is updated under a stored run would
  // otherwise tell its owner that the splat is damaged, or hide it.
  it("comes back, on its way or over", async () => {
    expect(await foundIn(await was(3000, null, "all"))).toBe(
      "walk.zip splat 3000 null 1",
    );
    expect(await foundIn(await was(15_000, "itself", "one"))).toBe(`${ONE} 0`);
  });

  // Why this test matters: it ends as a run of today and can be made sharper.
  it("goes on, and can be made sharper", async () => {
    const bed = await was(3000, null, "all");
    const tab = bed.tab();
    const keeper = keeperIn(tab);
    await keeper.look();
    await keeper.goOn();
    keeper.splat(FIRST, "now");
    await idle();
    keeper.sharpen(runStart(), FIRST);
    keeper.splat(runSplat(15_500));
    await idle();
    tab.die();
    expect(await foundIn(bed)).toBe(`${ONE}, then splat 15500 null 1`);
  });
});
