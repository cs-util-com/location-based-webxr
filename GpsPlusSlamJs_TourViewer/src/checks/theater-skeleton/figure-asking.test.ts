/**
 * Why these tests matter: a large picture takes seconds, and whoever chooses
 * another figure meanwhile must not have it replaced, or see the fault of one
 * they no longer want.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFigureAsking } from "./figure-asking";

let told: string[] = [];
beforeEach(() => {
  told = [];
});
const asking = () =>
  createFigureAsking<string>({
    asked: () => Promise.resolve(void told.push("asked")),
    tell: (words) => void told.push(`tell ${words}`),
    show: (found) => void told.push(`show ${found}`),
    failed: (words) => void told.push(`failed ${words}`),
  });
const settled = () => new Promise((done) => setTimeout(done));
const now = (found: string) => ({ load: () => Promise.resolve(found) });
const fault = (words: string) => ({
  load: () => Promise.reject<string>(new Error(words)),
});
/** One that is there only when the test says so. */
function held() {
  let give!: (found: string) => void;
  let refuse!: (e: Error) => void;
  const found = new Promise<string>((resolve, reject) => {
    [give, refuse] = [resolve, reject];
  });
  return { load: () => found, give, refuse };
}

describe("the figure chosen last", () => {
  it("stays when an earlier one is ready after it", async () => {
    const { ask } = asking();
    const slow = held();
    const first = ask(slow);
    await ask(now("king"));
    slow.give("orc");
    await first;
    expect(told).toEqual(["asked", "asked", "show king"]);
  });

  // Why: a cut of the picture before would go on telling its steps over it.
  it("is told what it does, and nothing of an earlier one", async () => {
    const { ask } = asking();
    let tellFirst!: (words: string) => void;
    void ask({
      load: (tell) => {
        tellFirst = tell;
        tell("cutting");
        return new Promise(() => {});
      },
    });
    await settled();
    await ask(now("king"));
    tellFirst("still cutting");
    expect(told).toEqual(["asked", "tell cutting", "asked", "show king"]);
  });

  it("hears nothing of an earlier one that fails", async () => {
    const { ask } = asking();
    const slow = held();
    const first = ask(slow);
    await ask(now("king"));
    slow.refuse(new Error("broken"));
    await first;
    expect(told).toEqual(["asked", "asked", "show king"]);
  });

  it("is told of its own fault, also without words", async () => {
    const { ask } = asking();
    await ask(fault("Too large."));
    await ask({ load: () => Promise.reject<string>(new Error("")) });
    expect(told).toEqual([
      ...["asked", "failed Too large."],
      ...["asked", "failed This figure could not be opened."],
    ]);
  });
});

describe("a picture that somebody waited for", () => {
  // Why: it was saved or it failed although another figure is wanted now, and
  // a character that nobody hears of is as good as lost.
  it("says what became of it when another one was asked for", async () => {
    const { ask } = asking();
    const late = {
      found: (found: string) => void told.push(`late ${found}`),
      failed: (words: string) => void told.push(`late failed ${words}`),
    };
    const [saved, broken] = [held(), held()];
    const all = [ask({ ...saved, late }), ask({ ...broken, late })];
    await ask(now("king"));
    saved.give("orc");
    broken.refuse(new Error("broken"));
    await Promise.all(all);
    expect(told.slice(4)).toEqual(["late orc", "late failed broken"]);
  });

  // Why: whoever calls off the question for a name has the page as it was, and
  // not one that is busy for good.
  it("that comes to nothing ends without words", async () => {
    await asking().ask({ load: () => Promise.resolve(null) });
    expect(told).toEqual(["asked", "failed "]);
  });
});

describe("in place of one that was deleted", () => {
  it("the first that can be opened is shown", async () => {
    const all = [fault("broken"), now("rita"), now("king")];
    await asking().askFirst(all);
    expect(told.filter((one) => one.startsWith("show"))).toEqual(["show rita"]);
  });
});

describe("at the start", () => {
  it("the newest saved one is shown, else the built-in one", async () => {
    await asking().begin(Promise.resolve([now("orc")]), now("king"));
    await asking().begin(Promise.resolve([]), now("king"));
    await asking().begin(Promise.reject(new Error("no storage")), now("king"));
    await asking().begin(Promise.resolve([fault("broken")]), now("king"));
    expect(told.filter((one) => one.startsWith("show"))).toEqual([
      ...["show orc", "show king", "show king", "show king"],
    ]);
  });

  it("a choice made meanwhile stays", async () => {
    // While the list is read.
    const { ask, begin } = asking();
    let list!: (all: ReturnType<typeof now>[]) => void;
    const saved = new Promise<ReturnType<typeof now>[]>((done) => {
      list = done;
    });
    const beginning = begin(saved, now("king"));
    await ask(now("jester"));
    list([now("orc")]);
    await beginning;
    expect(told).toEqual(["asked", "show jester"]);

    // While the saved one is opened, which then fails.
    told = [];
    const other = asking();
    const slow = held();
    const start = other.begin(Promise.resolve([slow]), now("king"));
    await settled();
    await other.ask(now("jester"));
    slow.refuse(new Error("broken"));
    await start;
    expect(told).toEqual(["asked", "asked", "show jester"]);
  });
});

describe("a choice that has words of its own for a fault", () => {
  /** Why this test matters: a new cut that cannot be saved is no fault of the
   *  figure on the canvas, which is still there. While it is the last thing
   *  that was asked for its own words are told, and else those for later. */
  it("tells them, unless something else was asked for meanwhile", async () => {
    const [failed, late] = [vi.fn(), vi.fn()];
    const figures = asking();
    const choice = {
      ...fault("no room"),
      failed,
      late: { found: () => {}, failed: late },
    };
    await figures.ask(choice);
    expect(failed).toHaveBeenCalledExactlyOnceWith("no room");
    await Promise.all([figures.ask(choice), figures.ask(now("king"))]);
    expect(late).toHaveBeenCalledExactlyOnceWith("no room");
    expect(failed).toHaveBeenCalledTimes(1);
    expect(told.filter((one) => one.startsWith("failed"))).toEqual([]);
  });
});
