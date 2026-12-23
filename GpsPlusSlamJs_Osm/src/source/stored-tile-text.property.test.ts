/**
 * The short look at a stored tile's data time, against a full decode.
 *
 * Why this test matters: the short look decides whether a stored tile is
 * overwritten without being decoded. A time it reports that the decoded tile
 * does not have would put older map data over newer, with no error to notice.
 * Tags are free text, so they are built here from the very letters the look
 * searches for.
 *
 * @see stored-tile-text.ts.md
 */
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { OsmTileResult } from "./osm-data-source.js";
import { dataTimeAtEnd, tileText } from "./stored-tile-text.js";

const KEY = "osmBaseTimestamp";
const TIME = "2026-10-01T00:00:00Z";

const hostile = fc.oneof(
  fc.string(),
  fc
    .array(
      fc.constantFrom(
        KEY,
        TIME,
        `"${KEY}":"${TIME}"}`,
        '"',
        "\\",
        "}",
        ",",
        ":",
      ),
      { maxLength: 6 },
    )
    .map((parts) => parts.join("")),
);
const time = fc.option(fc.oneof(fc.constant(TIME), hostile), {
  nil: undefined,
});

/**
 * Tiles with the time as the first or the last member, or without one. The
 * features are last where the time is not, so that tags get close to the end.
 */
const tile = fc
  .record({
    tags: fc.dictionary(fc.oneof(fc.constant(KEY), hostile), hostile),
    sourceId: hostile,
    osmBase: time,
    first: fc.boolean(),
  })
  .map(({ tags, sourceId, osmBase, first }): OsmTileResult => {
    const own = osmBase === undefined ? {} : { osmBaseTimestamp: osmBase };
    const rest = {
      tile: "871fa199affffff",
      fetchedAt: 0,
      sourceId,
      schemaVersion: 1,
      skipped: [],
      features: [
        { type: "node", id: 1, position: { lat: 1, lng: 2 }, tags } as const,
      ],
    };
    return first ? { ...own, ...rest } : { ...rest, ...own };
  });

describe("dataTimeAtEnd", () => {
  it("never reports a time that the decoded tile does not have", () => {
    fc.assert(
      fc.property(tile, (result) => {
        for (const text of [JSON.stringify(result), tileText(result)]) {
          expect([undefined, result.osmBaseTimestamp]).toContain(
            dataTimeAtEnd(text),
          );
        }
      }),
    );
  });

  it("finds the time of every tile that tileText wrote, wherever the source put it", () => {
    fc.assert(
      fc.property(tile, (result) => {
        const dated = { ...result, osmBaseTimestamp: TIME };
        expect(dataTimeAtEnd(tileText(dated))).toBe(TIME);
      }),
    );
  });

  it("changes nothing about the tile that is stored", () => {
    fc.assert(
      fc.property(tile, (result) => {
        expect(JSON.parse(tileText(result))).toEqual(
          JSON.parse(JSON.stringify(result)),
        );
      }),
    );
  });
});
