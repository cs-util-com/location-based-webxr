/**
 * Why this property matters: single tests hold one order of events each. While
 * a finished splat is made sharper a phone dies, refuses and reloads in any
 * order, and the person ends, goes on and starts anew. After all of it the
 * first splat must be there, whole, until both were saved.
 */
import fc from "fast-check";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { keptBed, type Tab } from "../test-support/kept-run-bed.js";
import {
  idle,
  keeperIn,
  LIVE_DIR,
  runSplat,
  runStart,
} from "../test-support/live-run-bed.js";

const event = fc.record({
  does: fc.constantFrom(
    ...["splat", "splat", "ends", "enough", "sharpen"],
    ...["go on", "flush", "reload", "second tab", "one saved"],
  ),
  how: fc.constantFrom(
    ...["fine", "fine", "dies", "refuses", "unread", "torn", "full"],
  ),
  at: fc.nat({ max: 9 }),
});

beforeEach(() => void vi.spyOn(console, "warn").mockReturnValue(undefined));
afterEach(() => void vi.restoreAllMocks());

it("never loses the first splat, nor a longer one that was confirmed", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(event, { minLength: 1, maxLength: 14 }),
      async (events) => {
        const bed = keptBed(LIVE_DIR);
        const first = runSplat(15_000, { over: "itself" });
        let tab: Tab = bed.tab();
        let keeper = keeperIn(tab);
        keeper.begin(runStart());
        keeper.splat(first, "now");
        await idle();
        let step = 15_000;
        /** The longer run's newest step the disk confirmed; 0 for none. */
        let safe = 0;
        let sharpens = false;
        /** A second tab believed that it could store a run of its own. */
        let took = false;
        const reload = async (): Promise<void> => {
          tab.die();
          tab = bed.tab();
          keeper = keeperIn(tab);
          const look = await keeper.look();
          if (look.kind !== "found") throw new Error(look.kind);
          const [part] = look.run.parts;
          expect(await part?.splat.ply.text()).toBe("splat 15000");
          expect(part?.splat.over).toBe("itself");
          expect(part?.start.photos).toHaveLength(3);
          const longer = part?.sharper ?? null;
          expect(longer?.step ?? 0).toBeGreaterThanOrEqual(safe);
          expect(await longer?.ply.text()).toBe(
            longer === null ? undefined : `splat ${String(longer.step)}`,
          );
          safe = longer?.step ?? 0;
          sharpens = longer !== null;
          // Nothing that no record names stays.
          expect(await bed.keys()).toHaveLength(longer === null ? 3 : 4);
        };
        for (const { does, how, at } of events) {
          if (how === "dies") tab.dieAt = tab.steps.length + at;
          if (how === "refuses") tab.failAt = tab.steps.length + at;
          if (how === "torn") tab.tornOf = /^record$/;
          if (how === "full") tab.failOf = /^write .*ply$/;
          if (how === "unread")
            Object.assign(tab, {
              ...{ failLookAt: tab.looks.length + at, failLooks: 3 },
            });
          keeper.kept.length = 0;
          let asked = 0;
          if (does === "sharpen") {
            keeper.sharpen(runStart(), first);
            sharpens = true;
          }
          if ((does === "splat" || does === "ends") && sharpens) {
            asked = step += 500;
            const over = does === "ends" ? "itself" : null;
            keeper.splat(runSplat(step, { over }), "now");
          }
          if (does === "enough" && sharpens) keeper.enough();
          if (does === "go on") await keeper.goOn();
          if (does === "flush") keeper.flush();
          if (does === "one saved")
            keeper.savedOne(at % 2 === 0 ? "first" : "sharper");
          if (does === "second tab") {
            const second = bed.tab();
            const its = keeperIn(second);
            its.begin(runStart("second.zip"));
            its.splat(runSplat(99_999));
            await idle();
            second.die();
            took ||= its.kept.includes(true);
          }
          await idle();
          if (asked > 0 && keeper.kept.at(-1) === true) safe = asked;
          Object.assign(tab, {
            ...{ failAt: null, tornOf: null, failOf: null, failLookAt: null },
          });
          if (how === "dies" || does === "reload") await reload();
        }
        await reload();
        expect(took).toBe(false);
      },
    ),
    { numRuns: 120 },
  );
}, 60_000);
