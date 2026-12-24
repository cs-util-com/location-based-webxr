/**
 * Why these tests matter: a scene is written after every choice, and a disk
 * takes its time. The file must end as the last choice left it, and a person
 * must hear of a full disk once, not every second.
 */
import { describe, expect, it } from "vitest";
import { logged } from "../test-support/theater-bed";
import { newestFile, watchWrites } from "./scene-writes";
import { createTheaterLog } from "./theater-log";

/** A write that ends when the test says so. */
function slowDisk() {
  const file = { text: "", writes: 0 };
  let end: ((failure?: Error) => void) | null = null;
  const write = (text: string): Promise<void> => {
    file.writes += 1;
    return new Promise((resolve, reject) => {
      end = (failure) => {
        if (failure) return reject(failure);
        file.text = text;
        resolve();
      };
    });
  };
  const turn = (): Promise<void> => new Promise((go) => setTimeout(go, 0));
  return {
    file,
    write,
    turn,
    /** Ends the write that runs. */
    async land(failure?: Error): Promise<void> {
      await turn();
      end?.(failure);
      end = null;
      await turn();
    },
  };
}

describe("a file that is written again and again", () => {
  // Why this test matters: a slow write of an older scene that ends last
  // would bring back a take the person has just deleted.
  it("ends as the newest text, and leaves out what is out of date", async () => {
    const disk = slowDisk();
    const { save } = newestFile(disk.write);
    const saves = [save("one")];
    await disk.turn();
    saves.push(save("two"), save("three"));
    await disk.land();
    expect(disk.file.text).toBe("one");
    await disk.land();
    await Promise.all(saves);
    expect(disk.file).toEqual({ text: "three", writes: 2 });
  });

  // Why this test matters: the page must not say "saved" before it is.
  it("says so only when this text or a newer one is there", async () => {
    const disk = slowDisk();
    const { save } = newestFile(disk.write);
    let isSaved = false;
    const first = save("one");
    await disk.turn();
    const second = save("two").then(() => (isSaved = true));
    await disk.land();
    await first;
    expect(isSaved).toBe(false);
    await disk.land();
    await second;
    expect(disk.file.text).toBe("two");
  });

  // Why this test matters: when there is room again nobody makes a choice
  // just to have the last one written.
  it("is written by the next flush when a write failed", async () => {
    const disk = slowDisk();
    const { save, flush } = newestFile(disk.write);
    const failed = save("one").catch((e: unknown) => String(e));
    await disk.land(new Error("full"));
    expect(await failed).toBe("Error: full");
    const flushed = flush();
    await disk.land();
    await flushed;
    await flush();
    expect(disk.file).toEqual({ text: "one", writes: 2 });
  });
});

describe("writes that fail", () => {
  function watched() {
    const page = { log: createTheaterLog(new Date(0), () => 0) };
    const told: (string | null)[] = [];
    let full: RegExp | null = null;
    const { write, forget } = watchWrites(
      {
        write: (path) =>
          full?.test(path)
            ? // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a rejection with no Error is one of the cases
              Promise.reject(path.endsWith("odd") ? "odd" : new Error("full"))
            : Promise.resolve(),
      },
      page.log,
      (trouble) => told.push(trouble?.message ?? null),
    );
    const attempt = (path: string): Promise<string> =>
      write(path, "").then(
        () => "written",
        (e: unknown) => (e instanceof Error ? e.message : "no error"),
      );
    return {
      told,
      attempt,
      forget,
      fill: (paths: RegExp | null) => (full = paths),
      kinds: () => logged(page).map(({ kind, file }) => file ?? kind),
    };
  }

  // Why this test matters: a full disk refuses a file every second. The
  // person needs one word, and the log one line for each file.
  it("are told once and logged once for each file", async () => {
    const { told, attempt, fill, kinds } = watched();
    fill(/./);
    expect(await attempt("s/a")).toBe("full");
    expect(await attempt("s/a")).toBe("full");
    expect(await attempt("s/odd")).toBe("odd");
    expect(told).toEqual(["full"]);
    expect(kinds()).toEqual(["s/a", "s/odd"]);
  });

  // Why this test matters: "all saved again" while a slice is still missing
  // would send the person away.
  it("are over only when nothing is missing any more", async () => {
    const { told, attempt, fill, kinds } = watched();
    fill(/./);
    await attempt("s/a");
    await attempt("s/b");
    fill(/b/);
    await attempt("s/a");
    expect(told).toEqual(["full"]);
    fill(null);
    await attempt("s/b");
    await attempt("s/b");
    expect(told).toEqual(["full", null]);
    expect(kinds()).toEqual(["s/a", "s/b", "writes work again"]);
  });

  // Why this test matters: a file nobody will write again, of a take that was
  // deleted, would leave the warning up for ever.
  it("are over for a folder that is given up, and only for that one", async () => {
    const { told, attempt, fill, forget } = watched();
    fill(/./);
    await attempt("s/take-1/a");
    await attempt("s/take-10/a");
    forget("s/take-1");
    expect(told).toEqual(["full"]);
    forget("s/take-10");
    expect(told).toEqual(["full", null]);
  });
});
