/**
 * The files of one tour opened one after another on one phone, items made
 * from their files in between.
 *
 * Why this suite matters: every file of a tour opens the same draft, and an
 * older one lacks files that a newer one holds. Which items can come back
 * then depends on the order of saves and opens, not on any single step: the
 * page said "restored" of an item that no file it had could show, and the
 * steps that lead there are several opens apart.
 *
 * What is held after each open and Restore, for every item made here that no
 * saved file has: it is in the tour when the opened file and the draft hold
 * its files, and otherwise the page said how many lack theirs. The offer
 * counts what comes back. At the end each one comes back with a file of the
 * tour that has its files.
 *
 * `DRAFT_SAVE_RUNS` raises the runs for a sweep, `DRAFT_SAVE_SEED` moves the
 * seed.
 */
import fc from "fast-check";
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { expect, it } from "vitest";

import { leftOutLine } from "./authoring-draft.js";
import { documentObjects } from "./tour-document.js";
import {
  CAST,
  FILE_KINDS,
  openedTour,
  openPhone,
  type PhonePage,
  type SavedFile,
  STATUE,
  tourFile,
} from "./test-support/draft-pages.js";
import {
  memoryDraftStores,
  type MemoryDraftStores,
} from "./test-support/memory-draft-stores.js";

const STEPS = [
  "an item from a new file",
  "an item from a file of the tour",
  "a file no item uses",
  "a pin",
  "a text changed",
  "a Finish",
  "a file of the tour opened",
] as const;

interface Step {
  readonly what: (typeof STEPS)[number];
  readonly pick: number;
}

const at = <T>(list: readonly T[], n: number): T | undefined =>
  list.length === 0 ? undefined : list[n % list.length];

const kindOf = ({ kind }: TourAsset): (typeof FILE_KINDS)[number] =>
  kind === "image" ? "picture" : kind;

const idsOn = (page: PhonePage): string[] =>
  documentObjects(page.state()).map((o) => o.object.id);

const files = (browser: MemoryDraftStores): Set<string> =>
  new Set(
    [...browser.spaces.values()].flatMap((space) =>
      [...space.keys()]
        .filter((key) => key.startsWith("file:"))
        .map((key) => key.slice("file:".length)),
    ),
  );

/** How often an open left an item out: a run without any proves nothing. */
let leftOut = 0;

async function hold(steps: readonly Step[]): Promise<void> {
  const tour = {
    ...openedTour(),
    tourId: "tour-1",
    assets: [...openedTour().assets, STATUE],
  };
  const browser = memoryDraftStores();
  const saves: SavedFile[] = [{ file: await tourFile(tour), tour }];
  /** The items made here that no saved file has, each with its file. */
  const unsaved = new Map<string, string | null>();
  let page = await openPhone(browser, { saved: saves[0]! });
  let texts = 0;

  const open = async (saved: SavedFile): Promise<void> => {
    page.close();
    const held = files(browser);
    for (const { id } of saved.tour.assets) held.add(id);
    page = await openPhone(browser, { saved });
    const before = idsOn(page).length;
    const said = page.said();
    const offer = page.offer();
    if (offer !== "") await page.restore();
    const now = idsOn(page);
    const count = Number(/(\d+) things? you placed/.exec(offer)?.[1] ?? 0);
    expect(now.length - before, offer).toBe(count);
    const without = [...unsaved.values()].filter(
      (file) => file !== null && !held.has(file),
    ).length;
    if (without > 0) expect(said).toContain(leftOutLine("fileless", without));
    for (const [id, file] of unsaved) {
      const whole = file === null || held.has(file);
      expect(now.includes(id), `${id} of ${file ?? "no file"}`).toBe(whole);
      if (!whole) leftOut += 1;
    }
  };

  for (const { what, pick } of steps) {
    const listed = (page.written()?.assets ?? []).filter(
      (a) => a.id !== CAST.id && !a.id.endsWith("-poster"),
    );
    const kind = at(FILE_KINDS, pick)!;
    const asset = at(listed, pick);
    if (what === "a pin") unsaved.set(await page.place(pick % 3), null);
    else if (what === "a file no item uses") await page.bring(kind);
    else if (what === "a text changed") {
      await page.edit("a", `text ${String((texts += 1))}`);
    } else if (what === "an item from a new file") {
      const made = await page.bring(kind);
      unsaved.set(await page.addFrom(kind, made), made.id);
    } else if (what === "an item from a file of the tour") {
      if (asset === undefined) continue;
      unsaved.set(await page.addFrom(kindOf(asset), asset), asset.id);
    } else if (what === "a file of the tour opened") {
      await open(at(saves, pick)!);
    } else {
      // Without a change there is no Finish.
      await page.edit("a", `text ${String((texts += 1))}`);
      const saved = await page.finish();
      saves.push(saved);
      const inIt = JSON.stringify(saved.tour.stations);
      for (const id of [...unsaved.keys()]) {
        if (inIt.includes(`"${id}"`)) unsaved.delete(id);
      }
    }
  }
  for (const saved of saves) await open(saved);
  for (const [id, file] of unsaved) {
    const holder = saves.find(
      ({ tour: t }) => file === null || t.assets.some((a) => a.id === file),
    );
    // One whose file is in no saved file is still whole in the draft.
    await open(holder ?? saves[0]!);
    expect(idsOn(page)).toContain(id);
  }
  page.close();
}

const RUNS = Number(process.env["DRAFT_SAVE_RUNS"] ?? 12);
const SEED = Number(process.env["DRAFT_SAVE_SEED"] ?? 1);

it("every item comes back with a file that has its own, and is said to be left out otherwise", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(
        fc.record({
          // An item left out takes a save, two opens and an item in between:
          // those are drawn more often.
          what: fc.constantFrom(
            ...STEPS,
            "an item from a file of the tour",
            "a Finish",
            "a file of the tour opened",
            "a file of the tour opened",
          ),
          pick: fc.nat(5),
        }),
        { minLength: 5, maxLength: 12, size: "max" },
      ),
      hold,
    ),
    {
      numRuns: RUNS,
      seed: SEED,
      examples: [
        [
          [
            { what: "a Finish", pick: 0 },
            { what: "an item from a new file", pick: 2 },
            { what: "a Finish", pick: 0 },
            { what: "a file of the tour opened", pick: 2 },
            { what: "an item from a file of the tour", pick: 0 },
            { what: "a file of the tour opened", pick: 1 },
          ],
        ],
      ],
    },
  );
  expect(leftOut).toBeGreaterThan(0);
}, 120_000);
