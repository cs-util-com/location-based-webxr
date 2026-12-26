/**
 * Why these tests matter: a play must look and sound as it did when it was
 * recorded. Nobody would notice a figure that stands a step aside, or a word
 * that begins a moment late, until the recording is long gone.
 *
 * What is seen and heard of each play is frozen in
 * `src/__golden__/theater-sample-plays.golden.json`. Regenerate it ONLY when
 * how a play is seen or heard is meant to change, say why in the commit, and
 * never in CI: `GOLDEN_UPDATE=1 pnpm run test:unit
 * src/theater/sample-plays.golden.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  SAMPLE_PLAYS,
  placesIn,
  watched,
  writeSamplePlay,
  type SamplePlay,
} from "../test-support/sample-plays";
import {
  openLast,
  theaterBed,
  type TheaterPage,
} from "../test-support/theater-bed";

const GOLDEN = fileURLToPath(
  new URL("../__golden__/theater-sample-plays.golden.json", import.meta.url),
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
  { untilS }: SamplePlay,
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

it.each(Object.entries(SAMPLE_PLAYS))(
  "plays %s as ever",
  async (name, play) => {
    const bed = theaterBed();
    await writeSamplePlay(bed.disk, SCENE_ID, play);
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
