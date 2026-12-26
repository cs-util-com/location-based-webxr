/**
 * Why these tests matter: a play that somebody recorded with an earlier
 * version of the page must be the same play in this one. Nobody would notice
 * a figure that stands a step aside, or a word that begins a moment late,
 * until the recording is long gone.
 *
 * What was seen and heard of each play is frozen in
 * `src/__golden__/theater-old-plays.golden.json`, written by the page that
 * still kept a play in one `scene.json`. Regenerate it ONLY when how a play
 * is seen or heard is meant to change, say why in the commit, and never in
 * CI: `GOLDEN_UPDATE=1 pnpm run test:unit src/theater/old-plays.golden.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  OLD_PLAYS,
  placesIn,
  watched,
  writeOldPlay,
  type OldPlay,
} from "../test-support/old-plays";
import {
  openLast,
  theaterBed,
  type TheaterPage,
} from "../test-support/theater-bed";

const GOLDEN = fileURLToPath(
  new URL("../__golden__/theater-old-plays.golden.json", import.meta.url),
);
const SCENE_ID = "0mjwe5ig0-abcd";

/** What another processor may calculate otherwise is not in the file. */
const inFrozenShape = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, one: unknown) =>
      typeof one === "number" ? Math.round(one * 1e9) / 1e9 : one,
    ),
  );

const frozen = (): Record<string, unknown> =>
  JSON.parse(readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;

/** All that is seen and heard of a play of `page`. */
async function everythingOf(
  page: TheaterPage,
  { untilS }: OldPlay,
): Promise<unknown> {
  const held = await openLast(page);
  expect(held.sceneId).toBe(SCENE_ID);
  const [entry] = await page.store.list();
  const { lanes, lengthS, waiting, unusable } = entry!;
  return inFrozenShape({
    places: placesIn(held.scene),
    listed: { lanes, lengthS, waiting, unusable },
    ...(await watched(page, held, untilS)),
  });
}

it.each(Object.entries(OLD_PLAYS))(
  "plays %s as the page did that recorded it",
  async (name, play) => {
    const bed = theaterBed();
    await writeOldPlay(bed.disk, SCENE_ID, play);
    const now = await everythingOf(bed.page(), play);
    if (process.env["GOLDEN_UPDATE"] === "1") {
      // A regeneration absorbs whatever changed: never unattended.
      if (process.env["CI"]) throw new Error("GOLDEN_UPDATE is refused in CI.");
      const all = { ...frozen(), [name]: now };
      writeFileSync(GOLDEN, `${JSON.stringify(all)}\n`);
    }
    expect(now).toEqual(frozen()[name]);
  },
);

// Why this test matters: only the first page has it from the old file. All
// others have it from the one that the first made of it.
it.each(Object.entries(OLD_PLAYS))(
  "plays %s so again on the next day",
  async (name, play) => {
    const bed = theaterBed();
    await writeOldPlay(bed.disk, SCENE_ID, play);
    const first = bed.page();
    await openLast(first);
    first.die();
    expect((await bed.disk.list(SCENE_ID)).files).toContain("play.json");
    expect(await everythingOf(bed.page(), play)).toEqual(frozen()[name]);
  },
);
