/**
 * Why this property matters: single tests hold one order of events each. A
 * phone kills, reloads and refuses in any order, a second tab is opened in
 * between, and another recording is chosen. After all of it there must be a
 * whole splat where one was stored, never an older one than the last whole one,
 * and never one of a tab that did not hold the run.
 */
import fc from "fast-check";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { keptBed, type Tab } from "../test-support/kept-stretches-bed.js";
import {
  idle,
  keeperIn,
  LIVE_DIR,
  runSplat,
  runStart,
  told,
} from "../test-support/live-run-bed.js";

const small = fc.nat({ max: 9 });
const action = fc.oneof(
  // The next splat, stored without a fault: the usual case by far.
  { weight: 4, arbitrary: fc.record({ do: fc.constant("splat" as const) }) },
  fc.record({ do: fc.constant("dies" as const), at: small }),
  fc.record({ do: fc.constant("refuses" as const), at: small }),
  fc.record({ do: fc.constant("unread" as const), at: small }),
  fc.record({ do: fc.constant("torn" as const) }),
  fc.record({ do: fc.constant("reload" as const) }),
  fc.record({ do: fc.constant("other" as const) }),
  fc.record({ do: fc.constant("go on" as const) }),
  fc.record({ do: fc.constant("second tab" as const) }),
);

/** `name step` of what is there, or why there is nothing. */
const shortly = (found: string): string =>
  found.split(" ").length === 1 ? found : found.replace(/ \w+ \d+$/, "");

// The locks of a second tab are looked at again and again for a while.
beforeEach(() => void vi.spyOn(console, "warn").mockReturnValue(undefined));
afterEach(() => void vi.restoreAllMocks());

it("never loses the last whole splat, in any order of events", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(action, { minLength: 1, maxLength: 14 }),
      async (actions) => {
        const bed = keptBed(LIVE_DIR);
        let step = 0;
        let recording = 0;
        /** What may lie there: more than one after something went wrong. */
        let may = ["none"];
        let tab: Tab = bed.tab();
        let keeper = keeperIn(tab);
        const name = () => `walk-${String(recording)}.zip`;
        const begin = (): void => {
          recording++;
          keeper.begin(runStart(name()));
        };
        const reload = async (): Promise<void> => {
          tab.die();
          tab = bed.tab();
          keeper = keeperIn(tab);
          const found = shortly(await told(await keeper.look()));
          expect(may).toContain(found);
          may = [found];
          if (found === "none") begin();
          else recording = Number(/walk-(\d+)/.exec(found)?.[1]);
        };
        const store = async (): Promise<void> => {
          step += 500;
          keeper.splat(runSplat(step), "now");
          await idle();
        };
        const next = () => `${name()} splat ${String(step)}`;
        begin();
        for (const a of actions) {
          switch (a.do) {
            case "splat":
              await store();
              may = [next()];
              break;
            case "torn":
              tab.tornOf = /^record$/;
              await store();
              tab.tornOf = null;
              may = [next()];
              break;
            case "dies":
              tab.dieAt = tab.steps.length + a.at;
              await store();
              may = [...may, next()];
              await reload();
              break;
            case "refuses":
              tab.failAt = tab.steps.length + a.at;
              await store();
              tab.failAt = null;
              may = [...may, next()];
              break;
            case "unread":
              tab.failLookAt = tab.looks.length + a.at;
              tab.failLooks = 3;
              await store();
              tab.failLookAt = null;
              may = [...may, next()];
              break;
            case "reload":
              await reload();
              break;
            case "other":
              begin();
              await idle();
              break;
            case "go on":
              await keeper.goOn();
              break;
            case "second tab": {
              const second = bed.tab();
              const its = keeperIn(second);
              its.begin(runStart("second.zip"));
              its.splat(runSplat(9999));
              await idle();
              const took = its.kept.includes(true);
              second.die();
              // Only where the first one had nothing there, and no lock.
              if (took && may.some((m) => m !== "none"))
                throw new Error("the second tab took the first one's run");
              if (took) may = ["second.zip splat 9999"];
              break;
            }
          }
        }
        tab.die();
        const last = bed.tab();
        expect(may).toContain(shortly(await told(await keeperIn(last).look())));
      },
    ),
    { numRuns: 120 },
  );
}, 60_000);
