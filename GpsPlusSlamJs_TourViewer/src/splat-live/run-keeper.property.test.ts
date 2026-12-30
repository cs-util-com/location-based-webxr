/**
 * Why these properties matter: single tests hold one order of events each. A
 * phone kills, reloads and refuses in any order, a second tab is opened in
 * between, and another recording is chosen. After all of it there must be a
 * whole splat where one was stored, never an older one than the last whole one,
 * and never one of a tab that did not hold the run. Of a run of several pieces
 * every one that was finished must be there, whole, until it is saved.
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

const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant("splat" as const) }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("ends" as const) }) },
  fc.record({ do: fc.constant("fails" as const) }),
  fc.record({ do: fc.constant("enough" as const) }),
  fc.record({ do: fc.constant("reload" as const) }),
  fc.record({ do: fc.constant("other" as const) }),
);
/** What goes wrong while it is done. */
const trouble = fc.oneof(
  { weight: 3, arbitrary: fc.constant({ how: "none" as const, at: 0 }) },
  fc.record({
    how: fc.constantFrom("dies", "refuses", "unread", "torn", "full"),
    at: small,
  }),
);
const PLAN = 4;

it("never loses a finished piece, in any order of events", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(step, trouble), { minLength: 1, maxLength: 16 }),
      async (events) => {
        const bed = keptBed(LIVE_DIR);
        let tab: Tab = bed.tab();
        let keeper = keeperIn(tab);
        let recording = 0;
        let number = 1;
        let at = 0;
        /** The finished pieces that the disk has confirmed, by their number:
         *  the splats that may lie there. */
        let safe = new Map<number, number>();
        const name = () => `walk-${String(recording)}.zip`;
        const zip = () => new Blob([`zip of ${name()}`]);
        const begin = (): void => {
          recording++;
          number = 1;
          safe = new Map();
          keeper.begin(runStart(name(), 1, PLAN), zip());
        };
        /** What is there must have every safe piece, as it was. */
        const check = async (): Promise<void> => {
          const look = await keeper.look();
          const text = await told(look);
          for (const [n, splat] of safe)
            expect(text).toContain(`${String(n)}: splat ${String(splat)} `);
          expect(look.kind !== "found" && safe.size > 0).toBe(false);
          if (look.kind !== "found") {
            begin();
            return;
          }
          const { parts, leftOut } = look.run;
          const over = parts.filter((p) => p.splat.over !== null);
          safe = new Map(over.map((p) => [p.number, p.splat.step]));
          const [first] = parts;
          recording = Number(/walk-(\d+)/.exec(first?.start.name ?? "")?.[1]);
          const gone = new Set([...over, ...leftOut].map((p) => p.number));
          number = 1;
          while (gone.has(number)) number++;
          if (number <= PLAN) keeper.next(runStart(name(), number, PLAN));
        };
        const reload = async (): Promise<void> => {
          tab.die();
          tab = bed.tab();
          keeper = keeperIn(tab);
          await check();
        };
        const next = (): void => {
          number++;
          while (safe.has(number)) number++;
          if (number <= PLAN) keeper.next(runStart(name(), number, PLAN));
        };
        begin();
        for (const [{ do: what }, { how, at: when }] of events) {
          if (how === "dies") tab.dieAt = tab.steps.length + when;
          if (how === "refuses") tab.failAt = tab.steps.length + when;
          if (how === "torn") tab.tornOf = /^record$/;
          if (how === "full") tab.failOf = /^write .*(ply|start|zip)$/;
          if (how === "unread")
            Object.assign(tab, {
              failLookAt: tab.looks.length + when,
              failLooks: 3,
            });
          const works = number <= PLAN;
          at += 500;
          const mine = number;
          if (what === "splat" && works) keeper.splat(runSplat(at), "now");
          if (what === "ends" && works) {
            keeper.kept.length = 0;
            keeper.splat(runSplat(at, { over: "itself" }), "now");
            next();
          }
          if (what === "fails" && works) {
            keeper.leaveOut({ number, why: "no memory" });
            next();
          }
          if (what === "enough" && works) keeper.enough();
          if (what === "other") begin();
          await idle();
          // Only what the disk confirmed is promised.
          if (what === "ends" && works && keeper.kept.at(-1) === true)
            safe.set(mine, at);
          Object.assign(tab, {
            ...{ failAt: null, tornOf: null, failOf: null, failLookAt: null },
          });
          if (how === "dies" || what === "reload" || what === "enough")
            await reload();
        }
        await reload();
        // Nothing that no record names stays for good.
        await idle();
        const starts = (await bed.keys()).filter((k) => k.endsWith(".start"));
        expect(starts.length).toBeLessThanOrEqual(PLAN);
      },
    ),
    { numRuns: 120 },
  );
}, 60_000);
